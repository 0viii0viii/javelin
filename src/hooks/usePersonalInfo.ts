import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

interface PendingSave {
  title: string;
  sealed: Promise<InfoLine[] | null>;
  timer?: number;
  write?: Promise<boolean>;
  flush: () => Promise<boolean> | undefined;
}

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
  const [failedSaveId, setFailedSaveId] = useState<string | null>(null);
  const pendingSaves = useRef(new Map<string, PendingSave>());

  useLayoutEffect(() => {
    const saves = pendingSaves.current;
    return () => {
      for (const save of saves.values()) window.clearTimeout(save.timer);
      pendingSaves.current = new Map();
    };
  }, [userId]);

  const flushSaves = useCallback(async () => {
    await Promise.all([...pendingSaves.current.values()].map((save) => save.flush()));
  }, []);

  // 계정이 바뀌면 풀린 열쇠를 반드시 버린다 — 남겨두면 다음 사람의 값을 엉뚱한 키로 읽는다
  useEffect(() => {
    setDek(null);
    setItems([]);
    setFailedSaveId(null);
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
      // 바로 다시 열어도 이전 값으로 목록을 읽지 않도록 잠그기 직전 저장을 기다린다.
      await flushSaves();
      setDek(key);
      setLockState('open');
      await load();
      return true;
    },
    [flushSaves, load],
  );

  const lock = useCallback(() => {
    void flushSaves();
    setDek(null);
    setItems([]);
    setLockState('locked');
  }, [flushSaves]);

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
    const saves = pendingSaves.current;
    const save = saves.get(id);
    if (save) {
      window.clearTimeout(save.timer);
      saves.delete(id);
    }
    let rollback: PersonalInfo[] = [];
    setItems((prev) => {
      rollback = prev;
      return prev.filter((c) => c.id !== id);
    });
    await save?.write;
    if (pendingSaves.current !== saves) return;
    const { error } = await supabase.from('personal_info').delete().eq('id', id);
    if (error) {
      setError(error.message);
      setItems(rollback);
    } else {
      setFailedSaveId((failed) => failed === id ? null : failed);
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

  const readCard = useCallback(
    async (card: PersonalInfo) => {
      if (!dek) throw new Error('카드가 잠겨 있습니다.');
      const pending = pendingSaves.current.get(card.id);
      const sealed = await pending?.sealed;
      const lines = await Promise.all((sealed ?? card.lines).map(async (line) => ({
        id: line.id,
        label: line.label,
        // 암호화 도입 전 값은 다음 저장에서 암호화한다.
        value: (await decryptValue(dek, line.value)) ?? line.value,
        masked: line.masked ?? false,
      })));
      return { id: card.id, title: sealed && pending ? pending.title : card.title, lines };
    },
    [dek],
  );

  const queueSave = useCallback(
    (id: string, title: string, lines: InfoLine[], onSaved: (ok: boolean) => void) => {
      if (!dek) return;
      const saves = pendingSaves.current;
      const previous = saves.get(id);
      window.clearTimeout(previous?.timer);
      // 화면이 닫힌 뒤에도 전송할 수 있게 입력 즉시 암호화하고 네트워크 요청만 늦춘다.
      const sealed = Promise.all(lines.map(async ({ value, ...line }) => ({
        ...line,
        value: await encryptValue(dek, value),
      }))).catch(() => null);

      const entry: PendingSave = {
        title,
        sealed,
        write: previous?.write,
        flush: () => {
          if (entry.timer === undefined) return entry.write;
          window.clearTimeout(entry.timer);
          entry.timer = undefined;
          const write = entry.write;
          entry.write = Promise.all([write, sealed]).then(([, encryptedLines]) => {
            if (!encryptedLines || pendingSaves.current !== saves) return false;
            return update(id, { title, lines: encryptedLines });
          }).catch(() => false);
          void entry.write.then((ok) => {
            if (pendingSaves.current !== saves || saves.get(id) !== entry) return;
            saves.delete(id);
            setFailedSaveId((failed) => ok ? (failed === id ? null : failed) : id);
            onSaved(ok);
          });
          return entry.write;
        },
      };
      entry.timer = window.setTimeout(entry.flush, 600);
      saves.set(id, entry);
    },
    [dek, update],
  );

  return {
    items: visible,
    lockState,
    error: error ?? (failedSaveId ? '카드 변경사항을 저장하지 못했습니다.' : null),
    setup,
    unlock,
    lock,
    add,
    update,
    remove,
    touch,
    readCard,
    queueSave,
    flushSaves,
  };
}
