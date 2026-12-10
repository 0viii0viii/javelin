import { useEffect, useMemo, useRef, useState } from 'react';
import type { Context } from '../lib/category';
import { localTodayStr } from '../lib/date';
import type { Todo } from '../lib/types';

interface Selection {
  date: string;
  work: string[];
  life: string[];
}

function filterSelection(selection: Selection, keep: (id: string, context: Context) => boolean) {
  const work = selection.work.filter((id) => keep(id, 'work'));
  const life = selection.life.filter((id) => keep(id, 'life'));
  return work.length === selection.work.length && life.length === selection.life.length
    ? selection
    : { date: selection.date, work, life };
}

function readSelection(key: string): Selection | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof value?.date === 'string' && [value.work, value.life].every(
      (ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'),
    )) {
      return { date: value.date, work: value.work, life: value.life };
    }
  } catch {
    // 이전에 저장된 선택을 읽을 수 없으면 빈 목록으로 시작한다.
  }
  return null;
}

function writeSelection(key: string, selection: Selection | null): boolean {
  try {
    if (selection) localStorage.setItem(key, JSON.stringify(selection));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function useTodayFocus(
  userId: string,
  context: Context,
  today: string,
  incomplete: Todo[] | null,
) {
  const key = `javelin.todayFocus.${userId}`;
  const [selection, setSelection] = useState(() => readSelection(key));
  const [storageError, setStorageError] = useState<'toggle' | 'cleanup' | null>(null);
  // 저장이 막힌 동안 완료 해제나 다른 선택으로 정리한 ID가 되살아나지 않게 한다.
  const pendingCleanup = useRef<{ date: string; ids: Set<string> } | null>(null);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      const saved = readSelection(key);
      const pending = pendingCleanup.current;
      setSelection(saved && pending?.date === saved.date
        ? filterSelection(saved, (id) => !pending.ids.has(id))
        : saved);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  useEffect(() => {
    if (localTodayStr() !== today) return;
    const saved = readSelection(key);
    if (!saved) return;
    if (saved.date !== today) {
      setSelection(null);
      setStorageError(writeSelection(key, null) ? null : 'cleanup');
      return;
    }
    // 첫 조회가 성공한 뒤에만 검사해야 일시적인 연결 장애가 선택을 지우지 않는다.
    if (!incomplete || saved.work.length + saved.life.length === 0) return;
    const categories = new Map(incomplete.map((todo) => [todo.id, todo.category]));
    const removed = pendingCleanup.current?.date === today ? pendingCleanup.current.ids : new Set<string>();
    const next = filterSelection(saved, (id, space) => {
      if (categories.get(id) !== space) removed.add(id);
      return !removed.has(id);
    });
    if (next === saved) return;
    setSelection(next);
    if (writeSelection(key, next)) {
      pendingCleanup.current = null;
      setStorageError((previous) => previous === 'cleanup' ? null : previous);
    } else {
      pendingCleanup.current = { date: today, ids: removed };
      setStorageError('cleanup');
    }
  }, [key, today, incomplete]);

  function toggleFocus(id: string) {
    // 절전 직후 자정 타이머보다 클릭이 먼저 도착해도 지난 날짜에 쓰지 않는다.
    if (localTodayStr() !== today) return;
    const saved = readSelection(key);
    const pending = pendingCleanup.current;
    const current = saved?.date === today
      ? filterSelection(saved, (id) => pending?.date !== today || !pending.ids.has(id))
      : { date: today, work: [], life: [] };
    const ids = current[context];
    const next = { ...current, [context]: ids.includes(id) ? ids.filter((selected) => selected !== id) : [...ids, id] };
    if (!writeSelection(key, next)) {
      setStorageError('toggle');
      return;
    }
    pendingCleanup.current = null;
    setSelection(next);
    setStorageError(null);
  }

  const ids = useMemo(
    () => new Set(selection?.date === today ? selection[context] : []),
    [selection, context, today],
  );
  return { ids, toggleFocus, storageError };
}
