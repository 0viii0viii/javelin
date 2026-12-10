import { useEffect, useMemo, useState } from 'react';
import type { Context } from '../lib/category';
import { localTodayStr } from '../lib/date';
import type { Todo } from '../lib/types';

interface Selection {
  date: string;
  work: string[];
  life: string[];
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

export function useTodayFocus(
  userId: string,
  context: Context,
  today: string,
  incomplete: Todo[] | null,
) {
  const key = `javelin.todayFocus.${userId}`;
  const [selection, setSelection] = useState(() => readSelection(key));

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setSelection(readSelection(key));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  useEffect(() => {
    if (localTodayStr() !== today) return;
    const saved = readSelection(key);
    if (!saved) return;
    if (saved.date !== today) {
      localStorage.removeItem(key);
      setSelection(null);
      return;
    }
    // 첫 조회가 성공한 뒤에만 검사해야 일시적인 연결 장애가 선택을 지우지 않는다.
    if (!incomplete || saved.work.length + saved.life.length === 0) return;
    const categories = new Map(incomplete.map((todo) => [todo.id, todo.category]));
    const work = saved.work.filter((id) => categories.get(id) === 'work');
    const life = saved.life.filter((id) => categories.get(id) === 'life');
    if (work.length === saved.work.length && life.length === saved.life.length) return;
    const next = { date: today, work, life };
    localStorage.setItem(key, JSON.stringify(next));
    setSelection(next);
  }, [key, today, incomplete]);

  function toggleFocus(id: string) {
    // 절전 직후 자정 타이머보다 클릭이 먼저 도착해도 지난 날짜에 쓰지 않는다.
    if (localTodayStr() !== today) return;
    const saved = readSelection(key);
    const next = saved?.date === today ? saved : { date: today, work: [], life: [] };
    const ids = next[context];
    next[context] = ids.includes(id) ? ids.filter((selected) => selected !== id) : [...ids, id];
    localStorage.setItem(key, JSON.stringify(next));
    setSelection(next);
  }

  const ids = useMemo(
    () => new Set(selection?.date === today ? selection[context] : []),
    [selection, context, today],
  );
  return { ids, toggleFocus };
}
