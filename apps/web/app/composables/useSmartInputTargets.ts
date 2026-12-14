/**
 * 智能输入框目标注册表
 *
 * 全局语音（顶栏按钮 / ⌘⇧K）转写后，文本回填到「最近聚焦的输入框」；
 * 没有注册目标时兼容旧行为——回填并发送副驾。
 *
 * 每个可语音输入的元素注册一个 SmartInputTarget；focusin 时自动锁定 active。
 */
export type SmartInsertMode = 'at-cursor' | 'replace' | 'append' | 'replace-selection';
export type PolishMode = 'polish' | 'shorten' | 'expand' | 'rewrite' | 'fix';

export interface SmartInputTarget {
  id: string;
  el: HTMLElement;
  getValue(): string;
  insert(text: string, mode?: SmartInsertMode): void;
  /** 搜索/URL/数值字段为 false：只做语音插入，不显示 AI 优化按钮 */
  supportsAi: boolean;
  aiMode?: PolishMode;
  fieldHint?: string;
}

const targets = new Map<string, SmartInputTarget>();
let activeId: string | null = null;
let focusBound = false;

export function registerSmartInput(t: SmartInputTarget): () => void {
  targets.set(t.id, t);
  if (t.el instanceof HTMLElement) t.el.dataset.smartInputId = t.id;
  return () => {
    targets.delete(t.id);
    if (activeId === t.id) activeId = null;
  };
}

export function setActiveSmartInput(id: string | null): void {
  activeId = id;
}

export function getActiveSmartInput(): SmartInputTarget | null {
  return activeId ? targets.get(activeId) ?? null : null;
}

export function getSmartInput(id: string): SmartInputTarget | null {
  return targets.get(id) ?? null;
}

export function getActiveSmartInputId(): string | null {
  return activeId;
}

export function listSmartInputs(): SmartInputTarget[] {
  return [...targets.values()];
}

/** 全局绑定一次 focusin：聚焦带 data-smart-input-id 的元素时锁定目标 */
export function bindSmartInputFocus(): void {
  if (focusBound || typeof window === 'undefined') return;
  focusBound = true;
  window.addEventListener('focusin', (ev) => {
    const el = ev.target as HTMLElement | null;
    const id = el?.closest?.('[data-smart-input-id]')?.getAttribute('data-smart-input-id');
    if (id && targets.has(id)) { activeId = id; return; }
    // 聚焦到任意可编辑元素但不是注册目标：清空 active，避免误回填到上一个输入框
    const tag = el?.tagName?.toLowerCase();
    if (el && (tag === 'input' || tag === 'textarea' || el.isContentEditable)) activeId = null;
  });
  // focusout 不立即清空：顶栏按钮点击会先 blur 输入框，需等 120ms 看焦点是否落到另一个目标
  window.addEventListener('focusout', () => {
    setTimeout(() => {
      const el = document.activeElement as HTMLElement | null;
      const id = el?.closest?.('[data-smart-input-id]')?.getAttribute('data-smart-input-id');
      if (id && targets.has(id)) activeId = id;
      // 否则保留上一个 active：顶栏语音按钮点击后仍能回填到刚才的输入框
    }, 120);
  });
}
