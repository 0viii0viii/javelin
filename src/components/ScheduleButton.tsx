import { useEffect, useRef, useState } from 'react';
import { addDays, localTodayStr, reminderLabel } from '../lib/date';
import type { RepeatRule } from '../lib/types';

interface Props {
  remindAt: string | null;
  remindRule: RepeatRule | null;
  dueDate: string | null;
  repeat: RepeatRule | null;
  onRemind: (iso: string | null, rule?: RepeatRule | null) => void;
  onDue: (date: string | null) => void;
  onRepeat: (rule: RepeatRule | null) => void;
}

const REMIND_PRESETS = [
  { label: '10분', min: 10 },
  { label: '30분', min: 30 },
  { label: '1시간', min: 60 },
  { label: '3시간', min: 180 },
];

const REPEATS: { value: RepeatRule | null; label: string }[] = [
  { value: null, label: '없음' },
  { value: 'daily', label: '매일' },
  { value: 'weekdays', label: '평일' },
  { value: 'weekly', label: '매주' },
  { value: 'monthly', label: '매월' },
];

const icon = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 9.6h17M8 3v3.4M16 3v3.4M12 12.6V15l1.8 1.1" />
  </svg>
);

/** 항목의 시간 관련 설정을 한곳에: 알림 · 마감일 · 반복. */
export function ScheduleButton({
  remindAt,
  remindRule,
  dueDate,
  repeat,
  onRemind,
  onDue,
  onRepeat,
}: Props) {
  const [open, setOpen] = useState(false);
  const [hh, setHh] = useState('');
  const [mm, setMm] = useState('00');
  const wrapRef = useRef<HTMLDivElement>(null);
  const today = localTodayStr();
  const active = Boolean(remindAt || dueDate || repeat);

  useEffect(() => {
    if (!open) return;
    const next = new Date(Date.now() + 60 * 60_000);
    setHh(String(next.getHours()).padStart(2, '0'));
    setMm('00');
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function remindIn(min: number) {
    onRemind(new Date(Date.now() + min * 60_000).toISOString(), null); // 'N분 후' 는 1회성
    setOpen(false);
  }

  /** 시각 지정 — 지금 고른 반복 규칙을 함께 적용한다. */
  function remindAtTime(rule: RepeatRule | null) {
    const h = Math.min(23, Math.max(0, Number(hh) || 0));
    const m = Math.min(59, Math.max(0, Number(mm) || 0));
    const d = new Date();
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); // 지난 시각이면 내일부터
    onRemind(d.toISOString(), rule);
    setOpen(false);
  }

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        className={`grid size-6 place-items-center ${
          active ? 'text-foreground' : 'text-faint'
        } hover:text-foreground`}
        aria-label="일정 (알림·마감일·반복)"
        title="알림 · 마감일 · 반복"
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
      </button>

      {open && (
        <div
          className="absolute top-7 right-0 z-40 flex w-56 flex-col gap-1.5 border border-input bg-popover p-2 text-popover-foreground max-sm:fixed max-sm:inset-x-2.5 max-sm:top-14 max-sm:w-auto max-sm:overflow-y-auto"
          role="dialog"
          aria-label="일정 설정"
        >
          <p className="flex items-baseline gap-1.5 text-2xs text-faint">
            알림
            {remindAt && (
              <span className="tabular-nums text-muted-foreground">
                {reminderLabel(remindAt, remindRule)}
              </span>
            )}
          </p>
          <div className="grid grid-cols-4 gap-px">
            {REMIND_PRESETS.map((p) => (
              <button key={p.min} type="button" className="border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input" onClick={() => remindIn(p.min)}>
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <input
              type="text"
              inputMode="numeric"
              className="w-9 border border-input px-2 py-1 text-sm tabular-nums outline-none focus:border-foreground text-center"
              value={hh}
              aria-label="시"
              onChange={(e) => /^\d{0,2}$/.test(e.target.value) && setHh(e.target.value)}
            />
            <span className="text-sm text-faint">:</span>
            <input
              type="text"
              inputMode="numeric"
              className="w-9 border border-input px-2 py-1 text-sm tabular-nums outline-none focus:border-foreground text-center"
              value={mm}
              aria-label="분"
              onChange={(e) => /^\d{0,2}$/.test(e.target.value) && setMm(e.target.value)}
            />
            <span className="text-2xs text-faint">에</span>
            <span className="flex-1" />
            {remindAt && (
              <button
                type="button"
                className="grid size-5 place-items-center text-faint hover:text-destructive"
                aria-label="알림 해제"
                onClick={() => onRemind(null)}
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 gap-px" title="이 시각에 한 번만 또는 반복해서">
            {REPEATS.map((r) => (
              <button
                key={`remind-${r.label}`}
                type="button"
                className="border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input"
                onClick={() => remindAtTime(r.value)}
              >
                {r.value === null ? '한 번' : r.label}
              </button>
            ))}
          </div>

          <p className="pt-1 text-2xs text-faint">마감일</p>
          <div className="grid grid-cols-4 gap-px">
            <button type="button" className="border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input" onClick={() => onDue(today)}>
              오늘
            </button>
            <button type="button" className="border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input" onClick={() => onDue(addDays(today, 1))}>
              내일
            </button>
            <button type="button" className="border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input" onClick={() => onDue(addDays(today, 7))}>
              일주일
            </button>
            <button type="button" className="border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input" onClick={() => onDue(null)} disabled={!dueDate}>
              해제
            </button>
          </div>
          <input
            type="date"
            className="w-full border border-input px-2 py-1 text-sm tabular-nums outline-none focus:border-foreground"
            value={dueDate ?? ''}
            aria-label="마감일 직접 지정"
            onChange={(e) => onDue(e.target.value || null)}
          />

          <p className="pt-1 text-2xs text-faint" title="완료하면 다음 회차가 자동으로 생깁니다">
            할 일 반복
          </p>
          <div className="grid grid-cols-5 gap-px">
            {REPEATS.map((r) => (
              <button
                key={r.label}
                type="button"
                className={
                  (repeat ?? null) === r.value
                    ? 'border border-foreground bg-foreground px-2 py-1 text-2xs text-background'
                    : 'border border-input px-2 py-1 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-30 disabled:hover:border-input'
                }
                onClick={() => onRepeat(r.value)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
