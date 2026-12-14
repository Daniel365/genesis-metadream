import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AiService } from '../common/ai.service';
import { AgentActionType, AgentPlan, ClarifyOption, IntentLabel, ModelToolCall, PlanSourceLabel } from './schema';
import { openAITools, parseToolArguments, ToolValidationError, TOOL_NAMES } from './tools.registry';
import { SagaCoordinator, StepResult } from './saga.coordinator';
import { HarnessClient } from './harness.client';

export interface AgentRunInput {
  message?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  route?: string;
  title?: string;
  userId?: string;
  workspaceId?: string;
  planId?: string;
  /** W3C traceparent（由 controller 从入站请求头注入，用于出站链路透传） */
  traceparent?: string;
}

export interface AgentRunOutput {
  planId: string;
  plan: AgentPlan;
  tool_calls: ModelToolCall[];
  assistantText?: string;
  answer?: string;
  source: 'model' | 'fallback';
  /** 规划来源与意图标签：rule-composite=规则兜底复合意图，前端据此提示用户。 */
  planSource?: PlanSourceLabel;
  intent?: IntentLabel;
  steps: AgentPlan['history'];
  interaction?: { type: 'clarify' | 'confirm'; actionId: string; params: Record<string, unknown> };
  error?: string;
}

export interface AgentResultInput {
  planId: string;
  results?: Array<{
    tool_call_id: string;
    content?: string | Record<string, unknown>;
    ok?: boolean;
    data?: unknown;
    error?: string;
    stepStatus?: 'succeeded' | 'failed' | 'skipped';
    choice?: string;
    confirmed?: boolean;
  }>;
  clarify?: { tool_call_id?: string; choice: string };
  confirm?: { tool_call_id?: string; approved: boolean };
  message?: string;
}

const SYSTEM_PROTOCOL = `你是「元造梦媒」的全局 Agentic Copilot。你只能通过调用工具来操控应用；不要在自然语言里写「建议操作/建议导航」。

【输出协议 · 最高优先级】
1. 只输出一个严格 JSON 对象，不要 Markdown 代码块、不要解释、不要额外文字。
2. 若要执行动作：输出 {"tool_calls":[{"id":"call_<唯一id>","type":"function","function":{"name":"<tool name>","arguments":"<JSON 字符串>"}}, ...]}。
3. 若不需要动作：输出 {"answer":"<中文结论>"}。
4. 每个 tool_call.id 必须唯一；arguments 必须是合法的 JSON 字符串（不是对象）。
5. name 只能是白名单工具：${TOOL_NAMES.join(', ')}。

【中文别名与归一化规则】
- 平台：抖音→douyin、小红书→xiaohongshu、微信→wechat、推特/X→x、YouTube→youtube；参数 platforms 为 key 数组。
- 时间：「最近/近期」→days='近 7 天'；「今天」→days='近 24 小时'；只输出枚举值。
- 角度：「低粉爆款/上升热点/今日热搜」直接作为 angle 值。
- 用户说「帮我找 + 平台 + 关键词 + 最近 + 角度」时，输出 navigate(/sources) + setFilter。
- 用户说「找话题→选一个→成稿」时，依次输出 searchTopics → selectTopic → generateDraft；不知道写作习惯时先输出 clarify 选项卡片（2~4 项），不要猜。
- generateDraft / collect 需要二次确认；先规划 tool_call，前端弹确认，用户确认后再执行。`;

interface ParsedModelOutput {
  calls: ModelToolCall[];
  answer: string;
  validationErrors: string[];
  source: 'model' | 'fallback';
  planSource?: PlanSourceLabel;
  intent?: IntentLabel;
}

/**
 * P0/P1 服务端：基于现有 AiService.chat 的 JSON-only tool_calls 通道。
 * 服务端只做规划 + 校验 + plan 状态，不直接操作前端状态；前端 Action Registry 执行并通过 /result 回填。
 */
