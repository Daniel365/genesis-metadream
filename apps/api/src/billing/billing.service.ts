import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { StorageService, DEMO_USER_ID, DEMO_WORKSPACE_ID } from '../storage/storage.service';
import { PRICES, isMember, quote } from '../common/pricing';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

@Injectable()
export class BillingService {
  constructor(private readonly db: StorageService) {}

  balance() {
    return this.db.get('SELECT * FROM balances WHERE user_id = ?', DEMO_USER_ID) ?? {
      credits: 0,
      member_sku: null,
      member_expires_at: null,
    };
  }

  /** GET /api/billing */
  snapshot(workspaceId?: string) {
    const bal = this.balance();
    const member = bal.member_sku
      ? { sku: bal.member_sku, expires_at: bal.member_expires_at }
      : null;
    const products = this.db
      .all('SELECT * FROM products WHERE enabled = 1 ORDER BY sort_order')
      .map((p) => ({
        sku: p.sku,
        kind: p.kind,
        label: p.label,
        amount: p.amount_fen,
        credits: p.credits,
        days: p.days,
        enabled: !!p.enabled,
        sort_order: p.sort_order,
        badge: p.badge,
        highlight: !!p.highlight,
      }));
    // 流水按工作台隔离：积分余额是全局的，但「这笔账记在哪个台」要分开看
    const ws = workspaceId || DEMO_WORKSPACE_ID;
    const ledger = this.db
      .all(
        'SELECT kind, reference, label, delta, balance_after, created_at FROM ledger WHERE user_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 50',
        DEMO_USER_ID,
        ws,
      )
      .map((l) => ({
        kind: l.kind,
        reference: l.reference,
        label: l.label,
        delta: l.delta,
        balance_after: l.balance_after,
        created_at: l.created_at,
      }));
    const today = new Date().toISOString().slice(0, 10);
    return {
      enabled: true,
      mode: 'wechat',
      balance: bal.credits,
      member,
      daily: { date: today, used: 0, limit: 5, active: true, eligible: true },
      products,
      catalog_revision: 1,
      prices: PRICES,
      ledger,
      pending: [] as any[],
      trial: null,
      payment_ready: true,
    };
  }

  quote(body: { kind: string; params?: any }) {
    const member = isMember({
      sku: this.balance().member_sku,
      expires_at: this.balance().member_expires_at,
    });
    return quote(body.kind, body.params ?? {}, member);
  }

  createOrder(body: { sku: string; catalog_revision?: number }) {
    const product = this.db.get('SELECT * FROM products WHERE sku = ? AND enabled = 1', body.sku);
    if (!product) throw new NotFoundException('套餐不存在');
    const id = uid();
    this.db.run(
      'INSERT INTO orders (id,user_id,sku,amount_fen,credits,status,created_at) VALUES (?,?,?,?,?,?,?)',
      id,
      DEMO_USER_ID,
      product.sku,
      product.amount_fen,
      product.credits,
      'pending',
      now(),
    );
    return {
      id,
      sku: product.sku,
      amount: product.amount_fen,
      credits: product.credits,
      status: 'pending',
      pay_url: null,
      mock: true,
    };
  }

  orderStatus(id: string) {
    const order = this.db.get('SELECT * FROM orders WHERE id = ?', id);
    if (!order) throw new NotFoundException('订单不存在');
    return order;
  }

  /** 模拟支付成功：加积分 / 开通会员 / 生成返佣 */
  payOrder(id: string) {
    const order = this.db.get('SELECT * FROM orders WHERE id = ?', id);
    if (!order) throw new NotFoundException('订单不存在');
    if (order.status === 'paid') return { ok: true, already: true };
    const product = this.db.get('SELECT * FROM products WHERE sku = ?', order.sku);
    const bal = this.balance();
    this.db.tx(() => {
      const next = bal.credits + order.credits;
      let sku = bal.member_sku;
      let exp = bal.member_expires_at;
      if (product.kind === 'membership') {
        const base = exp && new Date(exp).getTime() > Date.now() ? new Date(exp) : new Date();
        base.setDate(base.getDate() + product.days);
        sku = product.sku;
        exp = base.toISOString();
      }
      this.db.run(
        'UPDATE balances SET credits=?, member_sku=?, member_expires_at=? WHERE user_id=?',
        next,
        sku,
        exp,
        DEMO_USER_ID,
      );
      this.db.run('UPDATE orders SET status=?, paid_at=? WHERE id=?', 'paid', now(), id);
      this.db.run(
        'INSERT INTO ledger (id,user_id,workspace_id,kind,reference,label,delta,balance_after,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        uid(),
        DEMO_USER_ID,
        DEMO_WORKSPACE_ID,
        product.kind === 'membership' ? 'membership' : 'topup',
        order.sku,
        `${product.label} 到账 ${order.credits} 积分`,
        order.credits,
        next,
        now(),
      );
    });
    return { ok: true, credits: this.balance().credits };
  }

  /** 扣分：返回新余额；不足抛 402。workspaceId 决定这笔账记在哪个工作台 */
  charge(kind: string, label: string, credits: number, reference = '', workspaceId = DEMO_WORKSPACE_ID) {
    if (credits <= 0) return this.balance().credits;
    const bal = this.balance();
    if (bal.credits < credits) {
      const err: any = new BadRequestException('积分不足');
      err.status = 402;
      err.response = { statusCode: 402, code: 'INSUFFICIENT_CREDITS', message: '积分不足，请先充值' };
      throw err;
    }
    const next = bal.credits - credits;
    this.db.tx(() => {
      this.db.run('UPDATE balances SET credits=? WHERE user_id=?', next, DEMO_USER_ID);
      this.db.run(
        'INSERT INTO ledger (id,user_id,workspace_id,kind,reference,label,delta,balance_after,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        uid(),
        DEMO_USER_ID,
        workspaceId,
        kind,
        reference,
        label,
        -credits,
        next,
        now(),
      );
    });
    return next;
  }

  refund(kind: string, label: string, credits: number, reference = '', workspaceId = DEMO_WORKSPACE_ID) {
    if (credits <= 0) return this.balance().credits;
    const bal = this.balance();
    const next = bal.credits + credits;
    this.db.tx(() => {
      this.db.run('UPDATE balances SET credits=? WHERE user_id=?', next, DEMO_USER_ID);
      this.db.run(
        'INSERT INTO ledger (id,user_id,workspace_id,kind,reference,label,delta,balance_after,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        uid(),
        DEMO_USER_ID,
        workspaceId,
        'refund',
        reference,
        label,
        credits,
        next,
        now(),
      );
    });
    return next;
  }

  ledger(kind?: string, workspaceId?: string) {
    const ws = workspaceId || DEMO_WORKSPACE_ID;
    const rows = kind
      ? this.db.all(
          'SELECT * FROM ledger WHERE user_id=? AND workspace_id=? AND kind=? ORDER BY created_at DESC',
          DEMO_USER_ID,
          ws,
          kind,
        )
      : this.db.all(
          'SELECT * FROM ledger WHERE user_id=? AND workspace_id=? ORDER BY created_at DESC LIMIT 100',
          DEMO_USER_ID,
          ws,
        );
    return rows.map((l) => ({
      kind: l.kind,
      reference: l.reference,
      label: l.label,
      delta: l.delta,
      balance_after: l.balance_after,
      created_at: l.created_at,
    }));
  }
}
