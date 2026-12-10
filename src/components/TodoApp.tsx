import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { listen } from '@tauri-apps/api/event';
import { useJournal } from '../hooks/useJournal';
import { useTodayFocus } from '../hooks/useTodayFocus';
import { useUpdater } from '../hooks/useUpdater';
import { useWorkspace } from '../hooks/useWorkspace';
import { useTrayMenu } from '../hooks/useTrayMenu';
import { useReminders } from '../hooks/useReminders';
import { usePersonalInfo } from '../hooks/usePersonalInfo';
import { openQuickWindow, useHotkey } from '../hooks/useHotkey';
import { useAlarms } from '../hooks/useAlarms';
import { useZoom } from '../hooks/useZoom';
import { useAutostart } from '../hooks/useAutostart';
import { useNarrowScreen } from '../hooks/useNarrowScreen';
import { isTauri, QUICK_TODO_ADDED_EVENT } from '../lib/platform';
import type { Context, View } from '../lib/category';
import { nextReminderAt } from '../lib/date';
import { DaySection } from './DaySection';
import { CalendarView } from './CalendarView';
import { QuickFind } from './QuickFind';
import { PersonalInfoView } from './PersonalInfoView';
import { SideNav, MobileTopBar, MobileTabBar } from './Navigation';
import { LoadingScreen } from './LoadingScreen';
import { Button } from './ui/button';

interface Props {
  user: User;
  onLogout: () => void;
  theme: string;
  setTheme: (id: string) => void;
}

