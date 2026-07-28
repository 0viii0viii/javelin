import { useCallback, useState } from 'react';
import {
  CONTEXT_KEY,
  VIEW_KEY,
  normalizeContext,
  normalizeView,
  type Context,
  type View,
} from '../lib/category';

/** 현재 작업 공간(업무/일상) + 뷰(할 일/메모) 상태 — localStorage 로 지속. */
export function useWorkspace() {
  const [context, setContextState] = useState<Context>(() =>
    normalizeContext(localStorage.getItem(CONTEXT_KEY)),
  );
  const [view, setViewState] = useState<View>(() => normalizeView(localStorage.getItem(VIEW_KEY)));

  const setContext = useCallback((c: Context) => {
    localStorage.setItem(CONTEXT_KEY, c);
    setContextState(c);
  }, []);

  const setView = useCallback((v: View) => {
    localStorage.setItem(VIEW_KEY, v);
    setViewState(v);
  }, []);

  return { context, setContext, view, setView };
}
