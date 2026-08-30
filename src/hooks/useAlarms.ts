import { useCallback, useEffect, useRef, useState } from 'react';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { listen } from '@tauri-apps/api/event';
import { THEME_KEY, normalizeTheme } from '../lib/theme';
import { isTauri } from '../lib/platform';

export interface Alarm {
  id: string;
  message: string;
  fireAt: number; // epoch ms
}

const KEY = 'javelin.alarms';

function read(): Alarm[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? (raw as Alarm[]) : [];
  } catch {
    return [];
  }
}

/** 화면 정중앙에 알람 창을 띄운다 (항상 위, 테두리 없음). 할 일 알림도 이걸 쓴다. */
export function openAlarmWindow(message: string) {
  // 웹(PWA)에는 별도 창을 띄울 수 없다 → 브라우저 알림으로 대체
  if (!isTauri) {
    if (typeof Notification === 'undefined') return;
    const show = () => new Notification('Javelin', { body: message, tag: 'javelin.alarm' });
    if (Notification.permission === 'granted') show();
    else if (Notification.permission !== 'denied') {
      void Notification.requestPermission().then((p) => p === 'granted' && show());
    }
    return;
  }
  const theme = normalizeTheme(localStorage.getItem(THEME_KEY));
  const w = new WebviewWindow(`alarm-${crypto.randomUUID()}`, {
    url: `alarm.html?msg=${encodeURIComponent(message)}&theme=${theme}`,
    width: 520,
    height: 300,
    center: true,
    alwaysOnTop: true,
    decorations: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    focus: true,
    shadow: false,
    title: '알람',
  });
  w.once('tauri://error', (e) => console.error('알람 창 생성 실패', e));
}

/**
 * 알람 — "지금부터 N분 뒤" 예약.
 *
 * 발화는 setTimeout 이 아니라 1초 틱으로 `fireAt <= now` 를 검사한다.
 * 창이 트레이에 숨거나 맥이 잠들면 웹뷰 타이머가 억제·정지되는데, 시각 비교 방식이면
 * 깨어난 직후 바로 울린다 (최악의 경우에도 조금 늦을 뿐 유실되지 않는다).
 * 목록은 localStorage 에 남겨 재시작 시 복원한다(앱이 꺼진 사이 지나간 알람은 버림).
 *
 * ⚠️ **앱에 하나만 있어야 한다.** 인스턴스가 둘이면 각자 틱을 돌려 같은 알람을 두 번 울리고,
 * 서로 다른 목록을 같은 localStorage 키에 덮어쓴다. `TodoApp` 에서만 부르고 값은 prop 으로 내린다
 * (`useHotkey` 와 같은 이유·같은 방식).
 */
export function useAlarms() {
  const [alarms, setAlarms] = useState<Alarm[]>(() =>
    read().filter((a) => a.fireAt > Date.now()),
  );
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(new Set<string>()); // StrictMode 이중 실행 방지

  // 목록 지속
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(alarms));
  }, [alarms]);

  // 1초 틱 (남은 시간 표시 + 발화 검사)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // 시간이 된 알람 발화
  useEffect(() => {
    const due = alarms.filter((a) => a.fireAt <= now);
    if (!due.length) return;
    for (const a of due) {
      if (fired.current.has(a.id)) continue;
      fired.current.add(a.id);
      openAlarmWindow(a.message);
    }
    setAlarms((prev) => prev.filter((a) => a.fireAt > now));
  }, [now, alarms]);

  /** 특정 시각(epoch ms)에 예약. 과거면 무시. */
  const scheduleAt = useCallback((fireAt: number, message: string) => {
    if (!(fireAt > Date.now())) return;
    setAlarms((prev) =>
      [
        ...prev,
        { id: crypto.randomUUID(), message: message.trim() || '알람', fireAt },
      ].sort((a, b) => a.fireAt - b.fireAt),
    );
  }, []);

  /** 지금부터 N분 뒤 예약. */
  const schedule = useCallback(
    (minutes: number, message: string) => {
      if (!(minutes > 0)) return;
      scheduleAt(Date.now() + minutes * 60_000, message);
    },
    [scheduleAt],
  );

  const cancel = useCallback((id: string) => {
    setAlarms((prev) => prev.filter((a) => a.id !== id));
  }, []);

  // 알람 창의 '다시 알림'. 알람 창은 곧 닫히므로 예약을 맡길 수 없어 목록을 가진 쪽이 받는다.
  // 이 훅 안에 두는 이유: 화면 컴포넌트에 두면 그 컴포넌트가 둘 마운트되는 순간 두 번 예약된다.
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    void listen<{ message: string; minutes: number }>('alarm-snooze', (e) => {
      schedule(e.payload.minutes, e.payload.message);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [schedule]);

  return { alarms, now, schedule, scheduleAt, cancel };
}

/** 남은 시간: "3분 12초" / "1시간 5분". */
export function remainingLabel(fireAt: number, now = Date.now()): string {
  const sec = Math.max(0, Math.round((fireAt - now) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분 ${s}초`;
  return `${s}초`;
}
