import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useNotes } from '../hooks/useNotes';
import { relativeTime } from '../lib/date';
import { CONTEXT_LABEL } from '../lib/category';
import type { Category, Note, NoteEntry } from '../lib/types';

/** `키: 값` → {k, v}. 첫 콜론만 구분자 (값에 들어가는 `https://` 를 지키기 위해). */
function parseEntryLine(line: string): { k: string; v: string } {
  const i = line.indexOf(':');
  if (i === -1) return { k: '', v: line.trim() };
  return { k: line.slice(0, i).trim(), v: line.slice(i + 1).trim() };
}

function newEntry(line: string): NoteEntry {
  return { id: crypto.randomUUID(), ...parseEntryLine(line), at: new Date().toISOString() };
}

function isUrl(v: string): boolean {
  return /^https?:\/\/\S+$/i.test(v);
}

function entryMatches(e: NoteEntry, q: string): boolean {
  return `${e.k} ${e.v}`.toLowerCase().includes(q);
}

/** 제목·태그·항목(키·값) 전체에서 검색. */
function noteMatches(n: Note, q: string): boolean {
  if (`${n.title} ${n.tags.join(' ')}`.toLowerCase().includes(q)) return true;
  return n.entries.some((e) => entryMatches(e, q));
}

async function copyText(v: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(v);
    return true;
  } catch {
    return false;
  }
}

/** 디바운스 저장 — 언마운트(모달 닫기·탭 이동) 시 남은 저장을 즉시 플러시해 유실을 막는다. */
function useDebouncedSave<T>(fn: (value: T) => void, ms: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<{ value: T } | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (pending.current) fnRef.current(pending.current.value);
    },
    [],
  );
  return (value: T) => {
    pending.current = { value };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      fnRef.current(value);
    }, ms);
  };
}

interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

