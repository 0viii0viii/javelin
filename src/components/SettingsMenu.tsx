import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useAlarms } from '../hooks/useAlarms';
import { THEME_LABEL, type Theme } from '../lib/theme';
import { AlarmPanel } from './AlarmPanel';
import { HotkeyPanel } from './HotkeyPanel';
import { ZoomPanel } from './ZoomPanel';
import { useZoom } from '../hooks/useZoom';
import { useAutostart } from '../hooks/useAutostart';
import { isTauri } from '../lib/platform';
import { prettyAccelerator, type HotkeyStatus } from '../hooks/useHotkey';

type Pane = 'menu' | 'alarm' | 'hotkey' | 'zoom';

interface Props {
  theme: string;
  setTheme: (id: string) => void;
  onLogout: () => void;
  hotkey: string;
  setHotkey: (accel: string) => void;
  hotkeyStatus: HotkeyStatus;
  hotkeyError?: string | null;
}

const chevron = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 18 6-6-6-6" />
  </svg>
);

/** 메뉴 행 앞 아이콘 (16px, 선 아이콘). */
const icons = {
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

/** 우상단 설정 — 알람·빠른 추가·글자 크기·자동 실행·테마·로그아웃.
 *  공간(업무/일상) 전환은 헤더로 꺼냈다 — 하루에도 여러 번 오가는 것이라. */
export function SettingsMenu({
  theme,
  setTheme,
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

  const nextTheme: Theme = theme === 'light' ? 'dark' : 'light';

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        className={`grid size-7 place-items-center ${open ? 'text-foreground' : 'text-faint'} hover:text-foreground`}
        aria-label="설정"
        title="설정"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
        {alarms.length > 0 && (
          <span className="absolute top-1 right-1 size-1.5 bg-destructive" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          className="absolute top-9 right-0 z-40 w-66 border border-input bg-popover p-1.5 text-popover-foreground max-sm:fixed max-sm:inset-x-2.5 max-sm:top-14 max-sm:w-auto max-sm:overflow-y-auto"
          role="dialog"
          aria-label="설정"
        >
          {pane === 'menu' ? (
            <div className="flex flex-col">
              <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent" onClick={() => setPane('alarm')}>
                <span className={alarms.length ? 'text-foreground' : 'text-faint'}>{icons.alarm}</span>
                <span className="flex-1">알람</span>
                {alarms.length > 0 && (
                  <span className="text-2xs tabular-nums text-muted-foreground">{alarms.length}</span>
                )}
                <span className="text-faint">{chevron}</span>
              </button>

              {/* 아래 셋은 데스크톱 전용 — 웹(PWA)에서는 감춘다 */}
              {isTauri && (
                <>
                  <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent" onClick={() => setPane('hotkey')}>
                    <span className={hotkeyStatus === 'conflict' ? 'text-destructive' : 'text-faint'}>
                      {icons.hotkey}
                    </span>
                    <span className="flex-1">빠른 추가</span>
                    {hotkey && hotkeyStatus !== 'off' && (
                      <span className="text-2xs text-muted-foreground">{prettyAccelerator(hotkey)}</span>
                    )}
                    <span className="text-faint">{chevron}</span>
                  </button>

                  <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent" onClick={() => setPane('zoom')}>
                    <span className="text-faint">{icons.zoom}</span>
                    <span className="flex-1">글자 크기</span>
                    <span className="text-2xs tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
                    <span className="text-faint">{chevron}</span>
                  </button>

                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent"
                    disabled={!autostart.available || autostart.busy}
                    title={
                      autostart.available
                        ? '컴퓨터를 켤 때 트레이에 자동으로 상주합니다'
                        : '개발 빌드에서는 설정할 수 없어요'
                    }
                    onClick={() => void autostart.toggle()}
                  >
                    <span className="text-faint">{icons.power}</span>
                    <span className="flex-1">자동 실행</span>
                    <span
                      aria-hidden="true"
                      className={`h-3.5 w-6 border p-px ${
                        autostart.enabled ? 'border-foreground bg-foreground' : 'border-input'
                      }`}
                    >
                      <span
                        className={`block size-2.5 ${
                          autostart.enabled ? 'translate-x-2.5 bg-background' : 'bg-control'
                        }`}
                      />
                    </span>
                  </button>
                </>
              )}

              <button type="button" className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent" onClick={() => setTheme(nextTheme)}>
                <span className="text-faint">{theme === 'light' ? icons.sun : icons.moon}</span>
                <span className="flex-1">테마</span>
                <span className="text-2xs text-muted-foreground">
                  {THEME_LABEL[theme === 'light' ? 'light' : 'dark']}
                </span>
              </button>

              <div className="my-1 border-t border-border" />

              <button
                type="button"
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-foreground hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent text-destructive hover:bg-accent"
                onClick={onLogout}
              >
                <span>{icons.logout}</span>
                <span className="flex-1">로그아웃</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
                <button
                  type="button"
                  className="grid size-6 place-items-center text-faint hover:text-foreground"
                  onClick={() => setPane('menu')}
                  aria-label="뒤로"
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <span className="text-sm font-medium">
                  {pane === 'alarm'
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
