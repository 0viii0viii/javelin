import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { useAlarms } from '../hooks/useAlarms';
import { THEME_LABEL, type Theme } from '../lib/theme';
import { AlarmPanel } from './AlarmPanel';
import { HotkeyPanel } from './HotkeyPanel';
import { useZoom } from '../hooks/useZoom';
import { useAutostart } from '../hooks/useAutostart';
import { isTauri } from '../lib/platform';
import { prettyAccelerator, type HotkeyStatus } from '../hooks/useHotkey';
import { Tooltip } from './ui/tooltip';
import { Button } from './ui/button';

type Pane = 'menu' | 'alarm' | 'hotkey';

interface Props {
  theme: string;
  setTheme: (id: string) => void;
  onLogout: () => void;
  hotkey: string;
  setHotkey: (accel: string) => void;
  hotkeyStatus: HotkeyStatus;
  hotkeyError?: string | null;
  /**
   * 알람·배율·자동 실행은 **훅을 여기서 부르지 않고 받는다.**
   * 이 컴포넌트는 LNB 와 모바일 상단바 양쪽에 놓이고 둘은 CSS 로만 감춰져 있어서
   * (`max-sm:hidden` / `sm:hidden`) 항상 둘 다 마운트된다 — 훅을 여기서 부르면
   * 알람이 두 번 울린다. `TodoApp` 이 하나씩만 들고 내려준다.
   */
  alarmsApi: ReturnType<typeof useAlarms>;
  zoomApi: ReturnType<typeof useZoom>;
  autostart: ReturnType<typeof useAutostart>;
  /** LNB 하단처럼 화면 아래쪽에 놓일 때는 위로 열어야 한다. */
  placement?: 'below' | 'above';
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

/** 툴팁이 필요할 때만 씌운다 — 조건부 래핑을 JSX 안에서 하면 삼항이 두 번 겹쳐 읽기 어렵다. */
function Wrap({ tooltip, children }: { tooltip: string | null; children: React.ReactElement }) {
  return tooltip ? <Tooltip label={tooltip}>{children}</Tooltip> : children;
}

/** 설정 — 알람·빠른 추가·큰 글씨·자동 실행·테마·로그아웃.
 *  공간(업무/일상) 전환은 LNB 로 꺼냈다 — 하루에도 여러 번 오가는 것이라. */
export function SettingsMenu({
  theme,
  setTheme,
  onLogout,
  hotkey,
  setHotkey,
  hotkeyStatus,
  hotkeyError,
  alarmsApi,
  zoomApi,
  autostart,
  placement = 'below',
}: Props) {
  const above = placement === 'above';
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<Pane>('menu');

  const { alarms, now, schedule, scheduleAt, cancel } = alarmsApi;
  const { large, setLarge } = zoomApi;

  function close() {
    setOpen(false);
    setPane('menu');
  }

  const nextTheme: Theme = theme === 'light' ? 'dark' : 'light';

  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      {/* LNB 에서는 버튼에 '설정' 글자가 이미 있다 — 같은 말을 툴팁으로 또 띄우지 않는다 */}
      <Wrap tooltip={above ? null : '설정'}>
        <PopoverTrigger
          className={
            above
              ? `relative flex w-full items-center gap-2.5 px-2.5 py-1.5 text-sm ${open ? 'text-foreground' : 'text-muted-foreground'} hover:text-foreground`
              : `relative grid size-7 place-items-center ${open ? 'text-foreground' : 'text-faint'} hover:text-foreground`
          }
          aria-label="설정"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          {above && '설정'}
          {alarms.length > 0 && (
            <span
              className={above ? 'ml-auto size-1.5 bg-destructive' : 'absolute top-1 right-1 size-1.5 bg-destructive'}
              aria-hidden="true"
            />
          )}
        </PopoverTrigger>
      </Wrap>

      <PopoverContent
        side={above ? 'top' : 'bottom'}
        align={above ? 'start' : 'end'}
        className="w-66"
        aria-label="설정"
        // 하위 화면(알람·단축키)에서 Escape 는 팝오버를 닫는 대신 메뉴로 되돌린다
        onEscapeKeyDown={(e) => {
          if (pane === 'menu') return;
          e.preventDefault();
          setPane('menu');
        }}
      >
        {pane === 'menu' ? (
          <div className="flex flex-col">
            <Button variant="row" onClick={() => setPane('alarm')}>
              <span className={alarms.length ? 'text-foreground' : 'text-faint'}>{icons.alarm}</span>
              <span className="flex-1">알람</span>
              {alarms.length > 0 && (
                <span className="text-2xs tabular-nums text-muted-foreground">{alarms.length}</span>
              )}
              <span className="text-faint">{chevron}</span>
            </Button>

            {/* 아래 셋은 데스크톱 전용 — 웹(PWA)에서는 감춘다 */}
            {isTauri && (
              <>
                <Button variant="row" onClick={() => setPane('hotkey')}>
                  <span className={hotkeyStatus === 'conflict' ? 'text-destructive' : 'text-faint'}>
                    {icons.hotkey}
                  </span>
                  <span className="flex-1">빠른 추가</span>
                  {hotkey && hotkeyStatus !== 'off' && (
                    <span className="text-2xs text-muted-foreground">{prettyAccelerator(hotkey)}</span>
                  )}
                  <span className="text-faint">{chevron}</span>
                </Button>

                {/* 켜고 끄는 것뿐이라 별도 화면 없이 자동 실행과 같은 모양의 스위치로 둔다 */}
                <Button
                  variant="row"
                  title="글자·체크박스·아이콘이 함께 커집니다"
                  onClick={() => setLarge(!large)}
                >
                  <span className="text-faint">{icons.zoom}</span>
                  <span className="flex-1">큰 글씨</span>
                  <span
                    aria-hidden="true"
                    className={`h-3.5 w-6 border p-px ${large ? 'border-foreground bg-foreground' : 'border-input'}`}
                  >
                    <span className={`block size-2.5 ${large ? 'translate-x-2.5 bg-background' : 'bg-control'}`} />
                  </span>
                </Button>

                <Button
                  variant="row"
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
                </Button>
              </>
            )}

            <Button variant="row" onClick={() => setTheme(nextTheme)}>
              <span className="text-faint">{theme === 'light' ? icons.sun : icons.moon}</span>
              <span className="flex-1">테마</span>
              <span className="text-2xs text-muted-foreground">
                {THEME_LABEL[theme === 'light' ? 'light' : 'dark']}
              </span>
            </Button>

            <div className="my-1 border-t border-border" />

            <Button variant="row" className="text-destructive" onClick={onLogout}>
              <span>{icons.logout}</span>
              <span className="flex-1">로그아웃</span>
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
              <Button
                variant="icon"
                onClick={() => setPane('menu')}
                aria-label="뒤로"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </Button>
              <span className="text-sm font-medium">
                {pane === 'alarm' ? '알람' : '빠른 추가 단축키'}
              </span>
            </div>

            {pane === 'hotkey' ? (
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
      </PopoverContent>
    </Popover>
  );
}
