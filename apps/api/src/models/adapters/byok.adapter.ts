import { Injectable, Logger } from '@nestjs/common';
import type { ChatRequest, ChatResult, ModelAdapter } from './adapter.interface';
import { openAiChat } from './adapter.interface';
import type { DiscoveredModel, LlmModelRow, ProbeResult } from '../models.entity';
import { SecretsService } from '../secrets.service';

/**
 * 自备 Key 通道：用户自己的厂商账户，**不扣积分**（用户已经自己付过钱）。
 *
 * 与 builtin 的关键差异：
 * - 端点与模型来自模型行本身，不看 env；
 * - 失败即失败，不回落 env 的云端凭据——否则等于拿平台的 key 偷偷替用户跑，是事故不是降级。
 */
@Injectable()
export class ByokAdapter implements ModelAdapter {
  readonly mode = 'byok' as const;
  private readonly logger = new Logger(ByokAdapter.name);

  constructor(private readonly secrets: SecretsService) {}

  providerInfo(m: LlmModelRow) {
    return { id: m.provider || 'byok', name: m.label };
  }

  private creds(m: LlmModelRow): { base: string; key: string; model: string } {
    return {
      base: m.endpoint || '',
      key: this.secrets.get(m.secret_ref),
      model: m.model_id || '',
    };
  }

  /**
   * 拉目录：多数 OpenAI-compatible 厂商支持 GET /v1/models。
   * 不支持时返回空数组，UI 提示用户手填模型 id——不假装能自动发现。
   */
  async listModels(m: LlmModelRow, signal?: AbortSignal): Promise<DiscoveredModel[]> {
    const { base, key } = this.creds(m);
    if (!base || !key) return [];
    try {
      const res = await fetch(`${base.replace(/\/$/, '')}/models`, {
        headers: { authorization: `Bearer ${key}` },
        signal: signal ?? AbortSignal.timeout(15_000),
      });
      if (!res.ok) return [];
      const json: any = await res.json();
      const list: any[] = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
      return list
        .map((it) => ({
          modelId: String(it?.id ?? it?.name ?? ''),
          label: String(it?.display_name ?? it?.id ?? it?.name ?? ''),
          contextWindow: it?.context_window ?? it?.contextWindow,
          maxTokens: it?.max_tokens ?? it?.maxTokens,
        }))
        .filter((it) => it.modelId);
    } catch (err) {
      this.logger.warn(`byok 拉目录失败：${(err as Error).message}`);
      return [];
    }
  }

  async chat(m: LlmModelRow, req: ChatRequest): Promise<ChatResult> {
    const { base, key, model } = this.creds(m);
    if (!base || !key || !model) {
      this.logger.warn(`byok 模型 ${m.key} 凭据不完整（base/key/model 有空项）`);
      return { text: '', modelId: model };
    }
    try {
      const text = await openAiChat({
        baseUrl: base,
        apiKey: key,
        model,
        system: req.system,
        prompt: req.prompt,
        temperature: req.temperature,
        timeoutMs: req.timeoutMs,
      });
      return { text, modelId: model };
    } catch (err) {
      this.logger.warn(`byok 调用失败（${m.key}）：${(err as Error).message}`);
      return { text: '', modelId: model };
    }
  }

  async probe(m: LlmModelRow): Promise<ProbeResult> {
    const started = Date.now();
    const { base, key, model } = this.creds(m);
    if (!base) return { ok: false, latencyMs: 0, detail: '未填写 endpoint（base_url）' };
    if (!key) return { ok: false, latencyMs: 0, detail: '密钥缺失或解密失败，请重新填写 API Key' };
    const models = await this.listModels(m);
    const latencyMs = Date.now() - started;
    if (!models.length) {
      return { ok: true, latencyMs, detail: `连通，但该端点未提供 /models 目录；当前模型 ${model || '未设置'}` };
    }
    const hit = model && models.some((x) => x.modelId === model);
    return {
      ok: true,
      latencyMs,
      detail: hit
        ? `连通，目录 ${models.length} 个模型，已含 ${model}`
        : `连通，目录 ${models.length} 个模型；${model || '未设置模型'} 不在其中，请核对 model_id`,
      models,
    };
  }
}
