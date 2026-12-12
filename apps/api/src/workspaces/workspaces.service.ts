import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { StorageService, DEMO_USER_ID } from '../storage/storage.service';

@Injectable()
export class WorkspacesService {
  constructor(private readonly db: StorageService) {}

  list() {
    return this.db
      .all(
        'SELECT w.id, w.name, m.role FROM workspaces w JOIN members m ON m.workspace_id = w.id WHERE m.user_id = ? ORDER BY w.created_at',
        DEMO_USER_ID,
      )
      .map((w) => ({ id: w.id, name: w.name, role: w.role }));
  }

  create(name: string) {
    const id = Math.random().toString(16).slice(2) + Date.now().toString(16);
    const now = new Date().toISOString();
    this.db.tx(() => {
      this.db.run(
        'INSERT INTO workspaces (id,name,track,theme,owner_id,created_at) VALUES (?,?,?,?,?,?)',
        id,
        name,
        name,
        'plum',
        DEMO_USER_ID,
        now,
      );
      this.db.run(
        'INSERT INTO members (id,workspace_id,user_id,role) VALUES (?,?,?,?)',
        Math.random().toString(16).slice(2),
        id,
        DEMO_USER_ID,
        'owner',
      );
      this.db.run('INSERT INTO profiles (workspace_id, track) VALUES (?,?)', id, name);
      this.db.run('INSERT INTO editorial_profiles (workspace_id) VALUES (?)', id);
    });
    return { id, name, role: 'owner' };
  }

  private assert(id: string) {
    const ws = this.db.get('SELECT * FROM workspaces WHERE id = ?', id);
    if (!ws) throw new NotFoundException('工作台不存在');
    return ws;
  }

  profile(id: string) {
    this.assert(id);
    const p = this.db.get('SELECT * FROM profiles WHERE workspace_id = ?', id);
    return {
      configured: !!p?.configured,
      days: p?.days ?? 7,
      exclude: JSON.parse(p?.exclude ?? '[]'),
      keywords: JSON.parse(p?.keywords ?? '[]'),
      minimum: p?.minimum ?? 1000,
      requirements: p?.requirements ?? '',
      theme: p?.theme ?? 'plum',
      track: p?.track ?? 'AI自媒体',
      x_accounts: JSON.parse(p?.x_accounts ?? '[]'),
    };
  }

  saveProfile(id: string, body: any) {
    this.assert(id);
    this.db.run(
      `UPDATE profiles SET configured=?, days=?, exclude=?, keywords=?, minimum=?, requirements=?, theme=?, track=?, x_accounts=? WHERE workspace_id=?`,
      body.configured === undefined ? 0 : body.configured ? 1 : 0,
      body.days ?? 7,
      JSON.stringify(body.exclude ?? []),
      JSON.stringify(body.keywords ?? []),
      body.minimum ?? 1000,
      body.requirements ?? '',
      body.theme ?? 'plum',
      body.track ?? 'AI自媒体',
      JSON.stringify(body.x_accounts ?? []),
      id,
    );
    if (body.name || body.track || body.theme) {
      const ws = this.assert(id);
      this.db.run(
        'UPDATE workspaces SET name=?, track=?, theme=? WHERE id=?',
        body.name ?? ws.name,
        body.track ?? ws.track,
        body.theme ?? ws.theme,
        id,
      );
    }
    return this.profile(id);
  }

  editorial(id: string) {
    this.assert(id);
    const p = this.db.get('SELECT * FROM editorial_profiles WHERE workspace_id = ?', id);
    return {
      account_id: p?.account_id ?? '',
      revision: p?.revision ?? '',
      fields: {
        positioning: p?.positioning ?? '',
        conversion: p?.conversion ?? '',
        audience: p?.audience ?? '',
        goals: p?.goals ?? '',
        voice: p?.voice ?? '',
        cta: p?.cta ?? '',
        limits: p?.limits ?? '',
      },
    };
  }

  saveEditorial(id: string, body: any) {
    this.assert(id);
    const f = body.fields ?? {};
    this.db.run(
      `INSERT INTO editorial_profiles (workspace_id, account_id, revision, positioning, conversion, audience, goals, voice, cta, limits)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(workspace_id) DO UPDATE SET account_id=excluded.account_id, revision=excluded.revision,
         positioning=excluded.positioning, conversion=excluded.conversion, audience=excluded.audience,
         goals=excluded.goals, voice=excluded.voice, cta=excluded.cta, limits=excluded.limits`,
      id,
      body.account_id ?? '',
      String(Date.now()),
      f.positioning ?? '',
      f.conversion ?? '',
      f.audience ?? '',
      f.goals ?? '',
      f.voice ?? '',
      f.cta ?? '',
      f.limits ?? '',
    );
    return this.editorial(id);
  }

  members(id: string) {
    this.assert(id);
    return this.db.all(
      `SELECT m.id, u.email, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ?`,
      id,
    );
  }

  upsertMember(id: string, body: { email: string; role?: string }) {
    this.assert(id);
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!email) throw new BadRequestException('请填写成员邮箱');
    let user: any = this.db.get('SELECT * FROM users WHERE lower(email) = ?', email);
    if (!user) {
      const userId = Math.random().toString(16).slice(2) + Date.now().toString(16);
      this.db.run('INSERT INTO users (id,email,name,created_at) VALUES (?,?,?,?)', userId, email, email.split('@')[0], new Date().toISOString());
      user = this.db.get('SELECT * FROM users WHERE id = ?', userId);
    }
    const existing = this.db.get('SELECT * FROM members WHERE workspace_id = ? AND user_id = ?', id, user.id);
    if (existing) {
      this.db.run('UPDATE members SET role = ? WHERE id = ?', body.role ?? 'editor', existing.id);
    } else {
      this.db.run(
        'INSERT INTO members (id,workspace_id,user_id,role) VALUES (?,?,?,?)',
        Math.random().toString(16).slice(2) + Date.now().toString(16),
        id,
        user.id,
        body.role ?? 'editor',
      );
    }
    return this.members(id);
  }

  removeMember(id: string, mid: string) {
    this.assert(id);
    const row: any = this.db.get('SELECT * FROM members WHERE id = ? AND workspace_id = ?', mid, id);
    if (row?.role === 'owner') throw new BadRequestException('空间拥有者不可移除');
    this.db.run('DELETE FROM members WHERE id = ?', mid);
    return this.members(id);
  }

  model(id: string) {
    this.assert(id);
    return { configured: true, managed: true, base_url: '', model: 'doubao-seed-2-1-pro-260915' };
  }

  saveModel(id: string, body: any) {
    this.assert(id);
    return { configured: !!body.base_url, managed: !body.base_url, base_url: body.base_url ?? '', model: body.model ?? 'doubao-seed-2-1-pro-260915' };
  }

  receipts(id: string) {
    this.assert(id);
    return this.db.all(
      'SELECT id, type, status, credits, created_at FROM jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50',
      id,
    );
  }

}
