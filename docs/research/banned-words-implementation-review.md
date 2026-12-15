# 违禁词检测 · 独立复核报告

> 复核对象：`apps/api/src/compliance/*` + `apps/web/app/components/CompliancePanel.vue` + `apps/web/app/composables/useCompliance.ts`
> 复核方式：冻结快照 → 独立编译 → 离线 harness 逐条复现，**未修改任何源码**
> 对照文档：[banned-words-implementation.md](banned-words-implementation.md)
> 报告日期：2026-12-15

---

## 零、先说结论

**架构是对的，词库和边界处理是错的。**

AC 自动机 + 归一化 + 抗干扰层这套骨架，性能与命中能力都达到了设计目标：1600 字全平台检测 5.1ms，六种拆字变体全中，代理对坐标不偏。这部分不用动。

问题全部集中在**判定语义**上，而且是同一个病根的两个症状：

| 症状 | 本质 | 后果 |
|---|---|---|
| **误报**（干净稿件被 block） | 词表收了大量多义词，没有上下文判断 | 医疗/科技/金融科普稿被判 `blocked`，用户第一件事是关掉这个功能 |
| **漏检**（真违规放过） | 归一化只做 NFKC，不做繁简；抗干扰层被短路 | 繁体稿、拆字稿、同篇混写变体全部漏 |

误报比漏检更致命。这套功能的定位是「发之前自查」——漏检用户看不出来（他本来就不知道有风险词），误报用户立刻能看出来，而且会认为整个功能不可信。

按严重度排序，**上线前必须处理的 4 条 P0**：

1. `gapPattern` 把中文标点当合法间隔 → `这病根，治不好` 被判 `blocked`（误报，实测复现）
2. 繁简不归一 → `最優`/`頂級`/`國家級`/`微信號`/`賭博`/`冠軍` 全部 `pass`（漏检，实测复现）
3. 词表多义词 block 级误报 → `抗生素`/`跑分`/`荐股`/`冠军`/`天花板`/`首个`/`无敌`/`独家`（误报，实测复现）
4. `trieCache` 指纹不含词内容 → 运营改词后旧词继续命中、新词不生效（静默错误）

**关于复核期间的代码变动**：复核开始时快照是 23:56，期间 `compliance.rules.ts` 在 00:07:31、`compliance.service.ts` 在 00:08:16 各被改过一次。本报告的**行号以 00:08 快照为准**，改动内容单列在第一节。凡标「已修复」的项，我都在新快照上重新跑过确认。

---

## 一、复核期间被修掉的问题（不作为缺陷列出）

这两次改动修掉了我首轮发现的 5 个问题，记在这里避免重复讨论：

| 项 | 改动 | 复验结果 |
|---|---|---|
| 序数词系统性误报 | `pattern-rank` 加右边界 `(?!年\|次\|天\|批\|季\|届\|步\|层\|章\|页\|条\|段\|部\|集\|期\|轮\|名\|时间\|阶段)`（`compliance.rules.ts:293`） | `第一步`/`第一集`/`第一时间`/`第一次`/`第一名`/`第一年`/`第一天` 全部 `pass` ✅ |
| 天气/温度类误报 | `ad-absolute` 删掉 `最高`/`最大`/`最低` 三词（73 → 70 词，`compliance.rules.ts:73`） | `最大的问题是时间` 从 `blocked` 变 `pass`；`最高气温35度` 从 `blocked` 降为 `review` ✅ |
| 「最好的情况」类误报 | `pattern-superlative-plain` 加负向前瞻 `(?!的?(?:情况\|时候\|话\|可能\|程度\|限度))`（`compliance.rules.ts:285`） | 部分生效，**但被词表短路**，见缺陷 11 ⚠️ |
| `扣1` 单独误报 | `pattern-contact-cta` 收紧为 `扣\s*1[^。！？\n]{0,12}(?:拉\|进\|群\|私\|领\|发你\|加你)`（`compliance.rules.ts:359`） | `扣1` 单独 `pass` ✅ **但收紧过度**，见缺陷 10 ⚠️ |
| 法条列举误报 | 新增 `isNormativeCitation()`（`compliance.service.ts:251-261`），命中项前后 60 字内有法规词且处于顿号列举中 → block 降 warn | `广告法禁止使用国家级、最高级、最佳等用语` 从 `blocked` 变 `review` ✅ |
| 引用降级分档 | `isQuotedCitation` 命中后再分：批评类词（违反/违法/辟谣/打假/套路/话术/处罚/查处）→ `info`；中性转述（宣传/声称）→ `warn`（`compliance.service.ts:355-367`） | `有商家宣传「保证有效」，这违反广告法` 从 `blocked` 变 `pass`（hit 为 info）✅ |

> 注意：`isNormativeCitation()` 是**这次新加的，文档里完全没写**。`banned-words-implementation.md` 只描述了 `isQuotedCitation` 的两条件，没提第三道降级闸。文档需要补。

---

## 二、P0 缺陷（上线前必须修）

### 缺陷 1 — `gapPattern` 把中文标点当合法间隔，跨句拼词

**位置**：`apps/api/src/compliance/compliance.normalize.ts:68`

```ts
const body = chars.map(esc).join(`[^\\u4e00-\\u9fa5\\n]{0,${maxGap}}`);
```

间隔字符类是「非汉字、非换行」，**句号、逗号、感叹号、问号、分号、冒号、引号、顿号全在里面**。于是「根」和「治」隔着句号也能拼成 `根治`。