export function TodoApp({ user, onLogout, theme, setTheme }: Props) {
  const {
    days,
    loadedIncomplete,
    loading,
    error,
    hasMoreHistory,
    loadingHistory,
    historyError,
    todayStr,
    refetch,
    loadMore,
    add,
    updateContent,
    toggle,
    remove,
    reorder,
    setReminder,
    setDue,
    setRepeat,
  } = useJournal(user.id);

  const { update, status, install, dismiss } = useUpdater();
  // 전역 단축키는 여기 한 번만 등록한다 (인스턴스가 둘이면 서로 등록을 해제한다)
  const { hotkey, setHotkey, status: hotkeyStatus, error: hotkeyError } = useHotkey();
  // 알람·배율·자동 실행도 같은 이유로 여기서 한 번만 부른다. SettingsMenu 는 LNB 와
  // 모바일 상단바 양쪽에 놓이고 둘은 CSS 로만 감춰져 있어서(display:none 은 언마운트가 아니다)
  // 항상 둘 다 살아 있다 — 그 안에서 부르면 알람이 두 번 울린다.
  const alarmsApi = useAlarms();
  const zoomApi = useZoom();
  const autostart = useAutostart();
  const narrow = useNarrowScreen();
  const { context, setContext, view, setView } = useWorkspace();
  const { ids: todayFocusIds, toggleFocus, storageError: focusStorageError } = useTodayFocus(
    user.id, context, todayStr, loadedIncomplete,
  );
  const focusScope = `${context}:${todayStr}`;
  const [focusOnlyScope, setFocusOnlyScope] = useState<string | null>(null);
  const focusOnly = focusOnlyScope === focusScope;
  // 개인정보의 열쇠는 여기서 들고 있는다 — PersonalInfoView 는 탭을 벗어나면 언마운트되므로
  // 거기에 두면 '앱 켠 뒤 한 번'이 아니라 '탭 열 때마다'가 된다
  const personal = usePersonalInfo(user.id, context);
  const [focusId, setFocusId] = useState<string | null>(null);
  const addPending = useRef(new Set<Context>());
  const focusRequest = useRef(0);
  const dayRefs = useRef(new Map<string, HTMLElement>());
  const todayHeadingRef = useRef<HTMLHeadingElement>(null);
  /**
   * 저널의 스크롤 컨테이너. **문서가 아니라 이 요소가 스크롤한다.**
   * 문서 스크롤을 쓰던 시절, 모바일 브라우저가 스크롤 상태에 따라 툴바를 접었다 폈다 하며
   * 웹뷰 높이가 변해 하단 탭바가 화면에서 오르내렸다 — 뷰만 바꿔도 스크롤 위치가 달라져
   * 바가 움직였다. 내부 컨테이너는 문서를 안 움직이므로 툴바가 고정된다.
   * 과거 조회 감지와 위치 보정도 이 요소를 기준으로 한다 (docs/ui-invariants.md 1번).
   */
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const lastJournal = useRef<{ context: typeof context; today: string; firstDay: string } | null>(null);
  const firstDay = days[0]?.dateStr;

  // 빠른 추가 창에서 항목이 들어오면 바로 반영
  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen(QUICK_TODO_ADDED_EVENT, () => {
      if (!disposed) void refetch();
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refetch]);

  useEffect(() => {
    if (loading || view !== 'todos' || focusOnly || !hasMoreHistory || loadingHistory || historyError) return;
    const root = scrollRef.current;
    const el = sentinelRef.current;
    if (!root || !el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (el.isConnected && entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { root, rootMargin: '300px 0px 0px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [view, loading, focusOnly, hasMoreHistory, loadingHistory, historyError, loadMore]);

  const scrollToToday = useCallback(() => {
    const today = dayRefs.current.get(todayStr);
    const sc = scrollRef.current;
    const header = headerRef.current;
    if (!today || !sc || !header) return;
    sc.scrollTop += today.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
  }, [todayStr]);

  function clearEditorFocusRequest() {
    focusRequest.current += 1;
    setFocusId(null);
  }

  function handleContextChange(next: Context) {
    if (next !== context) {
      clearEditorFocusRequest();
      setFocusOnlyScope(null);
    }
    setContext(next);
  }

  function handleViewChange(next: View) {
    if (next !== view) {
      clearEditorFocusRequest();
      setFocusOnlyScope(null);
    }
    setView(next);
  }

  function handleToday() {
    clearEditorFocusRequest();
    scrollToToday();
    todayHeadingRef.current?.focus({ preventScroll: true });
  }

  function handleTodayFocus() {
    clearEditorFocusRequest();
    setFocusOnlyScope(focusOnly ? null : focusScope);
  }

  useLayoutEffect(() => {
    if (loading) return;
    const sc = scrollRef.current;
    const header = headerRef.current;
    if (!sc || !header) return;
    // 헤더 아래에 오늘이 정렬되려면 항목이 적어도 한 화면만큼 스크롤할 수 있어야 한다.
    const measure = () => sc.style.setProperty('--journal-header-height', `${header.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [loading]);

  useLayoutEffect(() => {
    if (loading || view !== 'todos' || focusOnly || !firstDay) {
      lastJournal.current = null;
      if (focusOnly) scrollToToday();
      return;
    }
    const sc = scrollRef.current;
    const header = headerRef.current;
    const marker = sentinelRef.current;
    if (!sc || !header || !marker) return;

    const previous = lastJournal.current;
    if (!previous || previous.context !== context || previous.today !== todayStr) {
      scrollToToday();
    } else if (firstDay < previous.firstDay) {
      const anchor = dayRefs.current.get(previous.firstDay);
      // 이전 첫 날짜 앞에 붙은 높이만 더한다. 응답을 기다리는 동안의 스크롤도 그대로 반영된다.
      if (anchor) sc.scrollTop += anchor.getBoundingClientRect().top - marker.getBoundingClientRect().bottom;
    }
    lastJournal.current = { context, today: todayStr, firstDay };
  }, [context, view, loading, focusOnly, todayStr, firstDay, scrollToToday]);

  // 공간별 필터: 날짜 섹션은 그대로 두고 항목만 현재 공간(업무/일상)으로 거른다.
  const visibleDays = useMemo(
    () => days.map((d) => ({ ...d, items: d.items.filter((t) => t.category === context) })),
    [days, context],
  );

  // 트레이 메뉴: 오늘 미완료 (현재 공간)
  const todayOpen = useMemo(
    () => visibleDays.find((d) => d.dateStr === todayStr)?.items.filter((t) => !t.done) ?? [],
    [visibleDays, todayStr],
  );
  useTrayMenu(todayOpen, toggle, openQuickWindow);

  // 할 일에 걸린 알림 발화 (공간과 무관하게 전부 감시)
  const allOpen = useMemo(
    () => days.find((d) => d.dateStr === todayStr)?.items.filter((t) => !t.done) ?? [],
    [days, todayStr],
  );
  // 알림이 울린 뒤: 반복이면 다음 시각으로 넘기고, 1회성이면 해제한다
  const handleFired = useCallback(
    (todo: (typeof allOpen)[number]) => {
      if (todo.remind_rule && todo.remind_at) {
        void setReminder(todo.id, nextReminderAt(todo.remind_at, todo.remind_rule), todo.remind_rule);
      } else {
        void setReminder(todo.id, null);
      }
    },
    [setReminder],
  );
  useReminders(allOpen, handleFired);

  async function addAndFocus(afterId?: string) {
    if (addPending.current.has(context)) return;
    addPending.current.add(context);
    const request = ++focusRequest.current;
    try {
      const id = await add(context, afterId);
      // 저장 중 오늘로 이동하거나 공간을 바꾸면 이전 입력이 초점을 되가져가지 않는다.
      if (id && request === focusRequest.current) {
        // 새 할 일은 전체 목록에서 바로 편집할 수 있게 한다.
        setFocusOnlyScope(null);
        setFocusId(id);
      }
    } finally {
      addPending.current.delete(context);
    }
  }

  function handleAdd() {
    void addAndFocus();
  }

  /** 빈 항목에서 Backspace — 항목을 지우고 위 항목 끝으로 커서를 옮긴다. */
  function handleEmptyBackspace(id: string, prevId: string | undefined) {
    focusRequest.current += 1;
    void remove(id);
    setFocusId(prevId ?? null);
  }

  if (loading) return <LoadingScreen />;

  const searchAction = view === 'todos'
    ? (
      <QuickFind
        key={`${user.id}:${context}`}
        context={context}
        items={todayOpen}
        narrow={narrow}
        onOpen={clearEditorFocusRequest}
        onChoose={(id) => {
          if (focusOnly && !todayFocusIds.has(id)) setFocusOnlyScope(null);
        }}
      />
    )
    : null;

  return (
    <div
      ref={scrollRef}
      className="relative h-dvh overflow-y-auto overscroll-contain max-sm:scroll-pb-[calc(var(--sab)+4rem)] bg-background font-sans text-foreground"
      style={view === 'todos' ? { overflowAnchor: 'none' } : undefined}
    >
      <SideNav
        context={context}
        setContext={handleContextChange}
        view={view}
        setView={handleViewChange}
        searchAction={narrow ? null : searchAction}
        theme={theme}
        setTheme={setTheme}
        onLogout={onLogout}
        hotkey={hotkey}
        setHotkey={setHotkey}
        hotkeyStatus={hotkeyStatus}
        hotkeyError={hotkeyError}
        alarmsApi={alarmsApi}
        zoomApi={zoomApi}
        autostart={autostart}
      />

      {/* LNB 는 fixed 라 문서 흐름에서 빠져 있다 — 본문은 margin 으로 비켜준다.
          스크롤 컨테이너는 위의 바깥 div(scrollRef) **하나**다 — 본문을 또 overflow:auto 로
          감싸면 스크롤 로직이 엉뚱한 요소를 잰다 (docs/ui-invariants.md 1번). */}
      <div className="sm:ml-40">
      {/* 노치·다이나믹 아일랜드는 sticky top-0 요소를 그대로 덮는다 — 감싸는 쪽에 여백을 줘도
          스크롤하면 다시 0 에 붙으므로, 붙는 요소 자체가 --sat 를 안고 있어야 한다.
          업데이트 배너까지 한 덩어리로 묶는 이유도 같다 — 따로 두면 배너가 아일랜드 밑에 깔린다. */}
      <div ref={headerRef} className="sticky top-0 z-20 bg-background pt-[var(--sat)]">
        {/* 타이틀바를 없앤 창에서 본문 쪽 상단을 비워 LNB 의 신호등 자리와 눈높이를 맞춘다.
            여기도 창을 끌 수 있어야 한다. 웹·Windows 에서는 --titlebar 가 0 이다. */}
        <div data-tauri-drag-region className="h-[var(--titlebar)]" />

        {update && (
          <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary px-6 py-2">
            <span className="text-xs text-muted-foreground">
              새 버전 <b className="font-medium text-foreground">{update.version}</b> 이 있어요
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="border border-foreground px-2.5 py-0.5 text-2xs text-foreground hover:bg-foreground hover:text-background disabled:opacity-50"
                onClick={install}
                disabled={status === 'downloading'}
              >
                {status === 'downloading' ? '설치 중…' : status === 'error' ? '다시 시도' : '업데이트'}
              </button>
              <Button
                variant="icon"
                aria-label="나중에"
                onClick={dismiss}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </Button>
            </div>
          </div>
        )}

        <MobileTopBar
          context={context}
          setContext={handleContextChange}
          searchAction={narrow ? searchAction : null}
          theme={theme}
          setTheme={setTheme}
          onLogout={onLogout}
          hotkey={hotkey}
          setHotkey={setHotkey}
          hotkeyStatus={hotkeyStatus}
          hotkeyError={hotkeyError}
          alarmsApi={alarmsApi}
          zoomApi={zoomApi}
          autostart={autostart}
        />
        {view === 'todos' && (
          <div className="border-b border-border">
            <div className="mx-auto flex max-w-2xl justify-end gap-2 px-6 py-1">
              <Button onClick={handleToday}>오늘로</Button>
              <Button onClick={handleTodayFocus} selected={focusOnly} aria-pressed={focusOnly}>
                오늘 집중
              </Button>
              <Button onClick={handleAdd}>할 일 추가</Button>
            </div>
            <div role="status" className="mx-auto max-w-2xl px-6 text-xs text-destructive">
              {focusStorageError === 'toggle' && (
                <p className="py-1">집중 선택을 저장하지 못했어요. 다시 시도해 주세요.</p>
              )}
              {focusStorageError === 'cleanup' && (
                <p className="py-1">이 기기에 저장한 집중 선택을 정리하지 못했어요.</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 좁은 화면에서는 하단 탭바가 본문 마지막 줄을 덮는다 — 탭바 높이 + 홈 인디케이터만큼 비운다.
          탭바(Navigation 의 MobileTabBar) 높이를 바꾸면 이 4rem 도 같이 맞출 것 */}
      <main className="relative mx-auto max-w-2xl px-6 pb-[calc(var(--sab)+4rem)] sm:pb-[var(--sab)]">
        {error && (
          <p className="my-2 border border-destructive px-3 py-2 text-sm text-destructive">{error}</p>
        )}

      {view === 'calendar' ? (
        <CalendarView userId={user.id} context={context} />
      ) : view === 'personal' ? (
        <PersonalInfoView key={user.id} scope={context} {...personal} />
      ) : (
      <div className="flex flex-col">
        {!focusOnly && (
          <>
            <div className="flex h-8 items-center gap-2 text-xs text-muted-foreground">
              {loadingHistory && <span role="status">과거 기록 불러오는 중…</span>}
              {historyError && (
                <>
                  <span role="status">과거 기록을 불러오지 못했어요.</span>
                  <button type="button" className="text-foreground underline" onClick={() => void loadMore()}>
                    다시 시도
                  </button>
                </>
              )}
            </div>
            <div ref={sentinelRef} className="h-px" />
          </>
        )}
        {visibleDays.filter((section) => !focusOnly || section.dateStr === todayStr).map((section) => (
            <DaySection
              // 자정에도 오늘 섹션의 편집기와 마감 목록 상태를 이어간다.
              key={section.dateStr === todayStr ? 'today' : section.dateStr}
              ref={(el) => {
                if (el) dayRefs.current.set(section.dateStr, el);
                else dayRefs.current.delete(section.dateStr);
              }}
              headingRef={section.dateStr === todayStr ? todayHeadingRef : undefined}
              section={section}
              isToday={section.dateStr === todayStr}
              todayStr={todayStr}
              focusId={focusId}
              todayFocus={section.dateStr === todayStr
                ? { ids: todayFocusIds, only: focusOnly, onToggle: toggleFocus }
                : undefined}
              onAdd={handleAdd}
              onToggle={toggle}
              onDelete={remove}
              onSave={updateContent}
              onReorder={reorder}
              onRemind={setReminder}
              onDue={setDue}
              onRepeat={setRepeat}
              onEnter={addAndFocus}
              onEmptyBackspace={handleEmptyBackspace}
            />
        ))}
      </div>
      )}
      </main>
      </div>

      <MobileTabBar view={view} setView={handleViewChange} />
    </div>
  );
}
