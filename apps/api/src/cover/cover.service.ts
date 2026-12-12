import { Injectable } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { AiService } from '../common/ai.service';
import { BillingService } from '../billing/billing.service';
import { JobsService } from '../tasks/jobs.service';
import { quote } from '../common/pricing';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

@Injectable()
export class CoverService {
  constructor(
    private readonly db: StorageService,
    private readonly ai: AiService,
    private readonly billing: BillingService,
    private readonly jobs: JobsService,
  ) {}

  list(workspaceId: string) {
    const rows = this.db.all('SELECT * FROM cover_projects WHERE workspace_id=? ORDER BY created_at DESC LIMIT 30', workspaceId);
    const out: any[] = [];
    for (const r of rows) {
      const payload = JSON.parse(r.payload || '{}');
      const images = JSON.parse(r.images ?? '[]');
      for (const img of images) {
        out.push({
          id: `${r.id}-${img.index}`,
          project_id: r.id,
          title: img.title ?? payload.title ?? '封面标题',
          ratio: img.ratio ?? '3:4',
          caption: img.caption ?? '',
          focus: payload.focus ?? '',
          portrait: payload.portrait ?? '',
          created_at: r.created_at,
        });
      }
    }
    return out;
  }

  async titles(body: { text?: string }) {
    const titles = await this.ai.coverTitles(body.text ?? '');
    return { titles };
  }

  quoteFor() {
    return quote('video_cover', {});
  }

  start(workspaceId: string, body: any) {
    const q = this.quoteFor();
    this.billing.charge('video_cover', '视频封面生图', q.credits, '', workspaceId);
    const id = uid();
    const job = this.jobs.enqueue({
      workspaceId,
      type: 'cover',
      label: '视频封面',
      credits: q.credits,
      payload: { title: body.title },
      run: () => {
        const ratios: string[] = body.ratios?.length
          ? body.ratios
          : body.ratio
            ? [String(body.ratio)]
            : ['3:4'];
        const images = ratios.map((r, i) => ({
          index: i + 1,
          ratio: r,
          url: '',
          title: body.title ?? '封面标题',
          caption: ['深色背景 + 大字压边', '浅色纸张 + 手写标注'][i % 2],
          placeholder: true,
        }));
        this.db.run(
          'INSERT INTO cover_projects (id,workspace_id,payload,images,created_at) VALUES (?,?,?,?,?)',
          id,
          workspaceId,
          JSON.stringify(body),
          JSON.stringify(images),
          now(),
        );
        return { project_id: id, images };
      },
    });
    return { job_id: job.id, project_id: id, credits: q.credits, breakdown: q.breakdown };
  }

  portraits(workspaceId: string) {
    return [];
  }
}