**实测**（`platforms: ['douyin']`）：

| 输入 | 判定 | 命中 |
|---|---|---|
| `这病根，治不好` | **blocked** | `ad-absolute「根,治」@2+3` |
| `根。治不好` | **blocked** | `ad-absolute「根。治」@0+3` |
| `根！治不好` | **blocked** | `ad-absolute「根!治」@0+3` |
| `最。好` | **blocked** | `ad-absolute「最。好」@0+3` |
| `百分，百试百灵` | **blocked** | `ad-absolute「百分,百」@0+4` |
| `这产品最，好吧` | **blocked** | `ad-absolute「最,好」@3+3` |

`这病根，治不好` 是一句完全正常的口语（「病根」+ 逗号 + 「治不好」），被判必拦。这是**这套系统最严重的一类误报**——它不像多义词那样能用「删词」解决，只要用户在一个词的中间断句就会中。

**修法**：间隔字符类必须排除标点。最小改动是把 `[^\u4e00-\u9fa5\n]` 改成只允许「真正的干扰符」：

```ts
// 只允许空白、零宽、常见分隔符作为词内间隔，标点一律不算
const GAP = '[\\s\\u200b-\\u200f\\u2060\\ufeff·•*\\-_~^|/\\\\]{0,maxGap}';
```

但更稳妥的做法是**反向定义**：`gapPattern` 的间隔只接受归一化后仍会残留的字符（即 `DROP` 里没删掉的那些），标点不在其中。这样归一化和抗干扰层的字符集天然一致。

---

### 缺陷 2 — 繁简不归一，繁体稿全漏

**位置**：`apps/api/src/compliance/compliance.normalize.ts:33`

```ts
const normalized = ch.charCodeAt(0) >= 0xd800 && ch.charCodeAt(0) <= 0xdbff
  ? ch + (src[i + 1] ?? '')
  : ch.normalize('NFKC');
```

`NFKC` 只做兼容字符归一（全角→半角、`㈱`→`(株)`），**不做繁简转换**。词表里全是简体，繁体写法逐字不匹配。

**实测**（全部 `pass`，`platforms: []` 即全平台并集）：

| 输入 | 期望 | 实测 |
|---|---|---|
| `最優` | blocked | **pass** |
| `頂級` | blocked | **pass** |
| `國家級` | blocked | **pass** |
| `微信號` | blocked（导流） | **pass** |
| `賭博` | blocked | **pass** |
| `冠軍` | blocked | **pass** |
| `絕對安全` | blocked | **pass** |
| `保證有效` | blocked | **pass** |

唯一能命中的繁体是「繁简同形」的字（`治愈` 的「愈」两体一致），这恰好说明问题不在正则而在字符集。

港澳台创作者、海外华语账号写繁体是常态，这条不是边角 case。

**修法**：`normalize()` 里在 NFKC 之前加一次繁→简映射。不要引 `opencc` 这种重依赖，词表只有 558 个词条，**只需要把词表里出现过的字做映射**——从词表反推字集，几百个字一张表，`Map<string,string>` 查表，零依赖、零运行时成本。映射后 `map[]` 照旧指回原下标，坐标不受影响。

---

### 缺陷 3 — 词表混入多义词，block 级误报

**位置**：`apps/api/src/compliance/compliance.rules.ts:68`（`ad-absolute`）、`:84`（`medical-efficacy`）、`:99`（`finance-promise`）、`:155`（`minor-protection`）、`:182`（`privacy-contact`）

文档第二节自己立了规矩：

> 「`最`、`第一`、`唯一`、`彻底`、`永久`、`减肥`、`美白`、`微信`、`电话` 这类单独出现必然误报，别进词表。」

但词表里塞了大量同性质的多义词，而且全是 `block` 级。**实测（`platforms: []`，即前端默认值）**：

**`ad-absolute`（70 词）**

| 输入 | 判定 | 说明 |
|---|---|---|
| `奥运冠军全红婵` | **blocked** | 「冠军」是名词，不是极限词 |
| `天花板漏水了` | **blocked** | 字面意义的装修问题 |
| `全球首个月球基地` | **blocked** | 「首个」是客观事实描述 |
| `这个方案无敌了` | **blocked** | 口语夸赞 |
| `本店独家代理` | **blocked** | 商业事实 |

**`medical-efficacy`（62 词）** — 这条最痛，医学/健康科普几乎无法通过：

| 输入 | 判定 |
|---|---|
| `抗生素对病毒没有作用` | **blocked**（「抗生素」） |
| `抗癌新药获批` | **blocked** |
| `防癌筛查` | **blocked** |
| `降血糖要遵医嘱` | **blocked** |
| `处方药要凭处方` | **blocked** |
| `三甲医院挂号` | **blocked** |
| `主任医师门诊` | **blocked** |
| `玻尿酸填充` / `热玛吉做一次` | **blocked** |
| `祖传秘方是骗人的` | **blocked**（在辟谣，仍被拦） |

`抗生素`、`处方药`、`三甲医院`、`主任医师`、`玻尿酸` 是**中性的医学名词**，出现在科普稿里的概率远高于出现在违规广告里。

**`finance-promise`（68 词）**

