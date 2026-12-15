/** 一稿多吃 / 成稿 / 封面等异步任务的统一轮询封装。 */

export interface PollJobOptions<T = any> {
  /** 轮询间隔（ms），默认 400 */
  interval?: number;
  /** 最大轮询次数，默认 60（约 24s） */
  maxAttempts?: number;
  /** 第一次请求前是否跳过等待（恢复轮询时可立即查一次） */
  immediate?: boolean;
  onSuccess?: (job: T) => void | Promise<void>;
  onFailure?: (job: T) => void | Promise<void>;
  onTimeout?: () => void;
}

/**
 * 轮询 job 状态：success / failed / cancelled 立即收敛并回调，超时给统一提示。
 * 返回 job（终态）或 null（超时）；网络抖动按次忽略继续轮询。
 */
export const pollJob = async <T = any>(
  workspaceId: string,
  jobId: string,
  options: PollJobOptions<T> = {},
): Promise<T | null> => {
  const api = useApi();
  const interval = options.interval ?? 400;
  const maxAttempts = options.maxAttempts ?? 60;
  for (let i = 0; i < maxAttempts; i += 1) {
    if (i > 0 || !options.immediate) await new Promise((resolve) => setTimeout(resolve, interval));
    try {
      const job = await api.get<T>(`/workspaces/${workspaceId}/jobs/${jobId}`);
      const status = (job as any)?.status;
      if (status === 'success') {
        await options.onSuccess?.(job);
        return job;
      }
      if (status === 'failed' || status === 'cancelled') {
        await options.onFailure?.(job);
        return job;
      }
    } catch {
      /* retry */
    }
  }
  (options.onTimeout ?? (() => notify('生成超时，可在任务与成果里查看')))();
  return null;
};

/** composable 形式：页面里 `const { pollJob } = useJobPolling()` 与直接 import pollJob 等价。 */
export const useJobPolling = () => ({ pollJob });
