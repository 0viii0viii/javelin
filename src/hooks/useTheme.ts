import { useCallback, useEffect, useState } from 'react';
import { THEME_KEY, normalizeTheme } from '../lib/theme';

/** 테마 상태 — data-theme 속성 + localStorage 로 지속. */
export function useTheme() {
  const [theme, setThemeState] = useState<string>(() =>
    normalizeTheme(localStorage.getItem(THEME_KEY)),
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const setTheme = useCallback((id: string) => {
    localStorage.setItem(THEME_KEY, id);
    setThemeState(id);
  }, []);

  return { theme, setTheme };
}