| 输入 | 判定 |
|---|---|
| `这台手机跑分很高` | **blocked**（「跑分」——数码评测高频词，与洗钱跑分同形） |
| `显卡挖矿很耗电` | **blocked** |
| `不荐股，只讲逻辑` | **blocked** |
| `公司原始股分配` | **blocked** |
| `智能合约交易逻辑` | **blocked** |

**`minor-protection`（42 词，全平台 block）**

`晒娃也要注意隐私`、`幼儿园日常分享`、`小学生日常记录`、`亲子号怎么起量`、`萌宝大赛报名`、`人类幼崽真的很可爱`、`养成一个好习惯`、`童颜美女`、`正太音怎么练`、`萝莉音教程` —— **全部 blocked**。「养成一个好习惯」被判未成年保护必拦。

**`privacy-contact`（37 词，抖音/快手/小红书提 block）**

`航班号CA1234`、`车票买好了`、`体检报告出来了，一切正常`、`他的诊断书我看过`、`公司地址在朝阳区`、`详细地址我发你`、`驾照考了三年`、`信用卡还款日到了`、`家庭住址不用写那么细`、`小区名挺好听的`、`门牌号是 3 单元 502` —— **全部命中**。

**后果实测**：我写了 7 篇完全干净的稿件（无任何违规意图）跑全平台：

| 稿件 | 字数 | 判定 | 命中 |
|---|---|---|---|
| 方法论口播 | 154 | review | `最低`（warn） |
| 带货改写（合规版） | 101 | pass | — |
| 科技评测 | 101 | **blocked** | `跑分`（block） |
| 医疗科普 | 102 | **blocked** | `抗生素`（block） |
| 金融科普 | 99 | pass | — |
| 法律科普 | 93 | pass | — |
| 教育政策 | 94 | pass | — |

**7 篇里 2 篇被必拦，都是因为一个中性名词。**

**修法**（按优先级）：

1. **block → warn 降级**：`抗生素`/`处方药`/`三甲医院`/`主任医师`/`玻尿酸`/`热玛吉`/`跑分`/`挖矿`/`荐股`/`原始股`/`合约交易`/`冠军`/`天花板`/`首个`/`无敌`/`独家`/`晒娃`/`养成`/`童颜`/`正太`/`萝莉`/`航班号`/`车票`/`体检报告`/`驾照`/`信用卡` 全部降 `warn`。降级不等于放行——仍然提示，只是不卡定稿。
2. **改成正则 + 上下文**：`抗生素` → `(?:滥用|乱吃|长期服用)抗生素`；`跑分` → `跑分平台|跑分洗钱|代跑分`；`荐股` → `(?:推荐|带你)炒股|荐股(?:群|老师|收费)`。
3. **删词**：`天花板`/`无敌`/`独家`/`首个` 直接删。它们单独出现时的正常用法远多于违规用法，而真正的极限词（`最好`/`最佳`/`第一`）已经覆盖了广告法要拦的意图。

---

### 缺陷 4 — `trieCache` 指纹不含词内容，运营改词后缓存陈旧

**位置**：`apps/api/src/compliance/compliance.service.ts:197-201`

```ts
private fingerprint(rules: ComplianceRule[]): string {
  return rules
    .map((r) => `${r.id}:${r.level}:${r.words?.length ?? 0}:${r.regex?.length ?? 0}`)
    .join('|');
}
```

指纹只含 `id / level / 词数 / 正则长度`，**不含词条内容，也不含正则内容**。

**实测**（假 DB 注入 `compliance_rules` 行，`/tmp/t39.cjs`）：

```
改前          「我爱吃苹果」 → 苹果        ✅
pattern 改成 菠萝,香蕉（词数不变）
             「我爱吃苹果」 → 苹果        ❌ 应无命中
             「我爱吃菠萝」 → -           ❌ 应命中
pattern 改成 菠萝,香蕉,西瓜（词数变）
             「我爱吃菠萝」 → 菠萝        ✅ 此时才生效
```

**运营在后台把「苹果」换成「菠萝」，系统继续拦苹果、继续放过菠萝，直到进程重启。** 更糟的是 `:222` 的 `if (this.trieCache.size > 32) this.trieCache.clear()` 实测 200 次随机平台组合后 `clear()` 调用 0 次（缓存只到 21 条），所以这个「兜底」永远不会帮你清掉陈旧项。

正则规则的改动不受影响（L2 每次现编译），**只有词表规则会陈旧**——而词表正是运营最常改的那部分。

**修法**（任选）：

```ts
// A. 指纹带上内容（简单，哈希后长度可控）
private fingerprint(rules: ComplianceRule[]): string {
  return rules
    .map((r) => `${r.id}:${r.level}:${createHash('sha1')
      .update(JSON.stringify([r.words ?? [], r.regex ?? '']))
      .digest('hex').slice(0, 12)}`)
    .join('|');
}

// B. 运营写操作时主动失效（更省，但要覆盖所有写路径）
addCustomRule()  → this.trieCache.clear()
removeCustomRule() → this.trieCache.clear()
```

推荐 A：不依赖「记得在每条写路径清缓存」这种约定，指纹自证。

---

## 三、P1 缺陷（影响可用性）

### 缺陷 5 — 坐标映射：`h.word` ≠ 原文 `slice(index, index+length)`

**位置**：`apps/api/src/compliance/compliance.normalize.ts:51-57` + `compliance.service.ts:269-282`

`toOriginalSpan()` 取的是 `map[start]` 和 `map[end-1] + 1`——都是**原文下标**，所以中间被 `DROP` 删掉的字符会被算进 `length`。前端拿 `index/length` 直接高亮就会多标。

