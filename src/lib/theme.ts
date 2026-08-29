export type Theme = 'dark' | 'light';

export const THEMES: Theme[] = ['dark', 'light'];

export const THEME_LABEL: Record<Theme, string> = {
  dark: '다크',
  light: '라이트',
};

export const DEFAULT_THEME: Theme = 'light';
export const THEME_KEY = 'todo-theme';

/** 저장된 값이 유효하지 않으면(구버전 페이퍼 테마 등) 기본값으로. */
export function normalizeTheme(value: string | null): Theme {
  return value === 'dark' || value === 'light' ? value : DEFAULT_THEME;
}

/**
 * 별도 창(빠른 추가·알람)에는 앱이 건 data-theme 이 닿지 않는다 —
 * 같은 origin 이라 localStorage 는 공유되므로 저장된 값을 직접 읽어 건다.
 */
export function applyStoredTheme() {
  document.documentElement.dataset.theme = normalizeTheme(localStorage.getItem(THEME_KEY));
}
