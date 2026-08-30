import { useEffect, useState } from 'react';
import { addDays, localTodayStr, reminderLabel } from '../lib/date';
import type { RepeatRule } from '../lib/types';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Tooltip } from './ui/tooltip';
import { Button } from './ui/button';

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
  const today = localTodayStr();
  const active = Boolean(remindAt || dueDate || repeat);

  // 열 때마다 '한 시간 뒤 정각'을 기본값으로 채운다 (바깥 클릭·Escape 는 Popover 가 맡는다)
  useEffect(() => {
    if (!open) return;
    const next = new Date(Date.now() + 60 * 60_000);
    setHh(String(next.getHours()).padStart(2, '0'));
    setMm('00');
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
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip label="알림 · 마감일 · 반복">
        <PopoverTrigger
          className={`grid size-6 place-items-center ${
            active ? 'text-foreground' : 'text-faint'
          } hover:text-foreground`}
          aria-label="일정 (알림·마감일·반복)"
        >
          {icon}
        </PopoverTrigger>
      </Tooltip>

      <PopoverContent
        align="end"
        className="flex w-56 flex-col gap-1.5 p-2"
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
            <Button key={p.min} onClick={() => remindIn(p.min)}>
              {p.label}
            </Button>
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
            <Button
              variant="icon" size="sm"
              className="hover:text-destructive"
              aria-label="알림 해제"
              onClick={() => onRemind(null)}
            >
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </Button>
          )}
        </div>

        <Tooltip label="이 시각에 한 번만 또는 반복해서">
          <div className="grid grid-cols-5 gap-px">
            {REPEATS.map((r) => (
              <Button
                key={`remind-${r.label}`}
                onClick={() => remindAtTime(r.value)}
              >
                {r.value === null ? '한 번' : r.label}
              </Button>
            ))}
          </div>
        </Tooltip>

        <p className="pt-1 text-2xs text-faint">마감일</p>
        <div className="grid grid-cols-4 gap-px">
          <Button onClick={() => onDue(today)}>
            오늘
          </Button>
          <Button onClick={() => onDue(addDays(today, 1))}>
            내일
          </Button>
          <Button onClick={() => onDue(addDays(today, 7))}>
            일주일
          </Button>
          <Button onClick={() => onDue(null)} disabled={!dueDate}>
            해제
          </Button>
        </div>
        <input
          type="date"
          className="w-full border border-input px-2 py-1 text-sm tabular-nums outline-none focus:border-foreground"
          value={dueDate ?? ''}
          aria-label="마감일 직접 지정"
          onChange={(e) => onDue(e.target.value || null)}
        />

        <Tooltip label="완료하면 다음 회차가 자동으로 생깁니다">
          <p className="pt-1 text-2xs text-faint">할 일 반복</p>
        </Tooltip>
        <div className="grid grid-cols-5 gap-px">
          {REPEATS.map((r) => (
            <Button
              key={r.label}
              selected={(repeat ?? null) === r.value}
              onClick={() => onRepeat(r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