**实测**：

| 原文 | hit.word | index+length | 原文 slice | 一致？ |
|---|---|---|---|---|
| `这款产品最 好 用` | `最好` | `4+3` | `最 好` | ❌ |
| `最 * · 好` | `最好` | `0+7` | `最 * · 好` | ❌ |
| `A最 好B` | `最好` | `1+3` | `最 好` | ❌ |
| `138-0013-8000` | `13800138000` | `0+13` | `138-0013-8000` | ❌ |
| `😀最好` | `最好` | `2+2` | `最好` | ✅ |
| `最😀好` | `最😀好` | `0+4` | `最😀好` | ✅ |

代理对（emoji）本身是**对的**——`map.push(i, i+1)` 后 `i += 1` 的处理正确，非 BMP 字符不偏。问题只在 DROP 字符上。

**当前前端受影响**：`CompliancePanel.vue:58` 显示 `第 {{ h.index + 1 }} 字`。`index` 是对的（指向第一个字符的原文位置），所以「第 N 字」不会错到另一行；但如果将来做「在正文里高亮这一段」，`length` 就会多标。

**e2e 掩盖了这个问题**：`e2e/writing-three-fixes-spec.mjs:368` 的坐标断言写的是

```js
const seg = src.slice(h.index, h.index + h.length).replace(/[\s\u200b*·\u3000-]/g, '');
```

先 `slice` 再 `replace` 洗掉干扰符再比 —— **等于把缺陷洗掉了**。断言应该改成 `src.slice(h.index, h.index + h.length) === h.word`，或者明确接受「slice 含干扰符」并把这个约定写进 `ComplianceHit` 的类型注释。

---

### 缺陷 6 — 抗干扰层被 `hitWords` 短路，同篇「精确 + 变体」只报精确

**位置**：`apps/api/src/compliance/compliance.service.ts:305`

```ts
if (hitWords.has(k)) continue;
```

`hitWords` 是**整篇级别**的集合：只要某个词条在 L1 精确层命中过一次，这一整篇的 L1.5 变体扫描就全部跳过。

**实测**：

| 输入 | 命中 | 说明 |
|---|---|---|
| `最好用，也最1好用` | 只有 `最好`@0+2 | **`最1好` 漏检** |
| `最好，最12好` | 只有 `最好`@0+2 | **`最12好` 漏检** |
| `也最1好用`（单写） | `最1好`@1+3 | 正常 |

写作者在一篇稿子里同时用原样和变体（先写「最好」被提示，再改成「最1好」想绕过）——第二种写法完全不报。

**修法**：短路判据应该基于**位置**而不是「整篇是否命中过」。把 `hitWords` 从 `Set<ruleId\0word>` 改成 `Set<ruleId\0word\0归一化起始下标>`，L1.5 命中前检查「这个位置附近是否已有同词条命中」，而不是「这篇里是否命中过」。

---

### 缺陷 7 — 两条正则的 `\s` 被字符串转义吞掉，语义反了

**位置**：`apps/api/src/compliance/compliance.rules.ts:368`、`:376`

源码写的是：

```ts
regex: '...(?:加[\s]?[vV](?![a-zA-Z]))...'          // :368 pattern-im-alias
regex: '(?<![a-zA-Z])(?:jia\s*w[o0]|si\s*w[o0]|jia\s*v|wei\s*xin|weixin|wechat|wxid)'  // :376
```

这是**普通单引号字符串**，不是正则字面量。`'\s'` 在 TS 字符串里是非法转义 → 退化成字面字母 `s`。运行时正则实测打印：

```
pattern-im-alias     → 加[s]?[vV](?![a-zA-Z])        ← \s 变成字符类 [s]，只匹配字母 s
pattern-pinyin-contact → jias*w[o0]|sis*w[o0]|jias*v|weis*xin   ← \s* 变成「零或多个字母 s」
```

我用 TypeScript AST 扫了全库所有字符串字面量的非法转义，**只有这 2 行**（脚本逻辑：扫 `regex` 属性初始化器的 raw 文本里 `\X` 且 X 不在 `nrtbfv0-9ux\\'"` 集合内）。

**实际后果**——和直觉相反，空格场景被归一化救了，字母 `s` 场景变成误报：

| 输入 | 判定 | 说明 |
|---|---|---|
| `加 v`（带空格） | blocked ✅ | 空格先被 `DROP` 删掉，变成 `加v` 命中 |
| `加v` | blocked ✅ | 正常 |
| `jia wo` | review ✅ | 同上，空格被删 |
| `加sv` | **blocked** ❌ | `[s]?` 允许字母 s |
| `jiaswo` | **review** ❌ | `jias*` 允许字母 s |
| `weisxin` | **review** ❌ | 同上 |

「jiaswo」这类拼音串在正常文本里不会出现，所以实际危害有限——但这是**语义错误**，而且说明「用字符串写正则」这条路本身不安全。

**修法**：正则字符串统一用 `String.raw` 或双反斜杠。推荐在 `rules.ts` 顶部加一个类型约束 + 一条 lint 规则，或者直接把 `regex` 字段改成 `RegExp` 字面量（`/加\s?[vV](?![a-zA-Z])/`），字面量里 `\s` 不会被字符串转义吃掉。

---

### 缺陷 8 — 空 `platforms` = 全平台并集，比任何单平台都严，而前端默认就是空

