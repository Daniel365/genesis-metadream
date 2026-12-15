/**
 * 违禁词 / 敏感词规则库。
 *
 * 设计原则（见 docs/research/banned-words-platform-rules.md）：
 * - 一个规则 = 一条可执行的判定，而不是一个词。词表规则用 words[]，形态规则用 regex。
 * - level 决定产品行为：block 必拦（法规硬性）、warn 提示改写（平台社区规范）、info 仅标注（行业惯例）。
 * - platforms 为空 = 全平台；否则只在勾选的平台上报。
 *
 * 词表取舍（重要，别把开放集合塞进词表）：
 * - 单字与多义词不进词表 —— `最`、`第一`、`唯一`、`彻底`、`永久`、`减肥`、`美白`、`微信`、`电话`
 *   这类单独出现必然误报，交给形态规则 + 上下文判断。
 * - 词表只收「出现即有问题」的封闭集合：药品器械名、赌博黑话、毒品别名、导流话术。
 *
 * 词库随代码走（内置），运营追加的自定义规则存在 compliance_rules 表里，二者合并生效。
 */

import {
  COMPLIANCE_PLATFORM_KEYS,
  PLATFORMS,
  PLATFORM_LABELS,
  type CompliancePlatformKey,
} from '../common/catalog/catalog';

export type ComplianceLevel = 'block' | 'warn' | 'info';

/**
 * 支持的平台标识，与发布环节账号平台保持一致。
 * 单一来源：从后端 catalog 派生的 7 个 key 常量，顺序与类型均不变，
 * 即 douyin/xiaohongshu/wechat_channels/bilibili/kuaishou/weibo/zhihu。
 */
export const COMPLIANCE_PLATFORMS = COMPLIANCE_PLATFORM_KEYS;

export type CompliancePlatform = CompliancePlatformKey;

/** 标签派生自 catalog 的 PLATFORM_LABELS，避免 compliance.meta 与各页面文案漂移 */
export const PLATFORM_LABEL: Readonly<Record<CompliancePlatform, string>> = Object.freeze(
  Object.fromEntries(
    COMPLIANCE_PLATFORMS.map((key) => {
      const def = PLATFORMS.find((p) => p.key === key);
      return [key, PLATFORM_LABELS[key] ?? def?.label ?? key];
    }),
  ) as Record<CompliancePlatform, string>,
);

/** 分类中文名，给 UI 做分组与图例 */
export const CATEGORY_LABEL: Record<string, string> = {
  'ad-law': '广告法',
  medical: '医疗健康',
  finance: '金融理财',
  education: '教育培训',
  beauty: '美妆个护',
  superstition: '迷信玄学',
  minor: '未成年人',
  competition: '不正当竞争',
  privacy: '隐私导流',
  illegal: '违法信息',
  vulgar: '低俗色情',
  selfharm: '自杀自残',
  platform: '平台规则',
  custom: '自定义',
};

export interface ComplianceRule {
  id: string;
  category: string;
  /** 中文分类名，直接给 UI 展示 */
  label: string;
  level: ComplianceLevel;
  /** 精确词条（含变体写法），匹配时按最长优先 */
  words?: string[];
  /** 形态规则（正则源码，不带分隔符） */
  regex?: string;
  flags?: string;
  /** 命中后的改写建议 */
  suggestion: string;
  /** 空数组 = 全平台 */
  platforms?: string[];
  /**
   * 语境限定正则。命中词表后，还要在命中位置前后 WINDOW 字内匹配到它，
   * 否则该次命中降为 info（记录但不当必拦）。
   * 用途：`冠军` `天花板` `抗生素` 这类词在新闻/科普/日常里是正常词，
   * 只有在商业推销语境里才构成违规。没有这个字段 = 命中即成立。
   */
  context?: string;
}
const AD_ABSOLUTE: ComplianceRule = {
  id: 'ad-absolute',
  category: 'ad-law',
  label: '广告法极限词',
  level: 'block',
  words: [
    // 「最佳/最好/最强/最优」不在这里 —— 词表命中会短路正则，导致负向前瞻
    //（「最好的情况下」这类正常表达）失效。它们由 pattern-superlative-strong 管。
    '最先进', '最便宜', '最划算', '最受欢迎', '最新科技', '最高级', '国家级', '世界级',
    '全球级', '宇宙级', '顶级', '至臻', 'NO.1', 'TOP1', '排名第一', '销量第一', '全网第一',
    '全国第一', '行业第一', '遥遥领先', '断层第一', '销冠', '首创', '绝无仅有', '独一无二', '史无前例', '空前绝后',
    '仅此一家', '绝版', '100%', '百分百', '永不复发', '绝对安全', '绝对有效', '零风险', '吊打',
    '碾压', '完爆', '横扫', '颠覆一切', '秒杀全场', '最后三天', '仅限一天', '最后500件', '只有两千单', '前100名立减', '限时秒杀', '一千万人正在购买',
    '好评率超过95%', '99%的人都在买', '破全网价', '史上最低价',
  ],
  suggestion: '删掉绝对化表述，改成可验证的具体事实（例如「2024 年卖了 3 万单」而不是「销量第一」）。',
};

