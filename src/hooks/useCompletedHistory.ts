import { useEffect, useState } from 'react';
import { addDays, dayStartISO, localTodayStr } from '../lib/date';
import { supabase } from '../lib/supabase';
import type { Category } from '../lib/types';

interface Completion {
  id: string;
  content: string;
  completed_at: string;
}

type History =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; records: Completion[] };

async function readHistory(category: Category, signal: AbortSignal) {
  const today = localTodayStr();
  const from = dayStartISO(addDays(today, -29));
  const until = dayStartISO(addDays(today, 1));
  const records: Completion[] = [];
  let cursor: string | undefined;

  // ID 커서로 읽으면 조회 중 앞쪽 행이 빠져도 다음 페이지를 건너뛰지 않는다.
  while (true) {
    const query = supabase
      .from('todos')
      .select('id, content, completed_at')
      .eq('category', category)
      .eq('done', true)
      .gte('completed_at', from)
      .lt('completed_at', until)
      .order('id')
      .limit(500)
      .abortSignal(signal);
    const { data, error } = await (cursor ? query.gt('id', cursor) : query);
    if (error) throw error;
    const last = data[data.length - 1];
    if (!last) break;
    records.push(...data);
    cursor = last.id;
  }

  return records.sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
}

export function useCompletedHistory(category: Category) {
  const [history, setHistory] = useState<History>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    void readHistory(category, request.signal).then(
      (records) => {
        if (!request.signal.aborted) setHistory({ status: 'ready', records });
      },
      () => {
        if (!request.signal.aborted) setHistory({ status: 'error' });
      },
    );
    return () => request.abort();
  }, [category, attempt]);

  function retry() {
    setHistory({ status: 'loading' });
    setAttempt((previous) => previous + 1);
  }

  return { history, retry };
}