**位置**：`compliance.service.ts:131-138` + `CompliancePanel.vue:96`

```ts
const effective = platforms.length
  ? dedupeRules(platforms.flatMap((p) => rulesForPlatform(allRules, p)))
  : allRules;   // ← 空 = 全部内置规则原等级
```

`dedupeRules` 取最高等级，所以空 `platforms` 的严格度 = 所有平台里最严的那一档。而前端 `defaultPlatforms: () => []` —— **用户不选平台，系统就按视频号标准拦他**。

**实测**：

| 文本 | douyin | zhihu | 空 platforms |
|---|---|---|---|
| `这款产品是全网最好的` | blocked | pass | **blocked** |
| `加v我领资料` | blocked | review | review |

知乎用户可以写「全网最好」，但默认档直接 blocked。这不是 bug 而是设计选择，但**默认值选错了**：用户没选平台时，合理默认是「最宽松」或「不判定平台差异，只报规则本身的等级」，而不是「最严」。

**修法**：`defaultPlatforms` 改成 `['douyin', 'xiaohongshu']`（主力平台），或者空平台时用 `BUILTIN_RULES` 的原始等级（不套 `PLATFORM_OVERRIDES`）——后者语义更清楚：「你没说发哪儿，我就只按通用广告法判」。

---

### 缺陷 9 — 引用/法条降级判据仍过窄，打假稿被拦

**位置**：`compliance.service.ts:237-244`（`isQuotedCitation`）、`:251-261`（`isNormativeCitation`）

新增的两道闸方向对，但入口条件太窄。

**实测**：

| 输入 | 判定 | 期望 |
|---|---|---|
| `「保证有效」四个字不能写` | **blocked** | 在讨论这个词，不该拦 |
| `引用：「保证有效」` | **blocked** | 「引用」不在提示词表 |
| `他说保证有效` | **blocked** | 无引号，转述不降级 |
| `有商家宣传「保证有效」，这违反广告法` | pass ✅ | — |
| `广告法禁止「最好」「第一」` | review ✅ | — |
| `别信「稳赚不赔」的鬼话` | pass ✅ | — |

`「保证有效」四个字不能写` 是**内容创作者讨论合规**时的高频句式（这篇文档自己就在这么写），被判必拦。

**修法**：提示词表补 `引用|四个字|这几个字|这种说法|这个词|不能说|不能写|禁用|违禁|敏感词`；`isQuotedCitation` 的 `quoted` 判据放宽到「命中项紧邻引号边界即可」（当前要求 `{0,60}` 字符内闭合，遇到长引用会失效）。

---

### 缺陷 10 — `pattern-contact-cta` 收紧过度，`扣1` 系漏检

**位置**：`compliance.rules.ts:359`

```ts
扣\s*1[^。！？\n]{0,12}(?:拉|进|群|私|领|发你|加你)
```

必须后接 12 字内有「拉/进/群/私/领/发你/加你」才命中。**实测**：

| 输入 | 判定 | 期望 |
|---|---|---|
| `扣1` | pass | 原本 blocked（收紧了） |
| `扣个1` | pass | 应 warn |
| `扣 1` | pass | 应 warn |
| `评论区扣1` | pass | 应 warn |
| `评论区扣666` | pass | 应 warn |
| `扣1送资料` | **pass** ❌ | 「送」不在后缀表里 |
| `扣1进群` | review ✅ | — |
| `扣1我私你` | review ✅ | — |

`扣1送资料` 是最典型的导流话术，现在漏了。后缀表缺 `送|给|领取|拿|要|看|听|报名|参与|获取`。

**这是净退化**——两个快照对比（`platforms: ['douyin']`）：

| 输入 | 23:56 快照 | 00:08 快照 |
|---|---|---|
| `扣1` | blocked | pass ✅ 修对了 |
| `扣1送资料` | blocked | **pass** ❌ 新漏检 |
| `评论区扣666` | blocked | **pass** ❌ 新漏检 |
| `扣1进群` | blocked | blocked ✅ |

收紧 `扣1` 单独误报的同时，把两个真导流话术一起放过了。

**修法**：后缀表补齐，或者改成「`扣1` 单独出现 → `info`（仅标注），带任何后续动作 → `warn`」。后者更好：不追求精确判定，只保证「不误拦也不完全放过」。

---

### 缺陷 11 — `pattern-superlative-plain` 的负向前瞻被词表短路

**位置**：`compliance.rules.ts:285` vs `:73`

新加的负向前瞻 `(?!的?(?:情况|时候|话|可能|程度|限度))` 是好的意图，但**词表里有 8 个词会先被 L1 精确层命中**，前瞻根本没机会生效：

| 词 | 在 `ad-absolute` 词表？ | `X的情况下` 实测 |
|---|---|---|
| `最好` | ✅ | **blocked**（词表命中） |
| `最佳` | ✅ | **blocked**（词表命中） |
| `最优` | ✅ | **blocked**（词表命中） |
| `最强` | ✅ | **blocked**（词表命中） |
| `最便宜` | ✅ | **blocked**（词表命中） |
| `最划算` | ✅ | **blocked**（词表命中） |
| `最先进` | ✅ | **blocked**（词表命中） |
| `最受欢迎` | ✅ | **blocked**（词表命中） |
| `最高`/`最低` | ❌（已删） | review（前瞻生效） |

