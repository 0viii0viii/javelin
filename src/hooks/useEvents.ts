import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { CalEvent, Category } from '../lib/types';

export type EventDraft = Pick<CalEvent, 'title' | 'date'> &
  Partial<Pick<CalEvent, 'end_date' | 'time' | 'yearly' | 'kind' | 'note'>>;

/**
 * 캘린더 일정.
 * 매년 반복(기념일)이 있어서 '기간으로 잘라 받기'가 어렵다 — 개인 일정은 많아야 수백 건이라
 * 통째로 받아두고 회차 계산은 클라이언트에서 한다(lib/event.ts).
 *
 * 공간(업무/일상)도 같은 이유로 서버가 아니라 여기서 거른다 — 어차피 전부 받아온 뒤라
 * 쿼리를 나누면 공간을 오갈 때마다 왕복만 늘어난다.
 */
export function useEvents(userId: string, context: Category) {
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .order('date', { ascending: true });
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    setError(null);
    setEvents(data as CalEvent[]);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setEvents([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    void load();
  }, [userId, load]);

  const visible = useMemo(() => events.filter((e) => e.category === context), [events, context]);

  const add = useCallback(async (draft: EventDraft): Promise<CalEvent | undefined> => {
    const { data, error } = await supabase
      .from('events')
      .insert({
        title: draft.title,
        date: draft.date,
        end_date: draft.end_date ?? null,
        time: draft.time ?? null,
        yearly: draft.yearly ?? false,
        kind: draft.kind ?? 'event',
        note: draft.note ?? '',
        category: context,
      })
      .select()
      .single();
    if (error) {
      setError(error.message);
      return;
    }
    const ev = data as CalEvent;
    setEvents((prev) => [...prev, ev]);
    return ev;
  }, [context]);

  const update = useCallback(async (id: string, patch: Partial<EventDraft>) => {
    // 낙관적 갱신 — 편집 중 입력이 튀지 않게 refetch 하지 않는다.
    // 캘린더엔 포커스 재조회가 없어서, 실패한 채로 두면 탭을 나갔다 올 때까지 서버와 어긋난다.
    let rollback: CalEvent[] = [];
    setEvents((prev) => {
      rollback = prev;
      return prev.map((e) => (e.id === id ? { ...e, ...patch } : e));
    });
    const { error } = await supabase
      .from('events')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) {
      setError(error.message);
      setEvents(rollback);
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    const prev = events;
    setEvents((cur) => cur.filter((e) => e.id !== id));
    const { error } = await supabase.from('events').delete().eq('id', id);
    if (error) {
      setError(error.message);
      setEvents(prev); // 실패하면 되돌린다
    }
  }, [events]);

  return { events: visible, loading, error, add, update, remove, refetch: load };
}
