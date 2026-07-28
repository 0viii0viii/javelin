import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useNotes } from '../hooks/useNotes';
import { relativeTime } from '../lib/date';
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

export function NotesView({ userId, category }: { userId: string; category: Category }) {
  const { notes, loading, error, add, update, remove } = useNotes(userId, category);
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  // 공간(업무/일상)을 옮기면 검색·태그 필터는 초기화
  useEffect(() => {
    setQuery('');
    setActiveTag(null);
    setOpenId(null);
  }, [category]);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) for (const t of n.tags) s.add(t);
    return [...s].sort();
  }, [notes]);

  // 검색: 노트 제목 + 태그 기준
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter(
      (n) =>
        (!activeTag || n.tags.includes(activeTag)) &&
        (!q || `${n.title} ${n.tags.join(' ')}`.toLowerCase().includes(q)),
    );
  }, [notes, query, activeTag]);

  const openNote = openId ? notes.find((n) => n.id === openId) : undefined;

  async function handleAdd() {
    const id = await add();
    if (id) setOpenId(id);
  }

  return (
    <div className="notes">
      <input
        type="search"
        className="notes-search"
        placeholder="노트 검색 (제목·태그)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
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

      <div className="note-grid">
        <button type="button" className="postit-new" onClick={handleAdd}>
          <span className="postit-new-plus">＋</span>
          <span className="postit-new-label">새 노트</span>
        </button>

        {filtered.map((n, i) => (
          <button
            key={n.id}
            type="button"
            className="postit"
            style={{ '--rot': `${((i % 5) - 2) * 0.9}deg` } as CSSProperties}
            onClick={() => setOpenId(n.id)}
          >
            <span className="postit-title">{n.title || '제목 없음'}</span>
            {n.entries.length > 0 && (
              <span className="postit-preview">
                {n.entries.slice(0, 3).map((e) => (
                  <span key={e.id} className="postit-line">
                    {e.k && <b>{e.k}</b>}
                    {e.v}
                  </span>
                ))}
                {n.entries.length > 3 && (
                  <span className="postit-more">＋{n.entries.length - 3}</span>
                )}
              </span>
            )}
            {n.tags.length > 0 && (
              <span className="postit-tags">
                {n.tags.map((t) => (
                  <span key={t}>#{t}</span>
                ))}
              </span>
            )}
          </button>
        ))}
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
          onDelete={(id) => {
            void remove(id);
            setOpenId(null);
          }}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

interface ModalProps {
  note: Note;
  onSave: (id: string, patch: Partial<Pick<Note, 'title' | 'entries' | 'tags'>>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

function NoteModal({ note, onSave, onDelete, onClose }: ModalProps) {
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState<string[]>(note.tags);
  const [entries, setEntries] = useState<NoteEntry[]>(note.entries);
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
          <button type="button" className="act del" aria-label="노트 삭제" title="노트 삭제" onClick={() => onDelete(note.id)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
            </svg>
          </button>
          <button type="button" className="act note-close" aria-label="닫기" title="닫기 (Esc)" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="entry-list">
          {entries.map((e) => (
            <EntryRow
              key={e.id}
              entry={e}
              onChange={(patch) =>
                commitEntries(entries.map((x) => (x.id === e.id ? { ...x, ...patch } : x)))
              }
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
  onChange,
  onDelete,
}: {
  entry: NoteEntry;
  onChange: (patch: Partial<Pick<NoteEntry, 'k' | 'v'>>) => void;
  onDelete: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!entry.v) return;
    try {
      await navigator.clipboard.writeText(entry.v);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* 클립보드 실패 시 무시 */
    }
  }

  return (
    <div className="entry-row">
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
      <button
        type="button"
        className={`act entry-copy${copied ? ' copied' : ''}`}
        title={copied ? '복사됨' : '값 복사'}
        aria-label={copied ? '복사됨' : '값 복사'}
        onClick={copy}
      >
        {copied ? (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15V5a2 2 0 0 1 2-2h10" />
          </svg>
        )}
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
