import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { listen } from '@tauri-apps/api/event';
import { useJournal } from '../hooks/useJournal';
import { useUpdater } from '../hooks/useUpdater';
import { useWorkspace } from '../hooks/useWorkspace';
import { useTrayMenu } from '../hooks/useTrayMenu';
import { useReminders } from '../hooks/useReminders';
import { usePersonalInfo } from '../hooks/usePersonalInfo';
import { useWindowFocus } from '../hooks/useWindowFocus';
import { openQuickWindow, useHotkey } from '../hooks/useHotkey';
import { isTauri } from '../lib/platform';
import { CONTEXTS, CONTEXT_LABEL, VIEWS, VIEW_LABEL } from '../lib/category';
import { nextReminderAt } from '../lib/date';
import { DaySection } from './DaySection';
import { CalendarView } from './CalendarView';
import { PersonalInfoView } from './PersonalInfoView';
import { SettingsMenu } from './SettingsMenu';
import { LoadingScreen } from './LoadingScreen';

interface Props {
  user: User;
  onLogout: () => void;
  theme: string;
  setTheme: (id: string) => void;
}

export function TodoApp({ user, onLogout, theme, setTheme }: Props) {
  const {
    days,
    loading,
    error,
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
  const { context, setContext, view, setView } = useWorkspace();
  // 개인정보의 열쇠는 여기서 들고 있는다 — PersonalInfoView 는 탭을 벗어나면 언마운트되므로
  // 거기에 두면 '앱 켠 뒤 한 번'이 아니라 '탭 열 때마다'가 된다
  const personal = usePersonalInfo(user.id, context);
  const [focusId, setFocusId] = useState<string | null>(null);
  const dayRefs = useRef(new Map<string, HTMLElement>());
  const sentinelRef = useRef<HTMLDivElement>(null);
  const didInit = useRef(false);
  const loadingMore = useRef(false);
  const prevHeight = useRef(0);

  // 동기화: 창이 앞으로 나오면 다시 읽는다 (웹 이벤트 + Tauri 네이티브 포커스)
  useWindowFocus(() => void refetch());

  // 빠른 추가 창에서 항목이 들어오면 바로 반영
  useEffect(() => {
    if (!isTauri) return;
    let unlisten: (() => void) | undefined;
    void listen('todo-added', () => void refetch()).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [refetch]);

  // 무한 스크롤: 맨 위 sentinel 이 보이면 과거 더 로드 (위로 스크롤)
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && didInit.current && !loadingMore.current) {
          loadingMore.current = true;
          prevHeight.current = document.documentElement.scrollHeight;
          loadMore();
        }
      },
      { rootMargin: '300px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [loadMore]);

  // 최초 로드 후 '오늘' 페이지 맨 위(날짜)로 정렬 — 페인트 전에 처리해 과거가 스치지 않게
  useLayoutEffect(() => {
    if (!didInit.current && !loading && days.length) {
      const el = dayRefs.current.get(todayStr);
      if (el) el.scrollIntoView({ block: 'start' });
      else window.scrollTo(0, document.documentElement.scrollHeight);
      didInit.current = true;
    }
  }, [loading, days, todayStr]);

  // 위로 과거를 더 불러오면 늘어난 높이만큼 보정해 스크롤 위치 유지
  useLayoutEffect(() => {
    if (loadingMore.current) {
      const diff = document.documentElement.scrollHeight - prevHeight.current;
      if (diff > 0) window.scrollBy(0, diff);
      loadingMore.current = false;
    }
  }, [days]);

  // 공간·뷰 전환 시 '오늘' 섹션을 맨 위로
  useEffect(() => {
    if (loading) return;
    const el = dayRefs.current.get(todayStr);
    if (el) el.scrollIntoView({ block: 'start' });
  }, [context, view, loading, todayStr]);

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

  async function handleAdd() {
    const id = await add(context);
    if (id) setFocusId(id);
  }

  /** 편집 중 Enter — 방금 적던 항목 바로 아래에 새 항목을 만들고 포커스를 넘긴다. */
  async function handleEnter(afterId: string) {
    const id = await add(context, afterId);
    if (id) setFocusId(id);
  }

  /** 빈 항목에서 Backspace — 항목을 지우고 위 항목 끝으로 커서를 옮긴다. */
  function handleEmptyBackspace(id: string, prevId: string | undefined) {
    void remove(id);
    if (prevId) setFocusId(prevId);
  }

  if (loading) return <LoadingScreen />;

  return (
    <div className="relative min-h-dvh bg-background font-sans text-foreground">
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
            <button
              type="button"
              className="grid size-6 place-items-center text-faint hover:text-foreground"
              aria-label="나중에"
              onClick={dismiss}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="mx-auto flex h-12 max-w-2xl items-center justify-between px-6">
          <nav className="flex items-center gap-4" role="tablist" aria-label="뷰 선택">
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                className={`text-sm ${
                  view === v ? 'font-medium text-foreground' : 'text-faint hover:text-muted-foreground'
                }`}
                onClick={() => setView(v)}
              >
                {VIEW_LABEL[v]}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3.5">
            {/* 공간 전환을 설정 안에서 꺼냈다 — 하루에도 여러 번 오가는 것이라 한 번에 눌려야 한다 */}
            <div className="flex border border-input" role="group" aria-label="공간 선택">
              {CONTEXTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={context === c}
                  className={`px-2.5 py-0.5 text-xs ${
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

            <SettingsMenu
              theme={theme}
              setTheme={setTheme}
              onLogout={onLogout}
              hotkey={hotkey}
              setHotkey={setHotkey}
              hotkeyStatus={hotkeyStatus}
              hotkeyError={hotkeyError}
            />
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-2xl px-6">
        {error && (
          <p className="my-2 border border-destructive px-3 py-2 text-sm text-destructive">{error}</p>
        )}

      {view === 'calendar' ? (
        <CalendarView userId={user.id} context={context} />
      ) : view === 'personal' ? (
        <PersonalInfoView {...personal} />
      ) : (
      <div className="flex flex-col">
        <div ref={sentinelRef} className="h-px" />
        {visibleDays.map((section) => (
            <DaySection
              key={section.dateStr}
              ref={(el) => {
                if (el) dayRefs.current.set(section.dateStr, el);
                else dayRefs.current.delete(section.dateStr);
              }}
              section={section}
              isToday={section.dateStr === todayStr}
              todayStr={todayStr}
              focusId={focusId}
              onAdd={handleAdd}
              onToggle={toggle}
              onDelete={remove}
              onSave={updateContent}
              onReorder={reorder}
              onRemind={setReminder}
              onDue={setDue}
              onRepeat={setRepeat}
              onEnter={handleEnter}
              onEmptyBackspace={handleEmptyBackspace}
            />
        ))}
      </div>
      )}
      </main>
    </div>
  );
}
