import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useAlarms } from '../hooks/useAlarms';
import { CONTEXT_LABEL, type Context, type View } from '../lib/category';
import { THEME_LABEL, type Theme } from '../lib/theme';
import { CalendarPanel } from './CalendarPanel';
import { AlarmPanel } from './AlarmPanel';
import { HotkeyPanel } from './HotkeyPanel';
import { ZoomPanel } from './ZoomPanel';
import { useZoom } from '../hooks/useZoom';
import { useAutostart } from '../hooks/useAutostart';
import { isTauri } from '../lib/platform';
import { prettyAccelerator, type HotkeyStatus } from '../hooks/useHotkey';

type Pane = 'menu' | 'calendar' | 'alarm' | 'hotkey' | 'zoom';

interface Props {
  context: Context;
  setContext: (c: Context) => void;
  view: View;
  theme: string;
  setTheme: (id: string) => void;
  todayStr: string;
  onPick: (dateStr: string) => void;
  fetchMonthCounts: (year: number, month0: number, category: Context) => Promise<Record<string, number>>;
  onLogout: () => void;
  hotkey: string;
  setHotkey: (accel: string) => void;
  hotkeyStatus: HotkeyStatus;
  hotkeyError?: string | null;
}

const gear = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3.1" />
    <path d="M19.4 14.5a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.5Z" />
  </svg>
);

const chevron = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/** 메뉴 행 앞 아이콘 (16px, 선 아이콘). */
const icons = {
  space: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 3 8.5 4.6L12 12.2 3.5 7.6 12 3Z" />
      <path d="m3.5 12.4 8.5 4.6 8.5-4.6M3.5 16.9 12 21.5l8.5-4.6" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 9.6h17M8 3v3.4M16 3v3.4" />
    </svg>
  ),
  alarm: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12.8" r="7.6" />
      <path d="M12 8.8v4l2.6 1.6M4.4 4.6 7.2 2.4M19.6 4.6 16.8 2.4" />
    </svg>
  ),
  sun: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </svg>
  ),
  moon: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 13.4A8.2 8.2 0 0 1 10.6 4a8.4 8.4 0 1 0 9.4 9.4Z" />
    </svg>
  ),
  power: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5v8M7.5 6.3a7.5 7.5 0 1 0 9 0" />
    </svg>
  ),
  zoom: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M8.5 15.5 12 8l3.5 7.5M9.9 13h4.2" />
    </svg>
  ),
  hotkey: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8" />
    </svg>
  ),
  logout: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.5 20.5H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h3.5M15 16.5l4.5-4.5L15 7.5M19 12H9.5" />
    </svg>
  ),
};

