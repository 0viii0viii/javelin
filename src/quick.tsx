import { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { emit } from '@tauri-apps/api/event';
import { supabase } from './lib/supabase';
import { localTodayStr } from './lib/date';
import { CONTEXT_KEY, CONTEXT_LABEL, normalizeContext, type Context } from './lib/category';
import { newEntry, splitFields } from './lib/note';
import { applyZoom, readZoom } from './hooks/useZoom';
import './quick.css';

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
  const inputRef = useRef<HTMLInputElement>(null);

  const dismiss = useCallback(() => {
    setText('');
    setState('idle');
    void getCurrentWindow().hide();
  }, []);

  // 메인 창에서 정한 배율을 그대로 따른다
  useEffect(() => {
    applyZoom(readZoom());
  }, []);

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
          inputRef.current?.focus();
        } else {
          // 포커스를 잃으면 스포트라이트처럼 사라진다
          void w.hide();
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    inputRef.current?.focus();
    return () => unlisten?.();
  }, []);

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
    <div className={`quick ctx-${context}`}>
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
          if (e.key === 'Enter') {
            e.preventDefault();
            void save();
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
          ? '추가됨'
          : state === 'error'
            ? msg
            : state === 'saving'
              ? '저장 중…'
              : 'Enter 추가 · Tab 공간 · ⇧Tab 할 일/메모 · Esc 닫기'}
      </span>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<QuickAdd />);
