import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { StorageService, DEMO_USER_ID, DEMO_WORKSPACE_ID } from '../storage/storage.service';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 会话有效期：与 cookie 的 maxAge 保持一致，30 天 */
const SESSION_TTL_SEC = 30 * 86400;

/** scrypt 密码摘要：salt:hash(64B)，不引入额外依赖 */
function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored?: string | null): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hex] = stored.split(':');
  const a = scryptSync(password, salt, 64);
  const b = Buffer.from(hex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

@Injectable()
export class AuthService {
  constructor(private readonly db: StorageService) {}

  /**
   * 当前登录态。preferredWs 来自 ?ws= 或 cookie wsid，
   * 只有确实属于该用户时才采用，否则回落到最早创建的工作台。
   */
  me(sid?: string, preferredWs?: string) {
    const userId = this.sessionUser(sid);
    if (!userId) throw new UnauthorizedException('未登录');
    const user = this.db.get(
      'SELECT id,email,name,wechat_openid FROM users WHERE id = ?',
      userId,
    );
    if (!user) throw new UnauthorizedException('用户不存在');
    const pick = (id?: string) =>
      id
        ? this.db.get(
            'SELECT w.id,w.name,w.theme,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? AND w.id=?',
            userId,
            id,
          )
        : undefined;
    const ws =
      pick(preferredWs) ??
      this.db.get(
        'SELECT w.id,w.name,w.theme,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at LIMIT 1',
        userId,
      );
    const list = this.db.all(
      'SELECT w.id,w.name,w.theme,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at',
      userId,
    );
    return {
      user,
      workspace: ws ?? { id: DEMO_WORKSPACE_ID, name: 'AI自媒体工作台', role: 'owner', theme: 'plum' },
      workspaces: list,
      csrf_token: this.csrfFor(userId),
    };
  }

  status(sid?: string) {
    // 会话落库后仍然要和 users 行对得上才算数：账号被删/被清库时，
    // sessions 里可能还留着一条指向已不存在用户的记录，直接当未登录并清掉。
    const userId = sid ? this.lookupSession(sid) : '';
    const alive = userId ? Boolean(this.db.get('SELECT id FROM users WHERE id = ?', userId)) : false;
    if (sid && userId && !alive) this.dropSession(sid);
    return {
      authenticated: alive,
      providers: { wechat: true, email: true },
      demo: !alive,
    };
  }

  /** 微信绑定信息：读取 users.wechat_openid */
  wechatStatus(sid?: string) {
    const userId = this.sessionUser(sid);
    const user = this.db.get('SELECT id,name,wechat_openid FROM users WHERE id = ?', userId);
    return {
      bound: Boolean(user?.wechat_openid),
      nickname: user?.wechat_openid ? (user.name ?? '微信用户') : '',
      bound_at: user?.wechat_openid ? '已绑定当前账号' : '',
    };
  }

  /** 生成绑定二维码：返回一次性 token 与模拟二维码内容 */
  wechatBindQrcode(sid?: string) {
    const userId = this.sessionUser(sid);
    const token = randomBytes(12).toString('hex');
    this.bindTokens.set(token, userId);
    return { token, qrcode: `WECHAT_BIND://${token}`, expires_in: 300 };
  }

  /** 确认绑定：演示环境将 token 换成当前用户的微信身份 */
  wechatBind(sid?: string, body?: { token?: string }) {
    const userId = this.sessionUser(sid);
    const token = String(body?.token ?? '');
    if (!token || !this.bindTokens.has(token)) {
      return { ok: false, message: '二维码已失效，请重新获取' };
    }
    const tokenUser = this.bindTokens.get(token);
    this.bindTokens.delete(token);
    if (tokenUser !== userId) return { ok: false, message: '绑定令牌与当前账号不匹配' };
    const openid = `wechat.${randomBytes(10).toString('hex')}`;
    this.db.run('UPDATE users SET wechat_openid = ? WHERE id = ?', openid, userId);
    return { ok: true, nickname: '微信用户' };
  }

  /** 解绑：仅演示，真实环境需走微信开放平台 */
  wechatUnbind(sid?: string) {
    const userId = this.sessionUser(sid);
    this.db.run('UPDATE users SET wechat_openid = NULL WHERE id = ?', userId);
    return { ok: true };
  }

  logout(sid?: string) {
    if (sid) this.dropSession(sid);
    return { ok: true };
  }

  /**
   * 邮箱登录即注册：
   * - 邮箱不存在 → 自动建号 + 默认工作台，直接登录（is_new=true）
   * - 已存在且带密码 → 校验密码，错则 401
   * - 已存在但无密码（老微信账号）→ 首次用邮箱登录时补设密码，直接放行
   */
  emailLogin(body: { email?: string; password?: string }, res?: any) {
    const email = String(body?.email ?? '').trim().toLowerCase();
    const password = String(body?.password ?? '');
    if (!EMAIL_RE.test(email)) throw new BadRequestException('请输入有效的邮箱地址');
    if (password.length < 6) throw new BadRequestException('密码至少 6 位');

    let user = this.db.get<{ id: string; email: string; name: string; wechat_openid?: string; password_hash?: string }>(
      'SELECT id,email,name,wechat_openid,password_hash FROM users WHERE email = ?',
      email,
    );
    let isNew = false;
    if (!user) {
      const id = `u_${randomBytes(10).toString('hex')}`;
      const name = email.split('@')[0] || '创作者';
      this.createPersonalWorkspace(id, name, email);
      this.db.run(
        'INSERT INTO users (id,email,password_hash,name,wechat_openid,created_at) VALUES (?,?,?,?,?,?)',
        id, email, hashPassword(password), name, null, new Date().toISOString(),
      );
      user = { id, email, name, wechat_openid: undefined, password_hash: undefined };
      isNew = true;
    } else if (user.password_hash) {
      if (!verifyPassword(password, user.password_hash)) throw new UnauthorizedException('邮箱或密码不正确');
    } else {
      // 老账号（如演示微信账号）首次用邮箱登录：补设密码，视为绑定完成
      this.db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), user.id);
    }

    const sid = this.newSession(user.id, res);
    return { sid, user_id: user.id, is_new: isNew, user: { id: user.id, email: user.email, name: user.name } };
  }

  /**
   * 微信模拟登录即注册：openid 基于传入的 wxCode（演示环境前端生成随机码）。
   * 相同 openid 复用账号；新 openid 自动建号 + 默认工作台。
   */
  wechatLogin(body: { code?: string }, res?: any) {
    const code = String(body?.code ?? '').trim();
    if (!code) throw new BadRequestException('微信登录凭证缺失');
    // 用 code 派生稳定 openid，保证同一浏览器重复扫码拿到同一账号
    const openid = `wechat.${createHash('sha256').update(code).digest('hex').slice(0, 24)}`;
    let user = this.db.get<{ id: string; email: string; name: string; wechat_openid?: string }>(
      'SELECT id,email,name,wechat_openid FROM users WHERE wechat_openid = ?',
      openid,
    );
    let isNew = false;
    if (!user) {
      const id = `u_${randomBytes(10).toString('hex')}`;
      const name = '微信用户';
      const email = `${openid}@wechat.invalid`;
      this.createPersonalWorkspace(id, name, email);
      this.db.run(
        'INSERT INTO users (id,email,password_hash,name,wechat_openid,created_at) VALUES (?,?,?,?,?,?)',
        id, email, null, name, openid, new Date().toISOString(),
      );
      user = { id, email, name, wechat_openid: openid };
      isNew = true;
    }
    const sid = this.newSession(user.id, res);
    return { sid, user_id: user.id, is_new: isNew, user: { id: user.id, email: user.email, name: user.name } };
  }

  /** 为新用户建默认工作台：workspaces + members + profiles + settings + balances + referral */
  private createPersonalWorkspace(userId: string, name: string, email: string) {
    const now = new Date().toISOString();
    const wid = `w_${randomBytes(12).toString('hex')}`;
    this.db.run(
      'INSERT INTO workspaces (id,name,track,theme,owner_id,created_at) VALUES (?,?,?,?,?,?)',
      wid, `${name} 的工作台`, 'AI自媒体', 'plum', userId, now,
    );
    this.db.run(
      'INSERT INTO members (id,workspace_id,user_id,role) VALUES (?,?,?,?)',
      `m_${randomBytes(10).toString('hex')}`, wid, userId, 'owner',
    );
    this.db.run('INSERT INTO profiles (workspace_id) VALUES (?)', wid);
    this.db.run('INSERT INTO editorial_profiles (workspace_id) VALUES (?)', wid);
    this.db.run(
      'INSERT INTO workspace_settings (workspace_id,template,updated_at) VALUES (?,?,?)',
      wid, 'ai_media', now,
    );
    this.db.run(
      'INSERT INTO balances (user_id,credits,member_sku,member_expires_at) VALUES (?,?,?,?)',
      userId, 100, null, null,
    );
  }

  private newSession(userId: string, res?: any) {
    const sid = randomBytes(16).toString('hex');
    this.saveSession(sid, userId);
    // 写 httpOnly cookie，前端 fetch credentials:'include' 自动带上
    res?.cookie?.('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_TTL_SEC });
    return sid;
  }

  /** 供全局 WorkspaceGuard 按 sid 解析真实用户，未登录回落演示账号 */
  userIdForSid(sid?: string): string {
    return this.sessionUser(sid);
  }

  private bindTokens = new Map<string, string>();

  /* ---------------- 会话读写：一律落库，进程重启不丢 ---------------- */

  private saveSession(sid: string, userId: string) {
    const now = new Date();
    const exp = new Date(now.getTime() + SESSION_TTL_SEC * 1000);
    this.db.run(
      'INSERT OR REPLACE INTO sessions (sid,user_id,created_at,expires_at) VALUES (?,?,?,?)',
      sid, userId, now.toISOString(), exp.toISOString(),
    );
  }

  /** 取会话：顺手把已过期的删掉，返回空串表示无效 */
  private lookupSession(sid: string): string {
    const row = this.db.get<{ user_id: string; expires_at: string }>(
      'SELECT user_id,expires_at FROM sessions WHERE sid = ?', sid,
    );
    if (!row) return '';
    if (row.expires_at <= new Date().toISOString()) {
      this.dropSession(sid);
      return '';
    }
    return row.user_id;
  }

  private dropSession(sid: string) {
    this.db.run('DELETE FROM sessions WHERE sid = ?', sid);
  }

  /**
   * 邮箱登录（老调用方入口）。
   *
   * 必须把 res 传进来写 Cookie：原来这里只 saveSession 并返回 sid，
   * 浏览器拿不到 sid 就不会发它，结果「登录成功」但下一次请求又是未登录。
   * 有了 res 就走和 emailLogin 完全相同的落地路径，两条入口的登录态行为一致。
   */
  login(email: string, password = '', res?: any) {
    const e = String(email ?? '').trim().toLowerCase();
    const user = this.db.get<{ id: string; password_hash?: string }>('SELECT id,password_hash FROM users WHERE email = ?', e);
    if (!user) throw new UnauthorizedException('账号不存在');
    // 老演示账号没有密码：按 emailLogin 的规则补设，不改变放行条件
    if (!user.password_hash && String(password ?? '').length >= 6) {
      this.db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(String(password)), user.id);
    }
    const sid = this.newSession(user.id, res);
    return { sid, user_id: user.id, user: { id: user.id } };
  }

  private sessionUser(sid?: string) {
    return (sid && this.lookupSession(sid)) || DEMO_USER_ID;
  }

  private csrfFor(userId: string) {
    return randomBytes(16).toString('hex');
  }
}
