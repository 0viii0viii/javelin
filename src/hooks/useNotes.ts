import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Category, Note } from '../lib/types';

/**
 * 영구 노트 모델 — 최근 수정순.
 * 편집 중 커서 유지를 위해 update/remove 는 낙관적 로컬 갱신만 하고 refetch 하지 않는다.
 */
export function useNotes(userId: string | undefined, category: Category) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 공간(업무/일상)을 빠르게 오갈 때 늦게 도착한 이전 요청이 화면을 덮어쓰지 않도록 세대 번호로 거른다.
  const reqId = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const my = ++reqId.current;
    setError(null);
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('category', category)
      .order('updated_at', { ascending: false });
    if (my !== reqId.current) return; // 더 최신 요청이 있으면 이 응답은 버린다
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    setNotes(data as Note[]);
    setLoading(false);
  }, [userId, category]);

  useEffect(() => {
    if (!userId) {
      setNotes([]);
      setLoading(false);
      return;
    }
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
    const note = data as Note;
    setNotes((prev) => [note, ...prev]);
    return note.id;
  }, [userId, category]);

  const update = useCallback(
    async (id: string, patch: Partial<Pick<Note, 'title' | 'entries' | 'tags'>>) => {
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
      const { error } = await supabase
        .from('notes')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) setError(error.message);
    },
    [],
  );

  const remove = useCallback(async (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    const { error } = await supabase.from('notes').delete().eq('id', id);
    if (error) setError(error.message);
  }, []);

  return { notes, loading, error, add, update, remove, refetch: load };
}
