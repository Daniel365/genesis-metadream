/** 选题分类树用的归类规则：全部从素材真实字段派生，不硬编码任何计数。 */

export interface SourceTaxonomyGroup {
  key: 'topic' | 'source' | 'kind';
  label: string;
  allLabel: string;
  items: { key: string; label: string; test?: (item: any) => boolean; hint?: string }[];
}

const text = (item: any) =>
  [item?.title, item?.fulltext, item?.author, Array.isArray(item?.tags) ? item.tags.join(' ') : item?.tags, Array.isArray(item?.keywords) ? item.keywords.join(' ') : item?.keywords]
    .filter(Boolean)
    .join(' ');

const hasTag = (item: any, label: string) => {
  const tags = Array.isArray(item?.tags) ? item.tags : typeof item?.tags === 'string' ? item.tags.split(/[,，\s]+/) : [];
  return tags.some((t: string) => String(t).includes(label));
};

const matcher = (label: string, re: RegExp) => (item: any) => hasTag(item, label) || re.test(text(item));

/**
 * 参考站的「按选题」分类是内容运营 taxonomy，我们的素材表没有 tags 字段，
 * 因此按「素材已标注 tags → 用 tags；否则退化为标题/全文关键词匹配」两段式归类。
 * 匹配不上的分类显示 0，并在 tooltip 说明「暂无该字段」。
 */
export const SOURCE_TAXONOMY: SourceTaxonomyGroup[] = [
  {
    key: 'topic',
    label: '按选题',
    allLabel: '全部选题',
    items: [
      { key: '热门工具', label: '热门工具', test: matcher('热门工具', /工具|插件|软件|workflow|n8n|coze|dify/i) },
      { key: '小白AI入门', label: '小白AI入门', test: matcher('小白AI入门', /入门|新手|小白|零基础|教程|第一课/i) },
      { key: 'AI剪辑与口播', label: 'AI剪辑与口播', test: matcher('AI剪辑与口播', /剪辑|口播|配音|字幕|数字人|混剪/i) },
      { key: '智能体与工作流', label: '智能体与工作流', test: matcher('智能体与工作流', /智能体|agent|工作流|工作台|rpa|自动化/i) },
      { key: '应用开发与应用', label: '应用开发与应用', test: matcher('应用开发与应用', /应用|开发|小程序|网站|saas|api/i) },
      { key: '开源Skills', label: '开源Skills', test: matcher('开源Skills', /开源|skill|github|仓库|repo/i) },
      { key: '商业案例与变现', label: '商业案例与变现', test: matcher('商业案例与变现', /变现|案例|营收|获客|私域|接单|报价/i) },
      { key: '行业动态与观点', label: '行业动态与观点', test: matcher('行业动态与观点', /动态|观点|趋势|发布|融资|政策|行业/i) },
    ],
  },
  {
    key: 'source',
    label: '内容来源',
    allLabel: '全部来源',
    items: [
      { key: '博主内容', label: '博主内容', test: (item: any) => !/官方|官号|资讯|媒体|新闻|公告/i.test(String(item?.author ?? '')) },
      { key: '官方资讯', label: '官方资讯', test: (item: any) => /官方|官号|资讯|媒体|新闻|公告/i.test(String(item?.author ?? '')) },
    ],
  },
  {
    key: 'kind',
    label: '类型',
    allLabel: '全部类型',
    items: [
      { key: '具体作品', label: '具体作品', test: (item: any) => item?.kind !== 'image' && item?.kind !== 'hot' },
      { key: '图文', label: '图文', test: (item: any) => item?.kind === 'image' },
      { key: '热点', label: '热点线索', test: (item: any) => item?.kind === 'hot' },
      { key: '低粉爆款', label: '低粉爆款', test: (item: any) => isLowFans(item) },
      { key: '上升热点', label: '上升热点', test: (item: any) => item?.kind === 'hot' || Number(item?.growth) > 0 },
    ],
  },
];

/** 分类 key → 展示文案（抽屉、已选 chips 共用） */
export function taxonomyLabel(groupKey: string, itemKey: string) {
  const group = SOURCE_TAXONOMY.find((g) => g.key === groupKey);
  return group?.items.find((i) => i.key === itemKey)?.label ?? itemKey;
}

/**
 * 低粉爆款。门槛以后端判定为准（后端读工作台规则的 low_fans_max / low_fans_min_likes）；
 * 这里的本地判定只给没经过后端的裸行兜底，规则与后端保持一致：0 < 粉丝 ≤ 1 万、点赞 ≥ 1000、赞粉比 ≥ 1。
 */
export function isLowFans(item: any) {
  if (item?.low_fans || item?.selection_eligibility) return Boolean(item?.low_fans ?? item?.selection_eligibility?.low_fans);
  const fans = Number(item?.fans ?? 0);
  const likes = Number(item?.likes ?? 0);
  return fans > 0 && fans <= 10000 && likes >= 1000 && likes >= fans;
}

/** 命中分类的素材 */
export function matchTaxonomy(item: any, groupKey: string, itemKey: string) {
  const group = SOURCE_TAXONOMY.find((g) => g.key === groupKey);
  const target = group?.items.find((i) => i.key === itemKey);
  if (!target?.test) return true;
  return target.test(item);
}

/** 分类计数：全部从 items 派生 */
export function buildTaxonomyCounts(items: any[]) {
  return SOURCE_TAXONOMY.map((g) => ({
    ...g,
    total: items.length,
    rows: g.items.map((i) => ({
      key: i.key,
      label: i.label,
      count: i.test ? items.filter((item) => i.test!(item)).length : 0,
      hint: i.test ? undefined : '暂无该字段',
    })),
  }));
}