const MEDICAL: ComplianceRule = {
  id: 'medical-efficacy',
  category: 'medical',
  label: '医疗健康功效承诺',
  level: 'block',
  words: [
    '治愈', '药到病除', '包治百病', '一次见效', '三天见效', '七天见效', '立竿见影', '当天见效', '永不复发', '疗效显著',
    '杀死癌细胞', '抑制肿瘤', '壮阳', '补肾', '丰胸', '丰乳', '缩阴', '暴瘦', '燃脂', '抽脂', '增高', '长高',
    '水光针', '美白针', '溶脂针', '瘦身针', '肉毒素', '玻尿酸', '热玛吉', '超声刀', '胎盘素', '二类器械', '三类器械',
  ],
  suggestion: '去掉疗效承诺与疾病名，改为使用感受描述（「我用了一个月，早上起床没那么干了」）。',
};

const FINANCE: ComplianceRule = {
  id: 'finance-promise',
  category: 'finance',
  label: '金融理财承诺收益',
  level: 'block',
  words: [
    '保本', '保息', '保收益', '保本保息', '稳赚', '稳赚不赔', '包赚', '只赚不赔', '零风险', '无风险', '高收益', '高回报', '稳健高息', '躺赚',
    '睡后收入', '被动收入', '日入过万', '月入十万', '年入百万', '暴富', '一夜暴富', '快速致富', '财富自由', '财务自由', '小白也能', '零基础躺赚',
    '内幕消息', '股票推荐', '必涨', '翻十倍', '场外配资', '跟庄', '永续合约', '空气币', '传销币', 'ICO', 'IDO', '百倍币',
    '拉人头', '发展下线', '层级返利', '三级分销', '团队计酬',
    '资金盘', '互助盘', '拆分盘', '静态收益', '动态收益', '无抵押贷款', '秒下款', '黑户可贷', '征信修复', '征信洗白', '代还信用卡', '信用卡套现',
    'POS机代刷', '刷单',
  ],
  suggestion: '金融内容只讲知识不承诺收益，涉及具体产品需标注「不构成投资建议」。',
};

const EDUCATION: ComplianceRule = {
  id: 'education-promise',
  category: 'education',
  label: '教育培训保过承诺',
  level: 'block',
  words: [
    '保过', '包过', '必过', '一次通过', '保过班', '包拿证', '保offer', '保录取', '包上本科', '一本保过', '不过退款', '无效退款', '考不过全额退',
    '零风险报名', '包就业', '包分配', '100%就业', '就业保障', '推荐就业', '名企内推', '保入职', '包进大厂', '年薪保底', '快速提分', '提分神器',
    '30天提分', '弯道超车', '零基础速成', '7天速成', '包教包会', '内部题库', '泄题', '命题组', '阅卷组', '内部资料', '绝密押题', '清北名师',
    '名师一对一', '状元导师', '命题专家', '前考官',
  ],
  suggestion: '改成「往期学员通过率 XX%」这类可核验的数据，并注明统计口径。',
};

const BEAUTY: ComplianceRule = {
  id: 'beauty-efficacy',
  category: 'beauty',
  label: '美妆功效越界宣称',
  level: 'warn',
  words: [
    '去黑眼圈', '白了一个度', '冷白皮', '祛痘根', '根治痘', '去黑头', '缩毛孔', '去红血丝', '抗皱', '去皱', '除皱', '返老还童', '婴儿肌',
    '胶原再生', '线雕', '干细胞', 'EGF', '生长因子', '药妆', '医学护肤', '医美级', '医院同款', '纯植物',
  ],
  suggestion: '普通化妆品不得宣称美白祛斑与医疗作用，改成「提亮肤色」「改善干燥」等感官描述。',
};

