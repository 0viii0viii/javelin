import { useState, type Ref } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { dayLabel, relativeLabel } from '../lib/date';
import type { DaySection as DaySectionData } from '../hooks/useJournal';
import type { RepeatRule, TodoView } from '../lib/types';
import { TodoItem } from './TodoItem';
import { DueOverview } from './DueOverview';

interface Props {
  section: DaySectionData;
  isToday: boolean;
  todayStr: string;
  focusId: string | null;
  ref?: Ref<HTMLElement>;
  headingRef?: Ref<HTMLHeadingElement>;
  todayFocus?: { ids: ReadonlySet<string>; only: boolean; onToggle: (id: string) => void };
  onAdd: () => void;
  onToggle: (todo: TodoView) => void;
  onDelete: (id: string) => void;
  onSave: (id: string, html: string) => void;
  onReorder: (orderedIds: string[]) => void;
  onRemind: (id: string, iso: string | null, rule?: RepeatRule | null) => void;
  onDue: (id: string, date: string | null) => void;
  onRepeat: (id: string, rule: RepeatRule | null) => void;
  onEnter: (afterId: string) => void;
  onEmptyBackspace: (id: string, prevId: string | undefined) => void;
}

interface RowProps {
  todo: TodoView;
  index: number;
  autoFocus: boolean;
  sortable: boolean;
  isFocused?: boolean;
  onFocusToggle?: (id: string) => void;
  onToggle: (todo: TodoView) => void;
  onDelete: (id: string) => void;
  onSave: (id: string, html: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onRemind: (id: string, iso: string | null, rule?: RepeatRule | null) => void;
  onDue: (id: string, date: string | null) => void;
  onRepeat: (id: string, rule: RepeatRule | null) => void;
  onEnter: (afterId: string) => void;
  onEmptyBackspace: (id: string) => void;
}

const dragIcon = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden>
    <circle cx="9" cy="6" r="1.6" />
    <circle cx="15" cy="6" r="1.6" />
    <circle cx="9" cy="12" r="1.6" />
    <circle cx="15" cy="12" r="1.6" />
    <circle cx="9" cy="18" r="1.6" />
    <circle cx="15" cy="18" r="1.6" />
  </svg>
);

function SortableTodoItem({ onMove, sortable, ...props }: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.todo.id,
    disabled: !sortable,
  });
  // 등장 애니메이션(rise)은 opacity:0 으로 시작 → 애니를 끄면 투명해지므로 opacity 를 되돌린다.
  // 드래그 중 원본은 흐린 자리표시만 하고, 실제 프리뷰는 DragOverlay 가 렌더한다.
  const style = {
    transform: CSS.Transform.toString(transform) ?? 'none',
    transition,
    animation: 'none',
    opacity: isDragging ? 0.25 : 1,
  };
  const handle = (
    <button
      type="button"
      className="mt-0.5 -ml-6 grid size-5 shrink-0 cursor-grab place-items-center text-input opacity-0 transition-opacity group-hover:opacity-100 hover:text-faint focus-visible:opacity-100 active:cursor-grabbing"
      aria-label="순서 변경 (방향키로 이동)"
      title="드래그 또는 ↑↓ 방향키로 이동"
      {...attributes}
      {...listeners}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          onMove(props.todo.id, -1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onMove(props.todo.id, 1);
        }
      }}
    >
      {dragIcon}
    </button>
  );
  return <TodoItem ref={setNodeRef} style={style} dragHandle={sortable ? handle : undefined} editable {...props} />;
}

