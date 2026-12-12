export const useWorkspace = () => useState<any>('workspace', () => null);
export const useMe = () => useState<any>('me', () => null);
export const useBilling = () => useState<any>('billing', () => null);
export const useToast = () => useState<{ id: number; text: string }[]>('toast', () => []);

export const notify = (text: string) => {
  const list = useToast();
  const id = Date.now() + Math.random();
  list.value.push({ id, text });
  setTimeout(() => {
    list.value = list.value.filter((t) => t.id !== id);
  }, 2600);
};

export const wsPath = (suffix = '') => {
  const ws = useWorkspace();
  return `/workspaces/${ws.value?.id}${suffix}`;
};

export const fmtCredits = (n: number) => `${n} 积分`;
export const fmtYuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`;

/** 页面可能在 layout 之前挂载，这里兜底拿到当前工作台 */
export const ensureWorkspace = async () => {
  const workspace = useWorkspace();
  if (workspace.value?.id) return workspace.value;
  const api = useApi();
  const list = await api.get<any[]>('/workspaces');
  workspace.value = list?.[0] ?? null;
  return workspace.value;
};
