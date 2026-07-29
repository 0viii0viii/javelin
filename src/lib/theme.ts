export type Theme = 'dark' | 'light';

export const THEMES: Theme[] = ['dark', 'light'];

export const THEME_LABEL: Record<Theme, string> = {
  dark: '다크',
  light: '라이트',
};

export const DEFAULT_THEME: Theme = 'dark';
export const THEME_KEY = 'todo-theme';

/** 저장된 값이 유효하지 않으면(구버전 페이퍼 테마 등) 기본값으로. */
export function normalizeTheme(value: string | null): Theme {
  return value === 'dark' || value === 'light' ? value : DEFAULT_THEME;
}
