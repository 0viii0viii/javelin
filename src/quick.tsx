import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { emit } from '@tauri-apps/api/event';
import { supabase } from './lib/supabase';
import { localTodayStr } from './lib/date';
import { CONTEXT_KEY, CONTEXT_LABEL, normalizeContext, type Context } from './lib/category';
import { newEntry, splitFields } from './lib/note';
import { findValues, type Hit } from './lib/find';
import type { Note } from './lib/types';
import { applyZoom, readZoom } from './hooks/useZoom';
import './quick.css';

/** 창 크기 — 결과가 붙는 만큼 늘린다 (기본 높이는 useHotkey 의 생성값과 맞춘다). */
const BAR_H = 72;
const HIT_H = 30;
const MAX_HITS = 4;

type State = 'idle' | 'saving' | 'done' | 'error';
/** 어디에 적을지. 메모의 실사용 순간은 '지금 받은 값을 어디 적어두지' 라서 여기 있어야 한다. */
type Target = 'todo' | 'note';

const PLACEHOLDER: Record<Target, string> = {
  todo: '할 일 한 줄…',
  note: '사무실 와이파이:비번1234',
};

/**
 * 전역 단축키로 뜨는 한 줄 입력창.
 * 메인 창을 열지 않고 할 일이나 메모를 추가한다. 세션·현재 공간은 localStorage 를 그대로 공유한다.
 */
