import { Injectable, NotFoundException } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { AiService } from '../common/ai.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { quote, isMember } from '../common/pricing';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

const THEMES = ['classic_blue', 'book_purple', 'fresh_green', 'warm_magazine', 'minimal_black_gold'];

@Injectable()
export class RepurposeService {
  constructor(
    private readonly db: StorageService,
    private readonly ai: AiService,
    private readonly billing: BillingService,
    private readonly jobs: JobsService,
  ) {}

  private member() {
    const bal = this.billing.balance();
    return isMember({ sku: bal.member_sku, expires_at: bal.member_expires_at });
  }

  list(workspaceId: string, format?: string) {
    const rows = format
      ? this.db.all('SELECT * FROM repurpose_outputs WHERE workspace_id=? AND format=? ORDER BY created_at DESC LIMIT 50', workspaceId, format)
      : this.db.all('SELECT * FROM repurpose_outputs WHERE workspace_id=? ORDER BY created_at DESC LIMIT 50', workspaceId);
    return rows.map((r) => ({
      id: r.id,
      content_id: r.content_id,
      revision_id: r.revision_id,
      format: r.format,
      title: r.title,
      article_type: r.article_type,
      theme: r.theme,
      images: JSON.parse(r.images ?? '[]'),
      created_at: r.created_at,
      excerpt: (r.body ?? '').slice(0, 80),
    }));
  }

  detail(id: string, workspaceId?: string) {
    const r = workspaceId
      ? this.db.get('SELECT * FROM repurpose_outputs WHERE id = ? AND workspace_id = ?', id, workspaceId)
      : this.db.get('SELECT * FROM repurpose_outputs WHERE id = ?', id);
    if (!r) throw new NotFoundException('产物不存在');
    return {
      id: r.id,
      content_id: r.content_id,
      revision_id: r.revision_id,
      format: r.format,
      title: r.title,
      body: r.body,
      images: JSON.parse(r.images ?? '[]'),
      theme: r.theme,
      article_type: r.article_type,
      created_at: r.created_at,
    };
  }

  quoteFor(body: { format: string; images?: number; cards?: number }) {
    if (body.format === 'xhs') {
      const cards = Math.max(1, Math.min(12, body.cards ?? 6));
      return quote('deep_article', { images: 0 }, this.member());
    }
    return quote('deep_article', { images: body.images ?? 3 }, this.member());
  }

  async start(workspaceId: string, body: any) {
    const content = this.db.get('SELECT * FROM contents WHERE id = ? AND workspace_id = ?', body.content_id, workspaceId);
    if (!content) throw new NotFoundException('母稿不存在');
    const q = this.quoteFor(body);
    this.billing.charge(
      'deep_article',
      body.format === 'xhs' ? '小红书图文' : '公众号长文',
      q.credits,
      body.content_id,
      workspaceId,
    );
    const outId = uid();
    const job = this.jobs.enqueue({
      workspaceId,
      type: body.format === 'xhs' ? 'xhs' : 'deep_article',
      label: body.format === 'xhs' ? '小红书图文' : '公众号长文',
      credits: q.credits,
      payload: body,
      run: async () => {
        if (body.format === 'xhs') {
          const cards = await this.ai.xhsCards(content.title, content.body, body.cards ?? 6);
          this.db.run(
            'INSERT INTO repurpose_outputs (id,workspace_id,content_id,revision_id,format,title,body,images,theme,article_type,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            outId,
            workspaceId,
            body.content_id,
            body.revision_id ?? content.revision ?? '1',
            'xhs',
            content.title,
            cards.map((c) => `${c.heading}\n${c.text}`).join('\n\n'),
            JSON.stringify(cards),
            body.theme ?? THEMES[1],
            'cards',
            now(),
          );
        } else {
          const md = await this.ai.longArticle(content.title, content.body, body.article_type ?? 'auto', body.requirements ?? '');
          const images = Array.from({ length: Math.max(0, Math.min(6, body.images ?? 3)) }, (_, i) => ({
            index: i + 1,
            caption: ['开篇示意图', '流程三步图', '对比表', '案例截图', '清单卡', '结尾金句'][i] ?? `配图 ${i + 1}`,
            local: i === 0,
          }));
          this.db.run(
            'INSERT INTO repurpose_outputs (id,workspace_id,content_id,revision_id,format,title,body,images,theme,article_type,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            outId,
            workspaceId,
            body.content_id,
            body.revision_id ?? content.revision ?? '1',
            'wechat',
            content.title,
            md,
            JSON.stringify(images),
            body.theme ?? 'classic_blue',
            body.article_type ?? 'auto',
            now(),
          );
        }
        return { output_id: outId };
      },
    });
    return { job_id: job.id, output_id: outId, credits: q.credits, breakdown: q.breakdown };
  }

  saveTheme(id: string, theme: string, workspaceId?: string) {
    this.detail(id, workspaceId);
    this.db.run('UPDATE repurpose_outputs SET theme=? WHERE id=? AND workspace_id=?', theme, id, workspaceId);
    return this.detail(id, workspaceId);
  }

  /** 排版 HTML：5 套主题 */
  renderHtml(id: string, theme?: string, workspaceId?: string) {
    const out = this.detail(id, workspaceId);
    const t = theme ?? out.theme ?? 'classic_blue';
    const palettes: Record<string, { accent: string; bg: string; font: string }> = {
      classic_blue: { accent: '#1f5f9e', bg: '#f7fafd', font: '"Noto Serif SC",serif' },
      book_purple: { accent: '#843d60', bg: '#fbf7f9', font: '"Noto Serif SC",serif' },
      fresh_green: { accent: '#287457', bg: '#f6fbf8', font: '"Noto Sans SC",sans-serif' },
      warm_magazine: { accent: '#b3653a', bg: '#fdf8f2', font: '"Noto Serif SC",serif' },
      minimal_black_gold: { accent: '#1b1824', bg: '#faf9f7', font: '"Noto Sans SC",sans-serif' },
    };
    const p = palettes[t] ?? palettes.classic_blue;
    const body = (out.body ?? '')
      .split(/\n{2,}/)
      .map((block) => {
        const line = block.trim();
        if (!line) return '';
        if (line.startsWith('# ')) return `<h1>${line.slice(2)}</h1>`;
        if (line.startsWith('## ')) return `<h2>${line.slice(3)}</h2>`;
        if (line.startsWith('> ')) return `<blockquote>${line.slice(2)}</blockquote>`;
        if (/^\d+\.\s/.test(line)) return `<p class="li">${line}</p>`;
        return `<p>${line}</p>`;
      })
      .join('\n');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${out.title}</title>
<style>
body{margin:0;background:${p.bg};font-family:${p.font};color:#2b2b2b;line-height:1.9;font-size:16px}
article{max-width:720px;margin:0 auto;padding:32px 20px 64px;background:#fff}
h1{font-size:26px;line-height:1.4;margin:0 0 12px;color:${p.accent}}
h2{font-size:19px;margin:32px 0 10px;padding-left:10px;border-left:4px solid ${p.accent};color:${p.accent}}
p{margin:0 0 16px}
blockquote{margin:20px 0;padding:12px 16px;background:${p.bg};border-left:3px solid ${p.accent};color:#555}
.li{margin:0 0 8px;padding-left:4px}
figure{margin:20px 0;text-align:center}
figcaption{font-size:12px;color:#888}
</style></head><body><article>${body}</article></body></html>`;
  }
}
