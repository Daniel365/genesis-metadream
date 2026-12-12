import { BadRequestException, Injectable } from '@nestjs/common';
import { StorageService, DEMO_USER_ID } from '../storage/storage.service';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

const FIRST_RATE = 0.2;
const REPEAT_RATE = 0.1;
const FREEZE_DAYS = 15;
const REPEAT_WINDOW_DAYS = 90;

@Injectable()
export class ReferralService {
  constructor(private readonly db: StorageService) {}

  code(): string {
    let row = this.db.get('SELECT code FROM referral_codes WHERE user_id = ?', DEMO_USER_ID);
    if (!row) {
      const code = 'ct' + Math.random().toString(36).slice(2, 10).replace(/[^a-zA-Z0-9]/g, '') + '_' + Math.random().toString(36).slice(2, 4);
      this.db.run('INSERT INTO referral_codes (code,user_id,created_at) VALUES (?,?,?)', code, DEMO_USER_ID, now());
      row = { code };
    }
    return row.code;
  }

  /** GET /api/billing/referral */
  snapshot() {
    const code = this.code();
    const commissions = this.db
      .all(
        'SELECT * FROM commissions WHERE inviter_id = ? ORDER BY created_at DESC',
        DEMO_USER_ID,
      )
      .map((c) => ({
        id: c.id,
        order_id: c.order_id,
        amount_fen: c.amount_fen,
        rate: c.rate,
        status: c.status,
        frozen_until: c.frozen_until,
        settled_at: c.settled_at,
        created_at: c.created_at,
      }));
    const sum = (f: (c: any) => boolean) =>
      commissions.filter(f).reduce((a, c) => a + c.amount_fen, 0);
    const isFrozen = (c: any) => c.status === 'frozen';
    const isAvailable = (c: any) => c.status === 'available';
    const isSettled = (c: any) => c.status === 'settled';
    const invited = this.db.get(
      'SELECT COUNT(*) AS n FROM referrals WHERE inviter_id = ?',
      DEMO_USER_ID,
    );
    return {
      code,
      url: `https://gxai.sscps.cn/login?ref=${code}`,
      invited_count: invited?.n ?? 0,
      commissions,
      frozen_fen: sum(isFrozen),
      available_fen: sum(isAvailable),
      settled_fen: sum(isSettled),
      adjustment_fen: sum((c) => c.amount_fen < 0),
      rules:
        '单级直推：首笔实付20%，首笔后90天内复购10%；15天冻结，按月结算；退款按原比例冲回。',
      rate: { first: FIRST_RATE, repeat: REPEAT_RATE, freeze_days: FREEZE_DAYS, window_days: REPEAT_WINDOW_DAYS },
    };
  }

  /** 好友提交我的推广码：一次性绑定，不能绑自己 */
  bind(inviteeId: string, code: string) {
    const row = this.db.get('SELECT * FROM referral_codes WHERE code = ?', code);
    if (!row) throw new BadRequestException('推广码不存在');
    if (row.user_id === inviteeId) throw new BadRequestException('不能绑定自己');
    const existing = this.db.get('SELECT * FROM referrals WHERE invitee_id = ?', inviteeId);
    if (existing) throw new BadRequestException('已绑定邀请关系，不可更换');
    const id = uid();
    this.db.run(
      'INSERT INTO referrals (id,inviter_id,invitee_id,bound_at) VALUES (?,?,?,?)',
      id,
      row.user_id,
      inviteeId,
      now(),
    );
    return { ok: true, inviter: row.user_id };
  }

  /** 订单支付成功时计算返佣 */
  accrue(inviteeId: string, orderId: string, amountFen: number) {
    const rel = this.db.get('SELECT * FROM referrals WHERE invitee_id = ?', inviteeId);
    if (!rel || amountFen <= 0) return null;
    const first = !rel.first_paid_at;
    let rate = 0;
    if (first) {
      rate = FIRST_RATE;
      const expires = new Date(Date.now() + REPEAT_WINDOW_DAYS * 864e5).toISOString();
      this.db.run('UPDATE referrals SET first_paid_at=?, expires_at=? WHERE id=?', now(), expires, rel.id);
    } else {
      const within = rel.expires_at && new Date(rel.expires_at).getTime() > Date.now();
      if (!within) return null;
      rate = REPEAT_RATE;
    }
    const amount = Math.round(amountFen * rate);
    const frozenUntil = new Date(Date.now() + FREEZE_DAYS * 864e5).toISOString();
    this.db.run(
      'INSERT INTO commissions (id,referral_id,order_id,inviter_id,amount_fen,rate,status,frozen_until,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      uid(),
      rel.id,
      orderId,
      rel.inviter_id,
      amount,
      rate,
      'frozen',
      frozenUntil,
      now(),
    );
    return { amount_fen: amount, rate };
  }
}
