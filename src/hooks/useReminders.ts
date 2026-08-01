import { useEffect, useRef, useState } from 'react';
import { openAlarmWindow } from './useAlarms';
import type { TodoView } from '../lib/types';

/** 지각 허용 폭 — 앱이 꺼져 있던 사이 한참 지난 알림은 소음이라 조용히 정리한다. */
const GRACE_MS = 5 * 60_000;

function plainText(html: string): string {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const t = (tmp.textContent || '').replace(/\s+/g, ' ').trim();
  return t.length > 60 ? `${t.slice(0, 60)}…` : t || '할 일';
}

/**
 * 할 일에 걸린 알림(remind_at) 발화.
 * 알람과 같은 이유로 setTimeout 이 아니라 1초 틱으로 시각을 비교한다
 * (창이 숨거나 절전에서 깨어나도 유실되지 않게).
 */
export function useReminders(
  todos: TodoView[],
  /** 발화 뒤 처리 — 반복이면 다음 시각으로, 아니면 해제. late 는 유예 시간을 넘겨 소리 없이 넘어간 경우. */
  onFired: (todo: TodoView, late: boolean) => void,
) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(new Set<string>());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    for (const t of todos) {
      // 같은 항목에 '다른 시각'으로 다시 걸면 새 알림으로 취급해야 하므로 시각까지 키에 넣는다
      const key = `${t.id}:${t.remind_at}`;
      if (!t.remind_at || t.done || fired.current.has(key)) continue;
      const at = new Date(t.remind_at).getTime();
      if (at > now) continue;
      fired.current.add(key);
      const late = now - at > GRACE_MS;
      if (!late) openAlarmWindow(plainText(t.content));
      onFired(t, late);
    }
  }, [now, todos, onFired]);
}
