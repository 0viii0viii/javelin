import { useEffect, useRef, useState } from 'react';

interface Props {
  remindAt: string | null;
  onSet: (iso: string | null) => void;
}

const PRESETS: { label: string; min: number }[] = [
  { label: '10분', min: 10 },
  { label: '30분', min: 30 },
  { label: '1시간', min: 60 },
  { label: '3시간', min: 180 },
];

const clockIcon = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.4V12l3 1.8" />
  </svg>
);

function hhmm(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

/** 할 일 항목에 알림 걸기 — 프리셋 또는 시각 지정. */
export function RemindButton({ remindAt, onSet }: Props) {
  const [open, setOpen] = useState(false);
  const [hh, setHh] = useState('');
  const [mm, setMm] = useState('00');
  const wrapRef = useRef<HTMLDivElement>(null);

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

  function setIn(min: number) {
    onSet(new Date(Date.now() + min * 60_000).toISOString());
    setOpen(false);
  }

  function setAtTime() {
    const h = Math.min(23, Math.max(0, Number(hh) || 0));
    const m = Math.min(59, Math.max(0, Number(mm) || 0));
    const d = new Date();
    d.setHours(h, m, 0, 0);
    // 이미 지난 시각이면 내일로
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    onSet(d.toISOString());
    setOpen(false);
  }

  return (
    <div className="remind" ref={wrapRef}>
      <button
        type="button"
        className={`act remind-btn${remindAt ? ' on' : ''}`}
        aria-label={remindAt ? `알림 ${hhmm(remindAt)}` : '알림 걸기'}
        title={remindAt ? `알림 ${hhmm(remindAt)} — 눌러서 변경` : '알림 걸기'}
        onClick={() => setOpen((v) => !v)}
      >
        {clockIcon}
      </button>

      {remindAt && <span className="remind-at">{hhmm(remindAt)}</span>}

      {open && (
        <div className="remind-pop" role="dialog" aria-label="알림 설정">
          <div className="remind-presets">
            {PRESETS.map((p) => (
              <button key={p.min} type="button" className="remind-preset" onClick={() => setIn(p.min)}>
                {p.label} 후
              </button>
            ))}
          </div>

          <div className="remind-time">
            <input
              type="text"
              inputMode="numeric"
              className="alarm-hh"
              value={hh}
              aria-label="시"
              onChange={(e) => {
                if (/^\d{0,2}$/.test(e.target.value)) setHh(e.target.value);
              }}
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
            />
            <button type="button" className="remind-ok" onClick={setAtTime}>
              이 시각
            </button>
          </div>

          {remindAt && (
            <button
              type="button"
              className="remind-clear"
              onClick={() => {
                onSet(null);
                setOpen(false);
              }}
            >
              알림 해제
            </button>
          )}
        </div>
      )}
    </div>
  );
}
