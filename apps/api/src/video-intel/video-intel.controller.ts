import { Body, Controller, Delete, Get, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { VideoIntelService } from './video-intel.service';

@Controller('workspaces/:id/video-intel')
export class VideoIntelController {
  constructor(private readonly svc: VideoIntelService) {}

  @Get('feed')
  feed(@Param('id') id: string) { return this.svc.feed(id); }

  @Post('fetch/hot-board')
  fetchHotBoard(@Param('id') id: string, @Body() body: any) { return this.svc.fetchHotBoard(id, body); }

  @Post('fetch/keywords')
  fetchKeywords(@Param('id') id: string, @Body() body: any) { return this.svc.fetchKeywords(id, body); }

  @Post('fetch/accounts')
  fetchAccounts(@Param('id') id: string, @Body() body: any) { return this.svc.fetchAccounts(id, body); }

  @Post('fetch/url')
  fetchUrl(@Param('id') id: string, @Body() body: any) { return this.svc.fetchUrl(id, body); }

  @Get('fetch/status/:jid')
  jobStatus(@Param('id') id: string, @Param('jid') jid: string) { return this.svc.jobDetail(id, jid); }

  @Post('keywords')
  addKeyword(@Param('id') id: string, @Body() body: any) { return this.svc.addKeyword(id, body); }

  @Patch('keywords/:kid')
  updateKeyword(@Param('id') id: string, @Param('kid') kid: string, @Body() body: any) {
    return this.svc.updateKeyword(id, kid, body);
  }

  @Delete('keywords/:kid')
  deleteKeyword(@Param('id') id: string, @Param('kid') kid: string) { return this.svc.deleteKeyword(id, kid); }

  @Post('accounts')
  addAccount(@Param('id') id: string, @Body() body: any) { return this.svc.addAccount(id, body); }

  @Delete('accounts/:aid')
  deleteAccount(@Param('id') id: string, @Param('aid') aid: string) { return this.svc.deleteAccount(id, aid); }

  @Post('videos/:vid/summary')
  summary(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.summary(id, vid); }

  @Post('videos/:vid/breakdown')
  breakdown(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.breakdown(id, vid); }

  @Post('videos/:vid/to-inspiration')
  toInspiration(@Param('id') id: string, @Param('vid') vid: string) { return this.svc.toInspiration(id, vid); }

  @Get('videos/:vid/preview')
  preview(@Param('id') id: string, @Param('vid') vid: string) {
    return this.svc.preview(id, vid);
  }

  /** 选题雷达卡片用来源记录（封面/链接）反查同工作台的原视频情报 */
  @Post('videos/:vid/preview')
  previewFromSource(@Param('id') id: string, @Param('vid') vid: string, @Body() body: any) {
    return this.svc.preview(id, vid, body?.source);
  }

  @Get('cover/:vid')
  async cover(@Param('id') id: string, @Param('vid') vid: string, @Res() res: Response) {
    const url = await this.svc.coverRedirectUrl(id, vid);
    return res.redirect(302, url);
  }

  /**
   * 视频流代理（服务端透传，不用 302）：
   * 浏览器 → 本地 /stream/:vid → 服务端 fetch 上游/CDN → 流式回传。
   *
   * 为什么不用 302：抖音 CDN 校验 Referer，浏览器跟随后带 localhost Referer 会 403；
   * 服务端 fetch 不带该 Referer，能正常 206。同时服务端每次都走上游实时重签地址，
   * 解决 dy_q/x-expires 固化签名过期。Range 头双向透传，浏览器可拖动进度条。
   */
  @Get('stream/:vid')
  async stream(@Param('id') id: string, @Param('vid') vid: string, @Req() req: Request, @Res() res: Response) {
    const target = await this.svc.streamTargetUrl(id, vid);
    const range = req.headers.range;

    // 上游 stream 端点：首次遇到过期会回 502「后台刷新中」，等待后重试一次。
    for (let attempt = 0; attempt < 2; attempt++) {
      const headers: Record<string, string> = {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        // 关键：不带 localhost Referer，抖音 CDN 才放行（实测带 localhost → 403，无 Referer → 206）
      };
      if (range) headers.range = range;
      const upstream = await fetch(target, { headers, signal: AbortSignal.timeout(60_000) });
      if (upstream.status === 502 && attempt === 0) {
        await upstream.arrayBuffer().catch(() => {});
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      // 透传状态、Content-Type、Content-Range、Content-Length、Accept-Ranges
      res.status(upstream.status);
      for (const h of ['content-type', 'content-range', 'content-length', 'accept-ranges', 'etag', 'last-modified']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('cache-control', 'no-store');
      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = (upstream.body as any).getReader?.();
      if (reader) {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(value);
          }
        } catch {
          // 客户端断开（拖动/关闭）会中断读取，直接结束即可
        }
        res.end();
      } else {
        // Node 环境兜底：整体读为 buffer
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.end(buf);
      }
      return;
    }
  }
}