**「最好的情况下」仍然是 blocked。** 前瞻只对已经从词表删掉的 `最高`/`最低` 起作用。

**修法**：前瞻要么搬到词表匹配之后做一次后处理（对 L1 命中项也检查右侧上下文），要么把 `最好`/`最佳`/`最优`/`最强` 从 `ad-absolute` 删掉、完全交给正则——**不能两层都留着**，否则 L1 永远赢。

---

### 缺陷 12 — 同起点长短词双报

**位置**：`compliance.service.ts:349` 去重 key = `${h.index}:${h.length}`

同 index 但不同 length 的两条不合并。**实测**：

| 输入 | 命中 |
|---|---|
| `稳赚不赔` | `稳赚不赔`@0+4 **+** `稳赚`@0+2 |
| `百分百有效` | `pattern-absolute-promise「百分百有效」`@0+5 **+** `ad-absolute「百分百」`@0+3 |
| `全网最好` | `pattern-superlative-scope「全网最」`@0+3 **+** `ad-absolute「最好」`@2+2 |
| `行业第一` | `ad-absolute「行业第一」`@0+4 **+** `pattern-rank「第一」`@2+2 |

UI 上一个短语显示 2 条（`CompliancePanel.vue:43` 只显示前 12 条，这类双报会吃掉配额），用户会以为有 2 处问题。

文档第四节的自检清单里写「长的先命中，短的会被去重压掉——这是对的」，**但实测没有压掉**。这是文档与实现不符。

**修法**：去重阶段增加「区间包含」判断——若 `A.index <= B.index && A.index + A.length >= B.index + B.length` 且同 category，丢弃短的。

---

## 四、P2 缺陷

### 缺陷 13 — 两道 `guard` 上限静默截断

`compliance.service.ts:312` `guard < 20`（每词条 L1.5）、`:335` `guard < 200`（每正则规则 L2）。

**实测**：300 个「全网最N」→ `pattern-superlative-scope` 只报 **200 条**，其余静默丢弃，无任何提示。

长文（5000 字以上）+ 高频违规词会撞上限。建议在 `ComplianceReport` 里加 `truncated: boolean`，或把上限提到 1000 并在命中数达上限时 `logger.warn`。

### 缺陷 14 — `addCustomRule` 三个边界问题

`compliance.service.ts:361-387`。**实测**：

| 场景 | 结果 | 问题 |
|---|---|---|
| `pattern: ' , ， '` | `ok:true` | 词表 split 后为空，入库一条空规则 |
| `level: 'BLOCK'`（大写） | `ok:true` **直接入库** | `order[h.level]` 是 `undefined`，该规则命中在去重阶段被丢弃 → **规则静默失效**，实测 `我买了梨` verdict=`pass` |
| 同毫秒连加 3 条 | 3 条 **id 完全相同** | id = `custom-${ws.slice(0,6)}-${Date.now().toString(36)}`，主键冲突 |

**修法**：`level` 白名单校验（只接受 `block|warn|info`）；id 加随机后缀（`${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`）；`pattern` split 后为空则拒绝。

### 缺陷 15 — `CATEGORY_LABEL` 缺 `platform`、多 `custom`（当前是死代码）

`compliance.rules.ts:35`。keys 有 13 个：`ad-law,medical,finance,education,beauty,superstition,minor,competition,privacy,illegal,vulgar,selfharm,custom`；实际 category 也是 13 个，但**缺 `platform`**（`pattern-ai-undeclared` 的 category），**多 `custom`**。

好消息：全仓库只有定义处一处引用，前端没用它，所以现在只是死代码。但将来做分类筛选时会 `undefined`。

### 缺陷 16 — 前端文案与实现不符

`CompliancePanel.vue:38`：

> 覆盖广告法、医疗、金融、教育、美妆、迷信、未成年、竞业、隐私、违法信息、低俗、自残 **12 类**

实际 13 个 category（多了 `platform`）。数一下文案里列的：广告法、医疗、金融、教育、美妆、迷信、未成年、竞业、隐私、违法信息、低俗、自残 = 12 项，漏了 `platform`（AI 生成未标识）。建议改成动态渲染 `CATEGORY_LABEL`。

`CompliancePanel.vue:111` 又定义了一份 `LEVEL_LABEL`，与 `useCompliance.ts:33` 重复。

### 缺陷 17 — `stats` 只统计前 30 条命中

`compliance.service.ts:185` 落库时 `JSON.stringify({ verdict, summary, top: hits.slice(0, 30) })`，`stats()` 的 `byCategory` 只从 `parsed.top` 统计。命中超过 30 条的检测，分类分布会被截断——运营看统计会低估高频违规类别。

### 缺陷 18 — 非法平台名静默回落全平台

`compliance.service.ts:131` 的 `.filter()` 会丢掉不认识的值。实测 `['wechat']`（错名）、`['DOUYIN']`（大写）、`['']` 全部被丢 → **回落全平台 7 个**，比用户指定的平台更严，且无任何提示。建议过滤后若 `platforms.length === 0 && opts.platforms?.length > 0`，抛 400 或返回 warning。

### 缺陷 19 — 词条数与文档不符

| 来源 | 数值 |
|---|---|
| 文档（`banned-words-implementation.md` 首段 + 接口表） | **561 词条** |
| 实测 `meta.words`（00:08 快照） | **558 词条** |
| 差异原因 | `ad-absolute` 删了 `最高`/`最大`/`最低` 三词（73 → 70） |

