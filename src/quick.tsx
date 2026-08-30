import { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { emit } from '@tauri-apps/api/event';
import { supabase } from './lib/supabase';
import { localTodayStr } from './lib/date';
import { CONTEXT_KEY, CONTEXT_LABEL, normalizeContext, type Context } from './lib/category';
import { applyZoom, readZoom } from './hooks/useZoom';
import { applyStoredTheme } from './lib/theme';
import './quick.css';

type State = 'idle' | 'saving' | 'done' | 'error';

/**
 * 전역 단축키로 뜨는 한 줄 입력창.
 * 메인 창을 열지 않고 할 일을 추가한다. 세션·현재 공간은 localStorage 를 그대로 공유한다.
 */
function QuickAdd() {
  const [text, setText] = useState('');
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

  // 메인 창에서 정한 배율·테마를 그대로 따른다
  useEffect(() => {
    applyZoom(readZoom());
    applyStoredTheme();
  }, []);

  // 다시 불려 나올 때마다 초기화하고 포커스
  useEffect(() => {
    const w = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void w
      .onFocusChanged(({ payload: focused }) => {
        if (focused) {
          // 창은 숨겨뒀다 재사용한다 — 그 사이 메인 창에서 바뀐 값을 다시 읽는다
          setContext(normalizeContext(localStorage.getItem(CONTEXT_KEY)));
          applyStoredTheme();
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
    void emit('javelin.added'); // 메인 창이 듣고 새로고침
    setTimeout(dismiss, 450);
  }

  return (
    <div className={`quick-wrap ctx-${context}`}>
      <div className="quick">
        <span className="quick-ctx" title="현재 공간">
          <span className="quick-dot" />
          {CONTEXT_LABEL[context]}
        </span>

        <input
          ref={inputRef}
          className="quick-input"
          value={text}
          placeholder="할 일 한 줄…"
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
                : 'Enter 추가 · Tab 공간 · Esc 닫기'}
        </span>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<QuickAdd />);
