import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { createLock, openLock, encryptValue, decryptValue, type Lock } from '../lib/crypto';
import type { PersonalInfo, InfoLine, Category } from '../lib/types';

/**
 * - `loading` 열쇠를 아직 못 읽었다
 * - `empty`   잠금을 만든 적이 없다 (이 기능을 처음 쓴다)
 * - `locked`  열쇠는 있는데 아직 안 풀었다
 * - `open`    풀렸다. DEK 가 메모리에 있다
 */
export type LockState = 'loading' | 'empty' | 'locked' | 'open';

/**
 * load() 의 `.order('pinned', desc).order('used_at', desc, nullsFirst: false)` 와 같은 순서.
 * 낙관적 갱신이 서버를 다시 부르지 않으므로 이쪽에도 같은 규칙이 필요하다 — 둘이 어긋나면
 * 새로고침하는 순간 목록이 다른 순서로 바뀐다.
 */
function byPinnedThenUsed(a: PersonalInfo, b: PersonalInfo) {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return (b.used_at ?? '').localeCompare(a.used_at ?? '');
}

/**
 * 개인정보 카드.
 *
 * 카드는 많아야 수십 장이라 전부 받아두고 검색·정렬·공간 구분은 클라이언트에서 한다.
 * 애초에 서버는 값을 읽지 못하므로 서버 쪽 검색이라는 선택지가 없다.
 *
 * DEK 는 **state 에만 둔다.** localStorage 에 넣으면 "앱 켠 뒤 한 번"이라는 잠금 정책이
 * 무너진다 — 디스크에 남는 순간 앱을 껐다 켜도 풀린 상태가 된다.
 */
