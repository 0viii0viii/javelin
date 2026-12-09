import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useEvents, type EventDraft } from '../hooks/useEvents';
import type { Category } from '../lib/types';
import { isDayOff, useHolidays } from '../hooks/useHolidays';
import { addDays, dateToStr, dayLabel, daysBetween, localTodayStr, monthGrid, strToDate } from '../lib/date';
import {
  EVENT_KINDS,
  dayNoLabel,
  kindOf,
  layoutMonth,
  nthLabel,
  occurrencesBetween,
  occurrencesOn,
  rangeLabel,
  spanLabel,
  timeLabel,
} from '../lib/event';
import { parseEventLine, rangeToText } from '../lib/parseEvent';
import type { CalEvent, EventKind } from '../lib/types';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Sheet, SheetContent } from './ui/sheet';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { Tooltip } from './ui/tooltip';
import { Button } from './ui/button';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const monthFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });
const fullDayFmt = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full' });
const wdFmt = new Intl.DateTimeFormat('ko-KR', { weekday: 'short' });
const ARROW_DAYS: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/** 미리보기용 짧은 날짜: '8/10(월)'. */
function shortDay(s: string): string {
  const d = strToDate(s);
  return `${d.getMonth() + 1}/${d.getDate()}(${wdFmt.format(d)})`;
}

/** 달력 한 칸에 제목을 몇 줄까지 보여줄지. 넘치면 `+N`. */
const CELL_LINES = 3;

/** 종류 아이콘. 색은 CSS 의 `k-<종류>` 클래스가 맡는다. */
function KindIcon({ kind, size = 13 }: { kind?: string | null; size?: number }) {
  const k = kindOf({ kind });
  return (
    <svg
      className="shrink-0"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label={k.label}
    >
      <path d={k.icon} />
    </svg>
  );
}

