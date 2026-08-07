import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Category, Note } from '../lib/types';

/** 서버 응답 정규화 — 배열/불리언 필드가 비어 오는 경우를 막는다. */
function normalize(n: Note): Note {
  return { ...n, entries: n.entries ?? [], tags: n.tags ?? [], pinned: n.pinned ?? false };
}

/**
 * 정렬 기준: 고정 먼저 → 마지막으로 손댄 시각 최신순.
 *
 * '쓴 시각(used_at)'과 '고친 시각(updated_at)' 중 늦은 쪽을 쓴다.
 * used_at 만 보면 예전에 한 번 복사한 뒤로 계속 고쳐 쓰는 노트가 아래에 눌려 있고,
 * updated_at 만 보면 읽기만 하는 노트(토큰 같은 것)가 밀려난다.
 */
function lastTouched(n: Note): string {
  const used = n.used_at ?? '';
  return used > n.updated_at ? used : n.updated_at;
}

function sortNotes(list: Note[]): Note[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return lastTouched(b).localeCompare(lastTouched(a));
  });
}

/**
 * 영구 노트 모델.
 * - 목록은 '고정 → 최근 사용' 순. 읽기만 하고 안 고치는 노트(토큰 등)가 아래로 밀리지 않게.
 * - 삭제는 소프트 삭제(deleted_at)라 되돌릴 수 있다.
 * 편집 중 커서 유지를 위해 update/remove 는 낙관적 로컬 갱신만 하고 refetch 하지 않는다.
 */
export function useNotes(userId: string | undefined, category: Category) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 공간(업무/일상)을 빠르게 오갈 때 늦게 도착한 이전 요청이 화면을 덮어쓰지 않도록 세대 번호로 거른다.
  const reqId = useRef(0);
  // 저장이 날아가는 중인지 — 배경 동기화가 방금 적은 걸 되돌리지 않게 세어둔다.
  const writing = useRef(0);

  /** 서버 쓰기 하나를 감싼다. 실패는 에러 메시지로만 알리고 낙관적 갱신은 그대로 둔다. */
  const write = useCallback(async (run: () => PromiseLike<{ error: { message: string } | null }>) => {
    writing.current += 1;
    try {
      const { error } = await run();
      if (error) setError(error.message);
    } finally {
      writing.current -= 1;
    }
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    const my = ++reqId.current;
    setError(null);
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('category', category)
      .is('deleted_at', null);
    if (my !== reqId.current) return; // 더 최신 요청이 있으면 이 응답은 버린다
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    // 서버에 없는(구버전) 필드는 안전한 기본값으로 — undefined 가 그대로 저장되어
    // 기존 항목을 지우는 사고를 막는다.
    setNotes(sortNotes((data as Note[]).map(normalize)));
    setLoading(false);
  }, [userId, category]);

  useEffect(() => {
    if (!userId) {
      setNotes([]);
      setLoading(false);
      return;
    }
    // 공간이 바뀌면 목록을 즉시 비운다.
    // 안 그러면 새 목록이 도착할 때까지 '이전 공간의 메모'가 그대로 보여서
    // 전환이 안 된 것처럼 느껴진다.
    setNotes([]);
    setLoading(true);
    void load();
  }, [userId, load]);

  const add = useCallback(async (): Promise<string | undefined> => {
    if (!userId) return;
    const { data, error } = await supabase.from('notes').insert({ category }).select().single();
    if (error) {
      setError(error.message);
      return;
    }
    const note = normalize(data as Note);
    setNotes((prev) => sortNotes([note, ...prev]));
    return note.id;
  }, [userId, category]);

  const update = useCallback(
    async (id: string, patch: Partial<Pick<Note, 'title' | 'entries' | 'tags'>>) => {
      if (patch.entries && !Array.isArray(patch.entries)) return; // 방어
      const updated_at = new Date().toISOString();
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch, updated_at } : n)));
      await write(() => supabase.from('notes').update({ ...patch, updated_at }).eq('id', id));
    },
    [write],
  );

  /** 열람·복사 기록 — 자주 쓰는 노트가 위로 올라오게 한다. */
  const touch = useCallback(
    async (id: string) => {
      const used_at = new Date().toISOString();
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, used_at } : n)));
      await write(() => supabase.from('notes').update({ used_at }).eq('id', id));
    },
    [write],
  );

  const togglePin = useCallback(
    async (id: string, pinned: boolean) => {
      setNotes((prev) => sortNotes(prev.map((n) => (n.id === id ? { ...n, pinned } : n))));
      await write(() => supabase.from('notes').update({ pinned }).eq('id', id));
    },
    [write],
  );

  /** 소프트 삭제 — 목록에서만 빼고 행은 남긴다(되돌리기용). */
  const remove = useCallback(
    async (id: string) => {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      await write(() =>
        supabase.from('notes').update({ deleted_at: new Date().toISOString() }).eq('id', id),
      );
    },
    [write],
  );

  const restore = useCallback(async (id: string) => {
    writing.current += 1;
    const { data, error } = await supabase
      .from('notes')
      .update({ deleted_at: null })
      .eq('id', id)
      .select()
      .single();
    writing.current -= 1;
    if (error) {
      setError(error.message);
      return;
    }
    const note = normalize(data as Note);
    // 되살린 노트가 지금 보고 있는 공간의 것일 때만 목록에 되돌린다
    if (note.category !== category) return;
    setNotes((prev) => sortNotes([...prev.filter((n) => n.id !== id), note]));
  }, [category]);

  /** 완전 삭제 — 빈 노트 정리처럼 되돌릴 필요가 없을 때만. */
  const purge = useCallback(
    async (id: string) => {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      await write(() => supabase.from('notes').delete().eq('id', id));
    },
    [write],
  );

  /**
   * 배경 동기화 — 창으로 돌아왔을 때 다시 읽는다.
   * 저장이 날아가는 중이면 건너뛴다. 안 그러면 방금 적은 줄이 서버의 옛 값으로 되돌아간다.
   */
  const refetch = useCallback(async () => {
    if (writing.current > 0) return;
    await load();
  }, [load]);

  return { notes, loading, error, add, update, touch, togglePin, remove, restore, purge, refetch };
}
