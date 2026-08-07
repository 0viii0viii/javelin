import { useEffect, useMemo, useRef, useState } from 'react';
import { useEvents, type EventDraft } from '../hooks/useEvents';
import { isDayOff, useHolidays } from '../hooks/useHolidays';
import { addDays, dayLabel, daysBetween, localTodayStr, monthGrid, strToDate } from '../lib/date';
import {
  EVENT_KINDS,
  dayNoLabel,
  eventDday,
  kindOf,
  layoutMonth,
  nthLabel,
  occurrencesBetween,
  occurrencesOn,
  rangeLabel,
  spanLabel,
  timeLabel,
  upcoming,
  type EventOccurrence,
} from '../lib/event';
import { parseEventLine, rangeToText } from '../lib/parseEvent';
import type { CalEvent, EventKind } from '../lib/types';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const monthFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });
const wdFmt = new Intl.DateTimeFormat('ko-KR', { weekday: 'short' });

/** 미리보기용 짧은 날짜: '8/10(월)'. */
function shortDay(s: string): string {
  const d = strToDate(s);
  return `${d.getMonth() + 1}/${d.getDate()}(${wdFmt.format(d)})`;
}

/** 다가오는 일정을 몇 일치까지 볼지. */
const UPCOMING_DAYS = 60;

/** 달력 한 칸에 제목을 몇 줄까지 보여줄지. 넘치면 `+N`. */
const CELL_LINES = 3;