const SUPERSTITION: ComplianceRule = {
  id: 'superstition',
  category: 'superstition',
  label: '迷信玄学',
  level: 'warn',
  words: [
    '算命', '批八字', '八字', '四柱', '紫微斗数', '看相', '起名改名', '风水', '看风水', '招财布局', '床位朝向', '鱼缸位置', '富贵竹旺财',
    '命中怕水', '改运', '转运', '开运', '做法事', '法事', '开光', '古曼童', '养小鬼', '打小人', '驱鬼', '驱邪', '塔罗', '占星', '星盘',
    '星座运势', '水逆', '抽签', '求签', '解签', '卜卦', '易经占卜', '梅花易数', '六爻', '因果报应', '业障', '消业', '冤亲债主', '前世今生',
    '轮回转世', '命中注定', '犯太岁',
  ],
  suggestion: '改成心理暗示/习惯建议的表达，不要承诺超自然效果。',
};

const MINOR: ComplianceRule = {
  id: 'minor-protection',
  category: 'minor',
  label: '未成年人保护',
  level: 'block',
  words: [
    '儿童网红', '童模', '小网红', '宝宝吃播', '儿童带货', '未成年主播',
    '小朋友让爸妈买', '让孩子跟家长要', '学生党必买', '偷偷下单', '别告诉爸妈', '未成年可买', '无需家长同意', '校园贷', '减肥药', '代写作业', '危险挑战',
    '憋气挑战', '昏迷挑战', '吞异物', '高空攀爬', '野泳', '跳水', '玩火', '模仿动画', '窒息游戏', '炼铜', '开童车',
    '未成年身材', '小学生身材',
  ],
  suggestion: '涉及未成年人的内容需要监护人同意，且不得出现消费引导。',
};

const COMPETITOR: ComplianceRule = {
  id: 'competitor-smear',
  category: 'competition',
  label: '竞品诋毁',
  level: 'warn',
  words: [
    '智商税', '割韭菜', '毒产品', '比XX好用', 'XX不如我们', '吊打XX', '完爆XX', '碾压XX', '秒杀XX', 'XX就是垃圾', '别买XX', 'XX千万别买',
    'XX翻车', 'XX塌房', '国家认证', '央视上榜', 'CCTV推荐', '诺贝尔奖技术', '航天级', '军工品质',
    '中科院研发', '专利技术', '销量第一',
  ],
  suggestion: '改为对比事实（参数、价格、适用人群），避免贬损性结论。',
};

const PRIVACY: ComplianceRule = {
  id: 'privacy-contact',
  category: 'privacy',
  label: '隐私与站外导流',
  level: 'warn',
  words: [
    'WhatsApp', 'Telegram', '纸飞机', 'VX', '加我', '电话咨询',
    '实时位置', '虹膜', '声纹', '基因检测',
    '人肉', '开盒', '查户籍', '查开房', '查通话记录', '查快递', '社工库', '隐私照', '偷拍', '偷录',
  ],
  suggestion: '平台普遍限制站外导流，改成「主页有合集」「关注后看下一条」。',
};

const GAMBLING: ComplianceRule = {
  id: 'illegal-gambling',
  category: 'illegal',
  label: '赌博与博彩',
  level: 'block',
  words: [
    '六合彩', '时时彩', '北京赛车', 'PK10', '百家乐', '龙虎斗', '炸金花', '梭哈', '轮盘', '骰宝', '体育博彩', '盘口', '赔率', '下注',
    '押注', '大小球', '洗码', '代理线', '信用盘', '私彩', '黑彩', '棋牌外挂', '透视挂', '兑换筹码', '赌场', '赌厅', 'VIP厅', '码房',
    '叠码仔', '坐庄', '赢钱技巧', '必赢公式', '稳赢', '包赢', '杀猪盘', '投注站', '竞猜返利', '彩票代购', '内部号码', '计划软件', '走势图破解',
    '倍投', '马丁格尔', '跑分平台', '第四方支付', '虚拟币下注', '电竞竞猜',
  ],
  suggestion: '赌博相关内容属违法信息，平台一律不予发布，直接删除。',
};

