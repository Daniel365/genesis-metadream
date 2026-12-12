type Mode = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'metadream-color-mode';
let media: MediaQueryList | null = null;

const systemPrefersDark = () => (typeof window === 'undefined' ? false : window.matchMedia('(prefers-color-scheme: dark)').matches);

export const useTheme = () => {
  const mode = useState<Mode>('color-mode', () => 'light');
  const resolved = useState<'light' | 'dark'>('color-mode-resolved', () => 'light');

  const apply = () => {
    if (typeof document === 'undefined') return;
    const next = mode.value === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : mode.value;
    resolved.value = next;
    const root = document.documentElement;
    root.classList.toggle('dark', next === 'dark');
    root.style.colorScheme = next;
    root.dataset.colorMode = mode.value;
  };

  const setMode = (next: Mode) => {
    mode.value = next;
    apply();
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* private mode */
    }
  };

  const toggle = () => setMode(resolved.value === 'dark' ? 'light' : 'dark');

  const init = () => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Mode | null;
      if (saved === 'light' || saved === 'dark' || saved === 'system') mode.value = saved;
    } catch {
      /* noop */
    }
    apply();
    if (!media) {
      media = window.matchMedia('(prefers-color-scheme: dark)');
      media.addEventListener('change', () => {
        if (mode.value === 'system') apply();
      });
    }
  };

  return { mode, resolved, setMode, toggle, init };
};

/** 工作台配色（4 套），写到 <html data-project-theme>，与深浅色正交 */
export const usePalette = () => {
  const workspace = useWorkspace();
  const palette = useState<string>('palette', () => 'plum');

  const apply = (next: string) => {
    palette.value = next;
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.projectTheme = next;
  };

  const init = () => {
    const fromWorkspace = (workspace.value?.theme as string) || 'plum';
    let saved = '';
    try {
      saved = localStorage.getItem('metadream-palette') ?? '';
    } catch {
      /* noop */
    }
    apply(fromWorkspace || saved || 'plum');
  };

  const set = (next: string) => {
    apply(next);
    try {
      localStorage.setItem('metadream-palette', next);
    } catch {
      /* noop */
    }
  };

  watch(
    () => workspace.value?.theme,
    (next) => {
      if (next && next !== palette.value) apply(next);
    },
  );

  return { palette, set, init, apply };
};
