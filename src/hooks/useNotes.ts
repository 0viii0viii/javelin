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

/** 휴지통은 방금 지운 게 맨 위 — 찾으러 오는 건 대개 직전에 지운 것이다. */
function sortTrash(list: Note[]): Note[] {
  return [...list].sort((a, b) => (b.deleted_at ?? '').localeCompare(a.deleted_at ?? ''));
}

/**
 * 영구 노트 모델.
 * - 목록은 '고정 → 최근 사용' 순. 읽기만 하고 안 고치는 노트(토큰 등)가 아래로 밀리지 않게.
 * - 삭제는 소프트 삭제(deleted_at)라 되돌릴 수 있다.
 * 편집 중 커서 유지를 위해 update/remove 는 낙관적 로컬 갱신만 하고 refetch 하지 않는다.
 */
export function useNotes(userId: string | undefined, category: Category) {
  const [notes, setNotes] = useState<Note[]>([]);
  // 지운 노트 — 최근에 지운 것부터. 되살릴 길이 없으면 소프트 삭제를 해둔 의미가 없다.
  const [trash, setTrash] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 공간(업무/일상)을 빠르게 오갈 때 늦게 도착한 이전 요청이 화면을 덮어쓰지 않도록 세대 번호로 거른다.
  const reqId = useRef(0);
  // 저장이 날아가는 중인지 — 배경 동기화가 방금 적은 걸 되돌리지 않게 세어둔다.
  const writing = useRef(0);
  // 목록/휴지통 사이를 옮길 때 상대 목록을 봐야 해서 최신 값을 들고 있는다.
  const notesRef = useRef<Note[]>([]);
  const trashRef = useRef<Note[]>([]);
  // 반대 공간 노트 — 검색이 빈손일 때만 들춰본다
  const otherCache = useRef<{ category: Category; notes: Note[] } | null>(null);
  notesRef.current = notes;
  trashRef.current = trash;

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
    // 지운 것까지 한 번에 받아 나눈다. 휴지통 때문에 왕복을 한 번 더 하긴 아깝다.
    const { data, error } = await supabase.from('notes').select('*').eq('category', category);
    if (my !== reqId.current) return; // 더 최신 요청이 있으면 이 응답은 버린다
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    // 서버에 없는(구버전) 필드는 안전한 기본값으로 — undefined 가 그대로 저장되어
    // 기존 항목을 지우는 사고를 막는다.
    const all = (data as Note[]).map(normalize);
    setNotes(sortNotes(all.filter((n) => !n.deleted_at)));
    setTrash(sortTrash(all.filter((n) => n.deleted_at)));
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
    setTrash([]);
    setLoading(true);
    void load();
  }, [userId, load]);

  /** 새 메모. 적어둔 게 있으면 그대로 채워 만든다(빈 행을 먼저 만들지 않는다). */
  const add = useCallback(
    async (
      init?: Partial<Pick<Note, 'title' | 'entries' | 'tags'>>,
    ): Promise<string | undefined> => {
      if (!userId) return;
      const { data, error } = await supabase
        .from('notes')
        .insert({ category, ...init })
        .select()
        .single();
      if (error) {
        setError(error.message);
        return;
      }
      const note = normalize(data as Note);
      setNotes((prev) => sortNotes([note, ...prev]));
      return note.id;
    },
    [userId, category],
  );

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

  /** 소프트 삭제 — 목록에서 빼 휴지통으로 옮긴다. 행은 그대로 남는다. */
  const remove = useCallback(
    async (id: string) => {
      const gone = notesRef.current.find((n) => n.id === id);
      if (!gone) return;
      const deleted_at = new Date().toISOString();
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setTrash((prev) => sortTrash([{ ...gone, deleted_at }, ...prev.filter((n) => n.id !== id)]));
      await write(() => supabase.from('notes').update({ deleted_at }).eq('id', id));
    },
    [write],
  );

  const restore = useCallback(
    async (id: string) => {
      const back = trashRef.current.find((n) => n.id === id);
      if (!back) return;
      setTrash((prev) => prev.filter((n) => n.id !== id));
      setNotes((prev) => sortNotes([...prev.filter((n) => n.id !== id), { ...back, deleted_at: null }]));
      await write(() => supabase.from('notes').update({ deleted_at: null }).eq('id', id));
    },
    [write],
  );

  /** 완전 삭제 — 되돌릴 수 없다. 빈 노트 정리와 휴지통 비우기에만 쓴다. */
  const purge = useCallback(
    async (id: string) => {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setTrash((prev) => prev.filter((n) => n.id !== id));
      await write(() => supabase.from('notes').delete().eq('id', id));
    },
    [write],
  );

  /**
   * 태그 이름 바꾸기 / 떼기 — `to` 가 비면 뗀다.
   *
   * 태그를 손볼 길이 노트마다 하나씩 지우는 것뿐이라, 오타 하나를 고치려면
   * 붙은 노트를 다 찾아다녀야 했다. 지금 공간의 노트만 손댄다(태그바가 보여주는 범위).
   */
  const retagAll = useCallback(
    async (from: string, to: string) => {
      const name = to.trim().replace(/^#/, '');
      if (name === from) return;
      const hit = notesRef.current.filter((n) => n.tags.includes(from));
      if (!hit.length) return;
      const next = hit.map((n) => ({
        id: n.id,
        // 바꾼 이름이 이미 붙어 있을 수 있으니 겹치는 건 하나로 친다
        tags: [...new Set(n.tags.flatMap((t) => (t === from ? (name ? [name] : []) : [t])))],
      }));
      const byId = new Map(next.map((x) => [x.id, x.tags]));
      setNotes((prev) => prev.map((n) => (byId.has(n.id) ? { ...n, tags: byId.get(n.id)! } : n)));
      await Promise.all(
        next.map((x) => write(() => supabase.from('notes').update({ tags: x.tags }).eq('id', x.id))),
      );
    },
    [write],
  );

  /** 휴지통 비우기 — 지금 공간의 지운 노트를 전부 없앤다. */
  const emptyTrash = useCallback(async () => {
    setTrash([]);
    await write(() =>
      supabase.from('notes').delete().eq('category', category).not('deleted_at', 'is', null),
    );
  }, [write, category]);

  /**
   * 반대 공간의 노트를 읽어둔다 — '어디 넣었더라' 를 막다른 길로 두지 않으려고.
   * 공간을 옮기지 않고 건수만 세어 보는 용도라 한 번 읽고 들고 있는다.
   */
  const loadOther = useCallback(async (): Promise<Note[]> => {
    const other: Category = category === 'work' ? 'life' : 'work';
    if (otherCache.current?.category === other) return otherCache.current.notes;
    const { data } = await supabase
      .from('notes')
      .select('*')
      .eq('category', other)
      .is('deleted_at', null);
    const list = ((data ?? []) as Note[]).map(normalize);
    otherCache.current = { category: other, notes: list };
    return list;
  }, [category]);

  /**
   * 노트 하나의 서버 수정 시각만 살짝 확인한다.
   * 펼쳐놓은 노트가 그 사이 다른 기기에서 바뀌었는지 보려는 것이라 값 전체는 받지 않는다.
   */
  const peekUpdatedAt = useCallback(async (id: string): Promise<string | undefined> => {
    const { data } = await supabase.from('notes').select('updated_at').eq('id', id).maybeSingle();
    return (data as { updated_at: string } | null)?.updated_at;
  }, []);

  /** 노트 하나만 서버 값으로 다시 채운다. */
  const reloadNote = useCallback(async (id: string): Promise<Note | undefined> => {
    const { data, error } = await supabase.from('notes').select('*').eq('id', id).maybeSingle();
    if (error) {
      setError(error.message);
      return;
    }
    if (!data) return;
    const note = normalize(data as Note);
    setNotes((prev) => prev.map((n) => (n.id === id ? note : n)));
    return note;
  }, []);

  /**
   * 배경 동기화 — 창으로 돌아왔을 때 다시 읽는다.
   * 저장이 날아가는 중이면 건너뛴다. 안 그러면 방금 적은 줄이 서버의 옛 값으로 되돌아간다.
   */
  const refetch = useCallback(async () => {
    if (writing.current > 0) return;
    await load();
  }, [load]);

  return {
    notes,
    trash,
    loading,
    error,
    add,
    update,
    touch,
    togglePin,
    remove,
    restore,
    purge,
    emptyTrash,
    retagAll,
    loadOther,
    peekUpdatedAt,
    reloadNote,
    refetch,
  };
}
