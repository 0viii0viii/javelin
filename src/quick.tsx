import { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { emit } from '@tauri-apps/api/event';
import { supabase } from './lib/supabase';
import { localTodayStr } from './lib/date';
import { CONTEXT_KEY, CONTEXT_LABEL, normalizeContext, type Context } from './lib/category';
import { applyZoom, readZoom } from './hooks/useZoom';
import { applyStoredTheme } from './lib/theme';
import './quick.css';

type State = 'idle' | 'saving' | 'done' | 'error';

/** 창 최소 폭. 이보다 좁아지면 힌트 문구가 입력칸을 밀어낸다. */
const MIN_WIDTH = 560;

/**
 * 창을 내용 크기에 맞춘다.
 *
 * 웹뷰 배율은 내용을 **좌상단 기준으로 확대할 뿐 창을 늘리지 않는다.** 창 크기가 고정이면
 * 확대한 만큼 오른쪽·아래가 잘린다 — 100% 에서는 세로 여유가 정확히 0 이라 110% 만 돼도 티가 난다.
 *
 * 배율을 곱해서 계산하지 않고 **창이 실제로 몇 CSS 픽셀을 보여주고 있는지** 를 재서 환산한다.
 * setZoom 이 레이아웃을 다시 흘리는지(리플로우) 그냥 확대하는지는 플랫폼마다 다른데,
 * 이 방식은 어느 쪽이든 맞는다.
 */
async function fitWindow() {
  const wrap = document.querySelector('.quick-wrap');
  if (!wrap) return;
  const w = getCurrentWindow();
  const logical = (await w.innerSize()).toLogical(await w.scaleFactor());
  const perCss = logical.width / window.innerWidth; // 지금 적용된 배율
  const rect = wrap.getBoundingClientRect();
  const pad = 8 * 2; // #root 의 padding
  await w.setSize(
    new LogicalSize(
      Math.max(MIN_WIDTH, Math.ceil((rect.width + pad) * perCss)),
      Math.ceil((rect.height + pad) * perCss),
    ),
  );
}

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
    void fitWindow();
  }, []);

  // 다시 불려 나올 때마다 초기화하고 포커스
  useEffect(() => {
    const w = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void w
      .onFocusChanged(({ payload: focused }) => {
        if (focused) {
          // 창은 숨겨뒀다 재사용한다 — 그 사이 메인 창에서 바뀐 값을 다시 읽는다.
          // 배율이 빠져 있어서 창을 만든 순간의 값에 얼어 있었다(테마·공간만 갱신됐다).
          setContext(normalizeContext(localStorage.getItem(CONTEXT_KEY)));
          applyStoredTheme();
          applyZoom(readZoom());
          setState('idle');
          setMsg('');
          inputRef.current?.focus();
          void fitWindow();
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
              // WebKit은 조합을 확정하는 Enter에서 isComposing을 먼저 끌 수 있다.
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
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
