import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { TranscribeGuard } from '../auth/transcribe.guard';
import { TranscribeService } from './transcribe.service';

interface TranscribeDto {
  audio?: string; // base64（不含 data: 前缀）
  mime?: string;
}

@Controller('ai')
export class TranscribeController {
  constructor(private readonly stt: TranscribeService) {}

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
