import { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { emit } from '@tauri-apps/api/event';
import { supabase } from './lib/supabase';
import { addDays, localTodayStr, strToDate } from './lib/date';
import { CONTEXT_KEY, CONTEXT_LABEL, normalizeContext, type Context } from './lib/category';
import { applyZoom, readZoom } from './hooks/useZoom';
import { applyStoredTheme } from './lib/theme';
import { QUICK_TODO_ADDED_EVENT } from './lib/platform';
import { quickDueSuggestion } from './lib/quickDue';
import './quick.css';

type State = 'idle' | 'saving' | 'done' | 'error';
type Due = 'today' | 'tomorrow' | { date: string; referenceDay: string } | null;

const DUE_OPTIONS = [
  { value: 'today', label: '오늘' },
  { value: 'tomorrow', label: '내일' },
] as const;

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
  const { height } = wrap.getBoundingClientRect();
  const pad = 8 * 2; // #root 의 padding
  const size = new LogicalSize(
    Math.max(MIN_WIDTH, logical.width),
    Math.ceil((height + pad) * perCss),
  );
  if (size.width !== logical.width || size.height !== logical.height) await w.setSize(size);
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
  const [due, setDue] = useState<Due>(null);
  const [today, setToday] = useState(() => localTodayStr());
  const [composing, setComposing] = useState(false);
  const compositionRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dueRef = useRef<HTMLDivElement>(null);

  const dismiss = useCallback(() => {
    setText('');
    setDue(null);
    compositionRef.current = false;
    setComposing(false);
    setState('idle');
    setMsg('');
    void getCurrentWindow().hide();
  }, []);

  useEffect(() => {
    const midnight = strToDate(addDays(today, 1));
    const timer = window.setTimeout(
      () => setToday(localTodayStr()),
      Math.max(0, midnight.getTime() - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [today]);

  // 메인 창에서 정한 배율·테마를 그대로 따른다
  useEffect(() => {
    void applyZoom(readZoom()).then(fitWindow);
    applyStoredTheme();
    const wrap = document.querySelector('.quick-wrap');
    if (!wrap) return;
    // WebKit 은 첫 측정 뒤에도 스타일을 적용해 줄 높이를 바꿀 수 있다.
    const observer = new ResizeObserver(() => void fitWindow());
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  // 숨겼다 다시 열어도 저장 중인 상태와 실패한 초안은 이어진다.
  useEffect(() => {
    const w = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void w
      .onFocusChanged(({ payload: focused }) => {
        if (focused) {
          setToday(localTodayStr());
          // 창은 숨겨뒀다 재사용한다 — 그 사이 메인 창에서 바뀐 값을 다시 읽는다.
          // 배율이 빠져 있어서 창을 만든 순간의 값에 얼어 있었다(테마·공간만 갱신됐다).
          if (!inputRef.current?.value) setContext(normalizeContext(localStorage.getItem(CONTEXT_KEY)));
          applyStoredTheme();
          void applyZoom(readZoom()).then(fitWindow);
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
    if (!content || state === 'saving' || state === 'done') return;
    setState('saving');
    const today = localTodayStr();

    try {
      const { data: sess } = await supabase.auth.getSession();
      if (!sess.session) throw new Error('로그인이 필요해요');

      // 목록 맨 아래로: 현재 미완료 중 최대 sort_order + 1
      const { data: last, error: orderError } = await supabase
        .from('todos')
        .select('sort_order')
        .eq('done', false)
        .order('sort_order', { ascending: false })
        .limit(1);
      if (orderError) throw new Error(orderError.message);

      const { error } = await supabase.from('todos').insert({
        content: `<p>${content.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</p>`,
        target_date: today,
        due_date: due === 'tomorrow' ? addDays(today, 1) : due === 'today' ? today : due?.date ?? null,
        sort_order: (last?.[0]?.sort_order ?? -1) + 1,
        category: context,
      });
      if (error) throw new Error(error.message);
    } catch (error) {
      setState('error');
      setMsg(error instanceof Error ? error.message : '저장하지 못했어요');
      return;
    }

    setState('done');
    void emit(QUICK_TODO_ADDED_EVENT); // 메인 창이 듣고 새로고침
    setTimeout(dismiss, 450);
  }

  const locked = state === 'saving' || state === 'done';
  const suggestion = composing ? null : quickDueSuggestion(text, today);
  const tomorrow = addDays(today, 1);
  const applied = typeof due === 'object' ? due : null;
  const appliedDate = applied?.date;
  const extraDate = appliedDate ?? suggestion;

  function updateText(value: string) {
    setText(value);
    if (state === 'error') setState('idle');
    if (!compositionRef.current && applied && quickDueSuggestion(value, applied.referenceDay) !== applied.date) {
      setDue(null);
    }
  }

  function selectDue(value: Due) {
    setDue(value);
    inputRef.current?.focus();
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
          readOnly={locked}
          onChange={(e) => updateText(e.target.value)}
          onCompositionStart={() => {
            compositionRef.current = true;
            setComposing(true);
          }}
          onCompositionEnd={(e) => {
            compositionRef.current = false;
            setComposing(false);
            updateText(e.currentTarget.value);
          }}
          onKeyDown={(e) => {
            // 조합 중 방향키는 후보 이동에 쓰이고, WebKit은 확정 Enter에서 229를 보낼 수 있다.
            if (compositionRef.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              void save();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              if (!locked) dismiss();
            } else if (e.key === 'Tab') {
              // Tab 으로 공간 전환
              e.preventDefault();
              if (!locked) setContext((c) => (c === 'work' ? 'life' : 'work'));
            } else if (e.key === 'ArrowDown' && !locked) {
              e.preventDefault();
              const group = dueRef.current;
              (group?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ??
                group?.querySelector<HTMLButtonElement>('[data-suggested]') ??
                group?.querySelector('button'))?.focus();
            }
          }}
        />

      </div>
      <div className="quick-footer">
        <div
          className="quick-due"
          ref={dueRef}
          role="group"
          aria-label="마감"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              if (!locked) dismiss();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              inputRef.current?.focus();
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
              const index = buttons.indexOf(e.target as HTMLButtonElement);
              const next = index + (e.key === 'ArrowLeft' ? -1 : 1);
              buttons[next]?.focus();
            }
          }}
        >
          <span aria-hidden="true">마감</span>
          {DUE_OPTIONS.map(({ value, label }) => {
            const date = value === 'today' ? today : tomorrow;
            const pressed = due === value || appliedDate === date;
            const suggested = suggestion === date && !appliedDate;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={pressed}
                data-suggested={suggested || undefined}
                disabled={locked}
                onClick={() => selectDue(pressed ? null : suggested ? { date, referenceDay: today } : value)}
              >
                {label}{suggested && !pressed ? ` · ${date} 제안` : ''}
              </button>
            );
          })}
          {extraDate && extraDate !== today && extraDate !== tomorrow && (
            <button
              type="button"
              aria-pressed={!!appliedDate}
              data-suggested={!appliedDate || undefined}
              disabled={locked}
              onClick={() => selectDue(appliedDate ? null : { date: extraDate, referenceDay: today })}
            >
              {extraDate}{!appliedDate && ' 제안'}
            </button>
          )}
        </div>
        <span
          className={`quick-hint${state === 'error' ? ' bad' : ''}`}
          role="status"
          title={state === 'error' ? msg : undefined}
        >
          {state === 'done'
            ? '추가됨'
            : state === 'error'
              ? msg
              : state === 'saving'
                ? '저장 중…'
                : 'Enter 추가 · Tab 공간 · ↓ 마감 · Esc 닫기'}
        </span>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<QuickAdd />);
