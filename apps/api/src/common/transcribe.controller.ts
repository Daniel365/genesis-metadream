import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { TranscribeGuard } from '../auth/transcribe.guard';
import { TranscribeService } from './transcribe.service';
import { StreamTranscribeService } from './stream-transcribe.service';

interface TranscribeDto {
  audio?: string; // base64（不含 data: 前缀）
  mime?: string;
}

interface StreamDto {
  op?: 'start' | 'chunk' | 'end' | 'cancel';
  sessionId?: string;
  pcm?: string; // base64 int16le 16k mono
}

@Controller('ai')
export class TranscribeController {
  constructor(
    private readonly stt: TranscribeService,
    private readonly stream: StreamTranscribeService,
  ) {}

  /**
   * POST /api/ai/transcribe/stream — 边录边识别的增量字幕（Vosk，本地）。
   * 与 /ai/transcribe 的分工：本接口只负责「实时预览」，定稿仍走 faster-whisper。
   */
  @UseGuards(TranscribeGuard)
  @Post('transcribe/stream')
  async transcribeStream(@Body() body: StreamDto): Promise<{ ok: boolean; partial: string; text: string; error?: string }> {
    const op = body?.op;
    const sessionId = String(body?.sessionId ?? '').trim();
    if (!op || !sessionId) return { ok: false, partial: '', text: '', error: '缺少 op 或 sessionId' };
    let r;
    if (op === 'start') r = await this.stream.start(sessionId);
    else if (op === 'chunk') r = await this.stream.chunk(sessionId, String(body?.pcm ?? ''));
    else if (op === 'end') r = await this.stream.end(sessionId);
    else if (op === 'cancel') r = await this.stream.cancel(sessionId);
    else return { ok: false, partial: '', text: '', error: '未知 op' };
    return {
      ok: r.ok,
      partial: r.partial,
      text: r.text,
      ...(r.error ? { error: r.error } : {}),
    };
  }

  /** POST /api/ai/transcribe — 浏览器录音（base64）→ 中文文本，本地 faster-whisper */
  @UseGuards(TranscribeGuard) // 音频属用户数据：匿名 401，登录后才跑模型
  @Post('transcribe')
  async transcribe(@Body() body: TranscribeDto): Promise<{ text: string; ok: boolean; provider: string; error?: string }> {
    let audio = String(body?.audio ?? '').trim();
    // 兼容带 data:audio/webm;base64, 前缀的上传
    const comma = audio.indexOf(',');
    if (audio.startsWith('data:') && comma >= 0) audio = audio.slice(comma + 1);
    const result = await this.stt.transcribe(audio, String(body?.mime || 'audio/webm'));
    return {
      text: result.text,
      ok: result.ok,
      provider: result.provider,
      ...(result.error ? { error: result.error } : {}),
    };
  }
}
