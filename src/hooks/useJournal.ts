import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { addDays, dateToStr, dayStartISO, localTodayStr, nextOccurrence, strToDate } from '../lib/date';
import { resetChecklist } from '../lib/html';
import type { Category, RepeatRule, Todo, TodoView } from '../lib/types';
import { useWindowFocus } from './useWindowFocus';

export interface DaySection {
  dateStr: string;
  items: TodoView[];
}

const INITIAL_PAST_DAYS = 10;
const LOAD_STEP_DAYS = 14;

/** completed_at(ISO) → 로컬 YYYY-MM-DD. */
function completedLocalDate(iso: string): string {
  return dateToStr(new Date(iso));
}

/**
 * 날짜별 저널 모델.
 * - 미완료(done=false) 전부는 '오늘' 섹션에 이월되어 표시.
 * - 완료 항목은 completed_at 로컬 날짜 섹션에 표시.
 * - 과거로 무한 스크롤(loadMore)하며 완료분을 더 불러온다.
 */
export function useJournal(userId: string | undefined) {
  const [todayStr, setTodayStr] = useState(localTodayStr);
  const [incomplete, setIncomplete] = useState<Todo[]>([]);
  const [completed, setCompleted] = useState<Todo[]>([]);
  const [fromDate, setFromDate] = useState(() => addDays(todayStr, -INITIAL_PAST_DAYS));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const midnightTimer = useRef<number | undefined>(undefined);

  const syncLocalDay = useCallback(function syncLocalDay() {
    window.clearTimeout(midnightTimer.current);
    const now = new Date();
    const today = localTodayStr(now);
    setTodayStr(today);
    // 일광 절약 시간으로 하루 길이가 달라도 다음 로컬 자정에 갱신한다.
    const midnight = strToDate(addDays(today, 1));
    midnightTimer.current = window.setTimeout(syncLocalDay, midnight.getTime() - now.getTime());
  }, []);

  useEffect(() => {
    syncLocalDay();
    return () => window.clearTimeout(midnightTimer.current);
  }, [syncLocalDay]);

  const load = useCallback(async () => {
    if (!userId) return;
    setError(null);

    const [inc, comp] = await Promise.all([
      supabase
        .from('todos')
        .select('*')
        .eq('done', false)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase
        .from('todos')
        .select('*')
        .eq('done', true)
        .gte('completed_at', dayStartISO(fromDate))
        .order('completed_at', { ascending: true }),
    ]);

    if (inc.error || comp.error) {
      setError((inc.error ?? comp.error)!.message);
      setLoading(false);
      return;
    }
    setIncomplete(inc.data as Todo[]);
    setCompleted(comp.data as Todo[]);
    setLoading(false);
  }, [userId, fromDate]);

  useWindowFocus(() => {
    // 절전이나 백그라운드에서 자정 타이머가 늦어져도 복귀하면 바로 날짜를 맞춘다.
    syncLocalDay();
    void load();
  });

  useEffect(() => {
    if (!userId) {
      setIncomplete([]);
      setCompleted([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    void load();
  }, [userId, load]);

  // 날짜 섹션: 오늘 → fromDate 까지 (모든 날짜, 빈 날 포함해 연속)
  const days = useMemo<DaySection[]>(() => {
    const byDate = new Map<string, Todo[]>();
    for (const c of completed) {
      if (!c.completed_at) continue;
      const d = completedLocalDate(c.completed_at);
      (byDate.get(d) ?? byDate.set(d, []).get(d)!).push(c);
    }

    const toView = (t: Todo): TodoView => ({
      ...t,
      // 반복(루틴)은 '이월'로 보지 않는다 — 한 번 거르면 영영 배지가 붙어 있게 되고,
      // 루틴은 어차피 매번 다시 해야 하는 것이라 지난 회차라는 표시가 의미가 없다.
      carried_over: !t.done && !t.repeat && t.target_date < todayStr,
    });

    const sections: DaySection[] = [];
    let d = todayStr;
    while (d >= fromDate) {
      const dayCompleted = (byDate.get(d) ?? []).map(toView);
      const items =
        d === todayStr
          ? [
              // 미래 날짜로 예약된 항목(반복의 다음 회차 등)은 그 날이 되기 전엔 보이지 않는다
              ...incomplete.filter((t) => t.target_date <= todayStr).map(toView),
              ...dayCompleted,
            ]
          : dayCompleted;
      sections.push({ dateStr: d, items });
      d = addDays(d, -1);
    }
    // 과거가 위, 오늘이 맨 아래로 (오래된 → 최신)
    return sections.reverse();
  }, [incomplete, completed, fromDate, todayStr]);

  const loadMore = useCallback(() => {
    setFromDate((prev) => addDays(prev, -LOAD_STEP_DAYS));
  }, []);

  // ---- 변경 작업 ----
  /**
   * 새 항목 추가. afterId 를 주면 그 항목 '바로 아래'에 끼워 넣는다(뒤 항목들의 sort_order 를 한 칸씩 민다).
   * 없으면 맨 아래로.
   */
  const add = useCallback(
    async (category: Category, afterId?: string): Promise<string | undefined> => {
      if (!userId) return;
      setError(null);
      // 두 공간에서 동시에 추가해도 서로의 순서를 밀지 않는다.
      const items = incomplete.filter((t) => t.category === category);
      const idx = afterId ? items.findIndex((t) => t.id === afterId) : -1;
      const nextOrder =
        idx === -1
          ? items.reduce((m, t) => Math.max(m, t.sort_order + 1), 0)
          : items[idx].sort_order + 1;

      const shiftedOrders = new Map(
        (idx === -1 ? [] : items.slice(idx + 1)).map((t) => [t.id, t.sort_order + 1]),
      );
      if (shiftedOrders.size > 0) {
        const shifted = await Promise.all(
          [...shiftedOrders].map(([id, sort_order]) =>
            supabase.from('todos').update({ sort_order }).eq('id', id),
          ),
        );
        const failed = shifted.find((r) => r.error);
        if (failed?.error) {
          setError(failed.error.message);
          return;
        }
      }

      const { data, error } = await supabase
        .from('todos')
        .insert({ target_date: todayStr, sort_order: nextOrder, category })
        .select()
        .single();
      if (error) {
        setError(error.message);
        return;
      }
      const created = data as Todo;
      // 늦은 응답은 해당 항목만 반영해 다른 공간의 추가와 편집 내용을 보존한다.
      setIncomplete((prev) => {
        const next = prev.map((t) => {
          const sortOrder = shiftedOrders.get(t.id);
          return sortOrder === undefined ? t : { ...t, sort_order: sortOrder };
        });
        if (!next.some((t) => t.id === created.id)) next.push(created);
        return next.sort(
          (a, b) => a.sort_order - b.sort_order || Date.parse(a.created_at) - Date.parse(b.created_at),
        );
      });
      return created.id;
    },
    [userId, todayStr, incomplete],
  );

  // 분류 변경 (업무 ↔ 일상) — 낙관적 갱신.
  const setCategory = useCallback(async (id: string, category: Category) => {
    setIncomplete((prev) => prev.map((t) => (t.id === id ? { ...t, category } : t)));
    setCompleted((prev) => prev.map((t) => (t.id === id ? { ...t, category } : t)));
    const { error } = await supabase.from('todos').update({ category }).eq('id', id);
    if (error) setError(error.message);
  }, []);

  // 타이핑 저장 — refetch 하지 않음(커서 유지). 로컬 content 도 갱신.
  const updateContent = useCallback(async (id: string, content: string) => {
    setIncomplete((prev) => prev.map((t) => (t.id === id ? { ...t, content } : t)));
    setCompleted((prev) => prev.map((t) => (t.id === id ? { ...t, content } : t)));
    const { error } = await supabase.from('todos').update({ content }).eq('id', id);
    if (error) setError(error.message);
  }, []);

  const toggle = useCallback(
    async (todo: TodoView) => {
      const patch = todo.done
        ? { done: false, completed_at: null }
        : { done: true, completed_at: new Date().toISOString() };
      const { error } = await supabase.from('todos').update(patch).eq('id', todo.id);
      if (error) {
        setError(error.message);
        return;
      }

      // 반복 항목을 '완료'하면 다음 회차를 만들어 둔다 (해제할 때는 만들지 않는다).
      if (!todo.done && todo.repeat) {
        const next = nextOccurrence(todo.target_date, todo.repeat, todayStr);
        // 오늘 체크해둔 하위 항목까지 그대로 넘어가면 내일 루틴이 이미 다 끝난 꼴이 된다
        const nextContent = resetChecklist(todo.content);
        // 완료 → 해제 → 완료를 반복해도 회차가 겹쳐 쌓이지 않게 먼저 확인한다
        const { data: dup } = await supabase
          .from('todos')
          .select('id')
          .eq('done', false)
          .eq('target_date', next)
          .eq('content', nextContent)
          .eq('category', todo.category)
          .limit(1);
        if (dup?.length) {
          await load();
          return;
        }
        const { error: repeatError } = await supabase.from('todos').insert({
          content: nextContent,
          target_date: next,
          sort_order: todo.sort_order,
          category: todo.category,
          repeat: todo.repeat,
          due_date: todo.due_date ? next : null, // 마감일도 같이 밀어준다
        });
        if (repeatError) setError(repeatError.message);
      }

      await load();
    },
    [load, todayStr],
  );

  const remove = useCallback(
    async (id: string) => {
      const { error } = await supabase.from('todos').delete().eq('id', id);
      if (error) {
        setError(error.message);
        return;
      }
      await load();
    },
    [load],
  );

  /** 마감일 설정/해제 (YYYY-MM-DD 또는 null). */
  const setDue = useCallback(async (id: string, due_date: string | null) => {
    setIncomplete((prev) => prev.map((t) => (t.id === id ? { ...t, due_date } : t)));
    setCompleted((prev) => prev.map((t) => (t.id === id ? { ...t, due_date } : t)));
    const { error } = await supabase.from('todos').update({ due_date }).eq('id', id);
    if (error) setError(error.message);
  }, []);

  /** 반복 규칙 설정/해제. */
  const setRepeat = useCallback(async (id: string, repeat: RepeatRule | null) => {
    setIncomplete((prev) => prev.map((t) => (t.id === id ? { ...t, repeat } : t)));
    setCompleted((prev) => prev.map((t) => (t.id === id ? { ...t, repeat } : t)));
    const { error } = await supabase.from('todos').update({ repeat }).eq('id', id);
    if (error) setError(error.message);
  }, []);

  /**
   * 알림 걸기/해제. remind_rule 을 주면 반복 알림이 되어 울린 뒤 다음 시각으로 넘어간다.
   * remind_at 을 null 로 주면 규칙까지 함께 해제한다.
   */
  const setReminder = useCallback(
    async (id: string, remind_at: string | null, remind_rule: RepeatRule | null = null) => {
      const patch = { remind_at, remind_rule: remind_at ? remind_rule : null };
      setIncomplete((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      setCompleted((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      const { error } = await supabase.from('todos').update(patch).eq('id', id);
      if (error) setError(error.message);
    },
    [],
  );

  // 드래그 재정렬: 낙관적으로 로컬 순서를 바꾸고 sort_order 를 일괄 저장.
  // orderedVisibleIds 는 현재 탭에서 '보이는' 미완료 항목의 새 순서.
  // 필터로 숨겨진 다른 분류 항목은 원래 슬롯에 고정한 채, 보이는 항목만 그 자리들 안에서 재배치한다.
  const reorder = useCallback(
    async (orderedVisibleIds: string[]) => {
      const visible = new Set(orderedVisibleIds);
      let vi = 0;
      const newOrderIds = incomplete.map((t) => (visible.has(t.id) ? orderedVisibleIds[vi++] : t.id));
      const map = new Map(incomplete.map((t) => [t.id, t]));
      const ordered = newOrderIds.map((id) => map.get(id)).filter(Boolean) as Todo[];
      const full = ordered.map((t, sort_order) => ({ ...t, sort_order }));
      setIncomplete(full);
      const results = await Promise.all(
        full.map(({ id, sort_order }) =>
          supabase.from('todos').update({ sort_order }).eq('id', id),
        ),
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) setError(failed.error.message);
    },
    [incomplete],
  );

  return {
    days,
    loading,
    error,
    todayStr,
    refetch: load,
    loadMore,
    add,
    updateContent,
    toggle,
    remove,
    reorder,
    setCategory,
    setReminder,
    setDue,
    setRepeat,
  };
}
