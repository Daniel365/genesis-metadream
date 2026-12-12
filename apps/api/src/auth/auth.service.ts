import { Injectable, UnauthorizedException } from '@nestjs/common';
import { StorageService, DEMO_USER_ID, DEMO_WORKSPACE_ID } from '../storage/storage.service';
import { randomBytes } from 'node:crypto';

@Injectable()
export class AuthService {
  constructor(private readonly db: StorageService) {}

  me(sid?: string) {
    const userId = sid ? this.sessionUser(sid) : DEMO_USER_ID;
    if (!userId) throw new UnauthorizedException('未登录');
    const user = this.db.get(
      'SELECT id,email,name FROM users WHERE id = ?',
      userId,
    );
    if (!user) throw new UnauthorizedException('用户不存在');
    const ws = this.db.get(
      'SELECT w.id,w.name,m.role FROM workspaces w JOIN members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at LIMIT 1',
      userId,
    );
    return {
      user,
      workspace: ws ?? { id: DEMO_WORKSPACE_ID, name: 'AI自媒体工作台', role: 'owner' },
      csrf_token: this.csrfFor(userId),
    };
  }

  status() {
    return {
      authenticated: true,
      providers: { wechat: true, email: true },
      demo: true,
    };
  }

  logout() {
    return { ok: true };
  }

  private sessions = new Map<string, string>();

  login(email: string) {
    const user = this.db.get('SELECT id FROM users WHERE email = ?', email);
    if (!user) throw new UnauthorizedException('账号不存在');
    const sid = randomBytes(16).toString('hex');
    this.sessions.set(sid, user.id);
    return { sid, user_id: user.id };
  }

  private sessionUser(sid: string) {
    return this.sessions.get(sid) ?? DEMO_USER_ID;
  }

  private csrfFor(userId: string) {
    return randomBytes(16).toString('hex');
  }
}