export function CalendarView({ userId, context }: { userId: string; context: Category }) {
  const { events, loading, error, add, update, remove } = useEvents(userId, context);
  const todayStr = localTodayStr();
  const today = strToDate(todayStr);

  /**
   * 좁은 화면에서는 그날의 목록을 달력 아래가 아니라 시트로 띄운다.
   * 아래에 두면 상단바+헤더+그리드(384px) 뒤라 목록 첫 줄이 600px 근처 —
   * 작은 폰에서는 접힌 화면 밖이라, 날짜를 눌러도 배경색 말고는 반응이 안 보인다.
   * CSS 가 아니라 JS 로 가르는 이유는 useNarrowScreen 주석에 있다 (패널은 하나뿐이어야 한다).
   */
  const narrow = useNarrowScreen();
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const keyboardSheet = useRef(false);

  const [year, setYear] = useState(today.getFullYear());
  const [month0, setMonth0] = useState(today.getMonth());
  const [picked, setPicked] = useState(todayStr);
  const [focusedDate, setFocusedDate] = useState(todayStr);
  const focusedDayRef = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const [editing, setEditing] = useState<CalEvent | null>(null);
  const [adding, setAdding] = useState<EventDraft | null>(null);
  /** 날짜 칸을 끌어 고르는 중인 구간 (양 끝, 순서 무관). */
  const [range, setRange] = useState<{ a: string; b: string } | null>(null);
  // 끌기 상태는 ref 로도 들고 있는다 — 마우스를 놓는 순간의 값을 렌더 타이밍과 무관하게 읽으려고
  const dragFrom = useRef<string | null>(null);
  const dragTo = useRef<string | null>(null);

  // 한 줄 입력 — 이 앱의 나머지(할 일·메모·알람)와 같은 방식으로 일정도 적는다
  const [text, setText] = useState('');
  const [kindPick, setKindPick] = useState<EventKind | null>(null); // 짐작을 손으로 고친 값
  const [yearlyPick, setYearlyPick] = useState<boolean | null>(null);
  const [kindOpen, setKindOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const saving = useRef(false); // 저장이 끝나기 전에 한 번 더 들어오는 걸 막는다
  /** 끌어서 채워 넣은 문구 그대로인지 — 손대지 않았으면 딴 데를 누를 때 선택을 풀어준다. */
  const filled = useRef<string | null>(null);

  const parsed = useMemo(() => parseEventLine(text, picked, todayStr), [text, picked, todayStr]);
  const draft: EventDraft = {
    title: parsed.title,
    date: parsed.date,
    end_date: parsed.end_date,
    time: parsed.time,
    yearly: yearlyPick ?? parsed.yearly,
    kind: kindPick ?? parsed.kind,
    note: '',
  };

  function resetCompose() {
    setText('');
    setKindPick(null);
    setYearlyPick(null);
    setKindOpen(false);
    filled.current = null;
  }

  /**
   * 끌어 고른 뒤 아직 아무것도 안 적었다면 선택을 풀어준다.
   * 제목을 적기 시작했으면 남긴다 — 딴 데 한 번 눌렀다고 쓰던 걸 버리면 안 되니까.
   */
  function releaseUntouched() {
    if (filled.current === null) return;
    if ((inputRef.current?.value ?? '') !== filled.current) return;
    resetCompose();
  }

  /** 달력에서 끌어 고른 구간을 입력창에 넣고 커서를 뒤에 둔다 — 제목만 치면 된다. */
  function fillRange(from: string, to: string) {
    const next = rangeToText(from, to);
    const cur = inputRef.current?.value ?? '';
    // 적던 게 있으면 날짜만 갈아끼운다 — 날짜를 다시 끈다고 쓰던 제목이 날아가면 안 된다
    const touched = cur.trim() !== '' && cur !== filled.current;
    const keep = touched ? [parsed.title, parsed.time].filter(Boolean).join(' ') : '';
    setText(next + keep);
    filled.current = keep ? null : next;
    if (!touched) {
      setKindPick(null);
      setYearlyPick(null);
    }
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  async function submitLine() {
    if (!draft.title || saving.current) return;
    saving.current = true;
    try {
      const created = await add(draft);
      if (!created) return; // 저장에 실패하면 적은 걸 지우지 않는다 (에러는 위에 뜬다)
      resetCompose();
      setPicked(draft.date);
      setFocusedDate(draft.date);
      const d = strToDate(draft.date);
      setYear(d.getFullYear());
      setMonth0(d.getMonth());
    } finally {
      saving.current = false;
    }
  }

  const grid = useMemo(() => monthGrid(year, month0), [year, month0]);
  const weeks = Array.from({ length: grid.length / 7 }, (_, i) => grid.slice(i * 7, i * 7 + 7));
  const monthLabel = monthFmt.format(new Date(year, month0, 1));

  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    focusedDayRef.current?.focus();
  }, [focusedDate]);

  function navigateDay(e: KeyboardEvent<HTMLButtonElement>, date: string) {
    const delta = ARROW_DAYS[e.key];
    if (delta === undefined || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const next = addDays(date, delta);
    const d = strToDate(next);
    moveFocus.current = true;
    setFocusedDate(next);
    setYear(d.getFullYear());
    setMonth0(d.getMonth());
  }

  // 격자가 앞뒤 달을 걸치므로 해가 바뀌는 구간(12월·1월)을 위해 양옆 해도 같이 받는다
  const holidays = useHolidays(useMemo(() => [year - 1, year, year + 1], [year]));

  // 보이는 격자 전체(앞뒤 달 끝자락 포함)의 회차. 배치를 둘 만들므로 펴는 건 한 번만 한다.
  const occurrences = useMemo(
    () => (grid.length ? occurrencesBetween(events, grid[0].str, grid[grid.length - 1].str) : []),
    [events, grid],
  );

  // 넓은 화면: 제목이 들어가는 줄 배치
  const layout = useMemo(
    () => layoutMonth(grid, occurrences, holidays, CELL_LINES),
    [grid, occurrences, holidays],
  );

  /**
   * 좁은 화면: 제목 대신 막대(여러 날)와 점(하루짜리)만 그리므로 배치도 따로 잡는다.
   * 공휴일을 빼고 배치하는 이유 — 좁은 칸에서는 이름을 첫 줄에 따로 두는 게 낫고,
   * 그러면 lane 이 여러 날 일정만으로 촘촘해져 막대가 위쪽에 붙는다.
   * 자르지 않으므로(`Infinity`) 점 개수는 실제와 같다.
   */
  const compact = useMemo(
    () => layoutMonth(grid, occurrences, {}, Number.POSITIVE_INFINITY),
    [grid, occurrences],
  );

  const dayList = useMemo(() => occurrencesOn(events, picked), [events, picked]);

  // 끌어서 고르는 중이거나, 입력창에 적은 기간을 달력에 칠한다 (적는 대로 달력이 따라 칠해진다)
  const sel = useMemo(() => {
    if (range) return range.a <= range.b ? { from: range.a, to: range.b } : { from: range.b, to: range.a };
    if (adding?.end_date) return { from: adding.date, to: adding.end_date };
    if (text && parsed.end_date) return { from: parsed.date, to: parsed.end_date };
    return null;
  }, [range, adding, text, parsed]);

  /** 끌기가 끝나면(마우스를 놓으면) 고른 구간을 입력창에 넣어준다. */
  useEffect(() => {
    function finish() {
      const from = dragFrom.current;
      const to = dragTo.current;
      dragFrom.current = null;
      dragTo.current = null;
      if (!from || !to) return;
      setRange(null);
      if (from === to) return; // 한 칸만 눌렀으면 그냥 날짜 선택 (onClick 이 맡는다)
      const [a, b] = from <= to ? [from, to] : [to, from];
      setPicked(a);
      setFocusedDate(a);
      setEditing(null);
      setAdding(null);
      fillRange(a, b);
    }
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
    // 의존성을 비우면 첫 렌더의 값(입력창 내용 등)에 갇힌다 — 매 렌더 새로 걸어 최신 값을 보게 한다
  });

  /** 달력·입력창 밖을 누르면 끌어 고른 구간을 놓아준다 (날짜를 손으로 지우게 하지 않으려고). */
  useEffect(() => {
    function onDown(e: PointerEvent) {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.cal-days, .cal-compose')) return;
      releaseUntouched();
    }
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  });

  function shiftMonth(delta: number) {
    const d = new Date(year, month0 + delta, 1);
    const first = dateToStr(d);
    setFocusedDate(picked.slice(0, 7) === first.slice(0, 7) ? picked : first);
    setYear(d.getFullYear());
    setMonth0(d.getMonth());
  }

  function goToday() {
    setYear(today.getFullYear());
    setMonth0(today.getMonth());
    setPicked(todayStr);
    setFocusedDate(todayStr);
  }

  /**
   * 고른 날의 패널 — 날짜 머리 · 한 줄 입력 · 그날의 일정.
   * 넓은 화면에서는 달력 바로 아래에, 좁은 화면에서는 시트 안에 **놓이는 자리만** 바뀐다.
   * 양쪽에 각각 렌더하지 않는 이유: 한 줄 입력창이 둘이 되면 `inputRef` 가 나중 것을 가리켜
   * 끌어서 채운 날짜가 보이지 않는 입력창으로 들어간다 (CSS 로 감춘 건 언마운트가 아니다).
   */
  const dayPanel = (
    <>
      <div className={`flex items-baseline gap-2 border-b border-foreground pb-1.5 ${narrow ? 'pt-2' : 'pt-6'}`}>
        <span className="text-md font-semibold tabular-nums">{dayLabel(picked)}</span>
        {(holidays[picked] ?? []).map((name) => (
          <span
            key={name}
            className={`text-2xs ${isDayOff([name]) ? 'text-holiday' : 'text-muted-foreground'}`}
          >
            {name}
          </span>
        ))}
      </div>

      {/* 한 줄로 적고 엔터. 잘못 읽을 수 있으니 해석 결과를 저장 전에 그대로 보여준다 */}
      {!adding && (
        <div className="cal-compose relative pt-2">
          <input
            ref={inputRef}
            className="w-full border border-input px-2 py-1.5 text-sm outline-none placeholder:text-control focus:border-foreground"
            value={text}
            aria-label="일정 한 줄로 적기"
            placeholder="8/10-13 제주도 여행"
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // 한글 조합 중의 Enter — WebKit 은 조합을 끝내는 Enter 에 keydown 을 두 번 보낸다
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                void submitLine();
              }
              if (e.key === 'Escape') resetCompose();
            }}
          />

          {text.trim() ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-2xs tabular-nums text-muted-foreground">
                {draft.yearly && <span className="text-foreground">매년 </span>}
                {shortDay(draft.date)}
                {draft.end_date && ` ~ ${shortDay(draft.end_date)}`}
                {draft.end_date && ` · ${spanLabel(draft.date, draft.end_date, draft.kind)}`}
                {draft.time && ` · ${draft.time}`}
              </span>

              <Popover open={kindOpen} onOpenChange={setKindOpen}>
                <Tooltip label="종류 바꾸기">
                  <PopoverTrigger className="flex items-center gap-1 border border-input px-1.5 py-px text-2xs text-muted-foreground hover:border-foreground hover:text-foreground">
                    <KindIcon kind={draft.kind} size={11} />
                    {kindOf({ kind: draft.kind }).label}
                  </PopoverTrigger>
                </Tooltip>

                <PopoverContent align="start" className="flex flex-wrap gap-px p-1" aria-label="일정 종류">
                  {EVENT_KINDS.map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      className={`flex items-center gap-1 px-2 py-1 text-2xs ${
                        draft.kind === k.id
                          ? 'bg-foreground text-background'
                          : 'text-muted-foreground hover:bg-accent'
                      }`}
                      onClick={() => {
                        setKindPick(k.id);
                        if (k.id === 'birthday' || k.id === 'anniversary') setYearlyPick(true);
                        setKindOpen(false);
                      }}
                    >
                      <KindIcon kind={k.id} size={13} />
                      {k.label}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>

              <button
                type="button"
                className={`border px-1.5 py-px text-2xs ${
                  draft.yearly
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-input text-muted-foreground hover:border-foreground'
                }`}
                onClick={() => setYearlyPick(!draft.yearly)}
              >
                매년
              </button>

              <span className="flex-1" />

              <button
                type="button"
                className="border border-input px-1.5 py-px text-2xs text-muted-foreground hover:border-foreground hover:text-foreground"
                onClick={() => {
                  setEditing(null);
                  setAdding(draft);
                  resetCompose();
                }}
              >
                자세히
              </button>
              <button
                type="button"
                className="bg-foreground px-2 py-px text-2xs text-background disabled:opacity-30"
                disabled={!draft.title}
                onClick={() => void submitLine()}
              >
                {draft.title ? '⏎ 저장' : '제목을 적어주세요'}
              </button>
            </div>
          ) : (
            <p className="mt-1 text-2xs text-faint">
              날짜를 끌면 여러 날 일정 ·{' '}
              <b className="font-medium text-muted-foreground">내일 3시 팀 미팅</b> 처럼 적어도 돼요
            </p>
          )}
        </div>
      )}

      {adding && (
        <EventForm
          initial={adding}
          onCancel={() => setAdding(null)}
          onSubmit={async (draft) => {
            await add(draft);
            setAdding(null);
          }}
        />
      )}

      <ul className="m-0 list-none p-0">
        {dayList.map((o) => (
          <li key={`${o.event.id}:${o.date}`} className="border-b border-border">
            {editing?.id === o.event.id ? (
              <EventForm
                initial={o.event}
                onCancel={() => setEditing(null)}
                onDelete={async () => {
                  await remove(o.event.id);
                  setEditing(null);
                }}
                onSubmit={async (draft) => {
                  await update(o.event.id, draft);
                  setEditing(null);
                }}
              />
            ) : (
              // 삭제를 행 안에 두려면 행 자체가 버튼이면 안 된다 — 버튼 안의 버튼은 못 쓴다.
              // 그래서 감싸는 요소를 div 로 두고, 여는 부분만 버튼으로 남긴다.
              <div className="flex w-full items-center gap-2 hover:bg-accent">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left"
                  onClick={() => setEditing(o.event)}
                >
                  <span className="w-11 shrink-0 text-2xs tabular-nums text-faint">
                    {timeLabel(o.event)}
                  </span>
                  <KindIcon kind={o.event.kind} />
                  <span className="truncate text-base">{o.event.title}</span>
                  {o.event.yearly && (
                    <span className="shrink-0 border border-rule px-1.5 py-px text-2xs text-muted-foreground">
                      매년
                    </span>
                  )}
                  {nthLabel(o) && (
                    <span className="shrink-0 border border-rule px-1.5 py-px text-2xs tabular-nums text-muted-foreground">
                      {nthLabel(o)}
                    </span>
                  )}
                  {o.endDate !== o.date && (
                    <>
                      <span className="shrink-0 border border-rule px-1.5 py-px text-2xs tabular-nums text-muted-foreground">
                        {rangeLabel(o)} · {spanLabel(o.date, o.endDate, o.event.kind)}
                      </span>
                      <span className="shrink-0 text-2xs tabular-nums text-faint">
                        {dayNoLabel(o, picked)}
                      </span>
                    </>
                  )}
                  {o.event.note && (
                    <span className="truncate text-2xs text-faint">{o.event.note}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="grid size-6 shrink-0 place-items-center text-faint hover:text-destructive"
                  aria-label={`${o.event.title} 삭제`}
                  onClick={() => void remove(o.event.id)}
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {!loading && dayList.length === 0 && !adding && (
        <p className="py-6 text-center text-sm text-faint">이 날엔 일정이 없어요</p>
      )}
    </>
  );

  return (
    <div className="pb-6">
      {error && (
        <p className="my-2 border border-destructive px-3 py-2 text-sm text-destructive">{error}</p>
      )}

      <div className="flex items-center gap-1 py-3">
        {/* WebKit 에서도 달력 컨트롤을 날짜 격자와 같은 Tab 순서에 둔다. */}
        <Button
          variant="icon"
          tabIndex={0}
          onClick={() => shiftMonth(-1)}
          aria-label="이전 달"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
        </Button>
        <span className="text-md font-semibold tabular-nums">
          {monthLabel}
        </span>
        <Button
          variant="icon"
          tabIndex={0}
          onClick={() => shiftMonth(1)}
          aria-label="다음 달"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          tabIndex={0}
          onClick={goToday}
        >
          오늘
        </Button>
      </div>

      <div role="grid" aria-label={monthLabel}>
        <div role="row" className="grid grid-cols-7">
          {WEEKDAYS.map((w, i) => (
            <span
              key={w}
              role="columnheader"
              aria-label={`${w}요일`}
              className={`pb-1 pl-1 text-2xs ${i === 0 ? 'text-holiday' : 'text-faint'}`}
            >
              {w}
            </span>
          ))}
        </div>

        {/* 행 높이를 미리 고정한다 — 공휴일·일정이 비동기로 들어오면서 줄이 생기면
            그 행만 커져 아래가 밀린다 (docs/ui-invariants.md #4) */}
        <div role="rowgroup" className="cal-days border-t border-l border-border">
          {weeks.map((week) => (
            <div key={week[0].str} role="row" className="grid grid-cols-7">
              {week.map((c) => {
                const lines = layout.lines[c.str] ?? [];
                const hidden = layout.hidden[c.str] ?? 0;
                // lane 은 칸마다 비어 있을 수 있다 — 빈 줄만큼 자리를 남겨 막대 높이를 맞춘다
                const rows: (typeof lines[number] | null)[] = [];
                for (const ln of lines) {
                  while (rows.length < ln.lane) rows.push(null);
                  rows.push(ln);
                }
                // 좁은 화면용 — 막대는 lane 을 지켜야 옆 칸과 이어진다 (빈 lane 은 자리만 남긴다)
                const bars: (typeof lines[number] | null)[] = [];
                for (const ln of compact.lines[c.str] ?? []) {
                  if (!ln.span) continue;
                  while (bars.length < ln.lane) bars.push(null);
                  bars.push(ln);
                }
                const dots = (compact.lines[c.str] ?? []).filter((ln) => !ln.span).length;
                // 좁은 화면의 +N 은 '이 칸에서 못 본 것' 전부다 — 점 넘침과 잘린 막대를 같이 센다
                const shownDots = Math.min(dots, 3);
                const over = dots - shownDots + Math.max(0, bars.length - 2);
                const holidayName = holidays[c.str]?.[0];
                const inSel = sel && c.str >= sel.from && c.str <= sel.to;
                const isHoliday = c.dow === 0 || isDayOff(holidays[c.str]);
                const summary = [
                  holidayName,
                  ...lines.filter((ln) => ln.head).map((ln) => ln.occurrence?.event.title),
                  hidden > 0 ? `그 외 일정 ${hidden}개` : undefined,
                ].filter(Boolean).join(', ');
                return (
                  <div key={c.str} role="gridcell" aria-selected={c.str === picked} className="min-w-0">
                    <button
                      type="button"
                      aria-label={fullDayFmt.format(strToDate(c.str))}
                      aria-description={summary || undefined}
                      aria-current={c.str === todayStr ? 'date' : undefined}
                      tabIndex={c.str === focusedDate ? 0 : -1}
                      ref={c.str === focusedDate ? focusedDayRef : undefined}
                      className={`relative flex h-18 w-full flex-col max-sm:h-16 items-stretch gap-px border-r border-b border-border p-1 text-left focus-visible:-outline-offset-2 ${
                        inSel ? 'bg-accent' : c.str === picked ? 'bg-secondary' : 'hover:bg-accent'
                      }`}
                      onFocus={() => setFocusedDate(c.str)}
                      onKeyDown={(e) => navigateDay(e, c.str)}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        // 터치에서는 끌어서 고르지 않는다. 손가락으로 칸을 가로지르는 건 화면을 넘기는
                        // 동작과 같은 제스처라, 세로로 훑기만 해도 pointerenter 로 구간이 잡히고
                        // 브라우저가 스크롤을 가져가며 보내는 pointercancel 이 그걸 그대로 확정했다
                        // (달력을 훑었을 뿐인데 입력창에 '8/10-13 '이 꽂혔다).
                        // 모바일에서 여러 날은 '자세히' 의 폼에서 잡는다.
                        if (e.pointerType === 'touch') return;
                        dragFrom.current = c.str;
                        dragTo.current = c.str;
                        setRange({ a: c.str, b: c.str });
                      }}
                      onPointerEnter={() => {
                        if (!dragFrom.current) return;
                        dragTo.current = c.str;
                        setRange({ a: dragFrom.current, b: c.str });
                      }}
                      onClick={(e) => {
                        setFocusedDate(c.str);
                        // ⇧클릭 = 고른 날부터 여기까지 (끌기가 어려운 트랙패드용)
                        if (e.detail !== 0 && e.shiftKey && picked !== c.str) {
                          const [a, b] = picked < c.str ? [picked, c.str] : [c.str, picked];
                          setPicked(a);
                          setEditing(null);
                          setAdding(null);
                          fillRange(a, b);
                          return;
                        }
                        // 한 칸만 누르는 건 '고른 구간 놓기'이기도 하다
                        releaseUntouched();
                        setPicked(c.str);
                        if (narrow) {
                          keyboardSheet.current = e.detail === 0;
                          setSheetOpen(true);
                        }
                      }}
                    >
                      <span
                        className={`mb-0.5 self-start px-1 text-2xs tabular-nums ${
                          c.str === todayStr
                            ? 'bg-foreground text-background'
                            : !c.inMonth
                              ? 'text-control'
                              : isHoliday
                                ? 'text-holiday'
                                : 'text-foreground'
                        }`}
                      >
                        {c.day}
                      </span>

                      {/* 넓은 화면 — 제목까지 읽힌다 */}
                      <span className="flex min-h-0 flex-1 flex-col gap-px overflow-hidden max-sm:hidden">
                        {rows.map((ln, i) =>
                          !ln ? (
                            <span key={`gap${i}`} className="h-3 shrink-0" />
                          ) : ln.holiday ? (
                            <span
                              key={ln.key}
                              className={`h-3 shrink-0 truncate text-2xs ${
                                isDayOff([ln.holiday]) ? 'text-holiday' : 'text-faint'
                              }`}
                              title={ln.holiday}
                            >
                              {ln.holiday}
                            </span>
                          ) : (
                            <span
                              key={ln.key}
                              className={`flex h-3 shrink-0 items-center gap-1 overflow-hidden text-2xs ${
                                ln.span ? 'bg-secondary px-0.5' : ''
                              }`}
                              title={ln.occurrence!.event.title}
                            >
                              {ln.head && <KindIcon kind={ln.occurrence!.event.kind} size={9} />}
                              {ln.head && (
                                <span className="truncate text-foreground">
                                  {ln.occurrence!.event.title}
                                </span>
                              )}
                            </span>
                          ),
                        )}
                      </span>
                      {hidden > 0 && (
                        <span className="absolute right-1 bottom-0.5 text-2xs tabular-nums text-faint max-sm:hidden">
                          +{hidden}
                        </span>
                      )}

                      {/* 좁은 화면 — 칸 안쪽은 40px 이고 글자는 10.5px 이라 제목은 서너 자에서 잘린다.
                          읽히지 않는 글자를 지우고 '어디에 뭐가 있나'만 남긴다. 내용은 탭하면 열리는 시트가 맡는다.
                          공휴일 이름만 남기는 건 그게 이 폭에서도 읽히는 유일한 글자라서다. */}
                      <span className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden sm:hidden">
                        {holidayName && (
                          <span
                            className={`h-3 shrink-0 truncate text-2xs ${
                              isDayOff([holidayName]) ? 'text-holiday' : 'text-faint'
                            }`}
                          >
                            {holidayName}
                          </span>
                        )}
                        {bars.slice(0, 2).map((ln, i) => (
                          // 칸의 안쪽 여백을 넘겨 그린다 — 여백만큼 끊기면 여러 날로 안 읽힌다
                          <span
                            key={ln ? ln.key : `gap${i}`}
                            className={`-mx-1 h-1 shrink-0 ${ln ? 'bg-foreground' : ''}`}
                          />
                        ))}
                        {(shownDots > 0 || over > 0) && (
                          <span className="flex shrink-0 items-center gap-0.5">
                            {Array.from({ length: shownDots }, (_, i) => (
                              <span key={i} className="size-1 bg-foreground" />
                            ))}
                            {over > 0 && <span className="text-2xs tabular-nums text-faint">+{over}</span>}
                          </span>
                        )}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* 좁은 화면에서는 입력창이 시트 안에 있다 — 아무 표시도 없으면 '적는 곳'을 못 찾는다 */}
      <p className="pt-3 text-center text-2xs text-faint sm:hidden">
        날짜를 누르면 그날 일정을 보고 적을 수 있어요
      </p>

      {narrow ? (
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent
            ref={sheetRef}
            title={dayLabel(picked)}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              // Enter 로 연 시트는 Tab 으로 입력할 수 있게 시트에 초점을 둔다.
              if (keyboardSheet.current) sheetRef.current?.focus();
            }}
            onCloseAutoFocus={(e) => {
              if (!keyboardSheet.current) return;
              e.preventDefault();
              keyboardSheet.current = false;
              focusedDayRef.current?.focus();
            }}
          >
            {dayPanel}
          </SheetContent>
        </Sheet>
      ) : (
        dayPanel
      )}
    </div>
  );
}

/** 일정 추가·편집 폼. 기념일이면 '원년'을 적어 몇 주년인지 세게 한다. */
function EventForm({
  initial,
  onSubmit,
  onCancel,
  onDelete,
}: {
  initial: EventDraft | CalEvent;
  onSubmit: (draft: EventDraft) => void | Promise<void>;
  onCancel: () => void;
  onDelete?: () => void | Promise<void>;
}) {
  const [title, setTitle] = useState(initial.title);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time ?? '');
  const [endDate, setEndDate] = useState(initial.end_date ?? '');
  const [yearly, setYearly] = useState(initial.yearly ?? false);
  const [kind, setKind] = useState<EventKind>(kindOf(initial).id);
  const [note, setNote] = useState(initial.note ?? '');
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const span = spanLabel(date, endDate, kind);

  function submit() {
    const t = title.trim();
    if (!t) return;
    void onSubmit({
      title: t,
      date,
      // 끝나는 날이 시작일보다 앞서면 무시한다 (하루짜리로)
      end_date: endDate && endDate > date ? endDate : null,
      time: time || null,
      yearly,
      kind,
      note: note.trim(),
    });
  }

  /** 시작일을 옮기면 기간(며칠짜리)은 그대로 두고 끝나는 날도 같이 민다. */
  function moveStart(next: string) {
    if (next && endDate && endDate > date) setEndDate(addDays(next, daysBetween(endDate, date)));
    setDate(next);
  }

  /** 종류를 고르면 대개 따라오는 설정을 미리 맞춰둔다 (매번 체크하게 만들지 않으려고). */
  function pickKind(id: EventKind) {
    setKind(id);
    if (id === 'birthday' || id === 'anniversary') setYearly(true);
    // 여행은 대개 하루로 끝나지 않는다 — 끝나는 날을 미리 잡아준다
    if (id === 'trip' && !endDate) setEndDate(addDays(date, 1));
  }

  return (
    <div
      className="flex flex-col gap-2 border-b border-border py-3"
      onKeyDown={(e) => {
        // 한글 조합 중의 Enter 는 흘려보낸다 (WebKit 은 keydown 을 두 번 보내 두 번 저장된다)
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') onCancel();
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          submit();
        }
      }}
    >
      <input
        ref={titleRef}
        className="w-full border border-input px-2 py-1 text-sm outline-none focus:border-foreground text-base"
        value={title}
        placeholder="무슨 일정인가요"
        spellCheck={false}
        onChange={(e) => setTitle(e.target.value)}
      />

      <div className="flex flex-wrap gap-px">
        {EVENT_KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            className={`flex items-center gap-1 border px-2 py-1 text-2xs ${
              kind === k.id
                ? 'border-foreground bg-foreground text-background'
                : 'border-input text-muted-foreground hover:border-foreground'
            }`}
            onClick={() => pickKind(k.id)}
          >
            <KindIcon kind={k.id} size={13} />
            {k.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="date"
          className="border border-input px-2 py-1 text-sm outline-none focus:border-foreground tabular-nums"
          value={date}
          aria-label="시작일"
          onChange={(e) => moveStart(e.target.value)}
        />
        <span className="text-2xs text-faint">~</span>
        <input
          type="date"
          className="border border-input px-2 py-1 text-sm outline-none focus:border-foreground tabular-nums"
          value={endDate}
          min={date}
          aria-label="끝나는 날 (비우면 하루)"
          onChange={(e) => setEndDate(e.target.value)}
        />
        {endDate ? (
          <Tooltip label="하루짜리로">
            <Button
              size="sm"
              onClick={() => setEndDate('')}
            >
              하루
            </Button>
          </Tooltip>
        ) : (
          <Tooltip label="여러 날로">
            <Button
              size="sm"
              onClick={() => setEndDate(addDays(date, 1))}
            >
              여러 날
            </Button>
          </Tooltip>
        )}
        {span && <span className="text-2xs tabular-nums text-muted-foreground">{span}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="time"
          className="border border-input px-2 py-1 text-sm outline-none focus:border-foreground tabular-nums"
          value={time}
          aria-label="시각 (비우면 종일)"
          onChange={(e) => setTime(e.target.value)}
        />
        {time && (
          <Tooltip label="종일로">
            <Button size="sm" onClick={() => setTime('')}>
              종일
            </Button>
          </Tooltip>
        )}
        <label className="flex cursor-pointer items-center gap-1.5 text-2xs text-muted-foreground">
          <input
            type="checkbox"
            className="size-3.5 appearance-none border border-control checked:bg-control"
            checked={yearly}
            onChange={(e) => setYearly(e.target.checked)}
          />
          매년 반복
        </label>
      </div>

      {yearly && (
        <p className="text-2xs text-faint">
          적은 날짜를 '원년'으로 세서 해마다 <b>N주년</b>을 붙여 보여줍니다.
        </p>
      )}

      <input
        className="w-full border border-input px-2 py-1 text-sm outline-none focus:border-foreground"
        value={note}
        placeholder="메모 (선택)"
        spellCheck={false}
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="flex items-center gap-1 pt-1">
        <button type="button" className="bg-foreground px-3 py-1 text-2xs text-background disabled:opacity-30" onClick={submit} disabled={!title.trim()}>
          저장
        </button>
        <Button size="sm" onClick={onCancel}>
          취소
        </Button>
        {onDelete && (
          <button type="button" className="ml-auto border border-destructive px-2 py-0.5 text-2xs text-destructive hover:bg-destructive hover:text-background" onClick={() => void onDelete()}>
            삭제
          </button>
        )}
      </div>
    </div>
  );
}