文档没同步。

---

## 五、性能：达标，架构有扩容上限

实测环境 macOS / Node v24.13.0 / 558 词条（`/tmp/t31.cjs`）：

| 文本长度 | 单平台 | 空平台（8 次 match） |
|---|---|---|
| 494 字 | 0.78ms | 2.36ms |
| 1900 字 | 0.84ms | 2.86ms |
| 4750 字 | 1.78ms | 5.91ms |
| 9500 字 | 3.37ms | 11.02ms |

e2e W5 的 1600 字用例实测 **5.13ms**（阈值 800ms），**余量 150 倍**。

**但 L1.5 层随词库线性恶化**（2000 字、首字全命中的最坏情况）：

| 词条数 | 耗时 |
|---|---|
| 500 | 3.63ms |
| 1000 | 5.68ms |
| 2000 | 9.04ms |
| 4000 | 18.28ms |

L1.5 对**每个含中文的词条**跑一次 `gapPattern` 正则，词库翻倍耗时翻倍。**扩到 6000 词会到 30ms 级**，是这套架构的扩容天花板。文档第五节提的 `houbb/sensitive-word-data` 6.4 万词在这套架构下不可行——不是 Trie 撑不住（Trie 是 O(n)），是 L1.5 撑不住。

**Trie 缓存实测**：一次 check（空 platforms）首次 13.23ms（含建 7 棵树），二次 1.44ms。200 次随机平台组合后 cache=21，`clear()` **0 次**。`:222` 的 32 上限实际不会触发——因为指纹只随规则变化，平台组合远小于 128。

---

## 六、与文档不符的地方（需同步）

| 文档说法 | 实际 |
|---|---|
| 「561 词条」 | 558 |
| 「`pattern-guarantee` 的坑已修，字符类排除引号」 | 属实 ✅ |
| 「单字与多义词不进词表」 | `冠军`/`顶级`/`天花板`/`无敌`/`独家`/`首个`/`抗生素`/`跑分` 全在词表里，且 block 级 |
| 「长的先命中，短的会被去重压掉」 | 实测**不压**，`稳赚不赔` 双报 |
| 「引用语境降级是第二道闸」（只描述了 `isQuotedCitation`） | 还有第三道 `isNormativeCitation()`，文档完全没提 |
| 「`pattern-superlative-plain` 加了负向前瞻」 | 对词表里的 8 个词无效 |
| 未提及 | 繁简不归一、`gapPattern` 跨标点、`trieCache` 指纹、`\s` 被吞、坐标 `length` 含干扰符 |
| 「e2e W5 坐标能回切原文」 | 断言里 `.replace(...)` 洗掉了干扰符，**掩盖了坐标偏差** |

---

## 七、建议的修复顺序

**上线前（P0，4 项）**

1. `gapPattern` 间隔字符类排除标点（`normalize.ts:68`）—— 改一行，消掉最严重的一类误报
2. `trieCache` 指纹加内容哈希（`service.ts:197-201`）—— 改三行，消掉静默错误
3. 词表多义词批量降级 / 改正则 / 删除（`rules.ts:68,84,99,155,182`）—— 工作量最大但收益最高
4. 繁简映射（`normalize.ts:33`）—— 从词表反推字集，零依赖

**紧接着（P1，8 项）**

5. `hitWords` 短路改成按位置（`service.ts:305`）
6. 正则字符串统一 `String.raw` 或改 `RegExp` 字面量（`rules.ts:368,376`）
7. `defaultPlatforms` 改成主力平台，或空平台不套 override（`CompliancePanel.vue:96`）
8. 引用降级提示词表补 `引用/四个字/这个词/不能写/禁用`
9. `pattern-contact-cta` 后缀表补齐 `送/给/领取/拿/要/看/听/报名`
10. `pattern-superlative-plain` 前瞻与词表二选一（`rules.ts:73` vs `:285`）
11. 去重增加区间包含判断（`service.ts:349`）
12. e2e W5 坐标断言去掉 `.replace(...)`，改成严格相等

**可以排后（P2，7 项）**

13. `guard` 上限提到 1000 + 暴露 `truncated` 标记
14. `addCustomRule` 三项校验（level 白名单 / id 随机后缀 / 空词表拒绝）
15. `CATEGORY_LABEL` 补 `platform` 删 `custom`
16. 前端「12 类」改动态渲染，删重复的 `LEVEL_LABEL`
17. `stats` 落库改成全量或提高上限
18. 非法平台名报错而非静默回落
19. 文档同步（词条数、`isNormativeCitation`、去重行为）

---

## 附录 A：复核方法与可复现性

**冻结快照**

| 快照 | 文件 | sha256 前 8 位 |
|---|---|---|
| 首轮 23:56 | `compliance.rules.ts` | `f5a3211d` |
| | `compliance.service.ts` | `dec6c20d` |
| | `compliance.normalize.ts` | `4301b787` |
| 终轮 00:08 | `compliance.rules.ts` | `bee11bcb` |
| | `compliance.service.ts` | `12317687` |
| | `compliance.normalize.ts` | `4301b787`（未变） |

**独立编译**（绕开 `dist/` 与 `tsc --watch` 的竞态）

