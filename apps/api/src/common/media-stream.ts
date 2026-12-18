import type { Request, Response } from 'express';

/**
 * 媒体流透传（视频/音频）。
 *
 * 为什么要自己管 Range：浏览器起播时发的是开放式 `Range: bytes=0-`，
 * 原样转给上游会拿到整段 71MB，实测首字节要 7s、`bytes=0-` 20s 不回头，
 * 用户看到的就是「视频暂时无法播放」。把开放式区间收敛成定长分片后，
 * 首帧 1s 内到位，后续分片由浏览器自己并发补齐。
 *
 * 不带 localhost Referer 是硬要求：抖音 CDN 校验 Referer，带了直接 403。
 */
const CHUNK = 512 * 1024;

/** 把 `bytes=0-` / `bytes=1024-` 收敛成 `bytes=start-(start+CHUNK-1)`；其它形态原样返回 */
export function normalizeRange(range?: string): string | undefined {
  if (!range) return undefined;
  const m = /^bytes=(\d+)-(\d*)$/.exec(range.trim());
  if (!m) return range;
  const start = Number(m[1]);
  if (m[2] !== '') return `bytes=${start}-${m[2]}`;
  return `bytes=${start}-${start + CHUNK - 1}`;
}

const FORWARD_HEADERS = [
  'content-type',
  'content-range',
  'content-length',
  'accept-ranges',
  'etag',
  'last-modified',
];

/**
 * 拉取上游并按流回传。上游 502 是它自己的「后台刷新中」，重试三次。
 * 返回 true 表示已接管响应。
 */
export async function pipeMedia(
  target: string,
  req: Request,
  res: Response,
  /** 额外请求头（如 gateway media 端点的 X-API-KEY）。浏览器带不了 key，由服务端补 */
  extraHeaders: Record<string, string> = {},
): Promise<boolean> {
  const range = normalizeRange(req.headers.range);

  for (let attempt = 0; attempt < 3; attempt++) {
    const headers: Record<string, string> = {
      'user-agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ...extraHeaders,
    };
    if (range) headers.range = range;

    const upstream = await fetch(target, { headers, signal: AbortSignal.timeout(60_000) });
    if (upstream.status === 502 && attempt < 2) {
      await upstream.arrayBuffer().catch(() => {});
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }

    // 上游报错（403 签名过期 / 502 刷新中 / 404 下架）不能原样透传：
    // 把 HTML 错误页当 video/mp4 回给 <video>，浏览器只会静默失败，
    // 前端拿不到任何可判断的状态。这里统一收敛成 JSON 错误。
    if (upstream.status >= 400) {
      await upstream.arrayBuffer().catch(() => {});
      res.status(502).setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({
        statusCode: 502,
        message: upstream.status === 403
          ? '视频直链已过期，需要重新采集该作品'
          : upstream.status === 404
            ? '视频已下架或不可访问'
            : '视频源暂时不可用，请稍后重试',
        upstream_status: upstream.status,
      }));
      return true;
    }

    res.status(upstream.status);
    for (const h of FORWARD_HEADERS) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    // 分片响应的长度必须跟着实际回传走，否则浏览器按整段长度等待会卡住
    res.setHeader('cache-control', 'no-store');
    if (!upstream.body) {
      res.end();
      return true;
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
        // 客户端拖动/关闭会中断读取，直接结束
      }
      res.end();
    } else {
      res.end(Buffer.from(await upstream.arrayBuffer()));
    }
    return true;
  }
  return false;
}
