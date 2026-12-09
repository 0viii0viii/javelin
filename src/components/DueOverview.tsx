import { addDays, dayLabel, ddayLabel, isDueUrgent } from '../lib/date';
import { toSummary } from '../lib/html';
import type { TodoView } from '../lib/types';

export function DueOverview({ items, todayStr }: { items: TodoView[]; todayStr: string }) {
  const through = addDays(todayStr, 7);
  const upcoming = items
    .flatMap((todo) =>
      todo.due_date && todo.due_date <= through ? [{ todo, due: todo.due_date }] : [],
    )
    .sort((a, b) => a.due.localeCompare(b.due));

  if (!upcoming.length) return null;

  return (
    <details className="my-2 border-b border-border">
      <summary className="cursor-pointer py-2 text-sm font-medium">
        마감 모아보기 <span className="ml-1 text-xs tabular-nums text-muted-foreground">{upcoming.length}</span>
      </summary>
      <ul className="m-0 list-none p-0 pb-2">
        {upcoming.map(({ todo, due }) => (
          <li key={todo.id}>
            <button
              type="button"
              className="flex min-h-10 w-full items-center gap-2 px-2 text-left text-sm hover:bg-accent"
              onClick={() => {
                const row = document.getElementById(`todo-${todo.id}`);
                row?.focus({ preventScroll: true });
                row?.scrollIntoView({ block: 'center' });
              }}
            >
              <span className="min-w-0 flex-1 truncate">{toSummary(todo.content, 80) || '빈 항목'}</span>
              <time dateTime={due} className="shrink-0 text-xs text-muted-foreground">{dayLabel(due)}</time>
              <span className={`min-w-11 shrink-0 text-right text-xs tabular-nums ${isDueUrgent(due, todayStr) ? 'text-destructive' : 'text-muted-foreground'}`}>
                {ddayLabel(due, todayStr)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