export function DaySection({
  section,
  isToday,
  todayStr,
  focusId,
  ref,
  headingRef,
  todayFocus,
  onAdd,
  onToggle,
  onDelete,
  onSave,
  onReorder,
  onRemind,
  onDue,
  onRepeat,
  onEnter,
  onEmptyBackspace,
}: Props) {
  const rel = relativeLabel(section.dateStr, todayStr);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [activeId, setActiveId] = useState<string | null>(null);

  const focusOnly = todayFocus?.only ?? false;
  const open = section.items.filter((t) => !t.done && (!focusOnly || todayFocus?.ids.has(t.id)));
  const completed = focusOnly ? [] : section.items.filter((t) => t.done);

  // 루틴(반복)을 위로 모은다. 매일 하는 일이라 목록에서 자리를 고정해두는 편이 찾기 쉽다.
  const routines = open.filter((t) => t.repeat);
  const others = open.filter((t) => !t.repeat);
  const incomplete = [...routines, ...others];
  const activeTodo = activeId ? incomplete.find((t) => t.id === activeId) : undefined;

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  /** 그룹 안에서만 순서를 바꾸고, 저장은 항상 '루틴 먼저' 순서로 합쳐서 보낸다. */
  function reorderWithin(group: 'routine' | 'other', from: string, to: string) {
    // 필터에 보이는 일부 행으로 전체 목록의 순서를 바꾸지 않는다.
    if (focusOnly) return;
    const list = group === 'routine' ? routines : others;
    const ids = list.map((t) => t.id);
    const oldIndex = ids.indexOf(from);
    const newIndex = ids.indexOf(to);
    if (oldIndex === -1 || newIndex === -1) return;
    const moved = arrayMove(ids, oldIndex, newIndex);
    onReorder(
      group === 'routine'
        ? [...moved, ...others.map((t) => t.id)]
        : [...routines.map((t) => t.id), ...moved],
    );
  }

  function handleDragEnd(group: 'routine' | 'other') {
    return (event: DragEndEvent) => {
      setActiveId(null);
      const { active, over } = event;
      if (over && active.id !== over.id) reorderWithin(group, String(active.id), String(over.id));
    };
  }

  // 방향키 이동 (핸들에 포커스한 상태) — 같은 그룹 안에서만
  function moveItem(id: string, dir: -1 | 1) {
    const group = routines.some((t) => t.id === id) ? 'routine' : 'other';
    const list = group === 'routine' ? routines : others;
    const ids = list.map((t) => t.id);
    const idx = ids.indexOf(id);
    const next = idx + dir;
    if (idx === -1 || next < 0 || next >= ids.length) return;
    reorderWithin(group, id, ids[next]);
  }

  /** 한 그룹을 드래그 가능한 목록으로 그린다. */
  function renderGroup(group: 'routine' | 'other', list: typeof open, offset: number) {
    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd(group)}
        onDragCancel={() => setActiveId(null)}
      >
        <SortableContext items={list.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <ul className="m-0 list-none p-0">
            {list.map((t, i) => (
              <SortableTodoItem
                key={t.id}
                todo={t}
                index={offset + i}
                autoFocus={t.id === focusId}
                sortable={!focusOnly}
                isFocused={todayFocus?.ids.has(t.id)}
                onFocusToggle={todayFocus?.onToggle}
                onToggle={onToggle}
                onDelete={onDelete}
                onSave={onSave}
                onMove={moveItem}
                onRemind={onRemind}
                onDue={onDue}
                onRepeat={onRepeat}
                onEnter={onEnter}
                onEmptyBackspace={(id) => onEmptyBackspace(id, list[i - 1]?.id)}
              />
            ))}
          </ul>
        </SortableContext>
        <DragOverlay>
          {activeTodo && list.some((t) => t.id === activeTodo.id) ? (
            <ul className="m-0 list-none bg-background p-0 opacity-95">
              <TodoItem
                todo={activeTodo}
                index={0}
                editable={false}
                autoFocus={false}
                onToggle={() => {}}
                onDelete={() => {}}
                onSave={() => {}}
              />
            </ul>
          ) : null}
        </DragOverlay>
      </DndContext>
    );
  }

  return (
    <section
      ref={ref}
      className={isToday
        ? 'min-h-[calc(100dvh-var(--journal-header-height,0px)-var(--sab)-4rem)] sm:min-h-[calc(100dvh-var(--journal-header-height,0px)-var(--sab))]'
        : undefined}
    >
      <header
        className={
          isToday
            ? 'mb-0.5 flex items-baseline gap-2.5 border-b border-foreground pt-1 pb-1.5'
            : 'flex items-baseline gap-2 pt-5 pb-1'
        }
      >
        <h2
          ref={headingRef}
          tabIndex={isToday ? -1 : undefined}
          className={
            isToday
              ? 'text-md font-semibold tabular-nums focus:outline focus:outline-offset-2 focus:outline-ring'
              : 'text-xs tabular-nums tracking-wide text-faint'
          }
        >
          {dayLabel(section.dateStr)}
          {isToday && <span className="sr-only"> 오늘</span>}
        </h2>
        {rel && (
          <span className={isToday ? 'text-xs text-muted-foreground' : 'text-xs text-control'}>
            {rel}
          </span>
        )}
        <span className="flex-1" />
        {isToday && open.length > 0 && (
          <span className="text-xs tabular-nums text-faint">{open.length} 남음</span>
        )}
      </header>

      {isToday ? (
        <>
          <p className="my-2 text-xs text-muted-foreground">
            과녁으로 고른 일은 이 기기에만 저장되며 다음 날 초기화돼요.
          </p>
          <DueOverview items={open} todayStr={todayStr} />

          {focusOnly && open.length === 0 && (
            <p className="my-4 text-sm text-muted-foreground">
              아직 집중할 일이 없어요. 오늘 집중을 끄고 목록에서 골라보세요.
            </p>
          )}

          {routines.length > 0 && (
            <>
              <p className="m-0 flex items-center gap-1.5 pt-3 pb-1 text-2xs tracking-wide text-faint">
                <span aria-hidden="true">↻</span> 루틴
              </p>
              {renderGroup('routine', routines, 0)}
            </>
          )}

          {routines.length > 0 && others.length > 0 && <div className="h-3" />}

          {renderGroup('other', others, routines.length)}

          {completed.length > 0 && (
            <ul className="m-0 list-none p-0">
              {completed.map((t, i) => (
                <TodoItem
                  key={t.id}
                  todo={t}
                  index={incomplete.length + i}
                  editable={false}
                  autoFocus={false}
                  onToggle={onToggle}
                  onDelete={onDelete}
                  onSave={onSave}
                />
              ))}
            </ul>
          )}

          <button
            type="button"
            className="flex w-full items-center gap-2.5 py-2.5 text-left text-base text-control hover:text-muted-foreground"
            onClick={onAdd}
          >
            <span className="size-4 shrink-0 border border-dashed border-rule" />
            한 줄 적기
          </button>
        </>
      ) : (
        section.items.length > 0 && (
          <ul className="m-0 list-none p-0">
            {section.items.map((t, i) => (
              <TodoItem
                key={t.id}
                todo={t}
                index={i}
                editable={false}
                autoFocus={false}
                onToggle={onToggle}
                onDelete={onDelete}
                onSave={onSave}
              />
            ))}
          </ul>
        )
      )}
    </section>
  );
}