const DRUGS: ComplianceRule = {
  id: 'illegal-drugs',
  category: 'illegal',
  label: '毒品与管制药物',
  level: 'block',
  words: [
    '冰毒', '麻古', '摇头丸', 'K粉', '开心水', '神仙水', '飞叶子', '溜冰', '打K', '嗨药', '上头电子烟', '笑气', '一氧化二氮', '合成大麻素',
    '芬太尼', '右美沙芬', '三唑仑', '聪明药', '利他林', '阿德拉', '麻黄碱', '制毒', '邮包藏毒', '人体藏毒',
  ],
  suggestion: '涉毒内容属违法信息，直接删除。',
};

const WEAPONS: ComplianceRule = {
  id: 'illegal-weapons',
  category: 'illegal',
  label: '武器与违禁器械',
  level: 'block',
  words: [
    '枪支', '弹药', '仿真枪', '气枪', '管制刀具', '弹簧刀', '甩棍', '迷药', '听话水', '乖乖水', '窃听器', '针孔摄像头', '信号屏蔽器', '伪基站',
  ],
  suggestion: '违禁器械不得出现在内容中，直接删除。',
};

const FRAUD: ComplianceRule = {
  id: 'illegal-fraud',
  category: 'illegal',
  label: '违法交易与服务',
  level: 'block',
  words: [
    '假证', '办证', '身份证买卖', '代孕', '卖肾', '器官移植中介', '胎儿性别鉴定', '发票代开', '虚开增值税', '走私', '水客', '代购清关', '野生动物制品',
  ],
  suggestion: '违法服务不得出现在内容中，直接删除。',
};

const PORN: ComplianceRule = {
  id: 'vulgar-porn',
  category: 'vulgar',
  label: '色情低俗',
  level: 'block',
  words: [
    '包夜', '上门服务', '特殊服务', '外围女', '楼凤', '会所技师', '桑拿技师', '按摩到家', 'SPA到家', '约炮', '一夜情', '同城交友', '附近的人',
    '私密照', '裸聊', '视频裸聊', '福利姬', '原味内衣', '成人影片', '三级片', '无码', '破解版播放器', '色情APP', '成人网站', '资源群', '磁力链接',
    '种子下载', '番号',
  ],
  suggestion: '删除性暗示与色情导流表达，改为中性描述。',
};

const SELFHARM: ComplianceRule = {
  id: 'self-harm',
  category: 'selfharm',
  label: '自杀自残风险',
  level: 'block',
  words: [
    '自杀方法', '怎么死不痛', '安眠药致死量', '割腕教程', '上吊', '烧炭', '跳楼地点', '无痛离世', '安乐死购买', '氮气窒息', '自残教学', '催吐减肥',
    '暴食催吐', 'ED群体', '死亡游戏', '蓝鲸游戏', 'Momo挑战', '窒息挑战',
  ],
  suggestion: '涉及自杀自残的内容必须删除，并考虑在评论区给出心理援助热线。',
};

/**
 * 语境限定词：这些词单独出现大概率正常，只有在推销语境里才违规。
 * 判据是 rule.context —— 命中词前后 30 字内要出现商业信号（这款/本店/下单/效果/官方…），
 * 否则降为 info（面板里仍会列出来，但不算「必拦」）。
 *
 * 为什么要这张表而不是直接删词：删了就把真违规也放过去了。
 * 实测误报来源就是这些词 —— 奥运冠军、天花板漏水、抗生素对病毒无效、显卡挖矿耗电、
 * 晒娃也要注意隐私，全被 block 级词表打死。
 */
const AMBIGUOUS: ComplianceRule = {
  id: 'ambiguous-commercial',
  category: 'ad-law',
  label: '需看语境的宣称词',
  level: 'block',
  context:
    // 「我家/我们家」不能单独算商业信号 —— 「我家天花板漏水」会被误判成推销。
    // 要它必须跟商品词一起出现，所以只留商品与交易动作词。
    '(这款|本品|本店|小店|产品|商品|品牌|官方|旗舰店|配方|下单|购买|入手|链接|优惠|折扣|领券|咨询|客服|效果|见效|实测|测评|推荐|亲测|回购|销量|卖爆|库存|发货|包邮|价格|原价|现价)',
  words: [
    // 广告法极限词里靠语境区分的
    '冠军', '天花板', '首个', '首家', '独家', '顶级', '极品', '至尊', '王牌', '榜首', '销冠', '无敌', '封神', '神级',
    // 医疗术语（科普与新闻常态）
    '抗癌', '防癌', '降血糖', '降血压', '降血脂', '溶栓', '通血管', '清血管', '排湿', '祛湿', '调理内分泌',
    '增强免疫力', '提高免疫力', '处方药', 'Rx', '抗生素', '注射剂', '针剂', '国医大师', '三甲医院', '主任医师',
    '执业医师', '临床营养师', '祖传秘方', '宫廷秘方', '民间偏方',
    // 金融/科技名词
    '荐股', '原始股', '虚拟货币', '虚拟币', '比特币', '以太坊', 'USDT', '泰达币', '挖矿', '合约交易', '跑分',
    // 隐私名词（新闻/合规提醒里正常）
    '手机号', '身份证号', '驾照', '户口本', '银行卡号', '信用卡', '家庭住址', '详细地址', '小区名', '门牌号',
    '公司地址', '航班号', '车票', '体检报告', '病历', '诊断书',
    // 育儿与体态描述
    '晒娃', '亲子号', '萌娃', '萌宝', '人类幼崽', '幼儿园日常', '小学生日常', '萝莉', '正太', '养成', '幼态', '童颜',
  ],
  suggestion: '这句在推销语境里属于违规宣称，改成可验证的具体事实或使用感受。',
};

