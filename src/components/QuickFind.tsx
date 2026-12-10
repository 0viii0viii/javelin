import { useId, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { CONTEXT_LABEL, type Context } from '../lib/category';
import { dayLabel } from '../lib/date';
import { normalizeSearchText, todoSearchFields } from '../lib/html';
import type { TodoView } from '../lib/types';
import { CompletedSearch } from './CompletedSearch';
import { Button } from './ui/button';
import { Sheet, SheetClose, SheetContent, SheetTrigger } from './ui/sheet';

interface Props {
  context: Context;
  items: TodoView[];
  narrow: boolean;
  onOpen: () => void;
  onChoose: (id: string) => void;
}

function IncompleteSearch({ items, needle, resultsRef, onChoose }: {
  items: TodoView[];
  needle: string;
  resultsRef: Ref<HTMLUListElement>;
  onChoose: (id: string) => void;
}) {
  const { entries, titleCounts } = useMemo(() => {
    const titleCounts = new Map<string, number>();
    // 저널과 같은 순서라 제목과 날짜가 모두 같은 행도 위치로 구분할 수 있다.
    const ordered = [...items.filter((todo) => todo.repeat), ...items.filter((todo) => !todo.repeat)];
    const entries = ordered.flatMap((todo, index) => {
      const { title, checklist } = todoSearchFields(todo.content);
      const titleKey = normalizeSearchText(title);
      if (!titleKey && !checklist.length) return [];
      titleCounts.set(titleKey, (titleCounts.get(titleKey) ?? 0) + 1);
      return [{
        todo, index, title, titleKey,
        checklist: checklist.map((text) => ({ text, key: normalizeSearchText(text) })),
      }];
    });
    return { entries, titleCounts };
  }, [items]);

  const results = entries.flatMap((entry) => {
    const match = needle && entry.checklist.find(({ key }) => key.includes(needle));
    if (!entry.titleKey.includes(needle) && !match) return [];
    return [{ ...entry, detail: (match || entry.checklist[0])?.text }];
  });

  if (!results.length) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {needle ? '검색 결과가 없어요.' : '찾을 수 있는 미완료 할 일이 없어요.'}
      </p>
    );
  }

  return (
    <ul ref={resultsRef} aria-label="미완료 검색 결과" className="m-0 list-none p-0">
      {results.map(({ todo, index, title, titleKey, detail }) => (
        <li key={todo.id} className="border-b border-border">
          <button
            type="button"
            className="block min-h-11 w-full px-2 py-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-1 focus-visible:outline-ring"
            onClick={() => onChoose(todo.id)}
          >
            <span className="block wrap-anywhere text-sm font-medium">{title || '제목 없는 할 일'}</span>
            {detail && <span className="block wrap-anywhere text-xs text-muted-foreground">{detail}</span>}
            <span className="block text-xs text-muted-foreground">
              {(titleCounts.get(titleKey) ?? 0) > 1 && `오늘 목록 ${index + 1}번째 · `}
              <time dateTime={todo.target_date}>{dayLabel(todo.target_date)}</time>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function QuickFind({ context, items, narrow, onOpen, onChoose }: Props) {
  const [open, setOpen] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [query, setQuery] = useState('');
  const [previewDate, setPreviewDate] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLUListElement>(null);
  const focusSearch = useRef(false);
  const composing = useRef(false);
  const destination = useRef<string | null>(null);
  const needle = normalizeSearchText(query);
  const keyboardHintId = useId();

  function changeOpen(next: boolean) {
    if (next) {
      onOpen();
      destination.current = null;
      composing.current = false;
      setCompleted(false);
      setQuery('');
      setPreviewDate(null);
    }
    setOpen(next);
  }

  function moveResultFocus(event: KeyboardEvent) {
    if (!open || completed || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

    const buttons = Array.from(resultsRef.current?.querySelectorAll('button') ?? []);
    const index = buttons.findIndex((button) => button === event.target);
    if (event.target !== searchRef.current && index === -1) return;
    const next = event.key === 'ArrowDown'
      ? buttons[index + 1]
      : index === 0 ? searchRef.current : buttons[index - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  function choose(id: string) {
    if (!open) return;
    destination.current = id;
    onChoose(id);
    setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetTrigger asChild>
        <Button
          ref={triggerRef}
          className="min-h-8 text-xs"
          onClick={(event) => { focusSearch.current = !narrow || event.detail === 0; }}
        >
          빠른 찾기
        </Button>
      </SheetTrigger>
      <SheetContent
        title="빠른 찾기"
        className="mx-auto max-w-2xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (focusSearch.current ? searchRef.current : closeRef.current)?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (composing.current || event.isComposing || event.keyCode === 229) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          if (!destination.current || !triggerRef.current?.isConnected) return;
          const row = document.getElementById(`todo-${destination.current}`);
          destination.current = null;
          if (!row) return;
          // 닫히는 동안은 Radix가 시트 안에 포커스를 가두므로 복귀 시점에 원본으로 보낸다.
          event.preventDefault();
          row.focus({ preventScroll: true });
          row.scrollIntoView({ block: 'center' });
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-md font-semibold">빠른 찾기</h2>
            <p className="text-xs text-muted-foreground">{CONTEXT_LABEL[context]}</p>
          </div>
          <SheetClose asChild><Button ref={closeRef}>닫기</Button></SheetClose>
        </div>
        <div onKeyDown={moveResultFocus}>
          <label className="mb-2 block">
            <span className="sr-only">할 일 검색어</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              aria-describedby={completed ? undefined : keyboardHintId}
              onChange={(event) => {
                setQuery(event.target.value);
                setPreviewDate(null);
              }}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={() => { composing.current = false; }}
              placeholder="제목이나 체크리스트로 검색"
              className="w-full border border-input bg-background px-3 py-2 text-sm placeholder:text-faint"
            />
          </label>
          <div role="group" aria-label="검색 범위" className="mb-3 flex flex-wrap gap-1">
            <Button selected={!completed} aria-pressed={!completed} onClick={() => setCompleted(false)}>미완료</Button>
            <Button selected={completed} aria-pressed={completed} onClick={() => setCompleted(true)}>완료 기록 · 최근 30일</Button>
          </div>
          {completed ? (
            open && (
              <CompletedSearch context={context} needle={needle} previewDate={previewDate} setPreviewDate={setPreviewDate} />
            )
          ) : (
            <>
              <p id={keyboardHintId} className="mb-1 text-xs text-muted-foreground">↑↓로 선택, Enter로 원본 이동</p>
              {/* 검색창의 Enter는 한글 조합 확정에 쓰이므로 이동은 결과 버튼에서만 받는다. */}
              <IncompleteSearch items={items} needle={needle} resultsRef={resultsRef} onChoose={choose} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
