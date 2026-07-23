/**
 * Tiny theme hook — persists dark/light preference in localStorage and
 * toggles the `dark` class on <html>. Phase 5 polish.
 */
import { useEffect, useState } from 'react';

type Theme = 'dark' | 'light';
const KEY = 'git-sense:theme';

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof localStorage === 'undefined') return 'dark';
    const saved = localStorage.getItem(KEY) as Theme | null;
    return saved ?? 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(KEY, theme);
  }, [theme]);

  return {
    theme,
    toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    setTheme,
  };
}
