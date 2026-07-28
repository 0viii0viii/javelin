import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { remainingLabel, useAlarms } from '../hooks/useAlarms';
import { addDays, dateToStr, localTodayStr, monthGrid, strToDate } from '../lib/date';

type Mode = 'quick' | 'calendar';

const PRESETS = [5, 10, 30, 50];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const monthFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });

const clockIcon = (
  <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.4V12l3 1.8" />
  </svg>
);

/** 시:분 → "오후 2:30" 같은 표시. */
function clockLabel(d: Date): string {
  return d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
}

export function AlarmButton() {
  const { alarms, now, schedule, scheduleAt, cancel } = useAlarms();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('quick');
  const [message, setMessage] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  // 간편 모드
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

  // 바깥 클릭 시 닫기
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const pickedAt = useMemo(() => {
    const d = strToDate(pickedDate);
    d.setHours(hour, minute, 0, 0);
    return d;
  }, [pickedDate, hour, minute]);

  const pickedValid = pickedAt.getTime() > now;

  function submitQuick(min = minutes) {
    schedule(min, message);
    setMessage('');
    setOpen(false);
  }

  function submitCalendar() {
    if (!pickedValid) return;
    scheduleAt(pickedAt.getTime(), message);
    setMessage('');
    setOpen(false);
  }

  const cells = monthGrid(viewMonth.y, viewMonth.m);
  const fireClock = clockLabel(new Date(now + minutes * 60_000));

  return (
    <div className="alarm" ref={wrapRef}>
      <button
        type="button"
        className={`alarm-icon${alarms.length ? ' has' : ''}`}
        aria-label="알람"
        title={alarms.length ? `알람 ${alarms.length}개 예약됨` : '알람'}
        onClick={() => setOpen((v) => !v)}
      >
        {clockIcon}
        {alarms.length > 0 && <span className="alarm-badge">{alarms.length}</span>}
      </button>

      {open && (
        <div className="alarm-pop" role="dialog" aria-label="알람 설정">
          <div className="alarm-modes">
            <button
              type="button"
              className={`alarm-mode${mode === 'quick' ? ' active' : ''}`}
              onClick={() => setMode('quick')}
            >
              간편
            </button>
            <button
              type="button"
              className={`alarm-mode${mode === 'calendar' ? ' active' : ''}`}
              onClick={() => setMode('calendar')}
            >
              날짜·시간
            </button>
          </div>

          {mode === 'quick' ? (
            <>
              <Dial minutes={minutes} onChange={setMinutes} />
              <p className="alarm-when">{fireClock}에 울려요</p>
              <div className="alarm-presets">
                {PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`alarm-preset${minutes === m ? ' on' : ''}`}
                    onClick={() => setMinutes(m)}
                  >
                    {m}분
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="alarm-cal-head">
                <button
                  type="button"
                  className="cal-nav"
                  aria-label="이전 달"
                  onClick={() => {
                    const d = new Date(viewMonth.y, viewMonth.m - 1, 1);
                    setViewMonth({ y: d.getFullYear(), m: d.getMonth() });
                  }}
                >
                  ‹
                </button>
                <span className="cal-title">{monthFmt.format(new Date(viewMonth.y, viewMonth.m, 1))}</span>
                <button
                  type="button"
                  className="cal-nav"
                  aria-label="다음 달"
                  onClick={() => {
                    const d = new Date(viewMonth.y, viewMonth.m + 1, 1);
                    setViewMonth({ y: d.getFullYear(), m: d.getMonth() });
                  }}
                >
                  ›
                </button>
              </div>

              <div className="cal-grid cal-weekdays">
                {WEEKDAYS.map((w) => (
                  <span key={w} className="cal-wd">{w}</span>
                ))}
              </div>

              <div className="cal-grid alarm-cal">
                {cells.map((c) => {
                  const past = c.str < todayStr;
                  return (
                    <button
                      type="button"
                      key={c.str}
                      disabled={past}
                      className={`cal-cell${c.inMonth ? '' : ' outside'}${
                        c.str === pickedDate ? ' picked' : ''
                      }${c.str === todayStr ? ' is-today' : ''}`}
                      onClick={() => setPickedDate(c.str)}
                    >
                      <span className="cal-day">{c.day}</span>
                    </button>
                  );
                })}
              </div>

              <div className="alarm-time">
                <input
                  type="text"
                  inputMode="numeric"
                  className="alarm-hh"
                  value={hh}
                  aria-label="시"
                  onChange={(e) => {
                    if (/^\d{0,2}$/.test(e.target.value)) setHh(e.target.value);
                  }}
                  onBlur={() => setHh(String(hour).padStart(2, '0'))}
                />
                <span className="alarm-colon">:</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="alarm-mm"
                  value={mm}
                  aria-label="분"
                  onChange={(e) => {
                    if (/^\d{0,2}$/.test(e.target.value)) setMm(e.target.value);
                  }}
                  onBlur={() => setMm(String(minute).padStart(2, '0'))}
                />
                <span className={`alarm-when inline${pickedValid ? '' : ' bad'}`}>
                  {pickedValid
                    ? `${pickedDate === todayStr ? '오늘' : pickedDate === addDays(todayStr, 1) ? '내일' : dateToStr(pickedAt)} · ${remainingLabel(pickedAt.getTime(), now)} 후`
                    : '지난 시각이에요'}
                </span>
              </div>
            </>
          )}

          <input
            className="alarm-msg-input"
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
            className="alarm-set"
            disabled={mode === 'calendar' && !pickedValid}
            onClick={() => (mode === 'quick' ? submitQuick() : submitCalendar())}
          >
            알람 맞추기
          </button>

          {alarms.length > 0 && (
            <ul className="alarm-list">
              {alarms.map((a) => (
                <li key={a.id} className="alarm-item">
                  <span className="alarm-item-msg" title={a.message}>
                    {a.message}
                  </span>
                  <span className="alarm-item-left">{remainingLabel(a.fireAt, now)}</span>
                  <button
                    type="button"
                    className="alarm-item-x"
                    aria-label="알람 취소"
                    onClick={() => cancel(a.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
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
    <div className="dial-wrap">
      <svg
        ref={ref}
        className="dial"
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
        {/* 5분 눈금 */}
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
              className={i % 3 === 0 ? 'dial-tick major' : 'dial-tick'}
            />
          );
        })}

        <circle className="dial-track" cx={C} cy={C} r={R} strokeWidth="9" fill="none" />
        <circle
          className="dial-fill"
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
        <circle className="dial-knob" cx={knobX} cy={knobY} r="8" />
      </svg>

      <div className="dial-center">
        <span className="dial-num">{minutes}</span>
        <span className="dial-unit">분 후</span>
      </div>
    </div>
  );
}