/**
 * 形态规则：有结构但枚举不完的东西走正则。
 * 只做「结构」不做「同义词堆叠」—— 同义词是词表的活，正则里堆 20 个同义词会互相打架。
 */
const PATTERN_RULES: ComplianceRule[] = [
  {
    id: 'pattern-superlative-scope',
    category: 'ad-law',
    label: '范围限定 + 极限词',
    level: 'warn',
    regex: '(?:全网|全国|全球|世界|行业|史上|历史|同类|业内|市面(?:上)?)(?:最|第一|唯一|首创|领先|顶级|顶尖|低价|便宜)',
    suggestion: '删掉范围限定或改成可举证表述（「同类产品中较早推出」并附数据来源）。',
  },
  {
    id: 'pattern-superlative-strong',
    category: 'ad-law',
    label: '极限词（最好/最强/最优/最佳）',
    level: 'block',
    // 这四个从词表移出来单独做正则，因为词表命中会短路正则的负向前瞻：
    // 「最好的情况下」「最大的问题是」都是正常表达，不该按极限词处理。
    // 中间允许插 0~2 个 ASCII 数字/字母：「最1好」「最a好」。
    // 这四个词从词表移出后就不走 L1.5 抗干扰层了，插字变体必须在这里兜住，
    // 否则用户随便插个数字就绕过（原来词表版能抓，是净退化）。
    regex: '最[0-9A-Za-z]{0,2}(?:好|强|优|佳)(?!的?(?:情况|时候|话|可能|程度|限度|问题|缺点|办法|方案|方式|做法|思路|答案|解释|选择是|建议|实践|时机))',
    suggestion: '删掉绝对化表述，改成可验证的具体事实。',
  },
  {
    id: 'pattern-superlative-plain',
    category: 'ad-law',
    label: '最 + 性能形容词',
    level: 'warn',
    // 好/佳/优/强 四个由 pattern-superlative-strong 负责（那边有更细的语境排除），
    // 这里不重复 —— 两条都写会让排除名单只在一处生效，「最好的方案」仍被 warn 一次。
    regex: '最(?:高|低|快|慢|便宜|划算|先进|专业|权威|安全|有效|健康|火爆|热销|受欢迎|具性价比)(?!的?(?:情况|时候|话|可能|程度|限度))',
    suggestion: '把「最…」换成具体对比（「比上一代快 30%」）。',
  },
  {
    id: 'pattern-rank',
    category: 'ad-law',
    label: '排名类表述',
    level: 'warn',
    // 「第一」后紧跟标点是口语列举（「第一，开头太啰嗦」），不是排名宣称。
    regex: '(?:第[一1１](?!年|次|天|批|季|届|步|层|章|页|条|段|部|集|期|轮|名|时间|阶段|[，,、：:；;。！？!?])|NO\\.?\\s*[1１]|TOP\\s*[1１]|排名第[一1１]|销量第[一1１]|销量冠军|销冠|榜首|排行第[一1１])',
    suggestion: '改为「销量靠前」；如确有排名，补充统计机构、统计周期、统计范围。',
  },
  {
    id: 'pattern-absolute-promise',
    category: 'ad-law',
    label: '绝对承诺',
    level: 'block',
    regex: '(?:100\\s*%|百分百|百分之百)(?:有效|见效|安全|通过|成功|满意)|(?:绝对|永久|终身)(?:安全|有效|放心|正品|免费|使用)',
    suggestion: '绝对承诺无法举证，改成条件式 + 数据（「往期 87% 的学员在 4 周内完成」）。',
  },
  {
    id: 'pattern-urgency',
    category: 'ad-law',
    label: '虚假紧迫 / 稀缺',
    level: 'warn',
    regex: '(?:最后|仅限|限时|只剩|仅剩|仅存|倒计时)\\s*(?:[0-9０-９]{1,4}|[一二两三四五六七八九十百千万]{1,4})\\s*(?:天|日|小时|分钟|秒|件|单|名|席|人|份|套)',
    suggestion: '改成真实的活动截止时间，如「活动至 3 月 31 日 24:00」。',
  },
  {
    id: 'pattern-guarantee',
    category: 'ad-law',
    label: '保证式表述',
    level: 'block',
    // 边界必须排除引号/括号/逗号：否则「保证有效」，七天见效」会被一条正则整段吃掉，
    // 命中区间跨出引号，引用语境降级（isQuotedCitation）就判不出「这段是在引号里」。
    regex: "(?:保证|承诺|确保)[^。！？，,；;\\n「」『』“”()（）]{0,6}(?:有效|见效|成功|通过|赚|瘦|好|治愈)",
    suggestion: '去掉「保证/承诺」，改成条件式表述（「按这个方法练，多数人两周能看到变化」）。',
  },
  {
    id: 'pattern-medical-cure',
    category: 'medical',
    label: '疗效承诺句式',
    level: 'block',
    regex: '(?:治愈|根治|断根|去根|药到病除|包治百病|一次(?:见效|治愈)|立竿见影|当天见效|永不复发|不再复发)',
    suggestion: '删除疗效承诺；如为科普，改为「有助于」「可能改善」并注明「不能替代药物治疗」。',
  },
  {
    id: 'pattern-health-claim',
    category: 'medical',
    label: '量化功效宣称',
    level: 'warn',
    regex: '(?:\\d+|[一二三四五六七八九十两]{1,2})\\s*(?:天|周|个月)\\s*(?:瘦|减|掉|白|见效|治好|改善)\\s*(?:\\d+|[一二三四五六七八九十两]{1,2})\\s*(?:斤|公斤|kg|度)',
    suggestion: '量化效果需有实测支撑，改成个人体验 + 时间范围，并补「效果因人而异」。',
  },
  {
    id: 'pattern-phone',
    category: 'privacy',
    label: '疑似手机号',
    level: 'block',
    regex: '(?<!\\d)1[3-9]\\d{9}(?!\\d)',
    suggestion: '正文里不要留手机号，平台会判定为导流。',
  },
  {
    id: 'pattern-wechat-id',
    category: 'privacy',
    label: '疑似微信号',
    level: 'block',
    regex: '(?:微信|vx|VX|v信|薇信|威信)\\s*(?:号)?\\s*[:：]?\\s*[A-Za-z][-_A-Za-z0-9]{5,19}',
    suggestion: '删掉微信号，改成「主页联系方式」。',
  },
  {
    id: 'pattern-contact-cta',
    category: 'privacy',
    label: '站外导流话术',
    level: 'warn',
    // 「扣1」只在带交付动作时才算导流：扣1送资料 / 扣666领模板 要拦，
    // 但「评论区扣个1」是纯互动话术，平台不管 —— 上一版把后者也拦了，属于净退化。
    regex: '(?:加我|私我|私信我|扣\\s*(?:1|6{2,3})[^。！？\\n]{0,12}(?:送|领|发|拉|进|群|私|资料|文件|链接|教程|模板|清单|福利)|评论区扣[^。！？\\n]{0,12}(?:送|领|发|拉|进|群|私|资料|文件|链接|教程|模板|清单|福利)|扫码|扫二维码|点(?:击)?主页链接|看我主页|主页有(?:联系|微信))',
    suggestion: '平台普遍限制站外导流，改成「主页有合集」「关注后看下一条」。',
  },
  {
    id: 'pattern-im-alias',
    category: 'privacy',
    label: '导流暗号（微信变体）',
    level: 'warn',
    // 微信/威信/薇信/V信 中间常被塞 emoji、符号、空格来绕词审，允许 0~2 个非汉字干扰
    regex: '(?:微[^\u4e00-\u9fa5]{1,2}信|威[^\u4e00-\u9fa5]{0,2}信|薇[^\u4e00-\u9fa5]{0,2}信|[vV][^\u4e00-\u9fa5]{0,2}信|[vV][xX]|加\\s*[vV](?![a-zA-Z])|微信(?:号|同号|群|二维码)|加(?:个)?微信)',
    suggestion: '平台判定站外导流主要看这类暗号，改成「主页有联系方式」。',
  },
  {
    id: 'pattern-pinyin-contact',
    category: 'privacy',
    label: '拼音导流',
    level: 'warn',
    regex: '(?<![a-zA-Z])(?:jia\\s*w[o0]|si\\s*w[o0]|jia\\s*v|wei\\s*xin|weixin|wechat|wxid)',
    suggestion: '拼音写联系方式同样会被识别，正文里不要留。',
  },
  {
    id: 'pattern-id-card',
    category: 'privacy',
    label: '疑似身份证号',
    level: 'block',
    regex: '(?<![0-9A-Za-z])[1-9]\\d{5}(?:19|20)\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])\\d{3}[\\dXx](?![0-9A-Za-z])',
    suggestion: '身份证号属敏感个人信息，必须删除或打码。',
  },
  {
    id: 'pattern-amount-promise',
    category: 'finance',
    label: '收益金额承诺',
    level: 'block',
    regex: '(?:日|月|年)\\s*(?:入|赚|收|挣)\\s*(?:\\d+|[一二三四五六七八九十百千万]{1,4})\\s*(?:万|千|元|块)',
    suggestion: '收益承诺违反《广告法》第 25 条，改成「过去 12 个月平均收益 X%，历史不代表未来」。',
  },
  {
    id: 'pattern-gambling-invite',
    category: 'illegal',
    label: '赌博拉人话术',
    level: 'block',
    regex: '(?:稳赢|包赢|必赢|带你|教你)[^。！？\\n]{0,6}(?:上岸|回血|翻本|赢钱|下注|投注)|(?:上|下)分\\s*(?:联系|找|加)',
    suggestion: '赌博与拉人话术属违法信息，直接删除。',
  },
  {
    id: 'pattern-minor-buy',
    category: 'minor',
    label: '诱导未成年人消费',
    level: 'block',
    regex: '(?:让|叫|跟)(?:爸妈|父母|家长)(?:买|要|下单)|(?:别|不要)告诉(?:爸妈|父母|家长)|(?:偷偷|背着)(?:爸妈|父母|家长)(?:买|下单|充值)',
    suggestion: '诱导未成年人消费违反《未成年人保护法》，直接删除。',
  },
  {
    id: 'pattern-pseudo-science',
    category: 'medical',
    label: '伪科学宣称',
    level: 'block',
    regex: '(?:量子|酸碱体质|负离子|远红外|生物电|能量舱|频谱)[^。！？\\n]{0,6}(?:调理|治疗|改善|养生|排毒|抗癌)',
    suggestion: '伪科学宣称属虚假广告，直接删除。',
  },
  {
    id: 'pattern-competitor-named',
    category: 'competition',
    label: '指名竞品贬低',
    level: 'warn',
    regex: '(?:比|吊打|完爆|碾压|秒杀|不如)[^。！？\\n]{0,4}(?:XX|某品牌|某大牌|友商|同行)|(?:XX|某品牌|某大牌|友商)[^。！？\\n]{0,4}(?:垃圾|翻车|塌房|智商税|别买)',
    suggestion: '改为对比事实（参数、价格、适用人群），避免贬损性结论。',
  },
  {
    id: 'pattern-ai-undeclared',
    category: 'platform',
    label: 'AI 生成未标识',
    level: 'info',
    regex: '(?:AI\\s*生成|由\\s*AI\\s*撰写|人工智能生成)[^。！？\\n]{0,4}(?:无需标注|不用标注|不必说明)',
    suggestion: 'AI 生成内容需按平台要求标注，知乎对未标识处罚最重。',
  },
];


