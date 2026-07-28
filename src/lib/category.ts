import type { Category } from './types';

/**
 * 화면 구조는 2축이다.
 * - 컨텍스트(Context): 업무 / 일상  — 완전히 분리된 공간 (전환 버튼)
 * - 뷰(View): 할 일 / 메모          — 각 공간 안의 탭
 */
export type Context = Category;
export type View = 'todos' | 'notes';

export const CONTEXT_KEY = 'todo.context';
export const VIEW_KEY = 'todo.view';

export const CONTEXTS: Context[] = ['work', 'life'];
export const VIEWS: View[] = ['todos', 'notes'];

export const CONTEXT_LABEL: Record<Context, string> = {
  work: '업무',
  life: '일상',
};

export const VIEW_LABEL: Record<View, string> = {
  todos: '할 일',
  notes: '메모',
};

/** 저장값 검증 (구버전의 'all'/'notes' 등 무효값은 기본값으로). */
export function normalizeContext(value: string | null): Context {
  return value === 'work' || value === 'life' ? value : 'work';
}

export function normalizeView(value: string | null): View {
  return value === 'todos' || value === 'notes' ? value : 'todos';
}
