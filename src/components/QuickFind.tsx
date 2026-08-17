import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { supabase } from '../lib/supabase';
import { findValues, type Hit } from '../lib/find';
import { newEntry, splitFields } from '../lib/note';
import { CONTEXT_LABEL } from '../lib/category';
import { KEY } from '../lib/keys';
import type { Category, Note } from '../lib/types';

/**
 * 빠른 찾기 — 이 기능의 본체.
 *
 * 메모의 쓸모는 '필요할 때 꺼내 쓰는 것' 하나인데, 그러려면 탭을 찾아가고
 * 검색창을 클릭하고 목록에서 눈으로 찾고 작은 복사 아이콘을 조준해야 했다.
 * 여기서는 열자마자 커서가 입력칸에 있고, 두세 글자 치고 Enter 면 끝난다.
 *
 * 결과는 노트가 아니라 **값** 단위다. 노트를 찾아 펼치고 그 안에서 다시
 * 값을 고르는 두 단계를 한 단계로 줄인다.
 */
export function QuickFind({
  category,
  onClose,
  onOpenNote,
}: {
  category: Category; // 새로 적을 때 들어갈 공간
  onClose: () => void;
  onOpenNote: (noteId: string, category: Category) => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [msg, setMsg] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 열릴 때 한 번 읽는다. 공간을 가리지 않는다 — 꺼낼 때까지 '어디 넣었더라' 를
  // 떠올리게 만들면 찾기가 아니라 기억력 시험이 된다.
  useEffect(() => {
    let alive = true;
    void supabase
      .from('notes')
      .select('*')
      .is('deleted_at', null)
      .then(({ data }) => {
        if (!alive || !data) return;
        setNotes(
          (data as Note[]).map((n) => ({ ...n, entries: n.entries ?? [], tags: n.tags ?? [] })),
        );
      });
    inputRef.current?.focus();
    return () => {
      alive = false;
    };
  }, []);

  const hits = useMemo(() => findValues(notes, query), [notes, query]);
  const adding = query.trim().length > 0 && hits.length === 0;

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    listRef.current?.querySelectorAll('.qf-hit')[cursor]?.scrollIntoView({ block: 'nearest' });
  }, [cursor, hits.length]);

  /** 값을 집고 닫는다. 쓴 기록(used_at)을 남겨 다음엔 더 위에 오게 한다. */
  async function take(hit: Hit) {
    try {
      await navigator.clipboard.writeText(hit.value);
    } catch {
      setMsg('복사할 수 없었어요');
      return;
    }
    void supabase.from('notes').update({ used_at: new Date().toISOString() }).eq('id', hit.noteId);
    onClose();
  }

  /** 안 걸리면 적은 그대로 새 메모가 된다 — 찾다가 없으면 그 자리에서 만든다. */
  async function create() {
    const line = query.trim();
    if (!line) return;
    const fields = splitFields(line);
    const rest = fields.slice(1).join(':');
    const { error } = await supabase.from('notes').insert({
      category,
      title: fields[0] ?? line,
      entries: rest ? [newEntry(rest)] : [],
    });
    if (error) {
      setMsg(error.message);
      return;
    }
    onClose();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(hits.length - 1, c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (adding) return void create();
      const hit = hits[cursor];
      if (!hit) return;
      // ⌘/Ctrl 을 같이 누르면 복사 대신 그 메모를 펼친다 (고치러 갈 때)
      if (e.metaKey || e.ctrlKey) {
        onOpenNote(hit.noteId, hit.category);
        onClose();
        return;
      }
      void take(hit);
    }
  }

  return (
    <div
      className="qf-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="qf" role="dialog" aria-modal="true" aria-label="빠른 찾기">
        <input
          ref={inputRef}
          className="qf-input"
          value={query}
          placeholder="찾을 것을 적어보세요 — 없으면 그대로 새 메모가 됩니다"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setMsg('');
          }}
          onKeyDown={onKeyDown}
        />

        <div className="qf-list" ref={listRef}>
          {hits.map((h, i) => (
            <button
              key={h.key}
              type="button"
              className={`qf-hit${i === cursor ? ' on' : ''}`}
              onMouseEnter={() => setCursor(i)}
              onClick={() => void take(h)}
            >
              {/* 예전엔 색점 하나로 공간을 알렸는데, 색을 걷어내면서 글자로 바꿨다.
                  색만으로 정보를 나르면 흑백·색약에서 그냥 사라진다. */}
              <span className="qf-space">{CONTEXT_LABEL[h.category]}</span>
              <span className="qf-title">{h.title || '제목 없음'}</span>
              {h.label && <span className="qf-label">{h.label}</span>}
              <span className={`qf-val${h.secret ? ' masked' : ''}`}>{h.display}</span>
            </button>
          ))}

          {adding && (
            <button type="button" className="qf-hit on" onClick={() => void create()}>
              <span className="qf-plus">＋</span>
              <span className="qf-title">'{query.trim()}'</span>
              <span className="qf-val">{CONTEXT_LABEL[category]}에 새 메모로 추가</span>
            </button>
          )}

          {!query && !hits.length && <p className="qf-empty">아직 적어둔 메모가 없어요</p>}
        </div>

        <p className="qf-foot">
          {msg || (
            <>
              <kbd>↑ ↓</kbd> 고르기 <kbd>{KEY.enter}</kbd> 복사하고 닫기{' '}
              <kbd>
                {KEY.mod}
                {KEY.enter}
              </kbd>{' '}
              펼치기 <kbd>Esc</kbd> 닫기
            </>
          )}
        </p>
      </div>
    </div>
  );
}
