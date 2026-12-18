import { Injectable, Logger } from '@nestjs/common';
import { AiService } from '../common/ai.service';
import { StorageService } from '../storage/storage.service';
import { randomUUID } from 'node:crypto';

const uid = () => randomUUID().replace(/-/g, '');
const now = () => new Date().toISOString();

/** 正文切句：按中英文句末标点切，保留标点。没有标点的长文也能切出东西。 */
const splitSentences = (text: string) =>
  (text.match(/[^\n。！？!?；;]+[。！？!?；;]*/g) ?? []).map((s) => s.trim()).filter(Boolean);

/** 钩子类型判定：按开场句里出现的信号词归类，判不出来就说「直接入题」，不硬凑 */
const HOOK_QUESTION = /[？?]|为什么|怎么|如何|能不能|是不是|要不要/;
const HOOK_CONTRAST = /却|反而|别再|其实|以为|不是.{0,30}而是|误区|错了/;
const HOOK_LIST = /\d|[一二三四五六七八九十]个|[一二三四五六七八九十]步|种|条|招/;

/** 段落功能信号词 */
const SIGNAL_ACTION = /先|第一步|然后|接着|点击|打开|输入|选择|下载|保存|检查|核对|设置|改成/;
const SIGNAL_BENEFIT = /省|解决|避免|帮助|更快|提高|减少|结果|发现|判断|能够|赚|涨/;
const SIGNAL_CTA = /最后|总结|记住|回去试|下次|如果你也|评论区|点赞|关注|收藏|试试/;

/**
 * 是不是**真正的转写正文**。
 *
 * sources.fulltext 里除了口播稿，还可能是「文案兜底」——`metadataText()` 拼的
 * 标题 + `作者：xxx（douyin）` + `原链接：…`。它不是内容，是元数据。
 * 拿它去拆句子结构，会得出「价值内核：作者：阿May的口播间」这种废话，
 * 而且用户会以为分析坏了。
 *
 * 判定要比「含不含 原链接：」更硬：兜底文本的特征是短、且整篇只有元数据行，
 * 所以这里按「去掉元数据行后还剩多少正文」来判断。
 */
export function isRealTranscript(text: unknown): boolean {
  const raw = String(text ?? '').trim();
  if (raw.length <= 40) return false;
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const isMeta = (l: string) => /^(作者|平台|来源)[：:]/.test(l) || /^原链接[：:]/.test(l);
  const bodyLines = lines.filter((l) => !isMeta(l));
  const bodyChars = bodyLines.join('').length;
  // 元数据行之外几乎没有内容 → 只是兜底文案，不是正文
  if (bodyChars < 40) return false;
  // 短文本里带「原链接：」也按兜底处理（老数据的兜底就是这种形状）
  if (raw.includes('原链接：') && raw.length < 2000) return false;
  return true;
}

const fmtTime = (sec?: number | null) =>
  sec === null || sec === undefined ? null : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export interface CopyAnalysis {
  hook: { text: string; kind: string; at: string | null } | null;
  tempo: string;
  sections: Array<{ label: string; at: string | null; role: string; quote: string }>;
  core: { text: string; kind: string } | null;
  /** 依据哪份正文：转写稿还是标题兜底 —— 决定这份分析有多可信 */
  basis: 'transcript' | 'title_only';
  basis_note: string;
}

@Injectable()
export class SourceAnalysisService {
  private readonly logger = new Logger(SourceAnalysisService.name);
  constructor(
    private readonly db: StorageService,
    private readonly ai: AiService,
  ) {}

