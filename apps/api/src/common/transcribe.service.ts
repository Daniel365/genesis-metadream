import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';

export interface TranscribeResult {
  ok: boolean;
  text: string;
  error: string;
  provider: string;
}

/**
 * 浏览器录音 → 本地 faster-whisper 中文转写。
 * 走独立 Python 脚本：ffmpeg 统一转 16kHz/mono/WAV → faster-whisper small（本机已缓存，可离线）。
 * 不依赖外部 API Key、不上传音频，零成本、隐私好、中文准确。
 */
@Injectable()
export class TranscribeService {
  private readonly script = resolve(__dirname, '../../scripts/transcribe_upload.py');
  private readonly maxBytes = 12 * 1024 * 1024; // 原始音频上限 12MB（约 10 分钟 opus）

  async transcribe(audioBase64: string, mime = 'audio/webm'): Promise<TranscribeResult> {
    const raw = String(audioBase64 ?? '');
    if (!raw) return { ok: false, text: '', error: '音频为空', provider: 'faster-whisper' };
    const buf = Buffer.from(raw, 'base64');
    if (!buf.length) return { ok: false, text: '', error: '音频解码失败', provider: 'faster-whisper' };
    if (buf.length > this.maxBytes) {
      return { ok: false, text: '', error: '音频过长，请分次输入', provider: 'faster-whisper' };
    }

    const dir = await mkdtemp(join(tmpdir(), 'md-stt-req-'));
    const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'webm';
    const file = join(dir, `audio.${ext}`);
    try {
      await writeFile(file, buf);
      const out = await new Promise<string>((resolvePromise) => {
        const child = spawn(process.env.TRANSCRIBE_PYTHON || 'python3', [this.script, '--file', file], {
          cwd: resolve(__dirname, '../..'),
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env },
        });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => child.kill('SIGTERM'), Number(process.env.TRANSCRIBE_TIMEOUT || 60000));
        child.stdout.on('data', (d) => { stdout += d.toString(); });
        child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.on('error', () => { clearTimeout(timer); resolvePromise(''); });
        child.on('close', () => { clearTimeout(timer); resolvePromise(stdout.trim() || ''); });
      });
      if (!out) return { ok: false, text: '', error: '转写进程无输出', provider: 'faster-whisper' };
      const json = JSON.parse(out) as TranscribeResult;
      return {
        ok: Boolean(json?.ok),
        text: String(json?.text ?? '').trim(),
        error: String(json?.error ?? ''),
        provider: 'faster-whisper',
      };
    } catch (e) {
      return { ok: false, text: '', error: `转写失败：${String(e)}`, provider: 'faster-whisper' };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