function QuickAdd() {
  const [text, setText] = useState('');
  const [target, setTarget] = useState<Target>('todo');
  const [context, setContext] = useState<Context>(() =>
    normalizeContext(localStorage.getItem(CONTEXT_KEY)),
  );
  const [state, setState] = useState<State>('idle');
  const [msg, setMsg] = useState('');
  const [notes, setNotes] = useState<Note[]>([]);
  // -1 이면 입력줄(=적어 넣기). 0 이상이면 그 결과를 집는다.
  const [sel, setSel] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * 적으면서 메모도 같이 찾는다.
   *
   * 이 창의 값어치는 '앱을 열지 않고 끝내는 것' 인데 여태 넣기만 됐다.
   * 정작 자주 하는 일은 꺼내 쓰기다 — 계정 하나 보려고 창을 찾아 띄우고
   * 탭을 옮기는 게 제일 번거로웠다.
   */
  const hits = useMemo(
    () => (text.trim() ? findValues(notes, text, MAX_HITS) : []),
    [notes, text],
  );

  const dismiss = useCallback(() => {
    setText('');
    setState('idle');
    void getCurrentWindow().hide();
  }, []);

  // 메인 창에서 정한 배율을 그대로 따른다
  useEffect(() => {
    applyZoom(readZoom());
  }, []);

  /** 메모를 읽어둔다. 창을 다시 부를 때마다 갱신해 방금 적은 것도 찾히게 한다. */
  const loadNotes = useCallback(async () => {
    const { data } = await supabase.from('notes').select('*').is('deleted_at', null);
    if (data)
      setNotes(
        (data as Note[]).map((n) => ({ ...n, entries: n.entries ?? [], tags: n.tags ?? [] })),
      );
  }, []);

  // 결과가 붙는 만큼 창을 늘린다 — 창이 고정 높이라 그냥 두면 결과가 잘린다
  useEffect(() => {
    const h = BAR_H + (hits.length ? hits.length * HIT_H + 6 : 0);
    void getCurrentWindow().setSize(new LogicalSize(560, h)).catch(() => {});
  }, [hits.length]);

  // 결과가 바뀌면 고른 자리는 입력줄로 되돌린다 (엉뚱한 걸 집지 않게)
  useEffect(() => {
    setSel(-1);
  }, [text]);

  // 다시 불려 나올 때마다 초기화하고 포커스
  useEffect(() => {
    const w = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void w
      .onFocusChanged(({ payload: focused }) => {
        if (focused) {
          setContext(normalizeContext(localStorage.getItem(CONTEXT_KEY)));
          setTarget('todo'); // 부를 때마다 늘 같은 자리에서 시작하게
          setState('idle');
          setMsg('');
          void loadNotes();
          inputRef.current?.focus();
        } else {
          // 포커스를 잃으면 스포트라이트처럼 사라진다
          void w.hide();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    void loadNotes();
    inputRef.current?.focus();
    return () => unlisten?.();
  }, [loadNotes]);

  /**
   * 적은 줄을 메모 한 장으로 만든다.
   * 첫 칸은 제목(무엇에 대한 값인지), 나머지는 항목 하나로 — 콜론 분해는 본 화면과 같다.
   */
  async function saveNote(line: string): Promise<string | null> {
    const fields = splitFields(line);
    const rest = fields.slice(1).join(':');
    const { error } = await supabase.from('notes').insert({
      category: context,
      title: fields[0] ?? line,
      entries: rest ? [newEntry(rest)] : [],
    });
    return error ? error.message : null;
  }

  /** 값을 집고 창을 닫는다 — 이 창에서 제일 자주 할 일. */
  async function take(hit: Hit) {
    try {
      await navigator.clipboard.writeText(hit.value);
    } catch {
      setState('error');
      setMsg('복사할 수 없었어요');
      return;
    }
    void supabase.from('notes').update({ used_at: new Date().toISOString() }).eq('id', hit.noteId);
    setState('done');
    setMsg('복사됨');
    setTimeout(dismiss, 350);
  }

  async function save() {
    const content = text.trim();
    if (!content || state === 'saving') return;
    setState('saving');

    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) {
      setState('error');
      setMsg('로그인이 필요해요');
      return;
    }

    if (target === 'note') {
      const err = await saveNote(content);
      if (err) {
        setState('error');
        setMsg(err);
        return;
      }
      setState('done');
      void emit('note-added');
      setTimeout(dismiss, 450);
      return;
    }

    // 목록 맨 아래로: 현재 미완료 중 최대 sort_order + 1
    const { data: last } = await supabase
      .from('todos')
      .select('sort_order')
      .eq('done', false)
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = (last?.[0]?.sort_order ?? -1) + 1;

    const { error } = await supabase.from('todos').insert({
      content: `<p>${content.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</p>`,
      target_date: localTodayStr(),
      sort_order: nextOrder,
      category: context,
    });

    if (error) {
      setState('error');
      setMsg(error.message);
      return;
    }

    setState('done');
    void emit('todo-added'); // 메인 창이 듣고 새로고침
    setTimeout(dismiss, 450);
  }

  return (
    <div className={`quick-wrap ctx-${context}`}>
      <div className="quick">
      <span className="quick-ctx" title="현재 공간">
        <span className="quick-dot" />
        {CONTEXT_LABEL[context]}
      </span>

      <button
        type="button"
        className={`quick-target${target === 'note' ? ' note' : ''}`}
        title="할 일 / 메모 (⇧Tab)"
        // 입력칸에서 포커스가 빠져나가면 창이 닫히므로 mousedown 에서 막고 처리한다
        onMouseDown={(e) => {
          e.preventDefault();
          setTarget((t) => (t === 'todo' ? 'note' : 'todo'));
        }}
      >
        {target === 'todo' ? '할 일' : '메모'}
      </button>

      <input
        ref={inputRef}
        className="quick-input"
        value={text}
        placeholder={PLACEHOLDER[target]}
        spellCheck={false}
        autoFocus
        disabled={state === 'saving'}
        onChange={(e) => {
          setText(e.target.value);
          if (state === 'error') setState('idle');
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && hits.length) {
            e.preventDefault();
            setSel((s) => Math.min(hits.length - 1, s + 1));
          } else if (e.key === 'ArrowUp' && hits.length) {
            e.preventDefault();
            setSel((s) => Math.max(-1, s - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            // ⌘Enter 면 맨 위 결과를 바로 집는다 (↓ 를 거치지 않는 지름길)
            if ((e.metaKey || e.ctrlKey) && hits[0]) return void take(hits[0]);
            // 결과를 골라뒀으면 복사, 아니면 여태처럼 적어 넣는다.
            // 기본을 '적어 넣기' 로 둔 건, 새 할 일을 급히 치다가 우연히 걸린
            // 메모가 복사돼버리는 게 훨씬 나쁜 사고이기 때문이다.
            if (sel >= 0 && hits[sel]) void take(hits[sel]);
            else void save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            dismiss();
          } else if (e.key === 'Tab' && e.shiftKey) {
            // ⇧Tab 으로 할 일 ↔ 메모
            e.preventDefault();
            setTarget((t) => (t === 'todo' ? 'note' : 'todo'));
          } else if (e.key === 'Tab') {
            // Tab 으로 공간 전환
            e.preventDefault();
            setContext((c) => (c === 'work' ? 'life' : 'work'));
          }
        }}
      />

      <span className={`quick-hint${state === 'error' ? ' bad' : ''}`}>
        {state === 'done'
          ? msg || '추가됨'
          : state === 'error'
            ? msg
            : state === 'saving'
              ? '저장 중…'
              : hits.length
                ? sel >= 0
                  ? 'Enter 복사 · ↑ 로 돌아가기'
                  : `메모 ${hits.length} · ↓ 골라 복사 · ⌘Enter 맨 위 복사`
                : 'Enter 추가 · Tab 공간 · ⇧Tab 할 일/메모 · Esc 닫기'}
      </span>
      </div>

      {hits.length > 0 && (
        <div className="quick-hits">
          {hits.map((h, i) => (
            <button
              key={h.key}
              type="button"
              className={`quick-hit${i === sel ? ' on' : ''}`}
              onMouseEnter={() => setSel(i)}
              onMouseDown={(e) => {
                e.preventDefault(); // 포커스가 빠지면 창이 닫힌다
                void take(h);
              }}
            >
              <span className={`quick-hit-dot ctx-${h.category}`} />
              <span className="quick-hit-title">{h.title || '제목 없음'}</span>
              {h.label && <span className="quick-hit-label">{h.label}</span>}
              <span className={`quick-hit-val${h.secret ? ' masked' : ''}`}>{h.display}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<QuickAdd />);
