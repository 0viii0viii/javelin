import { CONTEXTS, CONTEXT_LABEL, VIEWS, VIEW_LABEL } from '../lib/category';
import type { Context, View } from '../lib/category';
import type { ReactNode } from 'react';
import { SettingsMenu } from './SettingsMenu';
import type { HotkeyStatus } from '../hooks/useHotkey';
import type { useAlarms } from '../hooks/useAlarms';
import type { useZoom } from '../hooks/useZoom';
import type { useAutostart } from '../hooks/useAutostart';

/**
 * 화면 전환 chrome. 넓은 화면은 좌측 LNB 하나로 끝내고, 좁은 화면은 상단바(공간·설정) +
 * 하단 탭바(뷰)로 쪼갠다 — 엄지가 닿는 자리에 뷰 전환을 두려고.
 *
 * LNB 는 `fixed` 다. 스크롤 컨테이너는 TodoApp 의 바깥 div(scrollRef) 하나뿐이고
 * 저널의 스크롤 로직(무한 스크롤·위치 보정·오늘로 점프)이 전부 그 ref 를 잰다 —
 * 여기서 flex 로 좌우를 나누고 우측에 새 overflow:auto 를 만들면 그 넷이 조용히 죽는다.
 * docs/ui-invariants.md 1번.
 */

const icons: Record<View, ReactNode> = {
  todos: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7l2 2 3.5-3.5M4 17l2 2 3.5-3.5M13 8h7M13 18h7" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
    </svg>
  ),
  personal: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 11a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4zM5 19.5c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5" />
    </svg>
  ),
};

interface SettingsProps {
  theme: string;
  setTheme: (id: string) => void;
  onLogout: () => void;
  hotkey: string;
  setHotkey: (accel: string) => void;
  hotkeyStatus: HotkeyStatus;
  hotkeyError?: string | null;
  // SettingsMenu 가 LNB·모바일 상단바 양쪽에 놓이는데 둘 다 항상 마운트된다 —
  // 훅을 그 안에서 부르면 알람이 두 번 울린다. TodoApp 이 들고 있는 것을 그대로 통과시킨다.
  alarmsApi: ReturnType<typeof useAlarms>;
  zoomApi: ReturnType<typeof useZoom>;
  autostart: ReturnType<typeof useAutostart>;
}

interface Props extends SettingsProps {
  context: Context;
  setContext: (c: Context) => void;
  view: View;
  setView: (v: View) => void;
  searchAction?: ReactNode;
}

/** 업무 ↔ 일상. 하루에도 여러 번 오가는 것이라 메뉴에 넣지 않고 항상 눌리는 자리에 둔다. */
function ContextSwitch({ context, setContext }: Pick<Props, 'context' | 'setContext'>) {
  return (
    <div className="flex border border-input" role="group" aria-label="공간 선택">
      {CONTEXTS.map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={context === c}
          className={`flex-1 px-2.5 py-1 text-xs ${
            context === c
              ? 'bg-foreground text-background'
              : 'text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => setContext(c)}
        >
          {CONTEXT_LABEL[c]}
        </button>
      ))}
    </div>
  );
}

/** 넓은 화면의 좌측 LNB. */
export function SideNav({ context, setContext, view, setView, searchAction, ...settings }: Props) {
  return (
    <aside
      className="fixed inset-y-0 left-0 z-30 flex w-40 flex-col border-r border-border bg-secondary max-sm:hidden"
      aria-label="탐색"
    >
      {/*
        타이틀바를 없앤 창(titleBarStyle: Overlay)에서는 신호등 버튼이 이 자리에 얹힌다.
        그만큼 비우고, 창을 끌 수 있도록 드래그 영역으로 둔다 — 타이틀바가 사라졌으니
        창을 옮길 손잡이가 여기밖에 없다. 웹·Windows 는 --titlebar 가 0 이라 접히듯 사라진다.
      */}
      <div data-tauri-drag-region className="h-[var(--titlebar)] shrink-0" />

      <div data-tauri-drag-region className="px-2 pt-1 pb-3">
        <ContextSwitch context={context} setContext={setContext} />
      </div>

      <nav className="flex flex-col gap-0.5 px-2" role="tablist" aria-label="뷰 선택">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            className={`flex items-center gap-2.5 px-2.5 py-1.5 text-left text-sm ${
              view === v
                ? 'bg-accent font-medium text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => setView(v)}
          >
            <span className={view === v ? 'text-foreground' : 'text-faint'}>{icons[v]}</span>
            {VIEW_LABEL[v]}
          </button>
        ))}
      </nav>
      {searchAction && <div className="px-2 pt-2">{searchAction}</div>}

      {/* 남는 공간도 드래그 영역이다 — 목록이 짧아도 창을 끌 자리가 넉넉하도록 */}
      <div data-tauri-drag-region className="flex-1" />

      <div className="border-t border-border p-2">
        <SettingsMenu placement="above" {...settings} />
      </div>
    </aside>
  );
}

/** 좁은 화면 상단. 뷰 전환은 아래 탭바가 맡는다. */
export function MobileTopBar({ context, setContext, searchAction, ...settings }: Omit<Props, 'view' | 'setView'>) {
  return (
    <div className="flex h-12 items-center justify-between gap-3 border-b border-border px-4 sm:hidden">
      <ContextSwitch context={context} setContext={setContext} />
      {searchAction && <div className="ml-auto">{searchAction}</div>}
      <SettingsMenu {...settings} />
    </div>
  );
}

/** 좁은 화면 하단 탭바. 홈 인디케이터 여백(--sab)을 안쪽에서 먹는다. */
export function MobileTabBar({ view, setView }: Pick<Props, 'view' | 'setView'>) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-background pb-[var(--sab)] sm:hidden"
      role="tablist"
      aria-label="뷰 선택"
    >
      {VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={view === v}
          className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-2xs ${
            view === v ? 'text-foreground' : 'text-faint'
          }`}
          onClick={() => setView(v)}
        >
          {icons[v]}
          {VIEW_LABEL[v]}
        </button>
      ))}
    </nav>
  );
}
