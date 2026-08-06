import { useEffect, useMemo, useRef, useState } from 'react';
import { useEvents, type EventDraft } from '../hooks/useEvents';
import { isDayOff, useHolidays } from '../hooks/useHolidays';
import { addDays, dayLabel, localTodayStr, monthGrid, strToDate } from '../lib/date';
import {
  EVENT_KINDS,
  groupByDate,
  eventDday,
  kindOf,
  nthLabel,
  occurrencesBetween,
  occurrencesOn,
  timeLabel,
  upcoming,
  type EventOccurrence,
} from '../lib/event';
import type { CalEvent, EventKind } from '../lib/types';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const monthFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });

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
  const [adding, setAdding] = useState(false);

  const grid = useMemo(() => monthGrid(year, month0), [year, month0]);

  // 격자가 앞뒤 달을 걸치므로 해가 바뀌는 구간(12월·1월)을 위해 양옆 해도 같이 받는다
  const holidays = useHolidays(useMemo(() => [year - 1, year, year + 1], [year]));

  // 달력 칸에 그릴 일정 — 보이는 격자 전체(앞뒤 달 끝자락 포함) 기준
  const byDate = useMemo(() => {
    if (!grid.length) return {} as Record<string, EventOccurrence[]>;
    const from = grid[0].str;
    const to = grid[grid.length - 1].str;
    return groupByDate(occurrencesBetween(events, from, to));
  }, [events, grid]);

  const dayList = useMemo(() => occurrencesOn(events, picked), [events, picked]);
  const soon = useMemo(() => upcoming(events, UPCOMING_DAYS, todayStr), [events, todayStr]);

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

      <div className="cal-grid">
        {grid.map((c) => {
          const list = byDate[c.str] ?? [];
          return (
            <button
              type="button"
              key={c.str}
              className={
                `cal-cell${c.inMonth ? '' : ' outside'}` +
                `${c.dow === 0 || isDayOff(holidays[c.str]) ? ' sun' : c.dow === 6 ? ' sat' : ''}` +
                `${c.str === todayStr ? ' today' : ''}${c.str === picked ? ' picked' : ''}`
              }
              onClick={() => setPicked(c.str)}
            >
              <span className="cal-day">{c.day}</span>

              <span className="cal-cell-list">
                {(holidays[c.str] ?? []).map((name) => (
                  <span
                    key={name}
                    className={`cal-chip cal-holiday${isDayOff([name]) ? '' : ' off-duty'}`}
                    title={name}
                  >
                    <span className="cal-chip-t">{name}</span>
                  </span>
                ))}
                {list.slice(0, CELL_LINES).map((o) => (
                  <span
                    key={`${o.event.id}:${o.date}`}
                    className={`cal-chip k-${kindOf(o.event).id}`}
                    title={o.event.title}
                  >
                    <KindIcon kind={o.event.kind} size={9} />
                    <span className="cal-chip-t">{o.event.title}</span>
                  </span>
                ))}
                {list.length > CELL_LINES && (
                  <span className="cal-chip-more">+{list.length - CELL_LINES}</span>
                )}
              </span>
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
        <button type="button" className="cal-add" onClick={() => setAdding(true)}>
          ＋ 일정
        </button>
      </div>

      {adding && (
        <EventForm
          initial={{ title: '', date: picked }}
          onCancel={() => setAdding(false)}
          onSubmit={async (draft) => {
            await add(draft);
            setAdding(false);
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
                  <span className="badge cal-badge">~{o.endDate.slice(5).replace('-', '/')}</span>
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
  const [multi, setMulti] = useState(Boolean(initial.end_date));
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  function submit() {
    const t = title.trim();
    if (!t) return;
    void onSubmit({
      title: t,
      date,
      // 끝나는 날이 시작일보다 앞서면 무시한다 (하루짜리로)
      end_date: multi && endDate && endDate > date ? endDate : null,
      time: time || null,
      yearly,
      kind,
      note: note.trim(),
    });
  }

  /** 종류를 고르면 대개 따라오는 설정을 미리 맞춰둔다 (매번 체크하게 만들지 않으려고). */
  function pickKind(id: EventKind) {
    setKind(id);
    if (id === 'birthday' || id === 'anniversary') setYearly(true);
  }

  return (
    <div
      className="cal-form"
      onKeyDown={(e) => {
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
        <input type="date" className="cal-f-date" value={date} onChange={(e) => setDate(e.target.value)} />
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
      </div>

      <div className="cal-f-row cal-f-opts">
        <label className="cal-f-check">
          <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} />
          매년 반복
        </label>
        <label className="cal-f-check">
          <input
            type="checkbox"
            checked={multi}
            onChange={(e) => {
              setMulti(e.target.checked);
              if (e.target.checked && !endDate) setEndDate(addDays(date, 1));
            }}
          />
          여러 날
        </label>
        {multi && (
          <input
            type="date"
            className="cal-f-date"
            value={endDate}
            min={date}
            aria-label="끝나는 날"
            onChange={(e) => setEndDate(e.target.value)}
          />
        )}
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