/** 종류 아이콘. 색은 CSS 의 `k-<종류>` 클래스가 맡는다. */
function KindIcon({ kind, size = 13 }: { kind?: string | null; size?: number }) {
  const k = kindOf({ kind });
  return (
    <svg
      className={`k-icon k-${k.id}`}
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

export function CalendarView({ userId }: { userId: string }) {
  const { events, loading, error, add, update, remove } = useEvents(userId);
  const todayStr = localTodayStr();
  const today = strToDate(todayStr);

  const [year, setYear] = useState(today.getFullYear());
  const [month0, setMonth0] = useState(today.getMonth());
  const [picked, setPicked] = useState(todayStr);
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
      const d = strToDate(draft.date);
      setYear(d.getFullYear());
      setMonth0(d.getMonth());
    } finally {
      saving.current = false;
    }
  }

  const grid = useMemo(() => monthGrid(year, month0), [year, month0]);

  // 격자가 앞뒤 달을 걸치므로 해가 바뀌는 구간(12월·1월)을 위해 양옆 해도 같이 받는다
  const holidays = useHolidays(useMemo(() => [year - 1, year, year + 1], [year]));

  // 달력 칸에 그릴 줄 — 보이는 격자 전체(앞뒤 달 끝자락 포함) 기준
  const layout = useMemo(() => {
    if (!grid.length) return { lines: {}, hidden: {} };
    const from = grid[0].str;
    const to = grid[grid.length - 1].str;
    return layoutMonth(grid, occurrencesBetween(events, from, to), holidays, CELL_LINES);
  }, [events, grid, holidays]);

  const dayList = useMemo(() => occurrencesOn(events, picked), [events, picked]);
  const soon = useMemo(() => upcoming(events, UPCOMING_DAYS, todayStr), [events, todayStr]);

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
    setYear(d.getFullYear());
    setMonth0(d.getMonth());
  }

  function goToday() {
    setYear(today.getFullYear());
    setMonth0(today.getMonth());
    setPicked(todayStr);
  }

  /** 다가오는 목록에서 회차를 누르면 그 달·그 날로 이동. */
  function jumpTo(o: EventOccurrence) {
    const d = strToDate(o.date);
    setYear(d.getFullYear());
    setMonth0(d.getMonth());
    setPicked(o.date);
  }

  return (
    <div className="cal">
      {error && <p className="msg error">{error}</p>}

      {soon.length > 0 && (
        <div className="cal-soon">
          <p className="cal-soon-label">다가오는 일정</p>
          <div className="cal-soon-list">
            {soon.slice(0, 6).map((o) => (
              <button
                key={`${o.event.id}:${o.date}`}
                type="button"
                className={`cal-soon-item${o.date <= todayStr && todayStr <= o.endDate ? ' now' : ''}`}
                onClick={() => jumpTo(o)}
              >
                <span className="cal-soon-dday">{eventDday(o, todayStr)}</span>
                <KindIcon kind={o.event.kind} size={12} />
                <span className="cal-soon-title">{o.event.title}</span>
                {nthLabel(o) && <span className="cal-soon-nth">{nthLabel(o)}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="cal-head">
        <button type="button" className="cal-nav" onClick={() => shiftMonth(-1)} aria-label="이전 달">
          ‹
        </button>
        <span className="cal-title">{monthFmt.format(new Date(year, month0, 1))}</span>
        <button type="button" className="cal-nav" onClick={() => shiftMonth(1)} aria-label="다음 달">
          ›
        </button>
        <button type="button" className="cal-today" onClick={goToday}>
          오늘
        </button>
      </div>

      <div className="cal-grid cal-weekdays">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={`cal-wd${i === 0 ? ' sun' : i === 6 ? ' sat' : ''}`}>
            {w}
          </span>
        ))}
      </div>

      <div className="cal-grid cal-days">
        {grid.map((c) => {
          const lines = layout.lines[c.str] ?? [];
          const hidden = layout.hidden[c.str] ?? 0;
          // lane 은 칸마다 비어 있을 수 있다 — 빈 줄만큼 자리를 남겨 막대 높이를 맞춘다
          const rows: (typeof lines[number] | null)[] = [];
          for (const ln of lines) {
            while (rows.length < ln.lane) rows.push(null);
            rows.push(ln);
          }
          const inSel = sel && c.str >= sel.from && c.str <= sel.to;
          return (
            <button
              type="button"
              key={c.str}
              className={
                `cal-cell${c.inMonth ? '' : ' outside'}` +
                `${c.dow === 0 || isDayOff(holidays[c.str]) ? ' sun' : c.dow === 6 ? ' sat' : ''}` +
                `${c.str === todayStr ? ' today' : ''}${c.str === picked ? ' picked' : ''}` +
                `${inSel ? ' in-range' : ''}`
              }
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                // 터치는 첫 요소가 포인터를 붙잡아 다른 칸의 enter 가 안 온다 — 놓아준다
                if (e.currentTarget.hasPointerCapture?.(e.pointerId))
                  e.currentTarget.releasePointerCapture(e.pointerId);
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
                // ⇧클릭 = 고른 날부터 여기까지 (끌기가 어려운 트랙패드용)
                if (e.shiftKey && picked !== c.str) {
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
              }}
            >
              <span className="cal-day">{c.day}</span>

              <span className="cal-cell-list">
                {rows.map((ln, i) =>
                  !ln ? (
                    <span key={`gap${i}`} className="cal-chip cal-chip-gap" />
                  ) : ln.holiday ? (
                    <span
                      key={ln.key}
                      className={`cal-chip cal-holiday${isDayOff([ln.holiday]) ? '' : ' off-duty'}`}
                      title={ln.holiday}
                    >
                      <span className="cal-chip-t">{ln.holiday}</span>
                    </span>
                  ) : (
                    <span
                      key={ln.key}
                      className={
                        `cal-chip k-${kindOf(ln.occurrence!.event).id}` +
                        `${ln.span ? ' cal-bar' : ''}${ln.head ? '' : ' cont'}${ln.tail ? '' : ' open'}`
                      }
                      title={ln.occurrence!.event.title}
                    >
                      {ln.head && <KindIcon kind={ln.occurrence!.event.kind} size={9} />}
                      {ln.head && <span className="cal-chip-t">{ln.occurrence!.event.title}</span>}
                    </span>
                  ),
                )}
              </span>
              {hidden > 0 && <span className="cal-chip-more">+{hidden}</span>}
            </button>
          );
        })}
      </div>

      <div className="cal-day-head">
        <span className="cal-day-date">{dayLabel(picked)}</span>
        {(holidays[picked] ?? []).map((name) => (
          <span key={name} className={`badge cal-badge${isDayOff([name]) ? ' holiday' : ''}`}>
            {name}
          </span>
        ))}
      </div>

      {/* 한 줄로 적고 엔터. 잘못 읽을 수 있으니 해석 결과를 저장 전에 그대로 보여준다 */}
      {!adding && (
        <div className="cal-compose">
          <input
            ref={inputRef}
            className="cal-compose-input"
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
            <div className="cal-preview">
              <span className="cal-preview-when">
                {draft.yearly && <span className="cal-preview-yearly">매년 </span>}
                {shortDay(draft.date)}
                {draft.end_date && ` ~ ${shortDay(draft.end_date)}`}
                {draft.end_date && ` · ${spanLabel(draft.date, draft.end_date, draft.kind)}`}
                {draft.time && ` · ${draft.time}`}
              </span>

              <button
                type="button"
                className="cal-preview-kind"
                onClick={() => setKindOpen((v) => !v)}
                title="종류 바꾸기"
              >
                <KindIcon kind={draft.kind} size={11} />
                {kindOf({ kind: draft.kind }).label}
                <span className="cal-preview-caret">▾</span>
              </button>

              <button
                type="button"
                className={`cal-preview-toggle${draft.yearly ? ' on' : ''}`}
                onClick={() => setYearlyPick(!draft.yearly)}
              >
                매년
              </button>

              <span className="cal-preview-gap" />

              <button
                type="button"
                className="cal-preview-more"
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
                className="cal-preview-save"
                disabled={!draft.title}
                onClick={() => void submitLine()}
              >
                {draft.title ? '⏎ 저장' : '제목을 적어주세요'}
              </button>
            </div>
          ) : (
            <p className="cal-compose-hint">
              날짜를 끌면 여러 날 일정 · <b>내일 3시 팀 미팅</b> 처럼 적어도 돼요
            </p>
          )}

          {kindOpen && text.trim() && (
            <div className="cal-f-kinds cal-preview-kinds">
              {EVENT_KINDS.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  className={`cal-f-kind k-${k.id}${draft.kind === k.id ? ' on' : ''}`}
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
            </div>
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

      <ul className="cal-list">
        {dayList.map((o) => (
          <li key={`${o.event.id}:${o.date}`} className="cal-item">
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
              <button type="button" className="cal-item-btn" onClick={() => setEditing(o.event)}>
                <span className="cal-item-time">{timeLabel(o.event)}</span>
                <KindIcon kind={o.event.kind} />
                <span className="cal-item-title">{o.event.title}</span>
                {o.event.yearly && <span className="badge cal-badge">매년</span>}
                {nthLabel(o) && <span className="badge cal-badge nth">{nthLabel(o)}</span>}
                {o.endDate !== o.date && (
                  <>
                    <span className="badge cal-badge">
                      {rangeLabel(o)} · {spanLabel(o.date, o.endDate, o.event.kind)}
                    </span>
                    <span className="badge cal-badge nth">{dayNoLabel(o, picked)}</span>
                  </>
                )}
                {o.event.note && <span className="cal-item-note">{o.event.note}</span>}
              </button>
            )}
          </li>
        ))}
      </ul>

      {!loading && dayList.length === 0 && !adding && (
        <p className="cal-empty">이 날엔 일정이 없어요</p>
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
      className="cal-form"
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
        className="cal-f-title"
        value={title}
        placeholder="무슨 일정인가요"
        spellCheck={false}
        onChange={(e) => setTitle(e.target.value)}
      />

      <div className="cal-f-kinds">
        {EVENT_KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            className={`cal-f-kind k-${k.id}${kind === k.id ? ' on' : ''}`}
            onClick={() => pickKind(k.id)}
          >
            <KindIcon kind={k.id} size={13} />
            {k.label}
          </button>
        ))}
      </div>

      <div className="cal-f-row">
        <input
          type="date"
          className="cal-f-date"
          value={date}
          aria-label="시작일"
          onChange={(e) => moveStart(e.target.value)}
        />
        <span className="cal-f-tilde">~</span>
        <input
          type="date"
          className="cal-f-date"
          value={endDate}
          min={date}
          aria-label="끝나는 날 (비우면 하루)"
          onChange={(e) => setEndDate(e.target.value)}
        />
        {endDate ? (
          <button
            type="button"
            className="cal-f-clear"
            onClick={() => setEndDate('')}
            title="하루짜리로"
          >
            하루
          </button>
        ) : (
          <button
            type="button"
            className="cal-f-clear"
            onClick={() => setEndDate(addDays(date, 1))}
            title="여러 날로"
          >
            여러 날
          </button>
        )}
        {span && <span className="cal-f-span">{span}</span>}
      </div>

      <div className="cal-f-row cal-f-opts">
        <input
          type="time"
          className="cal-f-time"
          value={time}
          aria-label="시각 (비우면 종일)"
          onChange={(e) => setTime(e.target.value)}
        />
        {time && (
          <button type="button" className="cal-f-clear" onClick={() => setTime('')} title="종일로">
            종일
          </button>
        )}
        <label className="cal-f-check">
          <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} />
          매년 반복
        </label>
      </div>

      {yearly && (
        <p className="cal-f-hint">
          적은 날짜를 '원년'으로 세서 해마다 <b>N주년</b>을 붙여 보여줍니다.
        </p>
      )}

      <input
        className="cal-f-note"
        value={note}
        placeholder="메모 (선택)"
        spellCheck={false}
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="cal-f-actions">
        <button type="button" className="cal-f-save" onClick={submit} disabled={!title.trim()}>
          저장
        </button>
        <button type="button" className="cal-f-cancel" onClick={onCancel}>
          취소
        </button>
        {onDelete && (
          <button type="button" className="cal-f-del" onClick={() => void onDelete()}>
            삭제
          </button>
        )}
      </div>
    </div>
  );
}