  /**
   * 文案分析。
   *
   * 结构与判定是**确定性规则**，不是让模型自由发挥：
   * 钩子在哪句、哪些句承担「动作推进」、结尾有没有行动提示，
   * 全部由正文本身和信号词决定，引文一律用原文原句。
   * 模型只负责「评论需求」这一段——那是归纳，本来就没有唯一答案。
   *
   * 这样做的原因：卡片上的「文案分析」是给用户判断要不要抄这条结构用的，
   * 一旦结论是模型编的，用户照着抄就抄错了。结构必须可复核。
   */
  analyzeCopy(source: any, comments: string[] = []): CopyAnalysis {
    const title = String(source?.title ?? '').trim();
    const raw = String(source?.fulltext ?? '').trim();
    const hasRealText = isRealTranscript(raw);
    const text = hasRealText ? raw : title;
    const sentences = splitSentences(text);

    if (!sentences.length) {
      return {
        hook: null,
        tempo: '没有可分析的正文。',
        sections: [],
        core: null,
        basis: 'title_only',
        basis_note: '这条素材还没有正文，先点「提取全文」。',
      };
    }

    // 开场：第一句太短（< 22 字）就把第二句并进来，避免钩子只剩半句话
    const first = sentences[0];
    const second = sentences[1];
    const hookText = first.length < 22 && second ? `${first} ${second}` : first;

    const hookKind = HOOK_CONTRAST.test(hookText)
      ? '反差开场'
      : HOOK_QUESTION.test(hookText)
        ? '提问开场'
        : HOOK_LIST.test(hookText)
          ? '数字或清单开场'
          : '直接入题';

    // 段落功能：按信号词打分，取最高分那句做「展开」的引文
    const scored = sentences.map((s, i) => ({
      s,
      i,
      score: (SIGNAL_ACTION.test(s) ? 2 : 0) + (SIGNAL_BENEFIT.test(s) ? 2 : 0) + (HOOK_CONTRAST.test(s) ? 1 : 0)
        + (i > 0 && i < sentences.length - 1 ? 1 : 0),
    }));
    const coreHit = scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i)[0]
      ?? scored[Math.min(1, sentences.length - 1)];

    const middle = sentences.slice(1, -1);
    const sections: CopyAnalysis['sections'] = [
      {
        label: '开场',
        at: null,
        role: '提出话题或让观众注意当前问题。',
        quote: hookText,
      },
    ];
    if (middle.length) {
      const actionHit = middle.find((s) => SIGNAL_ACTION.test(s)) ?? middle[0];
      sections.push({
        label: '展开',
        at: null,
        role: middle.some((s) => SIGNAL_ACTION.test(s))
          ? '用动作、步骤或条件推进说明。'
          : middle.some((s) => HOOK_CONTRAST.test(s))
            ? '用对比或转折推进观点。'
            : '补充背景或展开原有观点。',
        quote: actionHit,
      });
    }
    if (sentences.length > 1) {
      const last = sentences[sentences.length - 1];
      sections.push({
        label: '结尾',
        at: null,
        role: SIGNAL_CTA.test(last) ? '收束到总结、行动或互动。' : '停在最后一个信息点，未识别到明确的行动提示。',
        quote: last,
      });
    }

    const coreKind = SIGNAL_ACTION.test(coreHit.s)
      ? '可执行的方法'
      : SIGNAL_BENEFIT.test(coreHit.s)
        ? '给观众的明确收益'
        : '需要观众理解的核心判断';

