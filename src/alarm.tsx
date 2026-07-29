import { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { emit } from '@tauri-apps/api/event';
import { applyZoom, readZoom } from './hooks/useZoom';
import './alarm.css';

const AUTO_CLOSE_MS = 120_000;

/** 짧은 알림음 — 에셋 없이 Web Audio 로 두 번 '띵'. */
function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.42].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      const t = ctx.currentTime + offset;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.34);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* 오디오 불가 시 무시 */
  }
}

function timeLabel(d = new Date()): string {
  return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function AlarmOverlay() {
  const params = new URLSearchParams(window.location.search);
  const message = params.get('msg') || '알람';
  // 메인 창의 테마를 그대로 따라간다
  if (params.get('theme') === 'light') document.documentElement.dataset.theme = 'light';
  const [closing, setClosing] = useState(false);
  const [at] = useState(() => timeLabel());

  function dismiss() {
    setClosing(true);
    void getCurrentWindow().close();
  }

  /** 다시 알림 — 예약은 메인 창(알람 목록을 가진 쪽)에 맡긴다. */
  function snooze(minutes: number) {
    void emit('alarm-snooze', { message, minutes });
    dismiss();
  }

  useEffect(() => {
    applyZoom(readZoom());
    beep();
    const timer = setTimeout(dismiss, AUTO_CLOSE_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className={`alarm-card${closing ? ' out' : ''}`} onClick={dismiss}>
      <div className="alarm-clock" aria-hidden>
        <svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.4V12l3 1.8" />
        </svg>
      </div>
      <p className="alarm-msg">{message}</p>
      <p className="alarm-meta">{at}</p>
      <div className="alarm-actions">
        <button
          type="button"
          className="alarm-snooze"
          onClick={(e) => {
            e.stopPropagation();
            snooze(5);
          }}
        >
          5분 뒤
        </button>
        <button
          type="button"
          className="alarm-snooze"
          onClick={(e) => {
            e.stopPropagation();
            snooze(10);
          }}
        >
          10분 뒤
        </button>
        <button type="button" className="alarm-ok" onClick={dismiss}>
          확인
        </button>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(<AlarmOverlay />);
