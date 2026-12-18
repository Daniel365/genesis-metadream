import { Body, Controller, Delete, Get, Param, Patch, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { pipeMedia } from '../common/media-stream';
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
    // gateway 的 /v1/media/cover 要 X-API-KEY：浏览器跟 302 带不了 header，会 401。
    // 这类地址由服务端代取图片后回给浏览器；普通 CDN 直链照旧 302。
    const headers = this.svc.mediaFetchHeaders(url);
    if (Object.keys(headers).length) {
      const upstream = await fetch(url, {
        headers: { ...headers, accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (!upstream || !upstream.ok) {
        res.status(404).end();
        return;
      }
      res.setHeader('content-type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('cache-control', 'public, max-age=86400');
      res.end(Buffer.from(await upstream.arrayBuffer()));
      return;
    }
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
    // target 可能是 gateway /v1/media/stream（要 X-API-KEY）：由服务端补 header
    await pipeMedia(target, req, res, this.svc.mediaFetchHeaders(target));
  }
}
