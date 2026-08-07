import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { useJournal } from '../hooks/useJournal';
import { useUpdater } from '../hooks/useUpdater';
import { useWorkspace } from '../hooks/useWorkspace';
import { useTrayMenu } from '../hooks/useTrayMenu';
import { useReminders } from '../hooks/useReminders';
import { openQuickWindow, useHotkey } from '../hooks/useHotkey';
import { isTauri } from '../lib/platform';
import { VIEWS, VIEW_LABEL } from '../lib/category';
import { KEY } from '../lib/keys';
import { nextReminderAt } from '../lib/date';
import { DaySection } from './DaySection';
import { NotesView } from './NotesView';
import { QuickFind } from './QuickFind';
import { CalendarView } from './CalendarView';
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
  const [focusId, setFocusId] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  // 빠른 찾기에서 '펼치기' 로 건너온 메모
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const dayRefs = useRef(new Map<string, HTMLElement>());
  const sentinelRef = useRef<HTMLDivElement>(null);
  const didInit = useRef(false);
  const loadingMore = useRef(false);
  const prevHeight = useRef(0);

  // 동기화: 창 포커스 / 탭 가시성 복귀 시 refetch (Tauri 네이티브 포커스 포함)
  useEffect(() => {
    const onFocus = () => void refetch();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refetch();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);

    let unlisten: (() => void) | undefined;
    if (isTauri)
      getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (focused) void refetch();
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      unlisten?.();
    };
  }, [refetch]);

  /**
   * ⌘K — 어느 탭에 있든 메모를 꺼낸다.
   * 메모를 쓰는 순간은 '할 일을 적다가 갑자기 계정이 필요해질 때' 라서,
   * 메모 탭 안에만 두면 결국 탭을 찾아가는 일이 된다.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setFindOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  // 공간·뷰 전환 시: 할 일은 '오늘' 섹션을 맨 위로, 메모는 맨 위로
  useEffect(() => {
    if (loading) return;
    if (view === 'notes') {
      window.scrollTo(0, 0);
      return;
    }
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
    <div className="app">
      {update && (
        <div className="update-banner">
          <span className="update-msg">
            새 버전 <b>{update.version}</b> 이 있어요
          </span>
          <div className="update-actions">
            <button type="button" className="update-btn" onClick={install} disabled={status === 'downloading'}>
              {status === 'downloading' ? '설치 중…' : status === 'error' ? '다시 시도' : '업데이트'}
            </button>
            <button type="button" className="update-x" aria-label="나중에" onClick={dismiss}>
              ×
            </button>
          </div>
        </div>
      )}

      <div className={`tabbar tabbar-${context}`} role="tablist" aria-label="뷰 선택">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            className={`tab${view === v ? ' active' : ''}`}
            onClick={() => setView(v)}
          >
            {VIEW_LABEL[v]}
          </button>
        ))}
      </div>

      <div className="corner-actions">
        {/* 키를 아는 사람만 쓰는 기능이 되지 않게 손으로도 열 수 있게 둔다 */}
        <button
          type="button"
          className="find-icon"
          aria-label="빠른 찾기"
          title={`메모 빠른 찾기 (${KEY.mod}K)`}
          onClick={() => setFindOpen(true)}
        >
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </button>

        <SettingsMenu
          context={context}
          setContext={setContext}
          theme={theme}
          setTheme={setTheme}
          onLogout={onLogout}
          hotkey={hotkey}
          setHotkey={setHotkey}
          hotkeyStatus={hotkeyStatus}
          hotkeyError={hotkeyError}
        />
      </div>

      {error && <p className="msg error">{error}</p>}

      {findOpen && (
        <QuickFind
          category={context}
          onClose={() => setFindOpen(false)}
          onOpenNote={(noteId, cat) => {
            setContext(cat);
            setView('notes');
            setJumpTo(noteId);
          }}
        />
      )}

      {view === 'notes' ? (
        <NotesView
          userId={user.id}
          category={context}
          setCategory={setContext}
          openNoteId={jumpTo}
          onOpened={() => setJumpTo(null)}
        />
      ) : view === 'calendar' ? (
        <CalendarView userId={user.id} />
      ) : (
      <div className="journal">
        <div ref={sentinelRef} className="sentinel" />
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
    </div>
  );
}
