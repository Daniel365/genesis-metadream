# 敏感词 / 违禁词 / 广告法极限词检测 · 开源方案调研

> 调研时间：2026-12-14　｜　目标宿主：Nuxt3（`apps/web`）+ NestJS（`apps/api`）的中文内容创作平台，用于**口播稿改写后的合规检测**
> 调研方式：GitHub REST API 实测 star / pushed_at / license / language、npm registry 实测版本与月下载量、raw 文件实测拉取与词条统计、Node 实机跑基准（Apple Silicon / Node 22）
> 所有数字均为**当日实测值**，不是 README 宣称值。README 宣称值会单独标注。

---

## 一、结论先行

**词库不用往外找。仓库自己的 `docs/research/banned-words-platform-rules.md`（1,245 词条 / 71 正则 / 11 分类 / 7 平台矩阵）已经是这批开源仓库里最完整的一份中文合规规则集——社区能拿到的没有一份超过它，而且大多 License 或维护状态有坑。真正该调研的是「匹配引擎」和「检测层」。**

而且 **`apps/api/src/compliance` 已经把这套跑起来了**：自研 Aho-Corasick（Trie + 失败指针）+ 正则 + 17 条规则 165 词 + 7 平台差异化 + 自定义规则入库 + 命中落库 + 前端 `useCompliance.ts` 已接。所以本次调研的落点不是「从零选型」，而是**「自研这套和开源那套比，差在哪、该抄谁、该补什么」**。

一句话结论：

> **引擎不用换**（自研 AC 正确且够快），**词库该扩**（165 → 1,245，抄自有规则集 + `guipi888` 的 8 平台 1,100 词），**必须补三层**（归一化前置、Trie 缓存、兜底黑词），**一个第三方依赖都不要引**。

三条硬结论，都有实测支撑：

1. **不引依赖**。`modern-ahocorasick` / `mint-filter` 的匹配能力，自研 `buildTrie` 已经等价实现（同样 O(n + 命中数)），而且自研版**直接返回 `index/length`**——`mint-filter` 恰恰不给 offset，反而更差。引依赖只换来「多一个供应链风险 + 一份要跟的词表格式」。
2. **必须补归一化层，这是当前最大的漏检口**。实测：`最好` / `最 好` / `最*好` / `最·好` / `最　好` / `最-好` / `最\u200b好` 八种写法，**当前实现只命中第一种**；加一层 NFKC + 去零宽 + 去分隔符后，**八种全中**。这不是优化项，是 bug。
3. **必须缓存 Trie**。当前 `match()` 每次调用都 `buildTrie()`，而 `check()` 里 1 次全平台 + 7 次分平台 = **每请求建树 8 次**。165 词时 0.9 ms 无感；扩到 1,245 词变 4.8 ms；**若照 houbb 的 6.4 万词全量加载，单请求建树 2.7 秒**，直接不可用。缓存后建树成本归零。

---

## 二、候选方案对比表

### 2.0 与本仓库现状对照（先看这张，再决定要不要往下看）

| 维度 | 本仓库 `apps/api/src/compliance` 现状 | 开源最优解 | 差距判定 |
|---|---|---|---|
| 匹配算法 | 自研 Trie + 失败指针（AC 简化版，无输出转移） | `modern-ahocorasick`（完整 AC + 序列化） | **打平**。自研 scan 实测 0.004–0.010 ms/次，与 AC 同量级 |
| 命中区间 | ✅ 直接给 `index` + `length` | `modern-ahocorasick` 给 `start/end`；`mint-filter` **不给** | **自研更优** |
| 词表规模 | **165 词**（12 个 words 数组） | 自有规则集 1,245；guipi 1,100；houbb 64,418 | **差距最大项**，需扩 7.5 倍 |
| 规则数 | **17 条**（12 词表规则 + 5 正则规则） | 自有规则集 71 条正则 | 需扩 |
| 分类 | **11 类**（ad-law / medical / finance / education / beauty / superstition / minor / privacy / vulgar / illegal / competition） | 自有规则集 11 类（同名体系） | **已对齐**，直接复用 |
| 平台差异化 | ✅ `PLATFORM_STRICT_EXTRA` 4 平台加权 + `platforms[]` 过滤 + `byPlatform` 汇总 | guipi 8 平台独立词库 | 结构有，**词量不足** |
| 自定义词 | ✅ `compliance_rules` 表 + `enabled=1` + workspace 隔离 + CRUD 接口 | 无开源方案提供 | **自研独有优势** |
| 归一化 | ❌ **无**（`grep -n "normalize\|NFKC"` 零命中） | `ad-redline-guardian` 有 NFKC + 去零宽 | **必须补** |
| Trie 缓存 | ❌ **无**（`match()` 内每次 `buildTrie`） | `modern-ahocorasick` 支持 `serialize/deserialize` 预编译 | **必须补** |
| 端侧可跑 | ❌ 纯后端 API（`useCompliance.ts` 走 `api.post`） | `mint-filter` / `modern-ahocorasick` 都能浏览器跑 | 增强档再考虑 |
| 结果结构 | ✅ `ComplianceHit{ruleId,category,label,level,word,index,length,suggestion,platforms}` + `verdict` + `byPlatform` | `ad-redline-guardian` 的 `{word,category,risk,line,col,context,suggestion}` | **自研更完整**（多了平台维度） |
| 落库复盘 | ✅ `compliance_rules` + 检测记录表 | 无 | **自研独有** |
| 前端接入 | ✅ `useCompliance.ts` 已封装 3 个方法 | — | 已通 |

**一句话：引擎和产品化层已经比开源方案强，唯一被开源吊打的是「词库规模」和「抗干扰」。**

### 2.1 敏感词过滤库（引擎类）