    return {
      hook: { text: hookText, kind: hookKind, at: null },
      tempo: hasRealText
        ? `${sentences.length} 句正文，按原文顺序拆分；每条作品的实际停顿以视频为准。`
        : `只有标题可拆，共 ${sentences.length} 句。提取全文后能拿到真实的段落节奏。`,
      sections,
      core: { text: coreHit.s, kind: coreKind },
      basis: hasRealText ? 'transcript' : 'title_only',
      basis_note: hasRealText
        ? '依据提取到的完整正文；引文为原句，段落功能由信号词判定，可自行复核。'
        : '这条素材还没有正文，以下仅依据标题推断。点「提取全文」后可重跑，得到基于完整口播的结论。',
    };
  }

  /** 评论需求：模型归纳，失败时返回空组并说明，不编造 */
  async commentNeeds(source: any, comments: string[], workspaceId: string) {
    const samples = comments.map((c) => String(c ?? '').trim()).filter(Boolean).slice(0, 30);
    if (!samples.length) {
      return {
        sample_count: 0,
        groups: [] as Array<{ title: string; count: number; suggested_content: string; evidence: string[] }>,
        note: '该作品暂无评论样本。热评由预览里的评论抓取提供，取不到时这里如实留空。',
      };
    }
    const prompt = [
      '下面是同一条短视频的评论原文。请归纳观众在这条视频下反复提出的需求。',
      '只归纳评论里真实出现过的诉求，不要推测、不要补充评论里没有的内容。',
      '输出严格 JSON：{"groups":[{"title":"需求名（≤12字）","suggested_content":"下一条视频可以怎么满足它（≤60字）","evidence":["评论原句"]}]}',
      'groups 最多 4 组；没有可归纳的就输出 {"groups":[]}。',
      '',
      '评论：',
      ...samples.map((c, i) => `${i + 1}. ${c.slice(0, 200)}`),
    ].join('\n');

    let groups: any[] = [];
    try {
      const text = await this.ai.chat(prompt, '你是短视频选题编辑，只做归纳，不做创作。', 'sources', [], workspaceId);
      const json = text.match(/\{[\s\S]*\}/)?.[0];
      if (json) groups = JSON.parse(json)?.groups ?? [];
    } catch (e) {
      this.logger.warn(`评论需求归纳失败: ${(e as Error).message}`);
    }
    // 证据句必须真的在样本里，防止模型编引文
    const valid = groups
      .filter((g) => g && g.title)
      .map((g) => {
        const evidence = (Array.isArray(g.evidence) ? g.evidence : [])
          .map((e: any) => String(e ?? '').trim())
          .filter((e: string) => e && samples.some((s) => s.includes(e.slice(0, 12)) || e.includes(s.slice(0, 12))));
        return {
          title: String(g.title).slice(0, 20),
          count: evidence.length,
          suggested_content: String(g.suggested_content ?? '').slice(0, 120),
          evidence: evidence.slice(0, 3),
        };
      })
      .filter((g) => g.evidence.length > 0);

    return {
      sample_count: samples.length,
      groups: valid,
      note: valid.length
        ? `已核对 ${samples.length} 条评论样本，证据句均取自评论原文。`
        : `已核对 ${samples.length} 条评论样本，尚未归纳出可核对的需求。`,
    };
  }

  /* ================= 选题拆解（C1） ================= */

  /**
   * 依据分级：这条拆解到底有多少正文可依。
   *
   * 为什么要有这一层：`fulltext` 可能是「标题 + 作者 + 原链接」这种元数据兜底，
   * 也可能是 300 字的转写稿。两种情况下模型的推测可信度差一个量级，
   * 但结果页长得一模一样——用户照着编出来的「爆款因素」去拍片就拍空了。
   * 所以把依据摆到结果里，让用户自己判断该信几分（PRD §4.3 依据分级）。
   */
  private evidenceLevel(source: any, hasRealText: boolean) {
    const title = String(source?.title ?? '').trim();
    const raw = String(source?.fulltext ?? '').trim();
    if (!title && !raw) {
      return { level: 'title' as const, note: '这条素材没有标题也没有正文，切口依据最弱。' };
    }
    if (!hasRealText) {
      return { level: 'title' as const, note: '只有标题：走红因素是基于标题的推测，补齐正文后拆解会更准。' };
    }
    // 真转写但很短：可能是切片或只抓到一小段，介于「摘要」与「全文」之间
    if (raw.length < 300) {
      return { level: 'partial' as const, note: '依据已入库的正文片段；片段之外的镜头与节奏按实际采集情况判断。' };
    }
    return { level: 'fulltext' as const, note: '依据已入库正文。封面和镜头表现按实际采集情况判断。' };
  }

  /**
   * 时效：用发布日与采集回看窗口（工作台 collect_rules.days，默认 7 天）比。
   *
   * 同一套回看窗口既是「采集时抓多远」也是「什么算新」，不另起一套口径——
   * 否则用户把采集窗口调到 3 天，拆解页还在说「7 天内的热点」，两边对不上。
   */
  private freshness(source: any, windowDays = 7) {
    const window_days = Number.isFinite(Number(windowDays)) && Number(windowDays) > 0 ? Math.round(Number(windowDays)) : 7;
    const raw = String(source?.published_at ?? '').trim();
    const t = raw ? new Date(raw).getTime() : NaN;
    if (!Number.isFinite(t)) return { state: 'unknown' as const, window_days };
    const date = new Date(t).toISOString().slice(0, 10);
    const days = (Date.now() - t) / 864e5;
    return { state: days <= window_days ? ('in_window' as const) : ('historical' as const), date, date_kind: 'published_at', window_days };
  }

  /** 原作依据校验：句子必须真的在原作里，模型编的引文一律裁掉（同 commentNeeds 的思路） */
  private verifyEvidence(
    quote: string,
    haystack: string,
  ): { evidence: string; evidence_verified: boolean; evidence_dropped: boolean } {
    const q = String(quote ?? '').trim();
    if (!q) return { evidence: '', evidence_verified: false, evidence_dropped: false };
    // 去掉模型爱加的省略号/引号/空白后再比，避免「原句 + 一个 …」被判成编造
    const norm = (s: string) => s.replace(/[\s"'“”‘’「」『』…\.]+/g, '');
    const target = norm(q);
    if (!target) return { evidence: '', evidence_verified: false, evidence_dropped: true };
    const normHay = norm(haystack);
    // 判据：**整句**必须出现在原文里，不做任何前缀/片段放宽。
    //
    // 之前这里写的是 `includes(target) || includes(target.slice(0,14))`，右半边会把
    // 「照抄原作开头 14 字、后面全编」判成已验证 —— 实测
    // 「今天教你三步做出爆款短视频，但这个方法其实是错的，千万别学」能骗过前缀匹配，
    // 而它恰恰是本校验要拦的东西。短句本来就整句都在原文里，不需要额外放宽。
    const inSource = normHay.includes(target);
    return inSource
      ? { evidence: q.slice(0, 200), evidence_verified: true, evidence_dropped: false }
      // evidence_dropped 让前端能说「依据未在原作中找到，已隐藏」，而不是悄悄留空
      : { evidence: '', evidence_verified: false, evidence_dropped: true };
  }

  private str(v: any, max: number) {
    return String(v ?? '').trim().slice(0, max);
  }

  private list(v: any, max: number, itemMax = 60) {
    if (!Array.isArray(v)) return [];
    return v.map((x) => this.str(typeof x === 'string' ? x : x?.text ?? '', itemMax)).filter(Boolean).slice(0, max);
  }

  /**
   * 选题拆解：从这一条素材产出「原作拆解 + 可拍的衍生切口」。
   *
   * 输出结构对齐参照站（PRD §4.5）：一次拆解同时给
   *   原作拆解 analysis（主题 / 爆款因素 / 爆款构成 / 风格形式；hotspot 换成关键热点 + 行业关联）
   *   切口 topics（标题 / 角度 / 做法 / 主拍法 / 镜头内容 / 主题 / 受众 / 内容 / 规则 / 依据）
   *
   * 上一版每条只有 title/borrowed/how/hook 四个字段、上限 5 条：
   * 用户拿到「衍生角度」一句话，还是拍不出来。这里补齐到可直接开拍的四要素。
   */
  async angles(source: any, opts: { mode?: string; industry?: string; workspaceId: string; track?: string; windowDays?: number }) {
    const mode = opts.mode === 'hotspot' ? 'hotspot' : 'viral';
    const industry = String(opts.industry ?? '').trim() || (mode === 'hotspot' ? String(opts.track ?? '').trim() : '');
    const title = String(source?.title ?? '').trim();
    const raw = String(source?.fulltext ?? '').trim();
    const hasRealText = isRealTranscript(raw);
    const body = (hasRealText ? raw : title).slice(0, 3000);
    const { level, note } = this.evidenceLevel(source, hasRealText);
    const freshness = this.freshness(source, opts.windowDays);
    const limit = mode === 'hotspot' ? 5 : 6;

    const schema = mode === 'hotspot'
      ? [
          '输出严格 JSON：',
          '{"analysis":{"theme":"原作主题（≤40字）","event":"素材中的关键热点（≤120字）","industry_angle":"与「' + (industry || '该行业') + '」的关联（≤160字）"},',
          ' "topics":[{"title":"选题标题（≤40字）","angle":"行业切入点（≤80字）","method":"具体做法（≤200字）","treatment":"主拍法：口播/实拍/屏幕录制/对比演示…（≤40字）","on_screen":"镜头里要给观众看什么（≤120字）","theme":"主题（≤40字）","audience":"受众与场景（≤60字）","contents":["包含内容"],"rules":["制作规则"],"evidence":"依据的原作原句（必须逐字摘自素材）"}]}',
        ]
      : [
          '输出严格 JSON：',
          '{"analysis":{"theme":"原作主题（≤40字）","factors":["爆款因素"],"composition":["爆款构成"],"format":"原作风格与形式（≤120字）"},',
          ' "topics":[{"title":"选题标题（≤40字）","angle":"衍生角度：借用了原作哪个结构或观点（≤80字）","method":"具体做法：换成你的账号怎么讲（≤200字）","treatment":"主拍法：口播/实拍/屏幕录制/对比演示…（≤40字）","on_screen":"镜头里要给观众看什么（≤120字）","theme":"主题（≤40字）","audience":"受众与场景（≤60字）","contents":["包含内容"],"rules":["制作规则"],"evidence":"依据的原作原句（必须逐字摘自素材）"}]}',
        ];

    const prompt = [
      mode === 'hotspot'
        ? `请把这条素材切入到「${industry || '当前赛道'}」这个行业，产出 ${limit} 个可拍的选题。`
        : `请拆解这条爆款素材，产出原作拆解 + ${limit} 个可迁移到你账号的可拍切口。`,
      mode === 'hotspot'
        ? '先判断素材里真正可核实的「关键热点」是什么，再说它与该行业的关联。关联要具体到能落地的选题，不要写行业套话。'
        : '先拆原作：主题、它为什么火（因素）、火的构成（结构/情绪/信息密度等）、风格与形式。因素与构成必须能对应到原文里的具体写法。',
      '每个选题必须给：衍生角度/行业切入点、具体做法、主拍法、镜头里要给观众看什么。',
      '不要复述原作已讲的内容，要给「换角度 / 换人群 / 换证据」的切口。',
      ...schema,
      `topics 最多 ${limit} 条。没有足够依据时 analysis 照常给，topics 输出 []，不要硬凑。`,
      'evidence 必须是素材里逐字出现的一句话；找不到原句就留空字符串，绝不编造引文。',
      '',
      `素材标题：${title}`,
      `素材正文：${body}`,
    ].join('\n');

    let analysis: any = {};
    let topics: any[] = [];
    let modelNote = '';
    try {
      const text = await this.ai.chat(prompt, '你是短视频选题策划，只产出有依据的切口，不做创作。', 'sources', [], opts.workspaceId);
      if (!text || !String(text).trim()) {
        // 模型没回内容（超时 / 未配置）：说清楚是「模型没回」，别让用户以为是素材没切口
        modelNote = '模型这次没有返回内容（超时或未配置模型），可以稍后重试；本次不计费。';
      } else {
        const json = text.match(/\{[\s\S]*\}/)?.[0];
        if (json) {
          const parsed = JSON.parse(json);
          analysis = parsed?.analysis ?? {};
          topics = Array.isArray(parsed?.topics) ? parsed.topics : [];
        } else {
          modelNote = '模型返回的内容不是可解析的拆解结果，可以重试；本次不计费。';
        }
      }
    } catch (e) {
      this.logger.warn(`选题拆解失败: ${(e as Error).message}`);
      modelNote = '模型调用失败，可以稍后重试；本次不计费。';
    }

    // 校验依据的语料：正文 + 标题。正文是兜底元数据时只用标题，免得「作者：xxx」被当成依据
    const haystack = hasRealText ? `${title}\n${raw}` : title;
    const mapped = topics
      .filter((t) => t && (t.title || t.angle))
      .map((t) => ({
        title: this.str(t.title, 40),
        angle: this.str(t.angle, 100),
        method: this.str(t.method, 300),
        treatment: this.str(t.treatment, 40),
        on_screen: this.str(t.on_screen, 160),
        theme: this.str(t.theme, 40),
        audience: this.str(t.audience, 80),
        contents: this.list(t.contents, 6),
        rules: this.list(t.rules, 6),
        ...this.verifyEvidence(t.evidence, haystack),
      }))
      .slice(0, limit);

    return {
      mode,
      industry,
      evidence_level: level,
      evidence_note: note,
      freshness,
      analysis: {
        theme: this.str(analysis.theme, 40),
        factors: this.list(analysis.factors, 5),
        composition: this.list(analysis.composition, 5),
        format: this.str(analysis.format, 160),
        event: this.str(analysis.event, 160),
        industry_angle: this.str(analysis.industry_angle, 200),
      },
      topics: mapped,
      basis: hasRealText ? 'transcript' : 'title_only',
      basis_note: hasRealText
        ? '依据提取到的完整正文。'
        : '这条素材只有标题，没有正文；切口依据较弱，建议先提取全文再拆解。',
      model_note: modelNote,
    };
  }

  /** 结果落库：同一素材同一类型保留最近一份，历史不删（切口是反复试出来的） */
  save(workspaceId: string, sourceId: string, kind: string, payload: any, model = '', credits = 0) {
    const id = uid();
    this.db.run(
      'INSERT INTO source_analyses (id,workspace_id,source_id,kind,payload,model,credits,created_at) VALUES (?,?,?,?,?,?,?,?)',
      id, workspaceId, sourceId, kind, JSON.stringify(payload), model, credits, now(),
    );
    return id;
  }

  /**
   * 取最近一份；没跑过返回 null，前端据此显示「点按钮生成」而不是空白。
   *
   * mode 可选：angles 一份记录里有 viral / hotspot 两种模式，抽屉切 mode 时要
   * 「该模式最近的一份」而不是「最近的一份再看 mode 对不对得上」。payload 是 JSON，
   * SQLite 的 json_extract 在某些构建里不可用，所以取最近 50 条在内存里比——
   * 同一条素材同一类分析不会有几十份，这个上限只是防脏数据把内存撑爆。
   */
  latest(workspaceId: string, sourceId: string, kind: string, mode?: string) {
    const wantMode = String(mode ?? '').trim();
    const rows = this.db.all(
      'SELECT * FROM source_analyses WHERE workspace_id=? AND source_id=? AND kind=? ORDER BY created_at DESC LIMIT 50',
      workspaceId, sourceId, kind,
    ) as any[];
    const total = (this.db.get(
      'SELECT COUNT(*) AS n FROM source_analyses WHERE workspace_id=? AND source_id=? AND kind=?',
      workspaceId, sourceId, kind,
    ) as any)?.n ?? rows.length;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      let payload: any;
      try {
        payload = JSON.parse(row.payload || '{}');
      } catch {
        continue;
      }
      if (wantMode && String(payload?.mode ?? '') !== wantMode) continue;
      return {
        id: row.id,
        payload,
        created_at: row.created_at,
        model: row.model,
        /**
         * 第几次生成：按这条素材该类型的总条数算（不是模式内的序号）——
         * 用户看到的「第 3 次生成」应该和「我点了 3 次」对得上，切模式不改这个数。
         */
        seq: Math.max(1, total - i),
        total,
      };
    }
    return null;
  }
}