export function NotesView({ userId, category }: { userId: string; category: Category }) {
  const { notes, loading, error, add, update, touch, togglePin, remove, restore, purge } = useNotes(
    userId,
    category,
  );
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0); // 키보드로 고른 카드
  const [toasts, setToasts] = useState<Toast[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const notify = useCallback((text: string, undo?: () => void) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, undo }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), undo ? 6000 : 1800);
  }, []);

  // 공간(업무/일상)을 옮기면 검색·태그 필터는 초기화
  useEffect(() => {
    setQuery('');
    setActiveTag(null);
    setOpenId(null);
    setCursor(0);
  }, [category]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) for (const t of n.tags) s.add(t);
    return [...s].sort();
  }, [notes]);

  const q = query.trim().toLowerCase();

  const filtered = useMemo(
    () => notes.filter((n) => (!activeTag || n.tags.includes(activeTag)) && (!q || noteMatches(n, q))),
    [notes, q, activeTag],
  );

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const openNote = openId ? notes.find((n) => n.id === openId) : undefined;

  const handleCopy = useCallback(
    async (note: Note, entry: NoteEntry) => {
      if (!entry.v) return;
      if (await copyText(entry.v)) {
        void touch(note.id);
        notify(`${entry.k || note.title || '값'} 복사됨`);
      }
    },
    [touch, notify],
  );

  async function handleAdd() {
    const id = await add();
    if (id) setOpenId(id);
  }

  function handleOpen(id: string) {
    setOpenId(id);
    void touch(id);
  }

  function handleDelete(note: Note) {
    void remove(note.id);
    setOpenId(null);
    notify(`'${note.title || '제목 없음'}' 삭제됨`, () => void restore(note.id));
  }

  // 목록 단축키: ↑↓←→ 이동 · Enter 열기 · ⌘C 복사 · f 고정 · / 검색 · c 새 노트
  function onGridKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const note = filtered[cursor];
    const cols = Math.max(1, Math.round((gridRef.current?.clientWidth ?? 600) / 200));
    const move = (d: number) => {
      e.preventDefault();
      setCursor((c) => Math.min(filtered.length - 1, Math.max(0, c + d)));
    };
    if (e.key === 'ArrowRight' || e.key === 'j') move(1);
    else if (e.key === 'ArrowLeft' || e.key === 'k') move(-1);
    else if (e.key === 'ArrowDown') move(cols);
    else if (e.key === 'ArrowUp') move(-cols);
    else if (e.key === 'Enter' && note) {
      e.preventDefault();
      handleOpen(note.id);
    } else if (e.key === 'c' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      void handleAdd();
    } else if (e.key === 'f' && note) {
      e.preventDefault();
      void togglePin(note.id, !note.pinned);
    } else if (e.key === '/' ) {
      e.preventDefault();
      searchRef.current?.focus();
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'c' && note) {
      const first = note.entries.find((x) => x.v);
      if (first) {
        e.preventDefault();
        void handleCopy(note, first);
      }
    }
  }

  return (
    <div className="notes">
      <p className={`notes-space ctx-${category}`}>
        <span className="ctx-dot" />
        {CONTEXT_LABEL[category]} 메모
      </p>

      <input
        ref={searchRef}
        type="search"
        className="notes-search"
        placeholder="검색 (제목·태그·키·값)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && filtered[0]) handleOpen(filtered[0].id);
          if (e.key === 'Escape') setQuery('');
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setCursor(0);
            gridRef.current?.focus();
          }
        }}
        spellCheck={false}
      />

      {allTags.length > 0 && (
        <div className="tagbar">
          {allTags.map((t) => (
            <button
              key={t}
              type="button"
              className={`tag-chip${activeTag === t ? ' active' : ''}`}
              onClick={() => setActiveTag((cur) => (cur === t ? null : t))}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {error && <p className="msg error">{error}</p>}

      <div className="note-grid" ref={gridRef} tabIndex={-1} onKeyDown={onGridKeyDown}>
        <button type="button" className="postit-new" onClick={handleAdd}>
          <span className="postit-new-plus">＋</span>
          <span className="postit-new-label">새 노트</span>
        </button>

        {filtered.map((n, i) => {
          // 검색 중이면 '걸린 항목'을 우선해서 보여준다
          const hits = q ? n.entries.filter((e) => entryMatches(e, q)) : [];
          const shown = (hits.length ? hits : n.entries).slice(0, 3);
          const rest = (hits.length ? hits : n.entries).length - shown.length;

          return (
            <div
              key={n.id}
              role="button"
              tabIndex={-1}
              className={`postit${n.pinned ? ' pinned' : ''}${i === cursor ? ' cursor' : ''}`}
              onClick={() => handleOpen(n.id)}
            >
              <div className="postit-head">
                <span className="postit-title">{n.title || '제목 없음'}</span>
                <button
                  type="button"
                  className={`postit-pin${n.pinned ? ' on' : ''}`}
                  aria-label={n.pinned ? '고정 해제' : '고정'}
                  title={n.pinned ? '고정 해제 (f)' : '고정 (f)'}
                  onClick={(e) => {
                    e.stopPropagation();
                    void togglePin(n.id, !n.pinned);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill={n.pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M9 4h6l-.7 5.2 3.2 3.1H6.5l3.2-3.1L9 4ZM12 12.3V20" />
                  </svg>
                </button>
              </div>

              {shown.length > 0 && (
                <div className="postit-preview">
                  {shown.map((e) => (
                    <div key={e.id} className="postit-line">
                      {e.k && <b>{e.k}</b>}
                      <span className="postit-val">{e.v}</span>
                      {e.v && (
                        <button
                          type="button"
                          className="postit-copy"
                          aria-label="값 복사"
                          title="값 복사"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void handleCopy(n, e);
                          }}
                        >
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="9" y="9" width="11" height="11" rx="2" />
                            <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                          </svg>
                        </button>
                      )}
                    </div>
                  ))}
                  {rest > 0 && <span className="postit-more">＋{rest}</span>}
                </div>
              )}

              {n.tags.length > 0 && (
                <span className="postit-tags">
                  {n.tags.map((t) => (
                    <span key={t}>#{t}</span>
                  ))}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {!loading && filtered.length === 0 && (
        <p className="note-empty">
          {notes.length === 0 ? '두고두고 볼 것들을 붙여두는 곳' : '검색 결과가 없어요'}
        </p>
      )}

      {openNote && (
        <NoteModal
          note={openNote}
          onSave={update}
          onDelete={() => handleDelete(openNote)}
          onCopy={(entry) => void handleCopy(openNote, entry)}
          onClose={() => {
            // 아무것도 안 적은 빈 노트는 남기지 않는다
            const n = openNote;
            if (!n.title.trim() && !n.entries.length && !n.tags.length) void purge(n.id);
            setOpenId(null);
          }}
        />
      )}

      {toasts.length > 0 && (
        <div className="toasts">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              <span>{t.text}</span>
              {t.undo && (
                <button
                  type="button"
                  className="toast-undo"
                  onClick={() => {
                    t.undo?.();
                    setToasts((prev) => prev.filter((x) => x.id !== t.id));
                  }}
                >
                  되돌리기
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface ModalProps {
  note: Note;
  onSave: (id: string, patch: Partial<Pick<Note, 'title' | 'entries' | 'tags'>>) => void;
  onDelete: () => void;
  onCopy: (entry: NoteEntry) => void;
  onClose: () => void;
}

function NoteModal({ note, onSave, onDelete, onCopy, onClose }: ModalProps) {
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState<string[]>(note.tags ?? []);
  const [entries, setEntries] = useState<NoteEntry[]>(note.entries ?? []);
  const [draft, setDraft] = useState('');
  const saveTitle = useDebouncedSave<string>((t) => onSave(note.id, { title: t }), 500);
  const saveTags = useDebouncedSave<string[]>((t) => onSave(note.id, { tags: t }), 400);
  const saveEntries = useDebouncedSave<NoteEntry[]>((e) => onSave(note.id, { entries: e }), 500);

  // Esc 로 닫기
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function commitEntries(next: NoteEntry[]) {
    setEntries(next);
    saveEntries(next);
  }

  function addDraft() {
    const line = draft.trim();
    setDraft('');
    if (!line) return;
    commitEntries([...entries, newEntry(line)]);
  }

  /** 항목 순서 이동 (↑↓ 버튼). */
  function moveEntry(id: string, dir: -1 | 1) {
    const i = entries.findIndex((e) => e.id === id);
    const j = i + dir;
    if (i === -1 || j < 0 || j >= entries.length) return;
    const next = [...entries];
    [next[i], next[j]] = [next[j], next[i]];
    commitEntries(next);
  }

  return (
    <div
      className="note-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="note-modal" role="dialog" aria-label="노트 편집">
        <header className="note-head">
          <input
            className="note-title"
            value={title}
            placeholder="제목"
            autoFocus={!note.title}
            spellCheck={false}
            onChange={(e) => {
              setTitle(e.target.value);
              saveTitle(e.target.value);
            }}
          />
          <button type="button" className="act del" aria-label="노트 삭제" title="노트 삭제" onClick={onDelete}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
            </svg>
          </button>
          <button type="button" className="act note-close" aria-label="닫기" title="닫기 (Esc)" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="entry-list">
          {entries.map((e, i) => (
            <EntryRow
              key={e.id}
              entry={e}
              first={i === 0}
              last={i === entries.length - 1}
              onChange={(patch) =>
                commitEntries(entries.map((x) => (x.id === e.id ? { ...x, ...patch } : x)))
              }
              onMove={(dir) => moveEntry(e.id, dir)}
              onCopy={() => onCopy(e)}
              onDelete={() => commitEntries(entries.filter((x) => x.id !== e.id))}
            />
          ))}
          {entries.length === 0 && <p className="entry-empty">아래에 `키: 값` 형식으로 추가하세요</p>}
        </div>

        <input
          className="entry-draft"
          value={draft}
          placeholder="gitlab: glpat-xxxxx   (Enter 로 추가)"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addDraft();
            }
          }}
          onBlur={addDraft}
        />

        <TagRow
          tags={tags}
          onChange={(t) => {
            setTags(t);
            saveTags(t);
          }}
        />
      </div>
    </div>
  );
}

function EntryRow({
  entry,
  first,
  last,
  onChange,
  onMove,
  onCopy,
  onDelete,
}: {
  entry: NoteEntry;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<Pick<NoteEntry, 'k' | 'v'>>) => void;
  onMove: (dir: -1 | 1) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="entry-row">
      <div className="entry-order">
        <button type="button" className="act entry-up" aria-label="위로" disabled={first} onClick={() => onMove(-1)}>
          ↑
        </button>
        <button type="button" className="act entry-down" aria-label="아래로" disabled={last} onClick={() => onMove(1)}>
          ↓
        </button>
      </div>

      <div className="entry-main">
        <input
          className="entry-key"
          value={entry.k}
          placeholder="키"
          spellCheck={false}
          onChange={(e) => onChange({ k: e.target.value })}
        />
        <input
          className="entry-val"
          value={entry.v}
          placeholder="값"
          spellCheck={false}
          onChange={(e) => onChange({ v: e.target.value })}
        />
      </div>

      <span className="entry-at" title={new Date(entry.at).toLocaleString('ko-KR')}>
        {relativeTime(entry.at)}
      </span>

      {isUrl(entry.v) && (
        <button
          type="button"
          className="act entry-open"
          title="브라우저로 열기"
          aria-label="열기"
          onClick={() => void openUrl(entry.v).catch(() => window.open(entry.v, '_blank'))}
        >
          ↗
        </button>
      )}

      <button type="button" className="act entry-copy" title="값 복사" aria-label="값 복사" onClick={onCopy}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h10" />
        </svg>
      </button>

      <button type="button" className="act entry-del" aria-label="항목 삭제" onClick={onDelete}>
        ×
      </button>
    </div>
  );
}

function TagRow({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [draft, setDraft] = useState('');

  function addTag() {
    const t = draft.trim().replace(/^#/, '');
    setDraft('');
    if (!t || tags.includes(t)) return;
    onChange([...tags, t]);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag();
    } else if (e.key === 'Backspace' && !draft && tags.length) {
      onChange(tags.slice(0, -1));
    }
  }

  return (
    <div className="note-tags">
      {tags.map((t) => (
        <button
          key={t}
          type="button"
          className="tag-chip on-card"
          title="태그 제거"
          onClick={() => onChange(tags.filter((x) => x !== t))}
        >
          #{t}
        </button>
      ))}
      <input
        className="tag-input"
        value={draft}
        placeholder="+태그"
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={addTag}
      />
    </div>
  );
}
