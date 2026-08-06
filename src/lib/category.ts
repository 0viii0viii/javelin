import type { Category } from './types';

/**
 * 화면 구조는 2축이다.
 * - 컨텍스트(Context): 업무 / 일상          — 완전히 분리된 공간 (전환 버튼)
 * - 뷰(View): 할 일 / 캘린더 / 메모          — 각 공간 안의 탭
 *
 * 다만 캘린더(일정)만은 공간을 나누지 않는다 — 기념일을 업무·일상 중 어디에 넣을지
 * 고민하게 만드는 것보다 한 곳에 모으는 편이 낫다고 판단했다.
 */
export type Context = Category;
export type View = 'todos' | 'calendar' | 'notes';

export const CONTEXT_KEY = 'todo.context';
export const VIEW_KEY = 'todo.view';

export const CONTEXTS: Context[] = ['work', 'life'];
export const VIEWS: View[] = ['todos', 'calendar', 'notes'];

export const CONTEXT_LABEL: Record<Context, string> = {
  work: '업무',
  life: '일상',
};

export const VIEW_LABEL: Record<View, string> = {
  todos: '할 일',
  calendar: '캘린더',
  notes: '메모',
};

/** 저장값 검증 (구버전의 'all'/'notes' 등 무효값은 기본값으로). */
export function normalizeContext(value: string | null): Context {
  return value === 'work' || value === 'life' ? value : 'work';
}

export function normalizeView(value: string | null): View {
  return VIEWS.includes(value as View) ? (value as View) : 'todos';
}
