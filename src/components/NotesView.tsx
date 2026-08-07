import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { listen } from '@tauri-apps/api/event';
import { isTauri } from '../lib/platform';
import { useNotes } from '../hooks/useNotes';
import { useWindowFocus } from '../hooks/useWindowFocus';
import { relativeTime } from '../lib/date';
import { CONTEXT_LABEL } from '../lib/category';
import { KEY } from '../lib/keys';
import {
  entriesFromText,
  entryText,
  fieldsOf,
  flatten,
  isMultiline,
  isSecret,
  MASK,
  labelOf,
  linkOf,
  LINK_TITLE,
  newEntry,
  newMultilineEntry,
  noteToText,
  toggleMultiline,
  primaryValue,
  rawFields,
  splitFields,
  valuesOf,
  withFields,
} from '../lib/note';
import type { Category, Note, NoteEntry } from '../lib/types';

function entryMatches(e: NoteEntry, q: string): boolean {
  return entryText(e).toLowerCase().includes(q);
}

/** 목록 한 줄 — 라벨 열 + 값 열. */
interface PreviewLine {
  key: string;
  label: string; // 한 항목의 첫 줄에만 적는다 (`ID`/`PW` 처럼 값마다 라벨이 있진 않다)
  text: string; // 눈에 보이는 글 (여러 줄은 한 줄로 눌러서)
  raw: string; // 복사할 원래 값
  secret: boolean; // 가린 값 — 툴팁으로도 흘리면 안 된다
}

/** 못 담은 항목을 부르는 이름 — 값은 흘리지 않고 뭐가 더 있는지만 알려준다. */
function entryName(e: NoteEntry): string {
  const label = labelOf(e);
  if (label) return label;
  if (isSecret(e)) return '가려둔 값';
  return flatten(valuesOf(e)[0] ?? '');
}

/** 한 메모가 목록에서 차지하는 줄 수. 이만큼이 줄 높이의 위 끝이다. */
const PREVIEW_MAX = 3;

/**
 * 목록에 보여줄 줄들 — 라벨을 값 왼쪽 열에 맞춰 세로로 훑히게 한다.
 *
 * 자리가 모자라면 그 항목은 통째로 뒤로 미룬다. 값 일부만 걸쳐 보이면
 * 그게 무슨 값인지 되레 헷갈린다. 미룬 것들은 이름으로 세어 알려준다.
 */
function previewLines(
  entries: NoteEntry[],
  max = PREVIEW_MAX,
): { lines: PreviewLine[]; hidden: string[] } {
  const lines: PreviewLine[] = [];
  const hidden: string[] = [];
  for (const e of entries) {
    const values = valuesOf(e);
    if (hidden.length || !values.length || values.length > max - lines.length) {
      if (values.length) hidden.push(entryName(e));
      continue;
    }
    const label = labelOf(e);
    const hide = isSecret(e);
    values.forEach((v, i) =>
      lines.push({
        key: `${e.id}:${i}`,
        label: i === 0 ? label : '',
        text: hide ? MASK : flatten(v),
        raw: v,
        secret: hide,
      }),
    );
  }
  return { lines, hidden: hidden.filter(Boolean) };
}

/** 제목·태그·항목(키·값) 전체에서 검색. */
function noteMatches(n: Note, q: string): boolean {
  if (`${n.title} ${n.tags.join(' ')}`.toLowerCase().includes(q)) return true;
  return n.entries.some((e) => entryMatches(e, q));
}

/** 링크 열기 — 데스크톱은 기본 앱으로, 안 되면 브라우저 창으로. */
function openLink(href: string) {
  void openUrl(href).catch(() => window.open(href, '_blank'));
}

/** 값 옆에 붙는 '열기' 단추. 주소·메일·전화가 다 같은 손짓으로 열린다. */
function OpenLink({ value, className }: { value: string; className: string }) {
  const link = linkOf(value);
  if (!link) return null;
  return (
    <button
      type="button"
      className={className}
      title={LINK_TITLE[link.kind]}
      aria-label={LINK_TITLE[link.kind]}
      onClick={(e) => {
        e.stopPropagation();
        openLink(link.href);
      }}
    >
      ↗
    </button>
  );
}

async function copyText(v: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(v);
    return true;
  } catch {
    return false;
  }
}

/** 값 하나를 미뤄 저장하고, 필요하면 미룬 걸 버릴 수 있는 함수. */
type Debounced<T> = ((value: T) => void) & { cancel: () => void };

/** 디바운스 저장 — 언마운트(모달 닫기·탭 이동) 시 남은 저장을 즉시 플러시해 유실을 막는다. */
function useDebouncedSave<T>(fn: (value: T) => void, ms: number): Debounced<T> {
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
  const save = (value: T) => {
    pending.current = { value };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      fnRef.current(value);
    }, ms);
  };
  // 서버 값으로 되읽을 때 쓴다 — 미뤄둔 저장이 뒤늦게 날아가면 방금 받아온 걸 덮어버린다
  save.cancel = () => {
    clearTimeout(timer.current);
    pending.current = null;
  };
  return save;
}

interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

/**
 * 목록에서 쓰는 손놀림.
 * 만들어만 두고 아무 데도 안 적어놨더니, 단일 글자키라 우연히 눌러 발견될 일도 없었다.
 */
const NOTE_KEYS: [string, string][] = [
  [`${KEY.mod}K`, '빠른 찾기 (어느 탭에서든)'],
  ['↑ ↓', '줄 옮겨 다니기'],
  [KEY.enter, '값 복사'],
  [`${KEY.mod}${KEY.enter}`, '펼쳐 보기'],
  [`${KEY.mod}${KEY.shift}C`, '노트 전체 복사'],
  ['아무 글자', '바로 검색으로'],
];