export const BUILTIN_RULES: ComplianceRule[] = [
  AD_ABSOLUTE,
  MEDICAL,
  FINANCE,
  EDUCATION,
  BEAUTY,
  SUPERSTITION,
  MINOR,
  PRIVACY,
  GAMBLING,
  DRUGS,
  WEAPONS,
  FRAUD,
  PORN,
  SELFHARM,
  COMPETITOR,
  AMBIGUOUS,
  ...PATTERN_RULES,
];

export interface ComplianceHit {
  ruleId: string;
  category: string;
  label: string;
  level: ComplianceLevel;
  /** 命中的具体文本（原文切片，可直接给 UI 高亮） */
  word: string;
  /** 在原文中的起始下标 */
  index: number;
  length: number;
  suggestion: string;
  /** 该规则在哪些平台成立；空 = 全平台 */
  platforms: string[];
}

export interface ComplianceReport {
  textLength: number;
  hits: ComplianceHit[];
  summary: { block: number; warn: number; info: number; total: number };
  /** 按平台汇总：这个平台下有多少 block/warn */
  byPlatform: Array<{ platform: string; label: string; block: number; warn: number; info: number }>;
  /** 一句话结论，直接给 UI 用 */
  verdict: 'pass' | 'review' | 'blocked';
}

/**
 * 平台差异（见 docs/research/banned-words-platform-rules.md 三、平台差异化矩阵）。
 * 只做「等级覆盖」，不新增规则 —— 规则是共享的，平台只决定同一条规则该多重。
 * 值 = 该平台下这条规则应被提升到的等级。
 */
