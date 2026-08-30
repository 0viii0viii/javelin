import type { Category } from './types';

/**
 * 화면 구조는 2축이다.
 * - 컨텍스트(Context): 업무 / 일상          — 완전히 분리된 공간 (전환 버튼)
 * - 뷰(View): 할 일 / 캘린더 / 개인정보     — 각 공간 안의 탭
 *
 * 세 뷰가 **전부** 공간을 나눈다. 한때 일정과 개인정보는 나누지 않았는데
 * ("어디에 넣을지 고민하게 만든다"), 실제로 써보니 반대였다 — 업무 공간에서 집 주소가,
 * 일상 공간에서 회사 일정이 계속 눈에 걸렸다. 고르는 부담보다 섞이는 부담이 컸다.
 */
export type Context = Category;
export type View = 'todos' | 'calendar' | 'personal';

export const CONTEXT_KEY = 'javelin.context';
export const VIEW_KEY = 'javelin.view';

export const CONTEXTS: Context[] = ['work', 'life'];
export const VIEWS: View[] = ['todos', 'calendar', 'personal'];

export const CONTEXT_LABEL: Record<Context, string> = {
  work: '업무',
  life: '일상',
};

export const VIEW_LABEL: Record<View, string> = {
  todos: '할 일',
  calendar: '캘린더',
  personal: '개인정보',
};

/** 저장값 검증 (구버전의 'all'/'notes' 등 무효값은 기본값으로). */
export function normalizeContext(value: string | null): Context {
  return value === 'work' || value === 'life' ? value : 'work';
}

export function normalizeView(value: string | null): View {
  return VIEWS.includes(value as View) ? (value as View) : 'todos';
}