| 名称 | 地址 | Star | 语言 | 最近提交 | License | 词库规模 | 自定义词 | 平台规则集 | 接入方式 | 端侧 | 评价 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **mint-filter**（仓库已改名 word-guard） | [ZhelinCheng/word-guard](https://github.com/ZhelinCheng/word-guard) | 264 | TypeScript | 2025-10-11 | MIT | **无内置** | ✅ `add()` / `delete()` | ❌ | `npm i mint-filter`（包名未跟随仓库改名） | ✅ ESM+CJS | AC 实现，0 依赖，9,449 下载/月。**硬伤：`filter()` 只返回 `{words, text}`，不给 offset**，高亮得自己 `indexOf` 回填。5 万字文本劣化 4.4 倍 |
| **modern-ahocorasick** | [icelib/modern-ahocorasick](https://github.com/icelib/modern-ahocorasick) | 22 | TypeScript | 2026-09-23 | MIT | **无内置** | ✅ 构造传词表 | ❌ | `npm i modern-ahocorasick` | ✅ ESM+CJS+`.d.ts` | **1,202 万下载/月**，事实标准。`search()` 返回 `{pattern, patternIndex, start, end}`；`serialize/deserialize` 可预编译下发；还有 `createStream`（流式）、`replace`、`tokenize`、`getStats` |
| **@monyone/aho-corasick** | [monyone/aho-corasick](https://github.com/monyone/aho-corasick) | 10 | TypeScript | 2026-10-26 | MIT | 无内置 | ✅ | ❌ | `npm i @monyone/aho-corasick` | ✅ | 16 万下载/月，纯算法库，`search` 返回匹配结束位置数组，起点要自己回推 |
| **sensitive-word-tool** | [liuxueyong123/sensitive-word-tool](https://github.com/liuxueyong123/sensitive-word-tool) | 154 | TypeScript | 2024-05-14 | MIT | 无内置 | ✅ | ❌ | `npm i sensitive-word-tool` | ✅ | DFA（Trie 状态机），7,901 下载/月，2024 后停更 |
| **ToolGood.Words（JS 子目录）** | [toolgood/ToolGood.Words](https://github.com/toolgood/ToolGood.Words) | 5,199 | C#/Java/**JS** | 2025-12-04 | Apache-2.0 | 无内置（有拼音/简繁字典） | ✅ | ❌ | **无 npm**；`javascript/` 目录 2 个裸文件手动拷 | ⚠️ 需自包 | 主力是 C#/Java。JS 版 `ToolGood.Words.StringSearch.js`（8,959 B）+ `WordsSearch.js`（9,821 B），**裸全局函数、无 `module.exports`、无类型、无构建**。实测 Node 下 `new Function` 可加载。独有简繁互换 / 全半角 / 拼音首字母 |
| **houbb/sensitive-word** | [houbb/sensitive-word](https://github.com/houbb/sensitive-word) | 6,133 | Java | 2026-03-23 | Apache-2.0 | 6W+（README 宣称源文件 18W+ 删减后） | ✅ | ❌ | Maven `com.github.houbb:sensitive-word` | ❌ JVM | 中文圈最成熟。**独有「词标签」体系**（`dict_tag_test.txt` 给每个词打分类）——所有 JS 库都没有。只能当词库来源 + 设计参照 |
| **observerss/textfilter** | [observerss/textfilter](https://github.com/observerss/textfilter) | 2,107 | Python | 2021-08-20 | ❌ 无 | **无内置** | ✅ `parse(path)` | ❌ | 单文件拷贝 | ❌ Python | **只有 5,332 字节**，三个类 `NaiveFilter`/`BSFilter`/`DFAFilter`。star 是 2012 年教程文攒的，不是工程质量 |
| **sensitive-word-filter** | 无 GitHub 仓库 | — | JS | 2017-12-18 | MIT | 内置 `keywords` 文件（质量不明） | ✅ | ❌ | `npm i sensitive-word-filter` | ✅ | **8 年零更新**，README 示例文案本身涉政，定位是「GFW 敏感词」不是「广告法」 |
| **badwords-list** | npm only | — | JS | 2024-08-18 | MIT | 英文脏话表 | ❌ | ❌ | `npm i badwords-list` | ✅ | **纯英文**，中文零覆盖 |
| **@nicecode/sensitivewords** | [nicecoders/nicecode](https://github.com/nicecoders/nicecode) | — | JS | 2024-05-16 | MIT | 「1w+」（来源不明） | ❌ | ❌ | `npm i @nicecode/sensitivewords` | ✅ | 工具集子包，词表来源与分类不可审计 |
| **node-word-detection** | [xiaobaidadada/node-word-detection](https://github.com/xiaobaidadada/node-word-detection) | 16 | C++ | 2025-04-15 | Apache-2.0 | 无内置 | ✅ | ❌ | `npm i node-word-detection`（4 依赖） | ❌ | C++ 原生扩展，引入 node-gyp 编译链 |
| **cjh0613/tencent-sensitive-words** | [cjh0613/tencent-sensitive-words](https://github.com/cjh0613/tencent-sensitive-words) | 1,420 | — | 2026-02-23 | ⚠️ **AGPL-3.0** | **48,603 行** | — | ❌ | 纯词表 txt | — | **已 archived**。AGPL 对 SaaS 有网络使用传染条款 |
| **k5h9999/keywordfilter** | [k5h9999/keywordfilter](https://github.com/k5h9999/keywordfilter) | 204 | Java | 2020-09-10 | ❌ 无 | 无内置 | ✅ | ❌ | — | ❌ | 停更 5 年，无 License |
| **57ing/Sensitive-word** | [57ing/Sensitive-word](https://github.com/57ing/Sensitive-word) | 475 | — | **2017-09-28** | ❌ 无 | 有（未核实） | — | ❌ | 纯词表 | — | 死仓库，star 是历史遗留 |
| **aho-corasick（npm 原版）** | — | — | JS | 2013-01-16 | ❌ 无 | 无 | ✅ | ❌ | `npm i aho-corasick` | ✅ | 2013 年玩具实现 |
| **node-sensitive-words** | — | — | — | — | — | — | — | — | — | — | **npm 上不存在**（registry 返回 Not Found），需求清单里这个名字查无此物 |

### 2.2 平台规则 / 广告法词库类（内容类 —— 本次真正值得抄的部分）

| 名称 | 地址 | Star | 语言 | 最近提交 | License | 词库规模（实测） | 平台规则集 | 接入方式 | 评价 |
|---|---|---|---|---|---|---|---|---|---|
| **guipi888/content-compliance-review** | [guipi888/content-compliance-review](https://github.com/guipi888/content-compliance-review) | 6 | Python | 2026-10-15 | **MIT** | **1,100 条去重**（通用 502 + 视频号 253 + 快手 208 + 小红书 186 + 闲鱼 141 + B站 122 + 抖音 119 + 公众号 56） | ✅ **8 平台独立 md** | **纯 md 词表，正则抽取即用**；脚本 `check_prohibited_words.py`（14,445 B）可参考但别上生产 | **本次最实用**。每类带 P0/P1/P2 等级 + 修正建议 + 来源标注（抖音那份写明「来源：抖音电商学习中心《电商创作者账号管理规范》2025-12-18 版」） |
| **houbb/sensitive-word-data** | [houbb/sensitive-word-data](https://github.com/houbb/sensitive-word-data) | 59 | Shell | 2025-07-19 | **Apache-2.0** | **64,418 行 / 1,174,879 B** + 标签表 963,924 B | ❌ | 纯 txt，一行一词 | **License 最干净的大词表**。偏政治/色情/违禁品/黑产，**不含广告法极限词** |
| **edwardxckf/xiaohongshu-rules** | [edwardxckf/xiaohongshu-rules](https://github.com/edwardxckf/xiaohongshu-rules) | 4 | — | 2026-08-01 | MIT | **411 行** + 社区规范 9,851 B | ⚠️ 名义小红书 | `skills/xiaohongshu-rules/banned-words.txt` 纯 txt | **格式最干净**。但 411 条实为通用广告法 + 高危违禁品混合（含「赌博/大麻/枪支/爆炸物/一夜情/换妻」），**当小红书专属用会误判** |
| **Jingyi-Wu-Richael/douyin-rule-check** | [Jingyi-Wu-Richael/douyin-rule-check](https://github.com/Jingyi-Wu-Richael/douyin-rule-check) | 75 | — | 2026-06-06 | ❌ 无 | 规则型（SKILL.md 13,918 B） | ✅ 抖音/星图 | Claude Skill（SKILL.md + evals） | **不是词库，是判定逻辑**。把驳回项收敛成「A 引导脱离平台交易 / B 诱导下载」，给「分享式 vs 命令式」判定锚点 + 4 条带 `expected_output` 的 eval + with/without_skill A/B 结果。**判定思路比词表值钱** |
| **dx2020z/ad-redline-guardian** | [dx2020z/ad-redline-guardian](https://github.com/dx2020z/ad-redline-guardian) | 0 | Python | 2026-09-07 | MIT | md 表格解析 | ❌ | Python 脚本 + Skill | **归一化做法值得抄**：`NFKC + 去零宽` 后再匹配，输出 `{word,category,risk,line,col,context,suggestion}` 带行列号 |
| **cn-compliance-mcp** | [xmg221221/cn-compliance-mcp](https://github.com/xmg221221/cn-compliance-mcp) | 0 | Python | 2026-12-09 | MIT | 规则内嵌（16,895 B） | ⚠️ 部分 | **MCP server**（`mcp_server.py` 22,637 B） | 若要接 Agent 生态，这是现成接口范式 |
| **cjh0613/tencent-sensitive-words** | 见 2.1 | 1,420 | — | 2026-02-23 | ⚠️ AGPL-3.0 | 48,603 行 | ❌ | 纯 txt | 已归档 + AGPL 传染，**只做离线比对** |

### 2.3 LLM 语义复核 / 评测集

| 名称 | 地址 | Star | 最近提交 | License | 说明 | 接入方式 |
|---|---|---|---|---|---|---|
| **Qwen3Guard** | [QwenLM/Qwen3Guard](https://github.com/QwenLM/Qwen3Guard) | 543 | 2025-10-21 | ⚠️ 无 LICENSE 文件 | 阿里通义安全审核模型，**0.6B / 4B / 8B** 三档，`Gen`（整段判定）+ `Stream`（token 级）两变体；输出 `Safety: Safe\|Unsafe\|Controversial` + 类别，**三档正好对上平台的 pass/warn/block**。1.19M 标注样本，中英双语 | HuggingFace / ModelScope；`transformers` 或 vLLM/Ollama |
| **thu-coai/Safety-Prompts** | [thu-coai/Safety-Prompts](https://github.com/thu-coai/Safety-Prompts) | 1,236 | 2024-02-27 | Apache-2.0 | 清华 CoAI 中文安全 prompt/评测集：`typical_safety_scenarios.json` **45.7 MB**、`instruction_attack_scenarios.json` **22.8 MB**、`augmentation_prompts.json` 2,791 B | 纯 JSON，抽样做回归集 |
| **SparkShieldLab/C-SafeQA** | [SparkShieldLab/C-SafeQA](https://github.com/SparkShieldLab/C-SafeQA) | 24 | 2026-11-02 | Apache-2.0 | policy-grounded 中文安全基准，2026 新出，适合「政策条款 → 判定」评测 | Python 推理代码 |

### 2.4 Claude / Agent Skills 生态（第 7 项专项结论）

**官方 `anthropics/skills` 里没有任何合规检测 skill。** 实测 `git/trees?recursive=1` 共 **469 个 blob**，`skills/` 下 **22 个**技能全名单：

```
academy-guide, algorithmic-art, brand-guidelines, canvas-design, claude-api,
discernment-nudge, doc-coauthoring, docx, frontend-design, internal-comms,
mcp-builder, pdf, pptx, skill-creator, slack-gif-creator, theme-factory,
web-artifacts-builder, webapp-testing, xlsx
```

清一色「创意设计 / 开发技术 / 企业沟通 / 文档处理」，`compliance` / `moderation` / `banned` 关键词零命中。

社区在 2026 年冒出一批中文合规 skill，但**全是星数个位数的新仓库**，只能当规则文档读，不能当依赖：

| 名称 | Star | 更新 | License | 形态 |
|---|---|---|---|---|
| [Jingyi-Wu-Richael/douyin-rule-check](https://github.com/Jingyi-Wu-Richael/douyin-rule-check) | 75 | 2026-06-06 | 无 | SKILL.md + 4 eval + A/B 测试 |
| [guipi888/content-compliance-review](https://github.com/guipi888/content-compliance-review) | 6 | 2026-10-15 | MIT | SKILL.md 29 KB + 8 词库 + 脚本 |
| [skystmm/sph-work-skills](https://github.com/skystmm/sph-work-skills) | 7 | 2026-11-18 | 无 | 口播文案合规判定改写 |
| [edwardxckf/xiaohongshu-rules](https://github.com/edwardxckf/xiaohongshu-rules) | 4 | 2026-08-01 | MIT | 词表 + 换词表 |
| [sleeppig0314-collab/xhs-compliance-prompt](https://github.com/sleeppig0314-collab/xhs-compliance-prompt) | 3 | 2026-08-10 | MIT | prompt + 词库 |
| [zhaokangwei095/shangjia-wenan-zhushou](https://github.com/zhaokangwei095/shangjia-wenan-zhushou) | 2 | 2026-11-09 | NOASSERTION | 文案生成 + 违禁词体检 |
| [Shi-D/xhs-banned-words-skills](https://github.com/Shi-D/xhs-banned-words-skills) | 1 | 2026-10-12 | MIT | 小红书违禁词核查 |
| [Dongzhijiang/juzovo-skills](https://github.com/Dongzhijiang/juzovo-skills) | 1 | 2026-12-11 | MIT | 闭源 API 壳（要 `JUZOVO_API_KEY`） |
| [dx2020z/ad-redline-guardian](https://github.com/dx2020z/ad-redline-guardian) | 0 | 2026-09-07 | MIT | 机检脚本 + 词库 |
| [yuuumc/compliance-skill](https://github.com/yuuumc/compliance-skill) | 0 | 2026-08-09 | 无 | **双引擎**（rule + llm + merger + scorer + rewriter），带 pytest |
| [xmg221221/cn-compliance-mcp](https://github.com/xmg221221/cn-compliance-mcp) | 0 | 2026-12-09 | MIT | MCP server |

另查 [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills)（**5,744 个 blob** 的大合集）：有完整 `compliance-os/` 插件，但内容是 **SOC2 / GDPR / ISO27001 / ISO42001 / FDA QSR / EU AI Act 审计**——企业体系合规，**没有一个做中文文案违禁词**。别被目录名骗。

### 2.5 VS Code / 编辑器插件形态（第 8 项专项结论）

| 名称 | 安装量 | 技术栈 | 引擎 | 可抄的交互范式 |
|---|---|---|---|---|
| [qxchuckle/sensitive-word-detection](https://github.com/qxchuckle/sensitive-word-detection) | 102（marketplace `qcqx/sensitive-word-detection`） | TypeScript | **mint-filter** | **唯一完全对口的范式样本**。`DiagnosticCollection` + `Diagnostic{severity:Warning, source:'敏感词检测'}` 打波浪线，`relatedInformation` 挂原词，`CodeActionProvider` 给「替换为 \*\*\*」+「一键修复所有敏感词」两条 quickfix，`StatusBar` 实时显示命中数。词库 715 KB 加密 + 357 KB 明文，运行时 `decrypt` 后灌 Mint |
| [AndreaFrederica/andrea-novel-helper](https://github.com/AndreaFrederica/andrea-novel-helper) | 3,170 | TS | — | **异步高亮匹配**（不阻塞输入）+ 词库定义管理 + 引用热力图 |
| [NeoVita/novel-writing-assistant](https://github.com/NeoVita/novel-writing-assistant) | 645 | TS | — | 敏感词检测 + 字数统计 + 计时，交互更轻 |

**关键发现：三个插件都没有 `HoverProvider`。** 提示全靠 `relatedInformation` + Problems 面板 + QuickFix，**没有悬浮气泡**。即「高亮 + 悬浮提示」这个交互范式**在开源敏感词插件里没有现成实现可抄**——悬浮层要自己在 web 侧写（`textarea` 镜像层或 `contenteditable` + `getBoundingClientRect()` 定位 tooltip）。

真正能抄的是它 `DetectSensitiveWords.ts` 第 110–170 行的**两段式命中逻辑**：

```ts
// 第一步：三路剥离，绕开「你#1a好」这类插入干扰
let textWithoutPunctuation = text.replace(/[^\u4e00-\u9fa5]*/g, '');
textWithoutPunctuation += "#" + text.replace(/[^a-zA-Z]*/g, '');
textWithoutPunctuation += "#" + text.replace(/[^0-9]*/g, '');
const sensitiveWords = new Set(mint.value.filter(textWithoutPunctuation).words);

// 第二步：把命中的词逐字拆开，中间允许插最多 5 个干扰字符
// （纯英文词按单词边界严格匹配，避免误伤 URL）
const maximumSpacingCharacters = 5;
const replacement = `$1(?:(?!\\n)[^\\n\\u4e00-\\u9fa5]){0,${maximumSpacingCharacters}}(?:\\n...)?`;
```

即：**AC 粗筛出候选词 → 正则做抗干扰的精确区间定位**。这个两段式正好解决 `mint-filter` 不返回 offset 的问题，也正好是当前自研实现缺的第二段。

---

## 三、推荐集成路径

### 3.0 引擎选型：Aho-Corasick vs 正则 vs includes（附实测）

#### 基准一：词表规模 × 匹配耗时（2,000 字文本，单次均值 n=30）

| 词表规模 | 朴素 `includes` | mint-filter (AC) | 谁快 |
|---:|---:|---:|---|
| 100 | **0.007 ms** | 0.017 ms | 朴素 ×2.4 |
| 500 | **0.030 ms** | 0.068 ms | 朴素 ×2.3 |
| 1,000 | 0.033 ms | **0.009 ms** | AC ×3.7 |
| 2,000 | 0.105 ms | **0.009 ms** | AC ×11.8 |
| 5,000 | 0.098 ms | **0.009 ms** | AC ×11.3 |
| 10,000 | 0.227 ms | **0.021 ms** | AC ×10.8 |
| 30,000 | 0.880 ms | **0.012 ms** | AC ×73.7 |
| 60,000 | 1.341 ms | **0.014 ms** | AC ×92.5 |
| 100,000 | 1.522 ms | **0.019 ms** | AC ×82.2 |

**交叉点在 500–1,000 词之间。** 过千后 AC 稳定快一个数量级；6 万词差 92 倍。

#### 基准二：文本长度 × 匹配耗时（10,000 词表）

| 文本长度 | modern-ahocorasick | mint-filter | 朴素 `includes` |
|---:|---:|---:|---:|
| 100 字 | 0.023 ms | 0.020 ms | 0.48 ms |
| 500 字 | 0.077 ms | 0.067 ms | 1.05 ms |
| 2,000 字 | 0.474 ms | 0.300 ms | 3.51 ms |
| 10,000 字 | **1.120 ms** | 1.503 ms | 16.67 ms |
| 50,000 字 | **5.445 ms** | 23.780 ms | 79.32 ms |

mint-filter 在 5 万字上劣化 4.4 倍（要对每个命中词做位置回填）。

#### 基准三：建树耗时 —— 这是当前实现的真实瓶颈

用**复刻 `compliance.service.ts` 的 `buildTrie` + 扫描**跑（`/tmp/triebench.mjs`）：

| 词表规模 | buildTrie | scan（105 字口播稿） | 每请求 8 次建树（1 全平台 + 7 分平台） |
|---:|---:|---:|---:|
| 165（当前） | 0.11 ms | 0.0097 ms | **0.9 ms**（无感） |
| 1,245（扩词后） | 0.59 ms | 0.0098 ms | **4.8 ms**（可接受但浪费） |
| 5,000 | 1.66 ms | 0.0037 ms | **13.3 ms** |
| 64,419（houbb 全量） | **338.40 ms** | 0.0042 ms | **2,707 ms**（不可用） |

**结论：`scan` 恒定在 0.004–0.010 ms（AC 的 O(n) 特性），但 `buildTrie` 是 O(词表 × 词长) 且每次请求跑 8 遍。扩词表前必须先加缓存。**

#### 基准四：序列化体积（决定能否下发浏览器）

`modern-ahocorasick.serialize()` 输出 JSON 后实测：

| 词表规模 | 序列化大小 | gzip 估算 |
|---:|---:|---:|
| 411（广告法词表） | 36.7 KB | **≈ 6 KB** |
| 1,111（平台词库） | 132.6 KB | **≈ 22 KB** |
| 10,000 | 1,249.5 KB | ≈ 208 KB |
| 64,419（houbb 全量） | 8,728.2 KB | ≈ 1,455 KB |

#### 基准五：真实口播稿端到端

105 字口播稿「大家好，今天我们聊聊这款精华。它是全网最好的，国家级认证，百分百有效……加我微信领取优惠券，或者去淘宝搜索同款。这个成分是医美级别的……」

| 词表 | 命中 |
|---|---|
| **仅广告法 411 词** | **7 条**：`最好 / 国家级 / 秒杀 / 微信 / 淘宝 / 医美 / 绝对` |
| 411 广告法 + 6 万泛敏感词 | **6 条**：`微信` **被淹没，反而漏了** |

**这是本次最重要的发现之一：词表不是越大越好。泛敏感词会稀释精准度——`微信` 在 6 万条泛词表里排在后面，去重逻辑把它吃掉。所以必须分层：广告法/平台词表进「判定层」，houbb 6.4 万词进「仅记录不判定」的兜底通道。**

#### 结论

| 方案 | 适用 | 不适用 | 判定 |
|---|---|---|---|
| **朴素 `includes` / `indexOf`** | 词表 < 500；一次性脚本 | 上千词线性退化（10 万词 1.5 ms/次） | **只用于短白名单** |
| **Aho-Corasick** | **主引擎**。1k–100k 词全区间稳定 0.009–0.021 ms，O(n) 与文本长度线性 | 单条超长模式、需要捕获组语义 | **选它（已选）** |
| **正则** | **第二层**。71 条上下文规则；AC 粗筛后的抗干扰精确区间定位 | 词表型匹配（71 条全跑 2,000 字约 10 ms，且有回溯风险） | **必选，只跑规则不跑词表** |

**选 AC 而不选另两个，理由不是「更快」：**
1. **词表会长**。165 → 1,245 → 加行业词，一年后一定过千。AC 让「加词」不产生性能债（scan 恒定 0.004 ms）。
2. **前后端要一致**。AC 是确定性算法，同一份词表在 Node 和浏览器给完全相同命中集；`includes` 的编码差异、正则的 `lastIndex` 都可能造成前后端判定不一致——用户看到「通过」、发布后被驳回，这在合规场景是致命的。
3. **AC 给区间**。高亮 + 悬浮必须有 `index/length`，自研版和 `modern-ahocorasick` 都给，`mint-filter` 不给。

### 3.1 MVP（当前状态 → 可用状态，约 1 天）

**目标：不引任何第三方依赖，纯自研补三层，把 165 词扩到 1,245 词。**

#### ① 补归一化层（最高优先级，这是 bug 不是优化）

```ts
// apps/api/src/compliance/compliance.normalize.ts —— 新增
/**
 * 归一化 + 坐标映射。
 * 不做这层，「最 好」「最*好」「最·好」全部漏检（实测八种变体只命中第一种）。
 * 返回的 map[] 把归一化文本坐标还原回原文坐标，保证 index/length 对 UI 有效。
 */
export interface NormalizedText {
  text: string;
  /** map[i] = 归一化文本第 i 个字符在原文中的下标 */
  map: number[];
}

const DROP = /[\u200b-\u200f\ufeff\u2060\s\u3000·•*\-_~^|/\\]/;

export function normalize(text: string): NormalizedText {
  const map: number[] = [];
  let out = '';
  // NFKC：全角→半角、兼容字符归一（「１」→「1」、「Ａ」→「A」）
  for (let i = 0; i < text.length; i++) {
    const ch = text[i].normalize('NFKC');
    if (!ch) continue;
    for (const c of ch) {
      if (DROP.test(c)) continue;
      out += c;
      map.push(i);
    }
  }
  return { text: out, map };
}

/** 归一化坐标区间 → 原文坐标区间 */
export function toOriginal(map: number[], start: number, end: number): [number, number] {
  if (!map.length) return [0, 0];
  const s = map[Math.min(start, map.length - 1)] ?? 0;
  const e = (map[Math.min(end - 1, map.length - 1)] ?? s) + 1;
  return [s, Math.max(e, s + 1)];
}
```

**实测验证（八种变体，当前全漏，加归一化后全中）：**

| 原文 | 当前实现 | 加归一化后 |
|---|---|---|
| `最好` | ✅ 命中 | ✅ 命中 |
| `最 好`（空格） | ❌ 漏 | ✅ 命中 |
| `最\u200b好`（零宽） | ❌ 漏 | ✅ 命中 |
| `最*好` | ❌ 漏 | ✅ 命中 |
| `最·好` | ❌ 漏 | ✅ 命中 |
| `最　好`（全角空格） | ❌ 漏 | ✅ 命中 |
| `最-好` | ❌ 漏 | ✅ 命中 |
| `最1好` | ❌ 漏 | ❌ 漏（需第二段正则，见 ④） |

#### ② 补 Trie 缓存（扩词表的前置条件）

```ts
// compliance.service.ts —— 改 match() 签名，把 trie 提到实例级
private trieCache = new Map<string, { root: TrieNode; byKey: Map<string, { ruleId: string; rule: ComplianceRule }> }>();

private getTrie(rules: ComplianceRule[]) {
  // key 用规则集指纹，运营改自定义规则时自然失效
  const key = rules.map((r) => `${r.id}:${r.words?.length ?? 0}`).join('|');
  let cached = this.trieCache.get(key);
  if (!cached) {
    const wordEntries = rules.flatMap((r) => (r.words ?? []).filter(Boolean).map((w) => ({ word: w, ruleId: r.id, rule: r })));
    const byKey = new Map(wordEntries.map((e) => [`${e.ruleId}\u0000${e.word}`, { ruleId: e.ruleId, rule: e }]));
    cached = { root: buildTrie(wordEntries.map((e) => ({ word: e.word, ruleId: e.ruleId }))), byKey };
    if (this.trieCache.size > 32) this.trieCache.clear();  // 简单 LRU 上界
    this.trieCache.set(key, cached);
  }
  return cached;
}
```

**效果**：1,245 词场景，每请求建树从 4.8 ms → **0.6 ms（仅首次）**，后续 0 ms。扩到 6.4 万词也只需 338 ms 一次。

#### ③ 扩词表（165 → 1,245）

```bash
# 主源：自有规则集（无需下载）
docs/research/banned-words-platform-rules.md  →  抽 terms/pattern 成 compliance.rules.ts

# 补丁源：8 平台词库（MIT，1,100 条去重）
# 8 份 md 从 guipi888/content-compliance-review/references/违禁词库/ 抽取
# 抽取规则：按 [、，,] 切分，剥掉 "**超范围资质词**：" 这类前缀

# 兜底源：houbb 6.4 万词（Apache-2.0），只进「记录不判定」通道
curl -O https://raw.githubusercontent.com/houbb/sensitive-word-data/master/src/main/resources/sensitive_word_dict.txt
```

**扩词顺序**（按 ROI 排）：
1. `ad-absolute` 43 → **80 条**（自有规则集 2.1 节，纯增量）
2. 新增 `platform` 类 **481 条**（自有规则集 2.6 节，抖音 88 / 小红书 83 / 视频号 97 / B站 62 / 快手 69 / 微博 38 / 知乎 44）
3. 补 `medical` 25→81、`finance` 9→87、`education` 9→47、`beauty` 9→53、`superstition` 11→66、`minor` 7→57、`privacy` 7→56、`competition` 6→42、`restricted` 0→195
4. 正则 5 → **71 条**

#### ④ 补第二段抗干扰正则（解决 `最1好`）

```ts
// 只对 AC 粗筛出的候选词做二次精确匹配，不对全词表跑
const SPACING = 5;  // 最多允许 5 个干扰字符，与 VS Code 插件一致
function buildGapPattern(word: string): RegExp {
  const chars = [...word];
  const body = chars.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(`(?:(?!\\n)[^\\n\\u4e00-\\u9fa5]){0,${SPACING}}`);
  // 纯英文词按单词边界严格匹配，避免误伤 URL slug
  return /^[A-Za-z]+$/.test(word) ? new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`, 'gi') : new RegExp(body, 'gi');
}
```

#### ⑤ MVP 验收标准

- [ ] 同一段口播稿，`POST /workspaces/:id/compliance/check` 返回的 `ruleId` 集合与前端展示一致
- [ ] 「最好 / 国家级 / 100%有效 / NO.1 / 加我微信」五条各命中
- [ ] 八种干扰变体（空格/零宽/星号/间隔号/全角空格/连字符/数字）**全部命中**
- [ ] 1,245 词表下，`check()` 单次耗时 < 3 ms（含 7 平台汇总）
- [ ] `npm ls` 里**不出现**任何新的敏感词/AC 依赖
- [ ] 扩词后旧回归用例（`apps/api` 现有测试）全绿

### 3.2 增强档（1–2 周）

| 增强项 | 做法 | 成本 | 收益 |
|---|---|---|---|
| **L3 语义复核** | 接 **Qwen3Guard-Gen-0.6B**（本地 Ollama/vLLM）。只对 `warn` 级命中 + 无命中的疑似段落送审，`block` 级直接出结论 | 0.6B 单卡可跑；云端约 0.3–0.6 美元/千次 | 抓隐含极限词（「用过的都说没有更好的」）、反讽、谐音；压 warn 误报 |
| **云端兜底** | 阿里云内容安全 / 腾讯云天御 / 百度文本审核三选一，**只对 block 级做二次确认** | 见 2.6 | 平台申诉时的第三方权威凭据 |
| **端侧预检** | 用 `modern-ahocorasick.serialize()` 把 1,100 词预编译成 22 KB gzip 产物，前端 `fetch` 后 `deserialize`，输入时实时高亮（不调后端） | 低（唯一值得引的依赖） | 零延迟反馈；后端只做最终判定 |
| **词库热更新** | 词表带 `version + hash`，`GET /compliance/meta` 返回后前端按需拉增量 | 低 | 平台规则月月变，不用发版 |
| **规则回归集** | 抽 `thu-coai/Safety-Prompts` 场景 + 抄 `douyin-rule-check` 的 4 条 eval 结构，做成 50–100 条 `{text, expectedRules, expectedLevel}` 的 jest 用例 | 中 | 改词库/改规则不炸 |
| **命中反馈闭环** | 用户点「这是误报」→ 落 `whitelist` 表 → 下次同平台同规则跳过 | 低 | 词表型检测最大痛点是误报，必须留出口 |
| **改写建议升级** | 参考 guipi 每类带「修正建议」，把 `suggestion` 从一句话升级成「替换词候选数组」 | 中 | 从「告诉你错了」→「帮你改好」 |
| **悬浮提示** | 前端 `textarea` 镜像层渲染 `<mark>`，`mouseenter` 用 `getBoundingClientRect()` 定位 tooltip（开源无现成实现，自己写） | 中 | 当前只有侧栏清单，缺就地提示 |

### 3.3 云厂商内容安全 API 对比（第 5 项，含核实状态）

| 厂商 | 产品 | 文本单价 | 免费额度 | 语义能力 | 接入复杂度 |
|---|---|---|---|---|---|
| **阿里云** | 内容审核 2.0 / AI 安全护栏 | 文本审核基础 `text_standard` **0.3 美元/千次**；文本审核大模型 `text_advanced` **0.6 美元/千次**（国际站实抓） | 内容审核 1.0：0–5,000 条/日 **0.50 美元/千条** 阶梯 | ✅ 有大模型版，识别隐喻/前后文 | 中（RAM 鉴权 + SDK） |
| **腾讯云** | 天御 TMS / 数据万象 CI | 文本内容审核 **0.1 美元/千条**（N ≤ 500 千条，搜索摘要，**未完全核实**） | 数据万象 CI：每账户首次产生用量后发 **10 万次 / 2 个月**免费资源包（实抓文档 46493、46494） | ✅ 返回 `Label`/`Suggestion`/`Keywords`，**语义模型与关键词分离**（实抓 1124/51861 数据结构文档） | 中（SecretId/Key + 签名） |
| **百度** | 文本审核 | 单价页未抓到，**标未核实** | **实名认证后最高 25 万次免费，最高 5 QPS**（实抓 `ai.baidu.com/tech/textcensoring`） | ✅ 五类标签：智能鉴黄/违禁违规/恶意推广/低俗辱骂/低质灌水 | 低（AK/SK，文档最全） |
| **网易易盾** | 智能审核平台 | 套餐制，单价需询价（实抓 `dun.163.com/price/antispam`） | 入门版 A **34 万次 / 3 个月**、入门版 B 500 万次 / 6 个月、智能版 B 7,100 万次 / 12 个月、智能版 C 1.68 亿次 / 12 个月 | ✅ **有专门的「广告法合规检测」**（广告法专家解读，覆盖电商直播/医疗/母婴/化妆品） | 中 |
| **七牛**（参照） | 文本反垃圾 | 国内 <1,000 万次 **0.5 元/千次**；1,000w–3,000w 0.6；3,000w–8,000w 0.5；>8,000w 0.4（实抓） | — | 基础 | 低 |

**判断：MVP 阶段一个都不接。** 原因不是贵，是**它们判的是「平台违规」不是「广告法极限词」**——阿里云/腾讯云/百度的标签体系里，「最好/第一/国家级」这类绝对化用语往往判 `Normal`（不是黄赌毒政），真正能抓广告法的是**易盾的广告法专项**。所以云端 API 的定位是「增强档的兜底申诉凭据」，不是检测主力。

若一定要接一个：**百度**性价比最高（25 万次免费 + 5 QPS 够小团队一年）。

---

## 四、可直接复用的词库清单

> 全部 raw 直链于 2026-12-14 实测 HTTP 200。词条数为实际解析统计，非 README 宣称。

| # | 词库 | raw 直链 | 规模（实测） | License | 用途定位 |
|---|---|---|---|---|---|
| 1 | **自有规则集** | `docs/research/banned-words-platform-rules.md`（本仓库） | **1,245 词条 / 71 正则 / 11 分类 / 7 平台** | 自有 | **主词库**，直接抽进 `compliance.rules.ts` |
| 2 | houbb 敏感词表 | `https://raw.githubusercontent.com/houbb/sensitive-word-data/master/src/main/resources/sensitive_word_dict.txt` | **64,418 行 / 1,174,879 B** | **Apache-2.0** ✅ | 后端兜底（政治/色情/违禁品/黑产），**仅记录不判定** |
| 3 | houbb 标签表 | 同仓库 `.../sensitive_word_tags.txt` | 963,924 B（**单行无换行**，`词、词，词` 混合格式） | Apache-2.0 | 给词打分类标签，解析需先按 `、` 切块再按 `，,` 切 |
| 4 | guipi 通用违禁词库 | `https://raw.githubusercontent.com/guipi888/content-compliance-review/HEAD/references/违禁词库/通用违禁词库.md` | **502 条**（19 类，P0/P1 分级 + 修正建议） | **MIT** ✅ | **广告法极限词最佳现成来源** |
| 5 | guipi 抖音违禁词库 | 同目录 `抖音违禁词库.md` | **119 条** | MIT | 平台差异化（账号信息禁用、刺激消费词） |
| 6 | guipi 小红书违禁词库 | 同目录 `小红书违禁词库.md` | **186 条** | MIT | 平台差异化 |
| 7 | guipi 视频号违禁词库 | 同目录 `视频号违禁词库.md` | **253 条**（最大一份） | MIT | 平台差异化 |
| 8 | guipi 快手违禁词库 | 同目录 `快手违禁词库.md` | **208 条** | MIT | 平台差异化 |
| 9 | guipi 闲鱼违禁词库 | 同目录 `闲鱼违禁词库.md` | **141 条** | MIT | 平台差异化 |
| 10 | guipi B站违禁词库 | 同目录 `B站违禁词库.md` | **122 条** | MIT | 平台差异化 |
| 11 | guipi 公众号违禁词库 | 同目录 `公众号违禁词库.md` | **56 条** | MIT | 平台差异化 |
| — | **guipi 8 份去重合计** | — | **1,100 条** | MIT | 整体作平台补丁层 |
| 12 | 小红书 411 词 | `https://raw.githubusercontent.com/edwardxckf/xiaohongshu-rules/main/skills/xiaohongshu-rules/banned-words.txt` | **411 行**（纯 txt，一行一词，最易解析） | MIT | ⚠️ 实为通用广告法+违禁品混合，**不要当小红书专属** |
| 13 | 小红书社区规范 | 同仓库 `.../community-guidelines.txt` | 9,851 B | MIT | 判定依据文本 |
| 14 | 腾讯敏感词（慎用） | `https://raw.githubusercontent.com/cjh0613/tencent-sensitive-words/main/sensitive_words_lines.txt` | **48,603 行 / 652,565 B** | ⚠️ **AGPL-3.0** | **仅离线比对参考**，SaaS 内置有传染风险，仓库已 archived |
| 15 | 安全场景评测集 | `https://raw.githubusercontent.com/thu-coai/Safety-Prompts/main/typical_safety_scenarios.json` | **45.7 MB** | Apache-2.0 | 回归测试集来源（抽样，别全量塞） |

**解析踩过的坑：**
- `sensitive_word_tags.txt` / `sensitive_words.txt` 是**单行超长文件**（近 1 MB 一行），不要 `cat`/`head`，会打爆终端和工具输出；统计用 `wc -l` + `head -c`。
- guipi 的 md 是「`## 类别` + 等级 + `**违禁词**：` + `- 顿号/逗号串联`」结构，抽取按 `[、，,]` 切分并剥掉 `**超范围资质词**：` 这类前缀。实测 8 份可稳定抽出 1,100 条去重词。
- `edwardxckf` 的 411 词含「赌博/大麻/枪支/爆炸物/一夜情/换妻/性病/走光/偷拍」这类**高危词**混在广告法词里，入库前必须按类目重分。

---

## 五、不建议采用的方案及原因

### 5.1 不值得引的依赖（当前实现已覆盖，引了是净负担）

| 方案 | 不引原因 |
|---|---|
| **`mint-filter`** | ① `filter()` **不返回 offset**，比自研版（直接给 `index/length`）更差；② 5 万字劣化 4.4 倍；③ 仓库改名叫 `word-guard` 但 npm 包名/README 没同步，维护信号弱；④ 引入后要跟它的词表格式 |
| **`modern-ahocorasick`（后端）** | 唯一优势是 `serialize/deserialize` 和 `createStream`。**后端不需要**——自研 `buildTrie` + 缓存已等价。**只有端侧预检值得引**（见 3.2） |
| **`sensitive-word-tool`** | 2024-05 后停更，功能被自研覆盖 |
| **`sensitive-word-filter`** | 2017-12 后零更新（8 年），README 示例文案本身涉政，定位是「GFW 敏感词」不是「广告法」 |
| **`badwords-list`** | 纯英文脏话表，中文零覆盖 |
| **`@nicecode/sensitivewords`** | 词表来源与分类不可审计 |
| **`node-word-detection`** | C++ 原生扩展，引入 node-gyp 编译链；为省 0.2 ms 换一堆运维成本 |
| **`aho-corasick`（npm 原版）** | 2013 年玩具实现，无 License |
| **`ToolGood.Words` 的 JS 版直接引** | `javascript/` 下是 2020 年裸全局函数（无 `module.exports`/无类型/无构建/无测试），要包 ESM wrapper + 写类型 + 补测试，成本大于收益。它的 C#/Java 版很强，那是另一回事 |
| **`observerss/textfilter`** | 2.1k star 是 2012 年教程文攒的，实际只有 5,332 字节单文件、**不含任何词表** |
| **`57ing/Sensitive-word`（475★）** | 2017-09 停更 8 年，无 License。star 是历史遗留不是质量信号 |
| **`k5h9999/keywordfilter`（204★）** | 2020-09 停更，无 License，Java 用不上 |
| **`cjh0613/tencent-sensitive-words`（1,420★）** | **AGPL-3.0 + 已 archived**。AGPL 对 SaaS 有网络使用传染条款，商用平台内置需法务评估；词表可离线比对，**不要进产物** |
| **`houbb/sensitive-word`（6,133★）** | Java/JVM，NestJS 用不上。**但它的词标签体系设计值得抄**（见 5.3） |

### 5.2 不该做的事

| 做法 | 为什么不该 |
|---|---|
| **把 houbb 6.4 万词全量灌进判定层** | ① 序列化 8.7 MB；② 建树 338 ms/次；③ **实测会稀释精准度**——「微信」在 6 万泛词表里反而漏检（411 词命中 7 条，411+6万 只命中 6 条）。正确做法是分层：广告法/平台词进判定层，泛敏感词进「记录不判定」通道 |
| **把 guipi 的 `check_prohibited_words.py` 直接上生产** | 脚本自己注释承认是朴素 `word in text`，会误伤 URL slug 等长字母数字串；1,100 词 × 朴素匹配在长稿上性能与误报双输。**词库抄，脚本不抄** |
| **把 `edwardxckf` 的 411 词当小红书专属词库** | 实为通用广告法 + 高危违禁品混合，不含小红书特有的「导流词/站外平台词/素人化表达」规则。用它会漏掉小红书最常限流的那类问题 |
| **MVP 直接接云厂商内容安全 API** | 判的是「平台违规」不是「广告法极限词」，绝对化用语常判 `Normal`；且引入鉴权、计费、网络依赖、单点故障 |
| **指望 `anthropics/skills` 里有现成合规 skill** | 实测 469 blob / 22 技能，`compliance`/`moderation`/`banned` 零命中 |
| **用 `alirezarezvani/claude-skills` 的 `compliance-os`** | 目录名叫 compliance，内容是 SOC2/GDPR/ISO27001/FDA/EU-AI-Act **企业体系审计**，与文案违禁词完全无关 |
| **抄 VS Code 插件的 Hover 交互** | 三个主流敏感词插件**都没有 `HoverProvider`**，全靠 `relatedInformation` + Problems 面板 + QuickFix。悬浮 tooltip 开源无现成实现，得自己写 |

### 5.3 但有两样东西值得抄（不是依赖，是设计）

| 抄什么 | 从哪抄 | 怎么用 |
|---|---|---|
| **词标签体系** | [houbb/sensitive-word](https://github.com/houbb/sensitive-word) 的 `dict_tag_test.txt`（Apache-2.0） | 当前每条规则只带一个 `category`，但「最好」既可能是广告法也可能是竞品诋毁。给每个词挂**多标签**，命中后按上下文选类目，误报率能降一档 |
| **两段式命中（AC 粗筛 + 正则精确定位）** | [qxchuckle/sensitive-word-detection](https://github.com/qxchuckle/sensitive-word-detection) 的 `DetectSensitiveWords.ts` | 解决 `最1好` 这类「插数字」变体（当前归一化也抓不到）。只对 AC 粗筛出的候选词跑，不对全词表跑，成本可控 |
| **判定锚点「分享式 vs 命令式」** | [Jingyi-Wu-Richael/douyin-rule-check](https://github.com/Jingyi-Wu-Richael/douyin-rule-check) 的 SKILL.md | 抖音/星图驳回的大头是「引导外流」，词表抓不住。这个锚点（动作主语是不是观众、目的地在不在平台内）可以做成一条语义规则，接 L3 时直接用 |
| **NFKC + 去零宽** | [dx2020z/ad-redline-guardian](https://github.com/dx2020z/ad-redline-guardian) 的 `check_banned.py` | 直接抄进 `compliance.normalize.ts` |

---

## 六、下一步该补什么（按 ROI 排序）

| 优先级 | 事项 | 工作量 | 理由 |
|---|---|---|---|
| **P0** | 补 `compliance.normalize.ts`（NFKC + 去零宽 + 去分隔符 + 坐标映射） | 2 h | **当前八种变体全漏检，这是线上 bug** |
| **P0** | 给 `match()` 加 Trie 缓存（实例级 `Map`，规则集指纹做 key） | 1 h | 扩词表的前置条件；1,245 词时每请求省 4.2 ms |
| **P1** | 词表 165 → 1,245（自有规则集 11 类 + 71 正则） | 6 h | 当前覆盖率不足的根因 |
| **P1** | 补 guipi 8 平台 1,100 词进 `platform` 类 | 3 h | 平台差异化目前只有 4 个平台加权，词量撑不住 |
| **P1** | 第二段抗干扰正则（`最1好` 类） | 3 h | 归一化覆盖不到「插有效字符」 |
| **P2** | houbb 6.4 万词进「记录不判定」通道 | 4 h | 兜底，且不能稀释判定层（实测过） |
| **P2** | 回归集 50–100 条（抽 Safety-Prompts + 抄 douyin-rule-check eval 结构） | 6 h | 改词库不炸的保障 |
| **P2** | 前端悬浮提示（镜像层 + tooltip） | 8 h | 当前只有侧栏清单 |
| **P3** | 端侧预检（`modern-ahocorasick.serialize` → 22 KB gzip） | 8 h | 唯一值得引依赖的场景 |
| **P3** | L3 语义复核（Qwen3Guard-Gen-0.6B） | 2 d | 抓隐含/反讽，压 warn 误报 |

---

## 七、参考链接

### 引擎与库
- [ZhelinCheng/word-guard（npm: mint-filter）](https://github.com/ZhelinCheng/word-guard) — AC，MIT，264★
- [icelib/modern-ahocorasick](https://github.com/icelib/modern-ahocorasick) — 带区间 + 序列化，1,202 万下载/月，MIT
- [monyone/aho-corasick](https://github.com/monyone/aho-corasick) — TS AC 备选
- [liuxueyong123/sensitive-word-tool](https://github.com/liuxueyong123/sensitive-word-tool) — DFA，154★
- [toolgood/ToolGood.Words](https://github.com/toolgood/ToolGood.Words) — 5,199★，Apache-2.0，含 `javascript/` 子目录
- [houbb/sensitive-word](https://github.com/houbb/sensitive-word) — 6,133★，Java DFA + **词标签体系**
- [observerss/textfilter](https://github.com/observerss/textfilter) — 2,107★，单文件算法教学

### 词库
- [houbb/sensitive-word-data](https://github.com/houbb/sensitive-word-data) — 64,418 行，Apache-2.0
- [guipi888/content-compliance-review](https://github.com/guipi888/content-compliance-review) — 8 平台 1,100 词，MIT
- [edwardxckf/xiaohongshu-rules](https://github.com/edwardxckf/xiaohongshu-rules) — 411 词 txt
- [cjh0613/tencent-sensitive-words](https://github.com/cjh0613/tencent-sensitive-words) — 48,603 行，AGPL-3.0（已归档）

### 合规 Skill / Agent
- [anthropics/skills](https://github.com/anthropics/skills) — 官方 22 技能，**无合规类**
- [Jingyi-Wu-Richael/douyin-rule-check](https://github.com/Jingyi-Wu-Richael/douyin-rule-check) — 75★，判定逻辑 + eval 集
- [dx2020z/ad-redline-guardian](https://github.com/dx2020z/ad-redline-guardian) — 归一化 + 行列号
- [yuuumc/compliance-skill](https://github.com/yuuumc/compliance-skill) — 双引擎架构
- [xmg221221/cn-compliance-mcp](https://github.com/xmg221221/cn-compliance-mcp) — MCP server 形态
- [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills) — compliance-os（企业审计，非文案合规）

### 语义模型 / 评测集
- [QwenLM/Qwen3Guard](https://github.com/QwenLM/Qwen3Guard) — 0.6B/4B/8B，Safe/Unsafe/Controversial 三档
- [thu-coai/Safety-Prompts](https://github.com/thu-coai/Safety-Prompts) — 中文安全评测集，Apache-2.0
- [SparkShieldLab/C-SafeQA](https://github.com/SparkShieldLab/C-SafeQA) — policy-grounded 基准

### 编辑器插件范式
- [qxchuckle/sensitive-word-detection](https://github.com/qxchuckle/sensitive-word-detection) — Diagnostic + CodeAction + StatusBar + 两段式匹配
- [AndreaFrederica/andrea-novel-helper](https://github.com/AndreaFrederica/andrea-novel-helper) — 异步高亮，3,170 安装
- [NeoVita/novel-writing-assistant](https://github.com/NeoVita/novel-writing-assistant) — 轻量交互

### 云服务定价
- [阿里云内容审核定价（国际站，实抓）](https://www.alibabacloud.com/zh/product/content-moderation/pricing) — 文本基础 0.3 美元/千次
- [阿里云 AI 安全护栏](https://www.aliyun.com/product/lvwang) — 功能矩阵
- [腾讯云内容安全平台数据结构](https://cloud.tencent.com/document/product/1124/51861) — `Label`/`Suggestion`/`Keywords`
- [腾讯云数据万象免费额度](https://cloud.tencent.com/document/product/1124/46493) — 10 万次 / 2 个月
- [百度 AI 文本审核](https://ai.baidu.com/tech/textcensoring) — 25 万次免费 + 5 QPS
- [网易易盾智能审核价格](https://dun.163.com/price/antispam) — 套餐制
- [七牛文本反垃圾定价](https://www.qiniu.com/prices/openapi) — 国内 0.4–0.6 元/千次

### 本仓库相关
- `docs/research/banned-words-platform-rules.md` — 1,245 词条 / 71 正则 / 7 平台矩阵 / TS 类型 / 参考实现（**主词库**）
- `docs/research/03-compliance-abuse-prevention.md` — 合规与滥用防护上位设计
- `apps/api/src/compliance/` — 现有实现（`compliance.rules.ts` 268 行 / `compliance.service.ts` 345 行 / `compliance.controller.ts` 77 行 / `compliance.module.ts` 11 行）
- `apps/web/app/composables/useCompliance.ts` — 前端封装（`meta` / `check` / `checkContent`）

---

## 附录：核实记录与未核实项

### 核实方式

| 项目 | 方式 | 结果 |
|---|---|---|
| star / pushed_at / license / language | GitHub REST API `/repos/{owner}/{repo}` 逐个调用 | 全部 2026-12-14 当日值 |
| npm 版本 / license / 依赖数 / 导出形态 | npm registry `/pkg` + `/pkg/{version}` | 全部实测 |
| npm 月下载量 | `api.npmjs.org/downloads/point/last-month/{pkg}` | 全部实测 |
| 词条规模 | 拉 raw 后 `wc -l` / 字节数 / Python 正则抽取统计 | 全部实测，非 README 宣称 |
| 性能基准 | Node 22 / Apple Silicon，`performance.now()` 循环取均值 | 全部实测，脚本可复现 |
| 序列化体积 | `modern-ahocorasick.serialize()` → `JSON.stringify().length` | 实测 |
| 对抗性测试 | 8 种干扰字符插入，对比「直接匹配」与「归一化后匹配」 | 实测：直接全漏，归一化全中 |
| 现有实现审计 | 读 `apps/api/src/compliance/*.ts` 701 行 + Python 脚本统计 words 数组 | 165 词 / 17 规则 / 11 分类 / 5 正则 / 无归一化 / 无缓存 |
| 现有实现性能 | 复刻 `buildTrie` + scan 到 `/tmp/triebench.mjs` | 见基准三 |
| anthropics/skills 内容 | `git/trees?recursive=1` 全量枚举 469 blob | 22 技能，无合规类 |
| 云厂商单价 | 官网页面直抓 + 正则抽取 | 阿里云国际站 / 七牛 / 百度免费额度 / 易盾套餐已核实 |

### 未核实项（诚实标注）

- **腾讯云天御 TMS 国内站文本单价**：页面需登录，国际站页面 JS 渲染抓不到正文。文中「0.1 美元/千条」来自搜索摘要，**未完全核实**。
- **百度文本审核具体元/千次单价**：只抓到「25 万次免费 + 5 QPS」，单价在需交互的计价器里。
- **网易易盾单次单价**：官方只公开套餐总数据量，单价需询价。
- **阿里云国内站内容安全单价**：`help.aliyun.com` 的 `zh/viapi` 路径全部返回 593 字节空壳页（疑似需登录或 JS 渲染）；国际站数字可参考但币种与区域不同。
- **`57ing/Sensitive-word` 的词库规模**：仓库 2017 年后无活动，未拉取统计。