export function usePersonalInfo(userId: string, context: Category) {
  const [items, setItems] = useState<PersonalInfo[]>([]);
  const [lockState, setLockState] = useState<LockState>('loading');
  const [dek, setDek] = useState<CryptoKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 계정이 바뀌면 풀린 열쇠를 반드시 버린다 — 남겨두면 다음 사람의 값을 엉뚱한 키로 읽는다
  useEffect(() => {
    setDek(null);
    setItems([]);
    if (!userId) {
      setLockState('loading');
      return;
    }
    setLockState('loading');
    void (async () => {
      const { data, error } = await supabase
        .from('personal_info_keys')
        .select('salt, wrapped_dek')
        .maybeSingle();
      if (error) {
        setError(error.message);
        return;
      }
      setLockState(data ? 'locked' : 'empty');
    })();
  }, [userId]);

  /** 카드는 잠금을 푼 뒤에만 읽는다 — 잠긴 상태에서 목록만 보여줄 이유가 없다. */
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('personal_info')
      .select('*')
      .order('pinned', { ascending: false })
      .order('used_at', { ascending: false, nullsFirst: false });
    if (error) {
      setError(error.message);
      return;
    }
    setError(null);
    setItems(data as PersonalInfo[]);
  }, []);

  /** 처음 잠금을 건다. 이 비밀번호를 잃으면 복구 경로가 없다. */
  const setup = useCallback(
    async (password: string): Promise<boolean> => {
      const { lock, dek: fresh } = await createLock(password);
      const { error } = await supabase.from('personal_info_keys').insert(lock);
      if (error) {
        setError(error.message);
        return false;
      }
      setDek(fresh);
      setLockState('open');
      await load();
      return true;
    },
    [load],
  );

  /** 비밀번호가 틀리면 false. 시도 횟수를 세지 않는다 — 서버가 아니라 이 기기에서 푸는 것이라 의미가 없다. */
  const unlock = useCallback(
    async (password: string): Promise<boolean> => {
      const { data, error } = await supabase
        .from('personal_info_keys')
        .select('salt, wrapped_dek')
        .maybeSingle();
      if (error || !data) {
        setError(error?.message ?? '열쇠를 찾지 못했습니다');
        return false;
      }
      const key = await openLock(password, data as Lock);
      if (!key) return false;
      setDek(key);
      setLockState('open');
      await load();
      return true;
    },
    [load],
  );

  const lock = useCallback(() => {
    setDek(null);
    setItems([]);
    setLockState('locked');
  }, []);

  const visible = useMemo(() => items.filter((c) => c.category === context), [items, context]);

  const add = useCallback(async (title: string): Promise<PersonalInfo | undefined> => {
    const { data, error } = await supabase
      .from('personal_info')
      .insert({ title, lines: [], category: context })
      .select()
      .single();
    if (error) {
      setError(error.message);
      return;
    }
    const card = data as PersonalInfo;
    setItems((prev) => [card, ...prev]);
    return card;
  }, [context]);

  /**
   * 낙관적 갱신만 하고 재조회하지 않는다 — 제목·라벨·값은 사용자가 입력 중에 바뀌는 필드라
   * 재조회하면 커서가 튄다 (CLAUDE.md).
   *
   * 그래서 순서도 여기서 직접 맞춘다. load() 의 order 는 서버에만 있어서, 낙관적 갱신은
   * 자리를 바꾸지 않은 채 값만 갈아끼운다 — 고정을 켜도 카드가 맨 위로 안 올라갔다.
   */
  const update = useCallback(
    async (id: string, patch: Partial<Pick<PersonalInfo, 'title' | 'lines' | 'pinned'>>) => {
      let previous: PersonalInfo | undefined;
      setItems((prev) => {
        previous = prev.find((card) => card.id === id);
        const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
        // 고정을 켜고 끌 때만 다시 정렬한다. 제목·값 편집에도 정렬하면 타이핑 중 목록이 튄다.
        return patch.pinned === undefined ? next : [...next].sort(byPinnedThenUsed);
      });
      const { error } = await supabase
        .from('personal_info')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) {
        setError(error.message);
        setItems((current) => {
          if (!previous) return current;
          const before = previous;
          // 한 카드의 저장 실패가 다른 카드의 편집이나 최근 복사 순서를 되돌리면 안 된다.
          const next = current.map((card) => {
            if (card.id !== id) return card;
            return {
              ...card,
              title: card.title === patch.title ? before.title : card.title,
              lines: card.lines === patch.lines ? before.lines : card.lines,
              pinned: card.pinned === patch.pinned ? before.pinned : card.pinned,
            };
          });
          return patch.pinned === undefined ? next : next.sort(byPinnedThenUsed);
        });
        return false;
      }
      return true;
    },
    [],
  );

  const remove = useCallback(async (id: string) => {
    let rollback: PersonalInfo[] = [];
    setItems((prev) => {
      rollback = prev;
      return prev.filter((c) => c.id !== id);
    });
    const { error } = await supabase.from('personal_info').delete().eq('id', id);
    if (error) {
      setError(error.message);
      setItems(rollback);
    }
  }, []);

  /** 값을 꺼낸 시각. 자주 쓰는 카드를 위로 올리는 데만 쓰므로 실패해도 조용히 넘긴다. */
  const touch = useCallback(async (id: string) => {
    const at = new Date().toISOString();
    // used_at 도 정렬 키다 — 여기서 다시 세우지 않으면 복사해도 카드가 안 올라오다가
    // 다음 load() 때 갑자기 뛴다. pinned 와 같은 이유다 (byPinnedThenUsed 주석 참고).
    setItems((prev) =>
      [...prev.map((c) => (c.id === id ? { ...c, used_at: at } : c))].sort(byPinnedThenUsed),
    );
    await supabase.from('personal_info').update({ used_at: at }).eq('id', id);
  }, []);

  /**
   * 화면에서 값을 읽을 때 쓴다.
   * 못 풀면 암호화를 넣기 전에 저장된 평문이라는 뜻이라 그대로 돌려준다 — 다음 저장에 잠긴다.
   */
  const reveal = useCallback(
    async (line: InfoLine): Promise<string | null> => {
      if (!dek) return null;
      return (await decryptValue(dek, line.value)) ?? line.value;
    },
    [dek],
  );

  /** 저장 직전에 부른다. 값은 **예외 없이** 잠근다 — 검색은 제목과 라벨만 보므로 평문일 이유가 없다. */
  const sealLines = useCallback(
    async (lines: InfoLine[]): Promise<InfoLine[] | null> => {
      if (!dek) return null;
      return Promise.all(
        lines.map(async (l) => ({ ...l, value: await encryptValue(dek, l.value) })),
      );
    },
    [dek],
  );

  return {
    items: visible,
    lockState,
    error,
    setup,
    unlock,
    lock,
    add,
    update,
    remove,
    touch,
    reveal,
    sealLines,
  };
}