/** 우상단 설정 버튼 — 공간 전환·달력·알람·테마·로그아웃을 한 드롭다운에 모은다. */
export function SettingsMenu({
  context,
  setContext,
  view,
  theme,
  setTheme,
  todayStr,
  onPick,
  fetchMonthCounts,
  onLogout,
  hotkey,
  setHotkey,
  hotkeyStatus,
  hotkeyError,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<Pane>('menu');
  const wrapRef = useRef<HTMLDivElement>(null);

  // 알람 상태는 여기 하나만 둔다 (인스턴스가 둘이면 알람이 두 번 울린다)
  const { alarms, now, schedule, scheduleAt, cancel } = useAlarms();
  const { zoom, setZoom, step: zoomStep, reset: zoomReset } = useZoom();
  const autostart = useAutostart();

  // 알람 창의 '다시 알림' — 알람 목록을 가진 여기서 다시 예약한다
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

  function close() {
    setOpen(false);
    setPane('menu');
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pane === 'menu') close();
      else setPane('menu');
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, pane]);

  const nextContext: Context = context === 'work' ? 'life' : 'work';
  const nextTheme: Theme = theme === 'light' ? 'dark' : 'light';

  return (
    <div className="settings" ref={wrapRef}>
      <button
        type="button"
        className={`set-icon${open ? ' open' : ''}`}
        aria-label="설정"
        title="설정"
        onClick={() => (open ? close() : setOpen(true))}
      >
        {gear}
        {alarms.length > 0 && <span className="set-dot" />}
      </button>

      {open && (
        <div className="set-pop" role="dialog" aria-label="설정">
          {pane === 'menu' ? (
            <div className="menu">
              <button
                type="button"
                className="menu-row"
                onClick={() => setContext(nextContext)}
                title={`${CONTEXT_LABEL[nextContext]}(으)로 전환`}
              >
                <span className="menu-icon">{icons.space}</span>
                <span className="menu-label">공간</span>
                <span className={`menu-value ctx-${context}`}>
                  <span className="ctx-dot" />
                  {CONTEXT_LABEL[context]}
                </span>
                <span className="menu-swap">⇄</span>
              </button>

              {view === 'todos' && (
                <button type="button" className="menu-row" onClick={() => setPane('calendar')}>
                  <span className="menu-icon">{icons.calendar}</span>
                  <span className="menu-label">달력</span>
                  <span className="menu-arrow">{chevron}</span>
                </button>
              )}

              <button type="button" className="menu-row" onClick={() => setPane('alarm')}>
                <span className={`menu-icon${alarms.length ? ' hot' : ''}`}>{icons.alarm}</span>
                <span className="menu-label">알람</span>
                {alarms.length > 0 && <span className="menu-count">{alarms.length}</span>}
                <span className="menu-arrow">{chevron}</span>
              </button>

              {/* 아래 셋은 데스크톱 전용 — 웹(PWA)에서는 감춘다 */}
              {isTauri && (
                <>
                  <button type="button" className="menu-row" onClick={() => setPane('hotkey')}>
                    <span className={`menu-icon${hotkeyStatus === 'conflict' ? ' warn' : ''}`}>{icons.hotkey}</span>
                    <span className="menu-label">빠른 추가</span>
                    {hotkey && hotkeyStatus !== 'off' && (
                      <span className="menu-key">{prettyAccelerator(hotkey)}</span>
                    )}
                    <span className="menu-arrow">{chevron}</span>
                  </button>

                  <button type="button" className="menu-row" onClick={() => setPane('zoom')}>
                    <span className="menu-icon">{icons.zoom}</span>
                    <span className="menu-label">글자 크기</span>
                    <span className="menu-value">{Math.round(zoom * 100)}%</span>
                    <span className="menu-arrow">{chevron}</span>
                  </button>

                  <button
                    type="button"
                    className="menu-row"
                    disabled={!autostart.available || autostart.busy}
                    title={
                      autostart.available
                        ? '컴퓨터를 켤 때 트레이에 자동으로 상주합니다'
                        : '개발 빌드에서는 설정할 수 없어요'
                    }
                    onClick={() => void autostart.toggle()}
                  >
                    <span className="menu-icon">{icons.power}</span>
                    <span className="menu-label">자동 실행</span>
                    <span className={`menu-switch${autostart.enabled ? ' on' : ''}`} aria-hidden />
                  </button>
                </>
              )}

              <button type="button" className="menu-row" onClick={() => setTheme(nextTheme)}>
                <span className="menu-icon">{theme === 'light' ? icons.sun : icons.moon}</span>
                <span className="menu-label">테마</span>
                <span className="menu-value">{THEME_LABEL[theme === 'light' ? 'light' : 'dark']}</span>
                <span className="menu-swap">⇄</span>
              </button>

              <div className="menu-sep" />

              <button type="button" className="menu-row danger" onClick={onLogout}>
                <span className="menu-icon">{icons.logout}</span>
                <span className="menu-label">로그아웃</span>
              </button>
            </div>
          ) : (
            <>
              <div className="pane-head">
                <button type="button" className="pane-back" onClick={() => setPane('menu')} aria-label="뒤로">
                  ‹
                </button>
                <span className="pane-title">
                  {pane === 'calendar'
                    ? '달력'
                    : pane === 'alarm'
                      ? '알람'
                      : pane === 'zoom'
                        ? '글자 크기'
                        : '빠른 추가 단축키'}
                </span>
              </div>

              {pane === 'zoom' ? (
                <ZoomPanel zoom={zoom} setZoom={setZoom} step={zoomStep} reset={zoomReset} />
              ) : pane === 'hotkey' ? (
                <HotkeyPanel hotkey={hotkey} setHotkey={setHotkey} status={hotkeyStatus} error={hotkeyError} />
              ) : pane === 'calendar' ? (
                <CalendarPanel
                  todayStr={todayStr}
                  tab={context}
                  fetchMonthCounts={fetchMonthCounts}
                  onPick={(d) => {
                    onPick(d);
                    close();
                  }}
                />
              ) : (
                <AlarmPanel
                  alarms={alarms}
                  now={now}
                  schedule={schedule}
                  scheduleAt={scheduleAt}
                  cancel={cancel}
                  onDone={close}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