@Injectable()
export class AgenticService {
  constructor(
    private readonly ai: AiService,
    private readonly saga: SagaCoordinator,
    private readonly harness: HarnessClient,
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunOutput> {
    const message = String(input?.message ?? '').trim();
    const route = String(input?.route ?? '').trim();
    const title = String(input?.title ?? '').trim();
    const history = Array.isArray(input?.history) ? input.history.slice(-12) : [];
    const userId = String(input?.userId ?? 'demo');
    const reuseId = String(input?.planId ?? '').trim();

    const plan = (reuseId && this.saga.exists(reuseId))
      ? this.saga.get(reuseId)
      : this.saga.create(reuseId || this.newPlanId(), userId);
    const planId = plan.planId;

    this.saga.appendUserMessage(planId, this.buildPrompt(message, route, title, history));

    // P1：优先委托 Python AI Agent 做无状态决策（tool calling + SAG2 检索）；
    // 未启用或失败时优雅降级到本地 AiService 规划（P0 规则兜底仍在）。
    const harness = await this.harness.decide({
      planId,
      userId,
      view: { route, title, workspaceId: String(input.workspaceId ?? '') },
      goal: message,
      history,
      traceparent: input.traceparent,
    });
    if (harness) {
      const calls: ModelToolCall[] = (harness.toolCalls ?? []).map((step) => ({
        id: step.tool_call_id || `call_${randomUUID()}`,
        type: 'function' as const,
        function: {
          name: (step.name as AgentActionType) || 'notify',
          arguments: JSON.stringify(step.arguments ?? {}),
        },
      }));
      const dispatched = this.saga.dispatch(planId, calls);
      const interaction = this.saga.pendingInteraction(planId);
      const pendingNote = harness.pendingApprovalId
        ? `（待用户确认 approvalId=${harness.pendingApprovalId}）`
        : '';
      return {
        planId,
        plan: dispatched.plan,
        tool_calls: dispatched.tool_calls,
        assistantText: harness.answer || '',
        answer: calls.length ? undefined : (harness.answer || '计划执行完成'),
        source: 'model',
        planSource: 'model',
        intent: dispatched.plan.intent ?? 'general',
        steps: dispatched.plan.history,
        interaction: this.interactionPayload(interaction),
        error: harness.stopReason === 'llm_error' ? 'harness_llm_error' : (harness.stopReason === 'pending' ? pendingNote : undefined),
      };
    }

    let parsed = await this.askModel(planId, undefined, { ruleFallback: true });
    const source = parsed.source;
    const planSource: PlanSourceLabel = parsed.planSource ?? (source === 'model' ? 'model' : 'fallback-answer');
    const intent: IntentLabel = parsed.intent ?? 'general';
    this.saga.setPlanLabels(planId, { sourceLabel: planSource, intent });

    // 参数校验失败重试 1 次（把错误回灌给模型，要求重新输出严格 JSON）
    if (parsed.calls.length && parsed.validationErrors.length) {
      const retry = await this.askModel(planId, parsed.validationErrors);
      if (retry.calls.length && !retry.validationErrors.length) parsed = retry;
      else parsed = { calls: [], answer: `工具参数校验失败：${parsed.validationErrors.join('；')}。请检查后重试。`, validationErrors: [], source };
    }

    const dispatched = this.saga.dispatch(planId, parsed.calls);
    const interaction = this.saga.pendingInteraction(planId);

    return {
      planId,
      plan: dispatched.plan,
      tool_calls: dispatched.tool_calls,
      assistantText: parsed.answer,
      answer: dispatched.tool_calls.length ? undefined : (parsed.answer || dispatched.answer || '计划执行完成'),
      source,
      planSource: dispatched.plan.sourceLabel ?? planSource,
      intent: dispatched.plan.intent ?? intent,
      steps: dispatched.plan.history,
      interaction: this.interactionPayload(interaction),
    };
  }

  async result(input: AgentResultInput): Promise<AgentRunOutput> {
    const planId = String(input?.planId ?? '').trim();
    if (!planId || !this.saga.exists(planId)) {
      return {
        planId,
        plan: { planId, userId: 'demo', steps: [], cursor: 0, status: 'failed', history: [] },
        tool_calls: [],
        answer: 'planId 不存在或已过期',
        source: 'fallback',
        planSource: 'fallback-answer',
        intent: 'general',
        steps: [],
        error: 'unknown_plan_id',
      };
    }

    const results = this.normalizeResults(input);
    let outcome = this.saga.applyResults(planId, results);

    // 复合意图：searchTopics 回填后，把「选一个」clarify 的哨兵选项换成真实候选；
    // 无真实候选时保留两个哨兵，selectTopic 会因无真实 id 失败/补偿，绝不编造话题。
    const pendingClarifyId = this.saga.pendingClarifyId(planId);
    if (pendingClarifyId) {
      const real = this.saga.clarifyTopicOptions(planId, 3);
      const options: ClarifyOption[] = real.length
        ? [...real, { id: '__manual_topic_id__', label: '手动指定真实话题 id', description: '输入一个已存在的话题 id，系统不会编造。' }]
        : [
            { id: '__manual_topic_id__', label: '手动指定真实话题 id', description: '未找到真实候选，请输入已有话题 id。' },
            { id: '__cancel_topic__', label: '取消选题', description: '终止本轮成稿/成片。' },
          ];
      this.saga.setClarifyOptions(planId, pendingClarifyId, options.slice(0, 4));
    }

    let plan = this.saga.get(planId);
    let interaction = this.saga.pendingInteraction(planId);
    let calls: ModelToolCall[] = [];
    let answer = outcome.answer;
    let source: 'model' | 'fallback' = 'model';

    if (input?.message?.trim()) {
      this.saga.appendUserMessage(planId, String(input.message).trim());
    }

    if (!interaction && plan.status === 'completed') {
      // 所有步骤已回填：再调一次模型，拿最终答复或下一轮 tool_calls。
      const parsed = await this.askModel(planId);
      source = parsed.source;
      answer = parsed.answer ?? answer;
      if (parsed.calls.length) {
        const dispatched = this.saga.dispatch(planId, parsed.calls);
        calls = dispatched.tool_calls;
        plan = dispatched.plan;
        interaction = this.saga.pendingInteraction(planId);
        answer = undefined;
      }
    } else if (!interaction && plan.status === 'running') {
      // 还有未执行步骤：把剩余步骤重建为 tool_calls 返回，方便无状态前端继续。
      calls = this.remainingToolCalls(plan);
    }

    return {
      planId,
      plan,
      tool_calls: calls,
      assistantText: answer,
      answer: calls.length ? undefined : (answer || outcome.answer || '已回填结果'),
      source,
      planSource: plan.sourceLabel ?? (source === 'model' ? 'model' : 'fallback-answer'),
      intent: plan.intent ?? 'general',
      steps: plan.history,
      interaction: this.interactionPayload(interaction),
      error: outcome.error,
    };
  }

  async confirm(planId: string, toolCallId: string, approved: boolean): Promise<AgentRunOutput> {
    const outcome = this.saga.confirm(planId, toolCallId, approved);
    return {
      planId,
      plan: outcome.plan,
      tool_calls: [],
      answer: outcome.answer,
      source: 'model',
      planSource: outcome.plan.sourceLabel ?? 'model',
      intent: outcome.plan.intent ?? 'general',
      steps: outcome.plan.history,
      error: outcome.error,
    };
  }

  private interactionPayload(interaction?: { type: 'clarify' | 'confirm'; action: { id: string; params: Record<string, unknown> } }) {
    return interaction ? { type: interaction.type, actionId: interaction.action.id, params: interaction.action.params } : undefined;
  }

  private remainingToolCalls(plan: AgentPlan): ModelToolCall[] {
    return plan.steps.slice(plan.cursor).map((action) => ({
      id: action.id,
      type: 'function',
      function: {
        name: action.type,
        arguments: JSON.stringify(action.params),
      },
    }));
  }

  private normalizeResults(input: AgentResultInput): StepResult[] {
    const out: StepResult[] = [];
    for (const r of input?.results ?? []) {
      if (!r || !r.tool_call_id) continue;
      let parsed: Record<string, unknown> = {};
      if (typeof r.content === 'string') {
        try { parsed = JSON.parse(r.content); } catch { parsed = { ok: true, data: r.content }; }
      } else if (r.content && typeof r.content === 'object') {
        parsed = r.content;
      }
      out.push({
        tool_call_id: r.tool_call_id,
        ok: r.ok ?? (parsed.ok as boolean | undefined) ?? (parsed.stepStatus !== 'failed'),
        data: r.data ?? parsed.data,
        error: r.error ?? (parsed.error as string | undefined),
        stepStatus: r.stepStatus ?? (parsed.stepStatus as StepResult['stepStatus']),
        choice: r.choice ?? (parsed.choice as string | undefined),
        confirmed: r.confirmed ?? (parsed.confirmed as boolean | undefined),
        content: typeof r.content === 'string' ? r.content : JSON.stringify({ ...parsed, ...r }),
      });
    }
    if (input?.clarify) {
      out.push({
        tool_call_id: String(input.clarify.tool_call_id ?? ''),
        ok: true,
        choice: String(input.clarify.choice),
      });
    }
    if (input?.confirm) {
      out.push({
        tool_call_id: String(input.confirm.tool_call_id ?? ''),
        ok: input.confirm.approved,
        confirmed: input.confirm.approved,
        stepStatus: input.confirm.approved ? 'succeeded' : 'skipped',
      });
    }
    return out.filter((r) => !!r.tool_call_id);
  }

  private buildPrompt(message: string, route: string, title: string, history: Array<{ role: string; content: string }>): string {
    const historyText = history
      .filter((h) => h && typeof h.content === 'string' && (h.role === 'user' || h.role === 'assistant'))
      .map((h) => `${h.role === 'user' ? '用户' : '助手'}：${h.content}`)
      .join('\n');
    return [
      historyText ? `最近对话：\n${historyText}` : '',
      `当前页面：${route || '/'}${title ? `（${title}）` : ''}`,
      `用户指令：${message || '请介绍这个系统'}`,
    ].filter(Boolean).join('\n\n');
  }

  private async askModel(planId: string, correction?: string[], options: { ruleFallback?: boolean } = {}): Promise<ParsedModelOutput> {
    const messages = this.saga.messages(planId);
    const tail = messages.map((m) => `${m.role}${m.tool_call_id ? `(${m.tool_call_id})` : ''}：${m.content}`).join('\n');
    const prompt = [
      SYSTEM_PROTOCOL,
      '\n【可用工具 schemas】\n' + JSON.stringify(openAITools()),
      '\n【对话上下文】\n' + (tail || '(无)'),
      correction?.length ? '\n【上一次输出错误，必须修正】\n' + correction.join('\n') : '',
      '\n现在输出严格 JSON：',
    ].join('\n');

    let text = '';
    try {
      // 模型/上游可能挂起；P0 用短超时回退，避免 copilot 请求无限等待。
      text = await Promise.race([
        this.ai.chat(prompt, SYSTEM_PROTOCOL, 'copilot-agent'),
        new Promise<string>((_resolve, reject) =>
          setTimeout(() => reject(new Error('model_timeout')), 6_000),
        ),
      ]);
    } catch {
      text = '';
    }

    if (!text.trim()) {
      if (options.ruleFallback) {
        const fallback = this.ruleFallbackOutput(messages);
        if (fallback) return fallback;
      }
      return { calls: [], answer: this.fallbackAnswer(messages), validationErrors: [], source: 'fallback' };
    }

    const parsed = this.parseModelJson(text);
    if (!parsed) {
      if (options.ruleFallback) {
        const fallback = this.ruleFallbackOutput(messages);
        if (fallback) return fallback;
      }
      return {
        calls: [],
        answer: this.fallbackAnswer(messages, '模型输出不是合法 JSON，已回退。'),
        validationErrors: [],
        source: 'fallback',
      };
    }

    const calls: ModelToolCall[] = [];
    const validationErrors: string[] = [];
    if (Array.isArray(parsed.tool_calls)) {
      for (let i = 0; i < parsed.tool_calls.length; i++) {
        const raw = parsed.tool_calls[i];
        const id = String(raw?.id ?? `call_${randomUUID()}`);
        const name = String(raw?.function?.name ?? '');
        const argsValue = raw?.function?.arguments ?? '{}';
        const args = typeof argsValue === 'string' ? argsValue : JSON.stringify(argsValue);
        try {
          parseToolArguments(name, args);
          calls.push({ id, type: 'function', function: { name: name as AgentActionType, arguments: args } });
        } catch (err) {
          validationErrors.push(err instanceof ToolValidationError ? err.message : String(err));
        }
      }
    }

    return {
      calls,
      answer: typeof parsed.answer === 'string' ? parsed.answer : '',
      validationErrors,
      source: 'model',
    };
  }

  /** 从 buildPrompt 拼接的 user 消息里取出真实指令。 */
  private userInstruction(messages: Array<{ role: string; content: string }>): string {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const raw = String(lastUser?.content ?? '');
    // user 消息是 buildPrompt 拼接的完整文本，取「用户指令：」之后的真实话术，避免路由词混入关键词。
    return (raw.match(/用户指令[：:]\s*(.+)$/m)?.[1] ?? raw).trim();
  }

  /** 意图分档：成稿/成片意图优先于纯筛选，避免复合意图被「找/选题」截断。 */
  private detectRuleIntent(q: string): IntentLabel {
    const draft = /成稿|写稿|写文案|按我的习惯|按习惯/.test(q);
    const video = /成片|做成.{0,8}视频|生成视频|出片/.test(q);
    const topic = /找|筛选|搜|看看|推荐|热点|选题|素材|话题|采集|低粉|爆款/.test(q);
    if (draft && (topic || video)) return video ? 'composite_video' : 'composite_draft';
    if (video && topic) return 'composite_video';
    if (topic) return 'topic_filter';
    return 'general';
  }

  /** 规则兜底统一出口：附带意图/来源标签，前端可区分「规则兜底」与「模型规划」。 */
  private ruleFallbackOutput(messages: Array<{ role: string; content: string }>): ParsedModelOutput | null {
    const q = this.userInstruction(messages);
    const calls = this.ruleBasedToolCalls(messages, q);
    if (!calls.length) return null;
    const intent = this.detectRuleIntent(q);
    const composite = intent === 'composite_draft' || intent === 'composite_video';
    return {
      calls,
      answer: '',
      validationErrors: [],
      source: 'fallback',
      planSource: composite ? 'rule-composite' : 'rule-filter',
      intent,
    };
  }

  /**
   * 规则式意图规划兜底：本地模型通道未就绪时，从用户话术产出结构化 tool_calls。
   * 复合意图（找话题 + 选一个 + 按习惯成稿 [+ 成片]）一次产出完整多步序列；
   * 话题 id 只用 {{clarify.choice}} 占位符，运行时由 searchTopics 的真实候选回填，绝不编造。
   */
  private ruleBasedToolCalls(messages: Array<{ role: string; content: string }>, preparsed?: string): ModelToolCall[] {
    const q = preparsed ?? this.userInstruction(messages);
    const intent = this.detectRuleIntent(q);
    if (intent === 'general') return [];

    // 平台别名：单字母 x 用词边界，避免把 codex/gpt 里的 x 误判为平台。
    const platformRules: Array<[RegExp, string]> = [
      [/抖音|douyin/i, 'douyin'],
      [/小红书|xiaohongshu|redbook/i, 'xiaohongshu'],
      [/微信|公众号|wechat/i, 'wechat'],
      [/推特|twitter|\bx\b/i, 'x'],
      [/youtube|油管/i, 'youtube'],
      [/我的收藏|收藏|saved/i, 'saved'],
    ];
    const platforms: string[] = [];
    platformRules.forEach(([re, key]) => {
      if (re.test(q) && !platforms.includes(key)) platforms.push(key);
    });
    if (!platforms.length) platforms.push('douyin');

    const days = /今天|近24|24小时/.test(q) ? '近 24 小时'
      : /近30|30天|这个月|本月/.test(q) ? '近 30 天'
      : /最近|近期|近7|7天|这一周|本周/.test(q) ? '近 7 天'
      : '全部';
    const angle = /低粉爆款|低粉/.test(q) ? '低粉爆款'
      : /上升热点|上升/.test(q) ? '上升热点'
      : /今日热搜|热搜/.test(q) ? '今日热搜'
      : '全部';
    const sort = /最新|最新发布/.test(q) ? 'new' : /赞粉比|爆款比/.test(q) ? 'ratio' : 'heat';

    // 关键词：优先「关键词 X / 关键词：X」，否则从英文 token 抽取（模型/话题名）。
    let keyword = '';
    const explicit = q.match(/(?:关键词|关键字)[:：\s]*([A-Za-z0-9\u4e00-\u9fa5._+#-]+)/i);
    if (explicit?.[1]) keyword = explicit[1];
    if (!keyword) {
      const stopWords = /抖音|小红书|微信|公众号|推特|twitter|油管|youtube|最近|近期|今天|这个月|本月|近\d+天|低粉|爆款|上升|热搜|选题|热点|素材|筛选|看看|推荐|帮我|找|搜|一下|的|一个|按|话题|模型|成稿|成片|视频|做成/i;
      const tokens = q.match(/[A-Za-z][A-Za-z0-9._+#-]*/g) ?? [];
      keyword = tokens.filter((t) => !stopWords.test(t)).slice(0, 3).join(' ');
    }

    const call = (name: AgentActionType, params: Record<string, unknown>): ModelToolCall => ({
      id: `call_${randomUUID()}`, type: 'function', function: { name, arguments: JSON.stringify(params) },
    });
    const calls: ModelToolCall[] = [];
    if (!/\/sources/.test(q)) calls.push(call('navigate', { path: '/sources' }));

    const filter: Record<string, unknown> = { platforms, days, angle, sort };
    if (keyword) filter.keyword = keyword;
    calls.push(call('setFilter', filter));

    if (intent !== 'composite_draft' && intent !== 'composite_video') return calls;

    // 复合意图：完整链路 searchTopics → clarify(真实候选) → selectTopic → generateDraft [→ produceVideo]。
    calls.push(call('searchTopics', { keyword: keyword || '热点', days, platforms, limit: 5 }));
    // 规划阶段不能知道真实话题 id，只放两个哨兵选项；searchTopics 回填后由 result() 换成真实候选。
    calls.push(call('clarify', {
      question: `从刚才搜到的真实话题里选一个，继续${intent === 'composite_video' ? '成稿并成片' : '按你的习惯成稿'}？`,
      options: [
        { id: '__auto_from_search__', label: '使用 searchTopics 的真实候选', description: '候选回填后这里会变成真实话题列表。' },
        { id: '__manual_topic_id__', label: '手动指定真实话题 id', description: '输入一个已存在的话题 id；系统不会编造。' },
      ],
      context: '话题候选与 id 均来自 searchTopics 的真实结果；无候选时请手动指定或取消。',
    }));
    // 真实来源：clarify 用户选择的 id → selectTopic；绝不写死话题 id。
    calls.push(call('selectTopic', {
      sourceId: '{{clarify.choice}}',
      reason: '按用户「选一个」的指令，使用澄清时选定的真实候选',
    }));
    calls.push(call('generateDraft', {
      topicId: '{{selectTopic.selected.id}}',
      mode: 'original',
      goals: ['按我的写作习惯成稿', '严格遵循工作区写作规则'],
    }));
    if (intent === 'composite_video') {
      const ratio = /16[:：]9/.test(q) ? '16:9' : '9:16';
      calls.push(call('produceVideo', {
        topicId: '{{selectTopic.selected.id}}',
        contentId: '{{generateDraft.contentId}}',
        script: '{{generateDraft.body}}',
        title: '{{generateDraft.title}}',
        mode: 'auto',
        ratio,
      }));
    }
    return calls;
  }

  private parseModelJson(text: string): Record<string, unknown> | null {
    let s = text.trim();
    if (s.startsWith('```')) s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try { return JSON.parse(s) as Record<string, unknown>; } catch { /* try extract */ }
    const first = s.search(/[{[]/);
    const last = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (first >= 0 && last > first) {
      try { return JSON.parse(s.slice(first, last + 1)) as Record<string, unknown>; } catch { /* fallthrough */ }
    }
    return null;
  }

  private fallbackAnswer(messages: Array<{ role: string; content: string }>, prefix = ''): string {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const q = `${lastUser?.content ?? ''}`.toLowerCase();
    let hint = '我可以帮你筛选选题、搜索话题、成稿和执行页面动作。';
    if (/抖音|codex|筛选|最近|低粉/.test(q)) hint = '我可以带你去选题页，并自动设置平台=抖音、关键词=codex、近 7 天、低粉爆款筛选。';
    else if (/成稿|写稿|话题|习惯/.test(q)) hint = '我可以先搜索话题、让你选一个，再按你的习惯成稿；首次使用会先问你写作风格。';
    return `${prefix}${hint}`.trim();
  }

  private newPlanId(): string {
    return `plan_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
  }
}
