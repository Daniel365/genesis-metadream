import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { StorageService, DEMO_USER_ID } from '../storage/storage.service';
import { AiService } from '../common/ai.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { quote, isMember } from '../common/pricing';
import { randomUUID } from 'node:crypto';
import { HabitResolver, type HabitProfile } from './habit.resolver';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

export interface WritingDto {
  mode: 'rewrite' | 'original' | 'continuation';
  source_id?: string;
  text?: string;
  topic?: string;
  goals?: string[];
  length?: 'keep' | 'shorter' | 'longer';
  requirements?: string;
  avoid?: string[];
  skills?: string[];
  use_ip?: boolean;
  variants?: boolean;
  /** 兼容前端历史参数：P0 不建独立 StyleProfile 表，习惯从 workspace_settings/ip_materials 解析。 */
  styleProfileId?: string;
}

@Injectable()
export class WritingService {
  constructor(
    private readonly db: StorageService,
    private readonly ai: AiService,
    private readonly billing: BillingService,
    private readonly jobs: JobsService,
    private readonly habits: HabitResolver,
  ) {}

  /** 把习惯摘要并入调用方显式 goals/requirements/avoid，显式参数优先排在前面。 */
  private withHabit(workspaceId: string, dto: WritingDto): {
    goals?: string[];
    requirements?: string;
    avoid?: string[];
    habit: HabitProfile;
  } {
    const habit = this.habits.resolve(workspaceId);
    if (!habit.configured) {
      return {
        goals: dto.goals,
        requirements: dto.requirements,
        avoid: dto.avoid,
        habit,
      };
    }
    return {
      goals: [...(dto.goals ?? []), ...habit.goals.filter((g) => !(dto.goals ?? []).includes(g))],
      requirements: [
        dto.requirements ?? '',
        '按我的写作习惯：',
        ...habit.requirements.map((r) => `- ${r}`),
      ].filter(Boolean).join('\n'),
      avoid: [...(dto.avoid ?? []), ...habit.avoid.filter((a) => !(dto.avoid ?? []).includes(a))],
      habit,
    };
  }

  private member() {
    const bal = this.billing.balance();
    return isMember({ sku: bal.member_sku, expires_at: bal.member_expires_at });
  }

  quoteFor(dto: WritingDto) {
    const kind = dto.variants ? 'rewrite_variants' : 'writing';
    return quote(kind, {}, this.member());
  }

  list(workspaceId: string) {
    return this.db
      .all('SELECT * FROM contents WHERE workspace_id=? ORDER BY updated_at DESC LIMIT 100', workspaceId)
      .map((c) => ({
        id: c.id,
        title: c.title,
        mode: c.mode,
        status: c.status,
        revision: c.revision,
        created_at: c.created_at,
        updated_at: c.updated_at,
        excerpt: (c.body ?? '').slice(0, 60),
      }));
  }

  detail(id: string, workspaceId?: string) {
    const c = workspaceId
      ? this.db.get('SELECT * FROM contents WHERE id = ? AND workspace_id = ?', id, workspaceId)
      : this.db.get('SELECT * FROM contents WHERE id = ?', id);
    if (!c) throw new NotFoundException('稿件不存在');
    return {
      id: c.id,
      title: c.title,
      body: c.body,
      mode: c.mode,
      status: c.status,
      revision: c.revision,
      source_id: c.source_id,
      created_at: c.created_at,
      updated_at: c.updated_at,
    };
  }

  saveRevision(id: string, body: { title?: string; body?: string; status?: string }, workspaceId?: string) {
    const c = workspaceId
      ? this.db.get('SELECT * FROM contents WHERE id = ? AND workspace_id = ?', id, workspaceId)
      : this.db.get('SELECT * FROM contents WHERE id = ?', id);
    if (!c) throw new NotFoundException('稿件不存在');
    this.db.run(
      'UPDATE contents SET title=?, body=?, status=?, revision=?, updated_at=? WHERE id=?',
      body.title ?? c.title,
      body.body ?? c.body,
      body.status ?? 'final',
      String(Date.now()),
      now(),
      id,
    );
    return this.detail(id, workspaceId);
  }

  async start(workspaceId: string, dto: WritingDto) {
    if (dto.mode === 'rewrite' && !dto.source_id && !dto.text) {
      throw new BadRequestException('请选择已有原稿或输入文案');
    }
    if (dto.mode === 'original' && !dto.topic) {
      throw new BadRequestException('请填写主题');
    }
    let sourceText = dto.text ?? '';
    let sourceTitle = '';
    if (dto.source_id) {
      const c = this.db.get('SELECT * FROM contents WHERE id = ? AND workspace_id = ?', dto.source_id, workspaceId);
      if (!c) throw new NotFoundException('原稿不存在');
      sourceText = sourceText || c.body;
      sourceTitle = c.title;
    }
    const q = this.quoteFor(dto);
    this.billing.charge(
      dto.variants ? 'writing_variants' : 'writing',
      this.member() ? '会员写稿' : '单篇改写',
      q.credits,
      '',
      workspaceId,
    );

    const label = dto.variants ? '三版口播' : dto.mode === 'original' ? '按主题原创' : dto.mode === 'continuation' ? '按原稿续写' : '单篇改写';
    const habitInput = this.withHabit(workspaceId, dto);
    const contentId = uid();
    const job = this.jobs.enqueue({
      workspaceId,
      type: dto.variants ? 'writing_variants' : 'writing',
      label,
      credits: q.credits,
      payload: { mode: dto.mode, title: sourceTitle },
      run: async () => {
        if (dto.variants) {
          const out = await this.ai.variants({
            mode: dto.mode,
            text: sourceText,
            topic: dto.topic,
            goals: habitInput.goals,
            length: dto.length,
            requirements: habitInput.requirements,
            avoid: habitInput.avoid,
          });
          return { variants: out };
        }
        const out = await this.ai.write({
          mode: dto.mode,
          text: sourceText,
          topic: dto.topic,
          goals: habitInput.goals,
          length: dto.length,
          requirements: habitInput.requirements,
          avoid: habitInput.avoid,
          skills: dto.skills,
        });
        this.db.run(
          'INSERT INTO contents (id,workspace_id,title,body,mode,status,revision,source_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
          contentId,
          workspaceId,
          out.title,
          out.body,
          dto.mode,
          'draft',
          '1',
          dto.source_id ?? null,
          now(),
          now(),
        );
        return { content_id: contentId, title: out.title, body: out.body, changelog: out.changelog, source_text: sourceText };
      },
    });
    return { job_id: job.id, credits: q.credits, breakdown: q.breakdown, content_id: contentId };
  }
}
