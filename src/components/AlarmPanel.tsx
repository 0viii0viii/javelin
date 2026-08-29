import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { remainingLabel, type Alarm } from '../hooks/useAlarms';
import { addDays, dateToStr, localTodayStr, monthGrid, strToDate } from '../lib/date';

type Mode = 'quick' | 'calendar';

const PRESETS = [5, 10, 30, 50];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const monthFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });

interface Props {
  alarms: Alarm[];
  now: number;
  schedule: (minutes: number, message: string) => void;
  scheduleAt: (fireAt: number, message: string) => void;
  cancel: (id: string) => void;
  onDone: () => void;
}

/** 시:분 → "오후 2:30". */
function clockLabel(d: Date): string {
  return d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
}

/** 설정 드롭다운 안에 펼쳐지는 알람 — 간편(다이얼) / 날짜·시간 두 모드. */
export function AlarmPanel({ alarms, now, schedule, scheduleAt, cancel, onDone }: Props) {
  const [mode, setMode] = useState<Mode>('quick');
  const [message, setMessage] = useState('');
  const [minutes, setMinutes] = useState(10);

  // 캘린더 모드 — 기본값은 '다음 정시'. 자정을 넘기면 날짜도 내일로 민다.
  const todayStr = localTodayStr();
  const nextHour = new Date().getHours() + 1;
  const [pickedDate, setPickedDate] = useState(() =>
    nextHour > 23 ? addDays(todayStr, 1) : todayStr,
  );
  const [hh, setHh] = useState(() => String(nextHour % 24).padStart(2, '0'));
  const [mm, setMm] = useState('00');
  const hour = Math.min(23, Math.max(0, Number(hh) || 0));
  const minute = Math.min(59, Math.max(0, Number(mm) || 0));
  const [viewMonth, setViewMonth] = useState(() => {
    const d = strToDate(todayStr);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  const pickedAt = useMemo(() => {
    const d = strToDate(pickedDate);
    d.setHours(hour, minute, 0, 0);
    return d;
  }, [pickedDate, hour, minute]);

  const pickedValid = pickedAt.getTime() > now;

  function submitQuick(min = minutes) {
    schedule(min, message);
    setMessage('');
    onDone();
  }

  function submitCalendar() {
    if (!pickedValid) return;
    scheduleAt(pickedAt.getTime(), message);
    setMessage('');
    onDone();
  }

  const fireClock = clockLabel(new Date(now + minutes * 60_000));

  return (
    <div className="px-1 pb-1">
      <div className="mb-3 flex gap-px" role="group" aria-label="알람 종류">
        {(['quick', 'calendar'] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className={`flex-1 border py-1.5 text-xs ${
              mode === m
                ? 'border-foreground bg-foreground text-background'
                : 'border-input text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => setMode(m)}
          >
            {m === 'quick' ? '간편' : '날짜·시간'}
          </button>
        ))}
      </div>

      {mode === 'quick' ? (
        <>
          <Dial minutes={minutes} onChange={setMinutes} />
          <p className="mt-1 mb-3 text-center text-xs tabular-nums text-muted-foreground">
            {fireClock}에 울려요
          </p>
          <div className="mb-2 flex gap-px" role="group" aria-label="자주 쓰는 시간">
            {PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={minutes === m}
                className={`h-7 flex-1 border text-2xs tabular-nums ${
                  minutes === m
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-input text-faint hover:text-foreground'
                }`}
                onClick={() => setMinutes(m)}
              >
                {m}분
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              className="grid size-6 place-items-center text-faint hover:text-foreground"
              aria-label="이전 달"
              onClick={() => {
                const d = new Date(viewMonth.y, viewMonth.m - 1, 1);
                setViewMonth({ y: d.getFullYear(), m: d.getMonth() });
              }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
            </button>
            <span className="text-sm tabular-nums">
              {monthFmt.format(new Date(viewMonth.y, viewMonth.m, 1))}
            </span>
            <button
              type="button"
              className="grid size-6 place-items-center text-faint hover:text-foreground"
              aria-label="다음 달"
              onClick={() => {
                const d = new Date(viewMonth.y, viewMonth.m + 1, 1);
                setViewMonth({ y: d.getFullYear(), m: d.getMonth() });
              }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
            </button>
          </div>

          <div className="grid grid-cols-7">
            {WEEKDAYS.map((w) => (
              <span key={w} className="pb-1 text-center text-2xs text-faint">
                {w}
              </span>
            ))}
          </div>

          <div className="mb-2.5 grid grid-cols-7">
            {monthGrid(viewMonth.y, viewMonth.m).map((c) => {
              const past = c.str < todayStr;
              const picked = c.str === pickedDate;
              return (
                <button
                  type="button"
                  key={c.str}
                  disabled={past}
                  className={`h-7 text-2xs tabular-nums ${
                    picked
                      ? 'bg-foreground text-background'
                      : past
                        ? 'text-control'
                        : c.inMonth
                          ? 'text-foreground hover:bg-accent'
                          : 'text-faint hover:bg-accent'
                  } ${c.str === todayStr && !picked ? 'underline underline-offset-4' : ''}`}
                  onClick={() => setPickedDate(c.str)}
                >
                  {c.day}
                </button>
              );
            })}
          </div>

          <div className="mb-2 flex items-center gap-1.5">
            <input
              type="text"
              inputMode="numeric"
              className="w-9 border border-input py-1 text-center text-sm tabular-nums outline-none focus:border-foreground"
              value={hh}
              aria-label="시"
              onChange={(e) => {
                if (/^\d{0,2}$/.test(e.target.value)) setHh(e.target.value);
              }}
              onBlur={() => setHh(String(hour).padStart(2, '0'))}
            />
            <span className="text-sm text-faint">:</span>
            <input
              type="text"
              inputMode="numeric"
              className="w-9 border border-input py-1 text-center text-sm tabular-nums outline-none focus:border-foreground"
              value={mm}
              aria-label="분"
              onChange={(e) => {
                if (/^\d{0,2}$/.test(e.target.value)) setMm(e.target.value);
              }}
              onBlur={() => setMm(String(minute).padStart(2, '0'))}
            />
            <span
              className={`flex-1 text-right text-2xs tabular-nums ${
                pickedValid ? 'text-muted-foreground' : 'text-destructive'
              }`}
            >
              {pickedValid
                ? `${pickedDate === todayStr ? '오늘' : pickedDate === addDays(todayStr, 1) ? '내일' : dateToStr(pickedAt)} · ${remainingLabel(pickedAt.getTime(), now)} 후`
                : '지난 시각이에요'}
            </span>
          </div>
        </>
      )}

      <input
        className="mb-1 w-full border border-input px-2 py-1.5 text-sm outline-none placeholder:text-control focus:border-foreground"
        value={message}
        placeholder="물 마실 시간"
        spellCheck={false}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (mode === 'quick' ? submitQuick() : submitCalendar());
        }}
      />

      <button
        type="button"
        className="w-full bg-foreground py-2 text-sm text-background disabled:opacity-30"
        disabled={mode === 'calendar' && !pickedValid}
        onClick={() => (mode === 'quick' ? submitQuick() : submitCalendar())}
      >
        알람 맞추기
      </button>

      {alarms.length > 0 && (
        <ul className="mt-2 flex list-none flex-col p-0">
          {alarms.map((a) => (
            <li key={a.id} className="flex items-center gap-2 border-t border-border py-1.5">
              <span className="flex-1 truncate text-xs" title={a.message}>
                {a.message}
              </span>
              <span className="text-2xs tabular-nums text-muted-foreground">
                {remainingLabel(a.fireAt, now)}
              </span>
              <button
                type="button"
                className="grid size-5 place-items-center text-faint hover:text-destructive"
                aria-label="알람 취소"
                onClick={() => cancel(a.id)}
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 원형 다이얼 — 1~60분. 드래그·클릭으로 조절, 방향키 지원. */
function Dial({ minutes, onChange }: { minutes: number; onChange: (m: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const SIZE = 158;
  const C = SIZE / 2;
  const R = 60;
  const CIRC = 2 * Math.PI * R;

  function fromPoint(clientX: number, clientY: number) {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const dx = clientX - (box.left + box.width / 2);
    const dy = clientY - (box.top + box.height / 2);
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    const m = Math.round(deg / 6);
    onChange(m === 0 ? 60 : m);
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    dragging.current = true;
    ref.current?.setPointerCapture(e.pointerId);
    fromPoint(e.clientX, e.clientY);
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (dragging.current) fromPoint(e.clientX, e.clientY);
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    dragging.current = false;
    ref.current?.releasePointerCapture(e.pointerId);
  }

  const angle = (minutes % 60) * 6;
  const rad = (angle * Math.PI) / 180;
  const knobX = C + R * Math.sin(rad);
  const knobY = C - R * Math.cos(rad);

  return (
    <div className="relative grid place-items-center">
      <svg
        ref={ref}
        className="cursor-pointer touch-none outline-none"
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="slider"
        tabIndex={0}
        aria-label="몇 분 후"
        aria-valuemin={1}
        aria-valuemax={60}
        aria-valuenow={minutes}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(Math.min(60, minutes + 1));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(Math.max(1, minutes - 1));
          }
        }}
      >
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * 30 * Math.PI) / 180;
          const r1 = R + 11;
          const r2 = R + (i % 3 === 0 ? 16 : 14);
          return (
            <line
              key={i}
              x1={C + r1 * Math.sin(a)}
              y1={C - r1 * Math.cos(a)}
              x2={C + r2 * Math.sin(a)}
              y2={C - r2 * Math.cos(a)}
              className={i % 3 === 0 ? 'stroke-faint' : 'stroke-input'}
              strokeWidth={i % 3 === 0 ? 1.5 : 1}
            />
          );
        })}

        <circle className="stroke-input" cx={C} cy={C} r={R} strokeWidth="9" fill="none" />
        <circle
          className="stroke-foreground"
          cx={C}
          cy={C}
          r={R}
          strokeWidth="9"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={CIRC}
          strokeDashoffset={CIRC * (1 - minutes / 60)}
          transform={`rotate(-90 ${C} ${C})`}
        />
        <circle className="fill-background stroke-foreground" strokeWidth="2" cx={knobX} cy={knobY} r="8" />
      </svg>

      <div className="pointer-events-none absolute flex flex-col items-center">
        <span className="text-2xl tabular-nums">{minutes}</span>
        <span className="mt-1 text-2xs text-faint">분 후</span>
      </div>
    </div>
  );
}