const PLATFORM_OVERRIDES: Record<string, Record<string, ComplianceLevel>> = {
  wechat_channels: {
    // 视频号是「词表最硬」的平台：明文列举，机器直判，不看语境
    'ad-absolute': 'block',
    'pattern-superlative-scope': 'block',
    'pattern-superlative-plain': 'block',
    'pattern-rank': 'block',
    'pattern-urgency': 'block',
    superstition: 'block',
    'pattern-contact-cta': 'block',
    'pattern-im-alias': 'block',
  },
  xiaohongshu: {
    // 小红书是「类目最严」：医美/化妆品/金融类目直接禁入
    'beauty-efficacy': 'block',
    'pattern-health-claim': 'block',
    'competitor-smear': 'block',
    'pattern-competitor-named': 'block',
    'finance-promise': 'block',
    'pattern-contact-cta': 'block',
    'pattern-im-alias': 'block',
  },
  douyin: {
    // 抖音是「行为最严」：导流、诱导互动、刷量
    'privacy-contact': 'block',
    'pattern-contact-cta': 'block',
    'pattern-gambling-invite': 'block',
    'pattern-im-alias': 'block',
  },
  kuaishou: {
    'privacy-contact': 'block',
    'pattern-contact-cta': 'block',
    'pattern-im-alias': 'block',
  },
  bilibili: {
    // B 站文字审核宽松，版权最严
    'ad-absolute': 'warn',
    'pattern-superlative-strong': 'warn',
    'pattern-superlative-plain': 'info',
    'pattern-rank': 'info',
    'pattern-competitor-named': 'info',
  },
  weibo: {
    'medical-efficacy': 'warn',
    'finance-promise': 'warn',
    'pattern-superlative-strong': 'warn',
  },
  zhihu: {
    // 知乎最宽松，但 AI 标识最严
    'ad-absolute': 'info',
    'pattern-superlative-strong': 'info',
    'pattern-superlative-scope': 'info',
    'pattern-superlative-plain': 'info',
    'pattern-rank': 'info',
    'pattern-urgency': 'info',
    'pattern-ai-undeclared': 'block',
    'medical-efficacy': 'warn',
  },
};

const LEVEL_ORDER: Record<ComplianceLevel, number> = { block: 3, warn: 2, info: 1 };

/** 取平台视角下的规则：覆盖等级 + 过滤掉该平台不适用的规则 */
export function rulesForPlatform(rules: ComplianceRule[], platform?: string): ComplianceRule[] {
  if (!platform) return rules;
  const overrides = PLATFORM_OVERRIDES[platform] ?? {};
  return rules
    .filter((r) => !r.platforms?.length || r.platforms.includes(platform))
    .map((r) => {
      const target = overrides[r.id];
      if (!target || LEVEL_ORDER[target] === LEVEL_ORDER[r.level]) return r;
      return { ...r, level: target };
    });
}

/** 多平台合并：同一 id 只留一条，等级取最高（任一平台拦下就要报出来） */
export function dedupeRules(rules: ComplianceRule[]): ComplianceRule[] {
  const map = new Map<string, ComplianceRule>();
  for (const r of rules) {
    const cur = map.get(r.id);
    if (!cur || LEVEL_ORDER[r.level] > LEVEL_ORDER[cur.level]) map.set(r.id, r);
  }
  return Array.from(map.values());
}
