/** 技能市场：列表/安装/启停/挂载/卸载/context 摘要 + GitHub 搜索。全局单例，与 workspace 无关。 */
export type SkillSource = 'builtin' | 'github' | 'local';

/** 全链路 9 个挂载环节，与后端 skill.entity.ts 的 SKILL_SURFACES 保持一致 */
export const SKILL_SURFACES = [
  'sources',
  'writing',
  'production',
  'cover',
  'repurpose',
  'publish',
  'copilot',
  'agentic',
  'global',
] as const;

export type SkillSurface = (typeof SKILL_SURFACES)[number];

export const SURFACE_LABEL: Record<SkillSurface, string> = {
  sources: '选题',
  writing: '成稿',
  production: '成片',
  cover: '封面',
  repurpose: '一稿多吃',
  publish: '复盘',
  copilot: '副驾',
  agentic: '智能体规划',
  global: '全局',
};

export const surfaceLabel = (s: string) => SURFACE_LABEL[s as SkillSurface] ?? s;

/** 侧栏/页面展示用：不含 global 的 8 个具体环节（含副驾与智能体规划） */
export const STAGE_SURFACES = SKILL_SURFACES.filter((s) => s !== 'global') as SkillSurface[];

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  source: SkillSource;
  owner?: string;
  repo?: string;
  ref?: string;
  subdir?: string;
  enabled: boolean;
  mountedSurfaces: string[];
  sha256?: string;
  installedAt: string;
  manifestPath?: string;
}

export interface SkillMount {
  skillId: string;
  surface: SkillSurface;
  enabled: boolean;
}

/** 人工精选条目（curated 恒为 true），与 GitHub 实时搜索结果区分 */
export interface MarketSkill {
  owner: string;
  repo: string;
  description: string;
  stars: number;
  tags: string[];
  curated: true;
}

/** GitHub 搜索结果精简结构 */
export interface GithubRepoItem {
  fullName: string;
  owner: string;
  repo: string;
  description: string;
  stars: number;
  updatedAt: string;
  topics: string[];
  htmlUrl: string;
  defaultBranch: string;
}

export interface GithubSearchResult {
  items: GithubRepoItem[];
  total: number;
  query: string;
  cached: boolean;
  error?: string;
}

/** 真实安装响应：失败时 ok=false + message（后端不抛 500） */
export interface InstallGithubResult {
  ok: boolean;
  message?: string;
  skill?: SkillItem;
  surfaces?: SkillSurface[];
  manifestPath?: string;
  sha256?: string;
}

export interface SkillContextItem {
  name: string;
  description: string;
}

export const useSkills = () => {
  const api = useApi();

  const list = (surface?: SkillSurface | string) =>
    api.get<{ skills: SkillItem[] }>(`/skills${surface ? `?surface=${encodeURIComponent(surface)}` : ''}`);
  const market = () => api.get<{ items: MarketSkill[] }>('/skills/market');
  const mounts = () => api.get<{ mounts: SkillMount[] }>('/skills/mounts');
  const context = (surface: SkillSurface | string) =>
    api.get<{ skills: SkillContextItem[] }>(`/skills/context?surface=${encodeURIComponent(surface)}`);
  const detail = (id: string) => api.get<{ skill: SkillItem | null }>(`/skills/${id}`);

  /** GitHub 仓库搜索：服务端 60s 缓存，失败时返回 { items: [], error } */
  const searchGithub = (params: { q?: string; sort?: 'stars' | 'updated'; page?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.q?.trim()) qs.set('q', params.q.trim());
    if (params.sort) qs.set('sort', params.sort);
    if (params.page && params.page > 1) qs.set('page', String(params.page));
    const suffix = qs.toString();
    return api.get<GithubSearchResult>(`/skills/github/search${suffix ? `?${suffix}` : ''}`);
  };

  /** 模拟安装（保留旧行为，不联网） */
  const install = (body: {
    source: 'github';
    repo: string;
    ref?: string;
    subdir?: string;
  }) => api.post<{ skill: SkillItem }>('/skills/install', body);

  /** 真实安装：拉 raw.githubusercontent.com 的 SKILL.md，默认启用=false */
  const installGithub = (body: { repo: string; ref?: string; subdir?: string }) =>
    api.post<InstallGithubResult>('/skills/install-github', body);

  const setEnabled = (id: string, enabled: boolean) =>
    api.post<{ skill: SkillItem | null }>(`/skills/${id}/${enabled ? 'enable' : 'disable'}`);

  const setMount = (id: string, surface: SkillSurface, enabled: boolean) =>
    api.post<{ skill: SkillItem | null }>(`/skills/${id}/mount`, { surface, enabled });

  const uninstall = (id: string) => api.del<{ skill: SkillItem | null }>(`/skills/${id}`);

  return {
    list,
    market,
    mounts,
    context,
    detail,
    searchGithub,
    install,
    installGithub,
    setEnabled,
    setMount,
    uninstall,
  };
};