export function NotesView({
  userId,
  category,
  setCategory,
  openNoteId,
  onOpened,
}: {
  userId: string;
  category: Category;
  setCategory: (c: Category) => void;
  /** 빠른 찾기에서 '펼치기' 로 건너온 메모 */
  openNoteId?: string | null;
  onOpened?: () => void;
}) {
  const other: Category = category === 'work' ? 'life' : 'work';
  const {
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
  } = useNotes(userId, category);
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [tagPanel, setTagPanel] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [cursor, setCursor] = useState(0); // 키보드로 고른 줄
  const [draftLine, setDraftLine] = useState(''); // 목록 맨 위 한 줄 적기
  const [toasts, setToasts] = useState<Toast[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLInputElement>(null);
  const keepQuery = useRef(false); // 공간을 옮겨도 검색어를 지우지 않을 차례인지

  // 반대 공간에 몇 개나 걸리는지 — 지금 공간에서 빈손일 때만 세어 본다
  const [otherHits, setOtherHits] = useState(0);

  const closeTrash = useCallback(() => setTrashOpen(false), []);
  const closeTagPanel = useCallback(() => setTagPanel(false), []);

  const notify = useCallback((text: string, undo?: () => void) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, undo }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), undo ? 6000 : 1800);
  }, []);

  /**
   * 메모 탭에 들어오면 검색창에 커서를 둔다 — 예전엔 아무 데도 포커스가 없어서
   * 늘 마우스로 검색창을 먼저 찍어야 했다.
   *
   * 손가락으로 쓰는 기기에서는 켜지 않는다. 탭만 눌렀는데 자판이 올라오면
   * 화면 절반이 사라진다.
   */
  useEffect(() => {
    if (window.matchMedia?.('(hover: none)').matches) return;
    searchRef.current?.focus();
  }, []);

  // 빠른 추가 창에서 메모가 들어오면 바로 반영 (창을 나란히 띄워둔 경우)
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    void listen('note-added', () => void refetch()).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [refetch]);

  // 빠른 찾기에서 건너온 메모를 펼친다. 공간 전환으로 목록이 비워지는 것보다
  // 늦게 와야 해서, 그 메모가 목록에 실제로 들어온 뒤에 연다.
  useEffect(() => {
    if (!openNoteId || !notes.some((n) => n.id === openNoteId)) return;
    setOpenId(openNoteId);
    onOpened?.();
  }, [openNoteId, notes, onOpened]);

  // 다른 기기에서 적은 메모를 창으로 돌아올 때 받아온다.
  // 노트를 펼쳐놓은 동안은 끈다 — 적는 중에 내용이 갈아끼워지면 커서와 입력이 튄다.
  useWindowFocus(() => void refetch(), !openId);

  // 공간(업무/일상)을 옮기면 검색·태그 필터는 초기화.
  // 단, '반대 공간에 있어요' 를 눌러 건너온 것이면 찾던 말은 그대로 둔다 —
  // 찾으라고 보내놓고 검색어를 지워버리면 다시 치게 만드는 셈이다.
  useEffect(() => {
    if (keepQuery.current) {
      keepQuery.current = false;
      setActiveTag(null);
      setOpenId(null);
      setCursor(0);
      return;
    }
    setQuery('');
    setActiveTag(null);
    setOpenId(null);
    setTrashOpen(false);
    setTagPanel(false);
    setCursor(0);
  }, [category]);

  /**
   * 이미 쓰고 있는 라벨 — 자주 쓴 것부터.
   * `ID`·`PW`·`사번` 같은 걸 매번 다시 치게 두면 표기도 제각각이 된다(ID/아이디/id).
   */
  const knownLabels = useMemo(() => {
    const count = new Map<string, number>();
    for (const n of notes)
      for (const e of n.entries) {
        const l = labelOf(e);
        if (l) count.set(l, (count.get(l) ?? 0) + 1);
      }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  }, [notes]);

  /**
   * 태그를 많이 붙은 순으로 — 예전엔 가나다순으로 전부 뿌려서
   * 태그가 스무 개쯤 되면 머리말이 화면 한 판을 잡아먹었다.
   */
  const allTags = useMemo(() => {
    const count = new Map<string, number>();
    for (const n of notes) for (const t of n.tags) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, n]) => ({ tag, n }));
  }, [notes]);

  const q = query.trim().toLowerCase();

  const filtered = useMemo(
    () => notes.filter((n) => (!activeTag || n.tags.includes(activeTag)) && (!q || noteMatches(n, q))),
    [notes, q, activeTag],
  );

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  // 방향키로 고른 줄이 화면 밖으로 나가지 않게
  useEffect(() => {
    listRef.current?.querySelectorAll('.note-row')[cursor]?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  /**
   * 고정과 나머지를 눈에 보이게 가른다 — 테두리 색만으로는 한 덩어리로 읽힌다.
   * 목록은 이미 '고정 먼저' 로 정렬돼 있어서 경계 하나만 찾으면 된다.
   * 한쪽만 있으면 굳이 나누지 않는다 (머리글이 소음이 된다).
   */
  const restFrom = useMemo(() => {
    const i = filtered.findIndex((n) => !n.pinned);
    return i === -1 ? filtered.length : i;
  }, [filtered]);
  const showSections = restFrom > 0 && restFrom < filtered.length;

  // 여기서 못 찾았을 때만 반대 공간을 들춰본다. 타이핑 도중에 계속 읽지 않게 조금 미룬다.
  useEffect(() => {
    if (!q || filtered.length > 0) {
      setOtherHits(0);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      void loadOther().then((list) => {
        if (alive) setOtherHits(list.filter((n) => noteMatches(n, q)).length);
      });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, filtered.length, loadOther]);

  const openNote = openId ? notes.find((n) => n.id === openId) : undefined;

  const handleCopy = useCallback(
    async (note: Note, value: string, label?: string) => {
      if (!value) return;
      if (await copyText(value)) {
        void touch(note.id);
        notify(`${label || note.title || '값'} 복사됨`);
      }
    },
    [touch, notify],
  );

  /**
   * 한 줄로 적고 끝낸다.
   *
   * 예전엔 '＋ 새 노트' 가 DB에 빈 행부터 만들고 모달을 띄웠다. 제목을 치고
   * Enter 를 눌러도 아무 일이 없어서(제목 칸에 키 처리가 없었다) 마우스로
   * 아래 칸을 다시 찍어야 했다. 값 하나 넣자고 치를 절차가 아니다.
   *
   * 규칙은 빠른 추가 창과 같다 — 첫 칸이 제목, 나머지가 항목 하나.
   */
  async function addLine(line: string, open = false) {
    const text = line.trim();
    if (!text) {
      // 빈 채로 펼치기를 누른 것 — 그때만 빈 노트를 만들어 연다
      const id = await add();
      if (id) setOpenId(id);
      return;
    }
    const [head, ...more] = text.split(/\r?\n/);
    const fields = splitFields(head);
    const rest = fields.slice(1).join(':');
    const entries = [
      ...(rest ? [newEntry(rest)] : []),
      // 여러 줄을 붙여넣었으면 나머지 줄도 항목으로 (계정 정보는 늘 덩어리로 온다)
      ...entriesFromText(more.join('\n')),
    ];
    const id = await add({ title: fields[0] ?? head, entries });
    setDraftLine('');
    if (id && open) setOpenId(id);
    else if (id) notify(`'${fields[0] ?? head}' 추가됨`);
  }

  // 여는 것만으로는 '썼다'로 치지 않는다 — 찾다가 잘못 연 노트가 맨 위로 올라오면
  // 목록 배치가 매번 달라져서 어디 있었는지 기억할 수가 없다. 복사했을 때만 올린다.
  function handleOpen(id: string) {
    setOpenId(id);
  }

  function handleDelete(note: Note) {
    void remove(note.id);
    setOpenId(null);
    notify(`'${note.title || '제목 없음'}' 삭제됨`, () => void restore(note.id));
  }

  /** 그 메모의 대표값 하나를 집는다 — 목록에서 Enter 로 하는 일. */
  function copyPrimary(note: Note) {
    const first = note.entries.find((x) => primaryValue(x));
    if (first) void handleCopy(note, primaryValue(first), labelOf(first));
  }

  /**
   * 목록 단축키: ↑↓ 이동 · Enter 복사 · ⌘Enter 펼치기 · ⌘⇧C 노트 전체.
   *
   * Enter 를 '복사' 로 바꿨다. 여는 이유의 대부분은 값을 꺼내려는 것이지
   * 고치려는 게 아니다. 고치는 건 ⌘Enter 나 클릭으로 간다.
   *
   * j/k/c/f 같은 홑글자 단축키는 걷어냈다. 글자를 치면 검색으로 흘러가는 게
   * 훨씬 자주 쓰이는데, 홑글자 단축키가 있으면 '어떤 글자는 검색, 어떤 글자는
   * 명령' 이 되어 예측할 수가 없다.
   */
  function onListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // 목록 안에는 '한 줄 적기' 입력칸과 줄마다의 단추들이 들어 있다.
    // 거기서 친 키가 여기까지 올라오면 적으려던 말이 검색창으로 빨려 들어가고,
    // 단추 위의 Enter 는 제 일과 목록의 일이 겹쳐 두 번 일어난다.
    const from = e.target as HTMLElement;
    if (
      from.tagName === 'INPUT' ||
      from.tagName === 'TEXTAREA' ||
      from.tagName === 'BUTTON' ||
      from.isContentEditable
    )
      return;

    const note = filtered[cursor];
    const mod = e.metaKey || e.ctrlKey;
    const move = (d: number) => {
      e.preventDefault();
      setCursor((c) => Math.min(filtered.length - 1, Math.max(0, c + d)));
    };

    if (e.key === 'ArrowDown') return move(1);
    if (e.key === 'ArrowUp') return move(-1);

    if (e.key === 'Enter' && note) {
      e.preventDefault();
      if (mod) handleOpen(note.id);
      else copyPrimary(note);
      return;
    }

    if (mod && (e.key === 'c' || e.key === 'C') && note) {
      e.preventDefault();
      // ⇧ 를 같이 누르면 노트를 통째로, 아니면 대표값 하나만
      if (e.shiftKey) handleCopy(note, noteToText(note.title, note.entries), note.title || '노트');
      else copyPrimary(note);
      return;
    }

    if (e.key === 'Escape') {
      setQuery('');
      return;
    }

    // 그 밖에 글자를 치면 검색으로 흘려보낸다 — 검색창을 찾아 클릭할 일이 없게.
    // 빈 검색어 앞의 공백은 흘리지 않는다 (줄에서 Space 를 눌렀을 뿐인 경우)
    if (!mod && !e.altKey && e.key.length === 1 && !(e.key === ' ' && !query)) {
      e.preventDefault();
      setQuery((v) => v + e.key);
      searchRef.current?.focus();
    } else if (!mod && e.key === 'Backspace') {
      e.preventDefault();
      setQuery((v) => v.slice(0, -1));
      searchRef.current?.focus();
    }
  }

  return (
    <div className="notes">
      {/* 라벨 칸에서 꺼내 쓰는 목록 — 모달이 이 안에 그려지니 여기 한 번만 둔다 */}
      <datalist id="note-labels">
        {knownLabels.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>

      {/* 머리말은 한 줄로 — 예전엔 공간·단축키·휴지통·검색·태그바가 층층이 쌓여
          정작 메모가 화면 아래로 밀렸다. 가끔 쓰는 것들은 ⋯ 뒤로 넣는다. */}
      <div className="notes-top">
        <p className={`notes-space ctx-${category}`}>
          <span className="ctx-dot" />
          {CONTEXT_LABEL[category]} 메모
        </p>

        <input
          ref={searchRef}
          type="search"
          className="notes-search"
          placeholder="검색 (제목·태그·라벨·값)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // 검색창에서 바로 Enter — 맨 위 것의 값을 집는다. 대개 그게 찾던 것이다
            if (e.key === 'Enter' && filtered[0]) {
              e.preventDefault();
              if (e.metaKey || e.ctrlKey) handleOpen(filtered[0].id);
              else copyPrimary(filtered[0]);
            }
            if (e.key === 'Escape') setQuery('');
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setCursor(0);
              listRef.current?.focus();
            }
          }}
          spellCheck={false}
        />

        {/* 거르는 중이라는 건 늘 보여야 한다 — 메뉴 안에 숨기면 '왜 비었지' 가 된다 */}
        {activeTag && (
          <button
            type="button"
            className="tag-chip active on-top"
            title="이 태그 필터 풀기"
            onClick={() => setActiveTag(null)}
          >
            #{activeTag} ×
          </button>
        )}

        <NoteMenu
          tags={allTags}
          activeTag={activeTag}
          trashCount={trash.length}
          onTag={setActiveTag}
          onManageTags={() => setTagPanel(true)}
          onTrash={() => setTrashOpen(true)}
          onKeys={() => setKeysOpen((v) => !v)}
        />
      </div>

      {keysOpen && (
        <div className="keys-panel">
          {NOTE_KEYS.map(([k, what]) => (
            <span key={k} className="keys-item">
              <kbd>{k}</kbd> {what}
            </span>
          ))}
        </div>
      )}

      {error && <p className="msg error">{error}</p>}

      <div className="note-list" ref={listRef} tabIndex={-1} onKeyDown={onListKeyDown}>
        {/* 늘 열려 있는 한 줄 — 적고 Enter 면 끝난다. 모달도, 빈 행 만들기도 없다 */}
        <div className="note-new">
          <span className="note-new-plus">＋</span>
          <input
            ref={draftRef}
            className="note-new-input"
            value={draftLine}
            placeholder="피그마:ID:PW — 한 줄로 적고 Enter"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setDraftLine(e.target.value)}
            onPaste={(e) => {
              // 여러 줄은 입력칸에서 뭉개지므로 곧장 메모로 만든다
              const text = e.clipboardData.getData('text');
              if (!/\r?\n/.test(text.trim())) return;
              e.preventDefault();
              void addLine(text, false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                // ⌘ 를 같이 누르면 만들고 펼친다 (태그나 항목을 더 붙일 때)
                void addLine(draftLine, e.metaKey || e.ctrlKey);
              } else if (e.key === 'Escape') {
                setDraftLine('');
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor(0);
                listRef.current?.focus();
              }
            }}
          />
          <button
            type="button"
            className="note-new-open"
            title={`펼쳐서 적기 (${KEY.mod}${KEY.enter})`}
            onMouseDown={(e) => {
              e.preventDefault();
              void addLine(draftLine, true);
            }}
          >
            펼쳐서
          </button>
        </div>

        {filtered.map((n, i) => {
          // 검색 중이면 '걸린 항목'을 우선해서 보여준다
          const hits = q ? n.entries.filter((e) => entryMatches(e, q)) : [];
          const { lines, hidden } = previewLines(hits.length ? hits : n.entries);

          return (
            <Fragment key={n.id}>
              {showSections && i === 0 && <p className="note-sec">고정 {restFrom}</p>}
              {showSections && i === restFrom && (
                <p className="note-sec">그 밖에 {filtered.length - restFrom}</p>
              )}

              <div
                role="button"
                // Tab 으로도 줄에 닿게 한다 (방향키 이동은 아는 사람만 쓰는 단축키다)
                tabIndex={0}
                aria-label={n.title || '제목 없음'}
                className={`note-row${n.pinned ? ' pinned' : ''}${i === cursor ? ' cursor' : ''}`}
                onClick={() => handleOpen(n.id)}
                // 키 처리는 목록 쪽 한 곳에서만 한다. 줄에도 두면 Enter 하나에
                // '펼치기'(줄)와 '복사'(목록)가 같이 일어난다.
                onFocus={() => setCursor(i)}
              >
                <button
                  type="button"
                  className={`row-pin${n.pinned ? ' on' : ''}`}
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

                <div className="row-name">
                  <span className="row-title">{n.title || '제목 없음'}</span>
                  {n.tags.length > 0 && (
                    <span className="row-tags">{n.tags.map((t) => `#${t}`).join(' ')}</span>
                  )}
                </div>

                <div className="row-vals">
                  {lines.map((l) => (
                    <div key={l.key} className="row-line">
                      <span className="row-label" title={l.label}>
                        {l.label}
                      </span>
                      <span
                        className={`row-val${l.secret ? ' masked' : ''}`}
                        title={l.secret ? '가려둔 값' : l.text}
                      >
                        {l.text}
                      </span>
                      {/* 링크를 열자고 노트를 펼칠 일은 없어야 한다 */}
                      <OpenLink value={l.raw} className="row-open" />
                      <button
                        type="button"
                        className="row-copy"
                        aria-label="값 복사"
                        title="값 복사"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void handleCopy(n, l.raw);
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="9" y="9" width="11" height="11" rx="2" />
                          <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                        </svg>
                      </button>
                    </div>
                  ))}

                  {/* 무엇이 더 있는지 이름으로 알려준다 — 숫자만 있으면 열어봐야 안다 */}
                  {hidden.length > 0 && (
                    <span className="row-more" title={hidden.join(', ')}>
                      ＋{hidden.length} · {hidden.join(', ')}
                    </span>
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>

      {!loading && filtered.length === 0 && (
        <p className="note-empty">
          {notes.length === 0 ? '두고두고 볼 것들을 붙여두는 곳' : '검색 결과가 없어요'}

          {/* 공간을 나눠둔 탓에 '없다' 가 사실이 아닐 수 있다 — 막다른 길로 두지 않는다 */}
          {otherHits > 0 && (
            <button
              type="button"
              className="note-elsewhere"
              onClick={() => {
                keepQuery.current = true;
                setCategory(other);
              }}
            >
              {CONTEXT_LABEL[other]}에 {otherHits}개 있어요 →
            </button>
          )}
        </p>
      )}

      {openNote && (
        <NoteModal
          note={openNote}
          onSave={update}
          onDelete={() => handleDelete(openNote)}
          onCopy={(value, label) => void handleCopy(openNote, value, label)}
          onPeek={peekUpdatedAt}
          onReload={reloadNote}
          onNotify={notify}
          onTogglePin={() => void togglePin(openNote.id, !openNote.pinned)}
          onClose={() => {
            // 아무것도 안 적은 빈 노트는 남기지 않는다
            const n = openNote;
            if (!n.title.trim() && !n.entries.length && !n.tags.length) void purge(n.id);
            setOpenId(null);
          }}
        />
      )}

      {tagPanel && (
        <TagPanel
          tags={allTags}
          onRename={(from, to) => void retagAll(from, to)}
          onDrop={(tag) => {
            void retagAll(tag, '');
            if (activeTag === tag) setActiveTag(null);
          }}
          onClose={closeTagPanel}
        />
      )}

      {trashOpen && trash.length > 0 && (
        <TrashPanel
          trash={trash}
          onRestore={(n) => {
            void restore(n.id);
            notify(`'${n.title || '제목 없음'}' 되살림`);
          }}
          onPurge={(n) => void purge(n.id)}
          onEmpty={() => {
            void emptyTrash();
            setTrashOpen(false);
          }}
          onClose={closeTrash}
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
  onCopy: (value: string, label?: string) => void;
  onPeek: (id: string) => Promise<string | undefined>;
  onReload: (id: string) => Promise<Note | undefined>;
  onNotify: (text: string, undo?: () => void) => void;
  onTogglePin: () => void;
  onClose: () => void;
}

function NoteModal({
  note,
  onSave,
  onDelete,
  onCopy,
  onPeek,
  onReload,
  onNotify,
  onTogglePin,
  onClose,
}: ModalProps) {
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState<string[]>(note.tags ?? []);
  const [entries, setEntries] = useState<NoteEntry[]>(note.entries ?? []);
  const [draft, setDraft] = useState('');
  const draftRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const saveTitle = useDebouncedSave<string>((t) => onSave(note.id, { title: t }), 500);
  const saveTags = useDebouncedSave<string[]>((t) => onSave(note.id, { tags: t }), 400);
  const saveEntries = useDebouncedSave<NoteEntry[]>((e) => onSave(note.id, { entries: e }), 500);

  // 다른 기기에서 이 노트가 바뀌었는지 — 저장은 entries 배열을 통째로 덮어쓰기 때문에
  // 모르고 저장하면 저쪽에서 새로 적은 항목이 통째로 사라진다.
  const [stale, setStale] = useState(false);
  useWindowFocus(() => {
    void onPeek(note.id).then((at) => {
      if (at && at > note.updated_at) setStale(true);
    });
  });

  /** 서버 값으로 되읽는다 — 미뤄둔 저장은 버린다(뒤늦게 날아가면 방금 받은 걸 덮는다). */
  async function reload() {
    saveTitle.cancel();
    saveTags.cancel();
    saveEntries.cancel();
    const fresh = await onReload(note.id);
    setStale(false);
    if (!fresh) return;
    setTitle(fresh.title);
    setTags(fresh.tags);
    setEntries(fresh.entries);
  }

  function commitEntries(next: NoteEntry[]) {
    setEntries(next);
    saveEntries(next);
  }

  /** 닫을 때 적다 만 빈 칸·빈 항목을 정리한다 (저장은 언마운트 플러시가 마무리). */
  const handleClose = useCallback(() => {
    const cleaned = entries
      .map((e) => withFields(e, fieldsOf(e)))
      .filter((e) => fieldsOf(e).length > 0);
    if (JSON.stringify(cleaned) !== JSON.stringify(entries)) {
      setEntries(cleaned);
      saveEntries(cleaned);
    }
    onClose();
    // saveEntries 는 매 렌더 새로 만들어지므로 의존성에서 뺀다 (내부에서 최신 fn 을 참조한다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, onClose]);

  // Esc 로 닫기
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleClose]);

  // 열릴 때 포커스를 모달 안으로. 제목이 이미 있어도 옮긴다 —
  // 안 그러면 화면만 덮이고 키보드는 뒤쪽 목록에 남아 Esc 외엔 아무것도 못 한다.
  useEffect(() => {
    titleRef.current?.focus();
    if (note.title) titleRef.current?.setSelectionRange(note.title.length, note.title.length);
    // 노트를 바꿔 열 때마다 다시 잡는다
  }, [note.id, note.title]);

  function addDraft() {
    const line = draft.trim();
    setDraft('');
    if (!line) return;
    commitEntries([...entries, newEntry(line)]);
  }

  /**
   * 여러 줄을 붙여넣으면 줄마다 항목을 만든다.
   * 한 줄짜리는 그냥 입력칸에 들어가게 둔다(적다 말고 붙일 수도 있으니).
   */
  function onDraftPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text');
    if (!/\r?\n/.test(text.trim())) return;
    e.preventDefault();
    // 적다 만 게 있으면 첫 줄에 이어붙인다
    const merged = draft.trim() ? `${draft.trim()} ${text.trimStart()}` : text;
    const added = entriesFromText(merged);
    if (!added.length) return;
    setDraft('');
    commitEntries([...entries, ...added]);
  }

  /**
   * 항목 삭제 — 카드 삭제처럼 되돌릴 수 있게 한다.
   * 여기만 즉시 소멸이면, 비밀번호 한 줄을 잘못 지웠을 때 손쓸 방법이 없다.
   */
  function removeEntry(e: NoteEntry) {
    const before = entries;
    commitEntries(entries.filter((x) => x.id !== e.id));
    onNotify(`'${fieldsOf(e).join(': ') || '빈 항목'}' 지움`, () => commitEntries(before));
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
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="note-modal" role="dialog" aria-modal="true" aria-label="노트 편집" ref={modalRef}>
        <header className="note-head">
          <input
            className="note-title"
            value={title}
            placeholder="제목"
            ref={titleRef}
            spellCheck={false}
            onChange={(e) => {
              setTitle(e.target.value);
              saveTitle(e.target.value);
            }}
          />
          {/* 펼쳐놓고도 고정할 수 있게 — 카드에만 있으면 닫았다 다시 눌러야 했다 */}
          <button
            type="button"
            className={`act note-pin${note.pinned ? ' on' : ''}`}
            aria-label={note.pinned ? '고정 해제' : '고정'}
            title={note.pinned ? '고정 해제' : '맨 위에 고정'}
            onClick={onTogglePin}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill={note.pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 4h6l-.7 5.2 3.2 3.1H6.5l3.2-3.1L9 4ZM12 12.3V20" />
            </svg>
          </button>

          {/* 노트를 통째로 옮길 때 — 적어 넣던 모양 그대로라 다시 붙여넣으면 항목이 되살아난다 */}
          <button
            type="button"
            className="act"
            aria-label="노트 전체 복사"
            title="노트 전체 복사"
            onClick={() => onCopy(noteToText(title, entries), title || '노트')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="8.5" y="8.5" width="12" height="12" rx="2" />
              <path d="M4.5 15.5V5a2 2 0 0 1 2-2H16" />
              <path d="M11.5 12.5h6M11.5 16.5h4" />
            </svg>
          </button>

          <button type="button" className="act del" aria-label="노트 삭제" title="노트 삭제" onClick={onDelete}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
            </svg>
          </button>
          <button type="button" className="act note-close" aria-label="닫기" title="닫기 (Esc)" onClick={handleClose}>
            ×
          </button>
        </header>

        {stale && (
          <div className="note-stale">
            <span>다른 기기에서 이 메모를 고쳤어요</span>
            <button type="button" className="note-stale-btn" onClick={() => void reload()}>
              다시 읽기
            </button>
            <button
              type="button"
              className="note-stale-x"
              aria-label="무시"
              title="무시하고 지금 화면을 그대로 저장"
              onClick={() => setStale(false)}
            >
              ×
            </button>
          </div>
        )}

        <div className="entry-list">
          {entries.map((e, i) => (
            <EntryRow
              key={e.id}
              entry={e}
              first={i === 0}
              last={i === entries.length - 1}
              onFields={(f) => commitEntries(entries.map((x) => (x.id === e.id ? withFields(x, f) : x)))}
              onMove={(dir) => moveEntry(e.id, dir)}
              onCopy={onCopy}
              onFinish={() => draftRef.current?.focus()}
              onToggleMultiline={() =>
                commitEntries(entries.map((x) => (x.id === e.id ? toggleMultiline(x) : x)))
              }
              onToggleSecret={() =>
                commitEntries(entries.map((x) => (x.id === e.id ? { ...x, s: !x.s } : x)))
              }
              onDelete={() => removeEntry(e)}
            />
          ))}
          {entries.length === 0 && (
            <p className="entry-empty">아래에 적어보세요. 콜론(:)으로 칸을 나눕니다</p>
          )}
        </div>

        <div className="entry-draft-row">
          <input
            ref={draftRef}
            className="entry-draft"
            value={draft}
            placeholder="피그마:ID:PW   (콜론으로 칸 나누기 · Enter 로 추가)"
            spellCheck={false}
            onPaste={onDraftPaste}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addDraft();
              }
            }}
            onBlur={addDraft}
          />

          {/* 적어둔 게 있으면 그걸 라벨로 삼고 본문은 비워 시작한다 */}
          <button
            type="button"
            className="entry-draft-multi"
            title="여러 줄 항목 추가"
            // onBlur 로 draft 가 먼저 항목이 되어버리지 않게 mousedown 에서 가로챈다
            onMouseDown={(e) => {
              e.preventDefault();
              const label = draft.trim();
              setDraft('');
              commitEntries([...entries, newMultilineEntry(label)]);
            }}
          >
            ¶ 여러 줄
          </button>
        </div>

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

/**
 * 항목 한 줄 — 칸을 세로로 쌓는다.
 * 첫 칸은 라벨 노릇이라 작게 그리고, 마지막 칸에서 Tab 을 누르면 칸이 하나 더 생긴다.
 */
function EntryRow({
  entry,
  first,
  last,
  onFields,
  onMove,
  onCopy,
  onFinish,
  onToggleMultiline,
  onToggleSecret,
  onDelete,
}: {
  entry: NoteEntry;
  first: boolean;
  last: boolean;
  onFields: (fields: string[]) => void;
  onMove: (dir: -1 | 1) => void;
  onCopy: (value: string, label?: string) => void;
  onFinish: () => void;
  onToggleMultiline: () => void;
  onToggleSecret: () => void;
  onDelete: () => void;
}) {
  const fields = rawFields(entry);
  const label = fields.length > 1 ? fields[0].trim() : '';
  const values = valuesOf(entry);
  const multiline = isMultiline(entry);
  const secret = isSecret(entry);
  const boxRef = useRef<HTMLDivElement>(null);

  /** 칸을 추가하고 그리로 커서를 옮긴다. 렌더 뒤에 잡아야 해서 한 틱 미룬다. */
  function addField() {
    onFields([...fields, '']);
    setTimeout(() => {
      const inputs = boxRef.current?.querySelectorAll('input');
      inputs?.[inputs.length - 1]?.focus();
    }, 0);
  }

  /**
   * 칸을 위 칸에 도로 붙인다 — 콜론 분해를 되돌리는 길.
   *
   * `메모:3시에 A랑 미팅` 처럼 구분자로 쓸 생각이 없던 콜론에서도 칸이 갈리는데,
   * 지금까진 한 번 갈리면 되돌릴 방법이 없었다. 먹은 콜론까지 같이 돌려준다.
   */
  function mergeUp(i: number) {
    if (i === 0) return;
    const at = fields[i - 1].length + 1; // 이어붙인 자리 (콜론 뒤)
    const next = [...fields];
    next[i - 1] = `${fields[i - 1]}:${fields[i]}`;
    next.splice(i, 1);
    onFields(next);
    setTimeout(() => {
      const el = boxRef.current?.querySelectorAll('input')[i - 1];
      el?.focus();
      el?.setSelectionRange(at, at);
    }, 0);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>, i: number) {
    if (e.key === 'Enter') {
      e.preventDefault();
      onFinish(); // 이 항목은 끝 — 다음 항목 입력칸으로
    } else if (e.key === 'Tab' && !e.shiftKey && i === fields.length - 1 && fields[i].trim()) {
      e.preventDefault();
      addField();
    } else if (e.key === 'Backspace' && !fields[i] && fields.length > 1) {
      e.preventDefault();
      onFields(fields.filter((_, j) => j !== i));
      const inputs = boxRef.current?.querySelectorAll('input');
      inputs?.[Math.max(0, i - 1)]?.focus();
    } else if (
      // 글이 있는 칸의 맨 앞에서 지우면 위 칸에 이어붙인다 (목록 편집기와 같은 손버릇)
      e.key === 'Backspace' &&
      i > 0 &&
      e.currentTarget.selectionStart === 0 &&
      e.currentTarget.selectionEnd === 0
    ) {
      e.preventDefault();
      mergeUp(i);
    }
  }

  return (
    // 적은 때는 값 보관함에서 거의 안 쓰는데 줄마다 가로 폭을 먹고 있었다.
    // 필요한 사람만 볼 수 있게 줄에 걸쳐두는 설명으로 내린다.
    <div className="entry-row" title={`${relativeTime(entry.at)}에 적음`}>
      <div className="entry-main" ref={boxRef}>
        {fields.map((f, i) => {
          const isLabel = i === 0 && fields.length > 1;
          // 여러 줄 항목은 마지막 칸이 본문 — 그 칸만 넓은 입력으로 그린다
          const body = multiline && !isLabel && i === fields.length - 1;
          const set = (v: string) => onFields(fields.map((x, j) => (j === i ? v : x)));

          return (
          <div
            key={i}
            className={`entry-field${isLabel ? ' is-label' : ''}${body ? ' is-body' : ''}`}
          >
            {body ? (
              <textarea
                value={f}
                placeholder="여러 줄 내용"
                spellCheck={false}
                rows={Math.min(12, Math.max(2, f.split('\n').length))}
                onChange={(e) => set(e.target.value)}
              />
            ) : (
              <input
                value={f}
                placeholder={isLabel ? '라벨' : '내용'}
                spellCheck={false}
                // 라벨은 앞서 쓰던 것에서 고를 수 있게 (ID/아이디/id 로 갈리는 걸 막는다)
                list={isLabel ? 'note-labels' : undefined}
                autoComplete={isLabel ? 'off' : undefined}
                onChange={(e) => set(e.target.value)}
                onKeyDown={(e) => onKeyDown(e, i)}
              />
            )}

            {i > 0 && !body && (
              <button
                type="button"
                className="act entry-merge"
                title="위 칸과 합치기 (칸 맨 앞에서 ⌫)"
                aria-label="위 칸과 합치기"
                onClick={() => mergeUp(i)}
              >
                ⤒
              </button>
            )}

            <OpenLink value={f} className="act entry-open" />

            {/* 라벨은 복사할 값이 아니다 */}
            {!isLabel && f.trim() && (
              <button
                type="button"
                className="act entry-copy"
                title="이 칸 복사"
                aria-label="이 칸 복사"
                onClick={() => onCopy(f.trim(), label)}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="9" width="11" height="11" rx="2" />
                  <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                </svg>
              </button>
            )}
          </div>
          );
        })}

        {/* 여러 줄 항목엔 칸을 더 붙이지 않는다 — 본문 하나로 쓰는 게 요점이다 */}
        {!multiline && (
          <button type="button" className="entry-add-field" onClick={addField}>
            ＋ 칸 <span className="entry-add-hint">(마지막 칸에서 Tab)</span>
          </button>
        )}
      </div>

      {/*
        자주 쓰는 건 칸마다 붙은 복사·열기뿐이다. 나머지(순서·가리기·여러 줄·전체 복사)는
        일 년에 몇 번 쓰는데 줄마다 같은 크기로 늘어서서 여섯 개가 됐다. ⋯ 뒤로 넣는다.
      */}
      <EntryMenu
        first={first}
        last={last}
        secret={secret}
        multiline={multiline}
        canCopyAll={values.length > 1}
        onMove={onMove}
        onToggleSecret={onToggleSecret}
        onToggleMultiline={onToggleMultiline}
        onCopyAll={() => onCopy(values.join('\n'), label)}
      />

      <button type="button" className="act entry-del" aria-label="항목 삭제" title="항목 삭제" onClick={onDelete}>
        ×
      </button>
    </div>
  );
}

/**
 * 머리말 오른쪽 끝의 ⋯ — 가끔 쓰는 것들을 모아둔다.
 *
 * 태그 고르기·태그 정리·휴지통·단축키가 전부 머리말에 펼쳐져 있었더니
 * 메모를 보러 온 화면인데 메모가 한참 아래에서 시작했다.
 */
function NoteMenu({
  tags,
  activeTag,
  trashCount,
  onTag,
  onManageTags,
  onTrash,
  onKeys,
}: {
  tags: { tag: string; n: number }[];
  activeTag: string | null;
  trashCount: number;
  onTag: (tag: string | null) => void;
  onManageTags: () => void;
  onTrash: () => void;
  onKeys: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  /** 고르고 나면 닫는다 — 메뉴가 열린 채로 남으면 결과를 못 본다. */
  function pick(run: () => void) {
    run();
    setOpen(false);
  }

  return (
    <div className="note-menu" ref={wrapRef}>
      <button
        type="button"
        className={`note-menu-btn${open ? ' on' : ''}`}
        aria-label="더 보기"
        aria-expanded={open}
        title="태그 · 휴지통 · 단축키"
        onClick={() => setOpen((v) => !v)}
      >
        ⋯
      </button>

      {open && (
        <div className="note-menu-pop" role="dialog" aria-label="메모 메뉴">
          {tags.length > 0 && (
            <>
              <p className="menu-head">태그로 거르기</p>
              <div className="menu-tags">
                {tags.map(({ tag, n }) => (
                  <button
                    key={tag}
                    type="button"
                    className={`tag-chip${activeTag === tag ? ' active' : ''}`}
                    title={`메모 ${n}개`}
                    onClick={() => pick(() => onTag(activeTag === tag ? null : tag))}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
              <button type="button" className="menu-line" onClick={() => pick(onManageTags)}>
                태그 정리
              </button>
            </>
          )}

          {/* 지운 게 있을 때만 — 휴지통은 지우고 나서야 찾게 되는 곳이다 */}
          {trashCount > 0 && (
            <button type="button" className="menu-line" onClick={() => pick(onTrash)}>
              휴지통 <span className="menu-n">{trashCount}</span>
            </button>
          )}

          <button type="button" className="menu-line" onClick={() => pick(onKeys)}>
            단축키
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 태그 정리 — 이름을 고치거나 뗀다.
 *
 * 지금까진 태그를 손볼 길이 노트마다 하나씩 지우는 것뿐이었다. 오타 하나를 고치려면
 * 그 태그가 붙은 노트를 전부 찾아다녀야 했고, 마지막 노트에서 떼면 태그가 조용히 사라졌다.
 */
function TagPanel({
  tags,
  onRename,
  onDrop,
  onClose,
}: {
  tags: { tag: string; n: number }[];
  onRename: (from: string, to: string) => void;
  onDrop: (tag: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [armed, setArmed] = useState<string | null>(null);

  function commit() {
    if (editing && draft.trim()) onRename(editing, draft);
    setEditing(null);
    setDraft('');
  }

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editing) setEditing(null);
      else if (armed) setArmed(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, armed, onClose]);

  return (
    <div
      className="note-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="note-modal trash-modal" role="dialog" aria-modal="true" aria-label="태그 정리">
        <header className="note-head">
          <span className="trash-title">태그 정리</span>
          <button type="button" className="act note-close" aria-label="닫기" title="닫기 (Esc)" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="trash-list">
          {tags.map(({ tag, n }) => (
            <div key={tag} className="trash-row">
              {editing === tag ? (
                <input
                  className="tag-rename"
                  value={draft}
                  autoFocus
                  spellCheck={false}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commit();
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="trash-main tag-name"
                  title="이름 고치기"
                  onClick={() => {
                    setEditing(tag);
                    setDraft(tag);
                  }}
                >
                  #{tag}
                </button>
              )}

              <span className="trash-at">메모 {n}</span>

              <button
                type="button"
                className={`act trash-purge${armed === tag ? ' armed' : ''}`}
                title="모든 메모에서 이 태그 떼기"
                aria-label="태그 떼기"
                onClick={() => (armed === tag ? onDrop(tag) : setArmed(tag))}
              >
                {armed === tag ? '정말?' : '×'}
              </button>
            </div>
          ))}
        </div>

        <p className="trash-foot">이름을 고치면 이 태그가 붙은 메모에 모두 반영됩니다</p>
      </div>
    </div>
  );
}

/**
 * 휴지통 — 지운 노트를 되살리거나 완전히 없앤다.
 *
 * 소프트 삭제는 진작부터 하고 있었는데 되살릴 길이 삭제 직후 토스트뿐이라,
 * 그걸 놓치면 행이 멀쩡히 남아 있는데도 다시 찾을 방법이 없었다.
 */
function TrashPanel({
  trash,
  onRestore,
  onPurge,
  onEmpty,
  onClose,
}: {
  trash: Note[];
  onRestore: (n: Note) => void;
  onPurge: (n: Note) => void;
  onEmpty: () => void;
  onClose: () => void;
}) {
  // 완전 삭제는 되돌릴 수 없으니 한 번 더 묻는다 (한 번 더 누르면 실행)
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (armed) setArmed(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [armed, onClose]);

  return (
    <div
      className="note-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="note-modal trash-modal" role="dialog" aria-modal="true" aria-label="휴지통">
        <header className="note-head">
          <span className="trash-title">휴지통</span>
          <button
            type="button"
            className={`trash-empty${armed === 'all' ? ' armed' : ''}`}
            onClick={() => (armed === 'all' ? onEmpty() : setArmed('all'))}
          >
            {armed === 'all' ? '정말 비울까요?' : '비우기'}
          </button>
          <button type="button" className="act note-close" aria-label="닫기" title="닫기 (Esc)" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="trash-list">
          {trash.map((n) => {
            const first = n.entries.find((e) => fieldsOf(e).length);
            return (
              <div key={n.id} className="trash-row">
                <div className="trash-main">
                  <span className="trash-name">{n.title || '제목 없음'}</span>
                  {first && <span className="trash-peek">{entryText(first)}</span>}
                </div>

                <span className="trash-at" title={new Date(n.deleted_at ?? '').toLocaleString('ko-KR')}>
                  {n.deleted_at ? relativeTime(n.deleted_at) : ''}
                </span>

                <button type="button" className="trash-back" onClick={() => onRestore(n)}>
                  되살리기
                </button>

                <button
                  type="button"
                  className={`act trash-purge${armed === n.id ? ' armed' : ''}`}
                  title="완전 삭제"
                  aria-label="완전 삭제"
                  onClick={() => (armed === n.id ? onPurge(n) : setArmed(n.id))}
                >
                  {armed === n.id ? '정말?' : '×'}
                </button>
              </div>
            );
          })}
        </div>

        <p className="trash-foot">되살리면 원래 공간의 메모 목록으로 돌아갑니다</p>
      </div>
    </div>
  );
}

/** 항목 줄의 ⋯ — 가끔 쓰는 손질을 모아둔다. */
function EntryMenu({
  first,
  last,
  secret,
  multiline,
  canCopyAll,
  onMove,
  onToggleSecret,
  onToggleMultiline,
  onCopyAll,
}: {
  first: boolean;
  last: boolean;
  secret: boolean;
  multiline: boolean;
  canCopyAll: boolean;
  onMove: (dir: -1 | 1) => void;
  onToggleSecret: () => void;
  onToggleMultiline: () => void;
  onCopyAll: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function pick(run: () => void) {
    run();
    setOpen(false);
  }

  return (
    <div className="entry-menu" ref={wrapRef}>
      <button
        type="button"
        className={`act entry-menu-btn${open ? ' on' : ''}`}
        aria-label="이 항목 손질"
        aria-expanded={open}
        title="순서 · 가리기 · 여러 줄"
        onClick={() => setOpen((v) => !v)}
      >
        ⋯
      </button>

      {open && (
        <div className="entry-menu-pop" role="dialog" aria-label="항목 손질">
          <button type="button" className="menu-line" disabled={first} onClick={() => pick(() => onMove(-1))}>
            위로 옮기기
          </button>
          <button type="button" className="menu-line" disabled={last} onClick={() => pick(() => onMove(1))}>
            아래로 옮기기
          </button>
          <button type="button" className="menu-line" onClick={() => pick(onToggleSecret)}>
            {secret ? '목록에서 보이게' : '목록에서 가리기'}
          </button>
          <button type="button" className="menu-line" onClick={() => pick(onToggleMultiline)}>
            {multiline ? '한 줄로 펴기' : '여러 줄로 바꾸기'}
          </button>
          {canCopyAll && (
            <button type="button" className="menu-line" onClick={() => pick(onCopyAll)}>
              이 항목 전체 복사
            </button>
          )}
        </div>
      )}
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