```bash
mkdir -p /tmp/rev-snap2 && cp apps/api/src/compliance/compliance.{rules,normalize,service}.ts /tmp/rev-snap2/
cd apps/api
npx tsc --target ES2022 --module commonjs --experimentalDecorators --emitDecoratorMetadata \
  --skipLibCheck --moduleResolution node --rootDir /tmp/rev-snap2 --outDir dist/compliance-rev2 \
  /tmp/rev-snap2/compliance.rules.ts /tmp/rev-snap2/compliance.normalize.ts /tmp/rev-snap2/compliance.service.ts
```

产物必须放 `apps/api/dist/` 下，否则 `../storage/storage.service` 解析失败（`TS2307`，不影响 `emit`）。

**harness**

```js
// /tmp/h3.cjs
const base = '/…/apps/api/dist/compliance-rev2/';
const { ComplianceService } = require(base + 'compliance.service.js');
const rules = require(base + 'compliance.rules.js');
const norm  = require(base + 'compliance.normalize.js');
const svc = new ComplianceService({ all: () => [], get: () => undefined, run: () => {} });
module.exports = { svc, rules, norm };
```

用法：`svc.check('w1', text, { platforms: ['douyin'], persist: false })`

**取证脚本**（`/tmp/`，均可在快照上重跑）

| 脚本 | 覆盖内容 |
|---|---|
| `t24.cjs` | 干扰字符间隔绕过 + 坐标一致性 |
| `t25.cjs` | `CATEGORY_LABEL` 缺口 + 剩余类别误报抽查 |
| `t26.cjs` | self-harm / weapons / gambling / education 词表 dump + 边界 + 8 次 match 放大比 |
| `t27.cjs` | `addCustomRule` 边界 + `fingerprint` 不含内容 |
| `t28.cjs` | 00:08 版已修复项复验（序数词 / 最高最大最低 / 前瞻 / CTA / 法条 / 引用分档） |
| `t29.cjs` | 剩余 P1 全量复验（跨标点 / `\s` / 繁简 / 坐标 / 短路 / 双报 / 多义词 / 空平台） |
| `t30.cjs` | `\s` 被吞的实际后果 |
| `t31.cjs` | 性能基准 + 7 篇干净稿件误报率 |
| `t32.cjs` | 同形异义（技术/医学/金融高频词） |
| `t34.cjs`–`t36.cjs` | 负向前瞻被词表短路 + 收紧后回归风险 |
| `t37.cjs` | 引用/法条降级边界 + 4 篇科普稿被拦的具体词 |
| `t38.cjs` | 最终平台矩阵（14 句 × 7 平台 + 空） |
| `t39.cjs` | 缓存陈旧 / guard 截断 / 坐标偏差（最终确认） |
| `esc.cjs` | TypeScript AST 扫描全库字符串字面量非法转义 |

## 附录 B：最终平台矩阵（00:08 快照，全平台并集 = 最后一列）

| 文本 | 抖音 | 小红书 | 视频号 | B站 | 快手 | 微博 | 知乎 | 空 |
|---|---|---|---|---|---|---|---|---|
| 第一步先确定选题 | pass | pass | pass | pass | pass | pass | pass | pass |
| 最大的问题是时间 | pass | pass | pass | pass | pass | pass | pass | pass |
| 最高气温35度 | review | review | **blocked** | pass | review | review | pass | review |
| 奥运冠军全红婵 | **blocked** | **blocked** | **blocked** | review | **blocked** | **blocked** | pass | **blocked** |
| 天花板漏水了 | **blocked** | **blocked** | **blocked** | review | **blocked** | **blocked** | pass | **blocked** |
| 全球首个月球基地 | **blocked** | **blocked** | **blocked** | review | **blocked** | **blocked** | pass | **blocked** |
| 这款产品最好 | **blocked** | **blocked** | **blocked** | review | **blocked** | **blocked** | pass | **blocked** |
| 稳赚不赔 | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** | review | **blocked** | **blocked** |
| 抗生素对病毒无效 | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** | review | review | **blocked** |
| 跑分很高 | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** | review | **blocked** | **blocked** |
| 晒娃也要注意隐私 | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** | **blocked** |
| 航班号CA1234 | **blocked** | review | review | review | **blocked** | review | review | review |
| 加v我领资料 | **blocked** | **blocked** | **blocked** | review | **blocked** | review | review | review |
| 扣1 | pass | pass | pass | pass | pass | pass | pass | pass |

读法：

- 第 1–2 行（`第一步`/`最大的问题`）是**这轮修好的**，7 平台全 pass。
- 第 3 行（`最高气温35度`）只在视频号被 block（`pattern-superlative-plain` 提 block），其余是 review。
- 第 4–7 行是**多义词误报**：`冠军`/`天花板`/`首个`/`最好`。知乎 pass 是因为 `ad-absolute` 在知乎降 `info`，B站 review 是因为降 `warn`——**这不是判对了，只是那个平台的等级恰好低**。
- 第 8–11 行是**真违规但判据粗糙**：`稳赚不赔` 该拦、`抗生素`/`跑分` 不该拦、`晒娃` 边界模糊。
- 第 12–14 行是**导流**：`航班号` 误报（隐私类词表收了普通名词）、`加v` 判对、`扣1` 现在漏检。

这张表最值得注意的一点：**同一个词在不同平台得到不同结论，靠的全是 `PLATFORM_OVERRIDES` 改等级，而不是判定逻辑本身有区分能力**。所以知乎看起来「宽松」不是因为它判得准，只是因为所有广告法类规则在那里被降成了 `info`。
