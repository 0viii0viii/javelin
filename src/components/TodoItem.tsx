import {
  forwardRef,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  EMPTY_TASK_LIST,
  cleanPastedHTML,
  subtaskProgress,
  toChecklist,
  toPlainText,
  trimTrailingEmpty,
} from '../lib/html';
import { ALT_ENTER, SHIFT_ENTER } from '../lib/keys';
import { ScheduleButton } from './ScheduleButton';
import { ddayLabel, isDueUrgent, reminderLabel } from '../lib/date';
import type { RepeatRule, TodoView } from '../lib/types';
import { Tooltip } from './ui/tooltip';
import { Button } from './ui/button';

const REPEAT_LABEL: Record<RepeatRule, string> = {
  daily: '매일',
  weekdays: '평일',
  weekly: '매주',
  monthly: '매월',
};

interface Props {
  todo: TodoView;
  index: number;
  editable: boolean;
  autoFocus: boolean;
  isFocused?: boolean;
  onFocusToggle?: (id: string) => void;
  onToggle: (todo: TodoView) => void;
  onDelete: (id: string) => void;
  onSave: (id: string, html: string) => void;
  onRemind?: (id: string, iso: string | null, rule?: RepeatRule | null) => void;
  onDue?: (id: string, date: string | null) => void;
  onRepeat?: (id: string, rule: RepeatRule | null) => void;
  /** 편집 중 Enter — 바로 아래에 새 할 일을 만들고 그리로 포커스. */
  onEnter?: (id: string) => void;
  /** 빈 항목에서 Backspace — 항목을 지우고 위 항목으로 포커스. */
  onEmptyBackspace?: (id: string) => void;
  style?: CSSProperties;
  dragHandle?: ReactNode;
}

// 링크 클릭 → 시스템 브라우저로 열기 (편집/읽기 공통)
function handleLinkClick(e: MouseEvent<HTMLDivElement>) {
  const anchor = (e.target as HTMLElement).closest('a');
  const href = anchor?.getAttribute('href');
  if (href) {
    e.preventDefault();
    void openUrl(href).catch(() => window.open(href, '_blank'));
  }
}

export const TodoItem = forwardRef<HTMLLIElement, Props>(function TodoItem(
  { todo, index, editable, autoFocus, isFocused, onFocusToggle, onToggle, onDelete, onSave, onRemind, onDue, onRepeat, onEnter, onEmptyBackspace, style, dragHandle },
  ref,
) {
  const [copied, setCopied] = useState(false);
  const sub = useMemo(() => subtaskProgress(todo.content || ''), [todo.content]);
  // 체크 하나 누를 때마다 저널 전체가 재조회되어 모든 항목이 다시 그려진다 — 파싱은 한 번만.
  const staticHtml = useMemo(
    () => toChecklist(trimTrailingEmpty(todo.content)) || '<p class="ph">빈 항목</p>',
    [todo.content],
  );

  async function handleCopy() {
    const html = trimTrailingEmpty(todo.content || '');
    const text = toPlainText(html);
    if (!text) return;
    try {
      // HTML + 플레인 텍스트를 함께 넣어 붙여넣는 곳에서 리스트/서식 유지
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      } catch {
        /* 클립보드 접근 실패 시 무시 */
      }
    }
  }

  // 하위 항목이 너무 많으면 막대 대신 숫자만 (칸을 잡아먹지 않게)
  const showBar = sub.total > 0 && sub.total <= 8;

  return (
    <li
      ref={ref}
      id={editable ? `todo-${todo.id}` : undefined}
      tabIndex={editable ? -1 : undefined}
      className="group flex flex-wrap items-start gap-2.5 border-b border-border py-2.5 focus-visible:outline-1 focus-visible:outline-ring"
      style={{ '--i': index, ...style } as CSSProperties}
    >
      {dragHandle}

      <button
        type="button"
        role="checkbox"
        aria-checked={todo.done}
        aria-label="완료"
        onClick={() => onToggle(todo)}
        className="mt-0.5 grid size-4 shrink-0 cursor-pointer place-items-center border border-control text-background aria-checked:border-control aria-checked:bg-control"
      >
        {todo.done && (
          <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        )}
      </button>

      {editable ? (
        <EditableBody
          todo={todo}
          autoFocus={autoFocus}
          onSave={onSave}
          onEnter={onEnter}
          onEmptyBackspace={onEmptyBackspace}
        />
      ) : (
        <div
          className={`item-body static${todo.done ? ' is-done' : ''}`}
          onClick={handleLinkClick}
          dangerouslySetInnerHTML={{ __html: staticHtml }}
        />
      )}

      <span className="mt-0.5 flex shrink-0 items-center gap-1.5 max-sm:order-last max-sm:basis-full max-sm:pl-6">
        {sub.total > 0 && (
          <Tooltip label="하위 항목 진행도">
            <span className="flex items-center gap-1.5">
              {showBar && (
                <span className="flex gap-px">
                  {Array.from({ length: sub.total }, (_, i) => (
                    <span
                      key={i}
                      className={`h-1 w-2.5 ${i < sub.done ? 'bg-foreground' : 'bg-input'}`}
                    />
                  ))}
                </span>
              )}
              <span className="text-2xs tabular-nums text-faint">
                {sub.done}/{sub.total}
              </span>
            </span>
          </Tooltip>
        )}

        {todo.carried_over && (
          <Tooltip label={`원래 날짜: ${todo.target_date}`}>
            <span className="border border-destructive px-1.5 py-px text-2xs tracking-wide text-destructive">
              이월
            </span>
          </Tooltip>
        )}

        {todo.due_date && (
          <Tooltip label={`마감: ${todo.due_date}`}>
            <span
              className={`px-1.5 py-px text-2xs tabular-nums tracking-wide ${
                isDueUrgent(todo.due_date)
                  ? 'border border-destructive text-destructive'
                  : 'border border-rule text-muted-foreground'
              }`}
            >
              {ddayLabel(todo.due_date)}
            </span>
          </Tooltip>
        )}

        {todo.repeat && (
          <Tooltip label="반복">
            <span className="border border-rule px-1.5 py-px text-2xs tracking-wide text-muted-foreground">
              {REPEAT_LABEL[todo.repeat]}
            </span>
          </Tooltip>
        )}

        {todo.remind_at && !todo.done && (
          <Tooltip label="알림">
            <span className="text-2xs tabular-nums text-faint">
              {reminderLabel(todo.remind_at, todo.remind_rule)}
            </span>
          </Tooltip>
        )}
      </span>

      {onFocusToggle && (
        <Tooltip label={isFocused ? '오늘 집중에서 빼기' : '오늘 집중에 넣기'}>
          <Button
            variant="icon"
            className="mt-0.5 aria-pressed:text-foreground max-sm:size-8"
            aria-label="집중 항목"
            aria-pressed={isFocused}
            onClick={() => onFocusToggle(todo.id)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <circle cx="12" cy="12" r="8" />
              <circle cx="12" cy="12" r="3" fill={isFocused ? 'currentColor' : 'none'} />
            </svg>
          </Button>
        </Tooltip>
      )}

      <span className="mt-0.5 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {onRemind && onDue && onRepeat && !todo.done && (
          <ScheduleButton
            remindAt={todo.remind_at}
            remindRule={todo.remind_rule}
            dueDate={todo.due_date}
            repeat={todo.repeat}
            onRemind={(iso, rule) => onRemind(todo.id, iso, rule ?? null)}
            onDue={(d) => onDue(todo.id, d)}
            onRepeat={(r) => onRepeat(todo.id, r)}
          />
        )}

        <Tooltip label={copied ? '복사됨' : '복사'}>
        <Button
          variant="icon"
          className="max-sm:hidden"
          aria-label={copied ? '복사됨' : '복사'}
          onClick={handleCopy}
        >
          {copied ? (
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="9" width="11" height="11" />
              <path d="M5 15V5a2 2 0 0 1 2-2h10" />
            </svg>
          )}
        </Button>
        </Tooltip>

        <Button
          variant="icon"
          className="hover:text-destructive"
          aria-label="삭제"
          onClick={() => onDelete(todo.id)}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </Button>
      </span>
    </li>
  );
});

/** 커서가 놓인 하위 항목의 깊이. 하위 항목 밖이면 -1. */
function taskItemDepth(ed: Editor): number {
  const { $from } = ed.state.selection;
  for (let d = $from.depth; d > 0; d -= 1) {
    if ($from.node(d).type.name === 'taskItem') return d;
  }
  return -1;
}

function isCurrentTaskEmpty(ed: Editor): boolean {
  const d = taskItemDepth(ed);
  return d !== -1 && !ed.state.selection.$from.node(d).textContent.trim();
}

/** 빈 하위 항목을 걷어낸다. 마지막 하나였다면 체크리스트째 사라진다. */
function removeCurrentTaskItem(ed: Editor) {
  const d = taskItemDepth(ed);
  if (d === -1) return;
  const { $from } = ed.state.selection;
  ed.chain().focus().deleteRange({ from: $from.before(d), to: $from.after(d) }).run();
}

/**
 * 하위 항목 하나 추가.
 * 하위에서 눌렀으면 그 자리에서 쪼개고, 제목에서 눌렀으면 목록 맨 뒤에 붙인다(없으면 만든다).
 */
function addSubtask(ed: Editor) {
  if (ed.isActive('taskItem')) {
    ed.chain().focus().splitListItem('taskItem').run();
    return;
  }
  const last = ed.state.doc.lastChild;
  if (last?.type.name === 'taskList') {
    // 이미 끝이 빈 항목이면 새로 만들지 않고 거기로 커서만 옮긴다
    ed.chain().focus('end').run();
    if (!isCurrentTaskEmpty(ed)) ed.chain().focus().splitListItem('taskItem').run();
    return;
  }
  ed.chain().focus('end').insertContent(EMPTY_TASK_LIST).run();
  // insertContent 는 커서를 삽입한 내용 '뒤'에 두므로, 방금 만든 빈 항목 안으로 직접 옮긴다
  let pos = -1;
  ed.state.doc.descendants((node, p) => {
    if (node.type.name === 'taskItem') pos = p;
    return true;
  });
  if (pos >= 0) ed.chain().focus().setTextSelection(pos + 2).run();
}

function EditableBody({
  todo,
  autoFocus,
  onSave,
  onEnter,
  onEmptyBackspace,
}: {
  todo: TodoView;
  autoFocus: boolean;
  onSave: (id: string, html: string) => void;
  onEnter?: (id: string) => void;
  onEmptyBackspace?: (id: string) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const editorRef = useRef<ReturnType<typeof useEditor> | null>(null);
  /**
   * 서버와 마지막으로 맞춘 본문 — '내가 고쳤는지'와 '서버가 바뀌었는지'를 가리는 기준.
   * 반드시 **에디터가 직렬화한 형태**로 담는다. toChecklist 가 만든 문자열과 TipTap 의 출력은
   * 속성 순서 같은 표기가 달라서, 그대로 비교하면 고치지 않아도 매번 다르다고 나온다.
   */
  const synced = useRef('');

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: 'noopener noreferrer' },
      }),
      Placeholder.configure({
        includeChildren: true, // 하위 항목 안쪽까지 안내 문구를 띄우려면 필요
        placeholder: ({ editor, pos }) => {
          const $pos = editor.state.doc.resolve(pos);
          for (let d = $pos.depth; d > 0; d -= 1) {
            if ($pos.node(d).type.name === 'taskItem') return `하위 할 일  (${ALT_ENTER} 줄바꿈)`;
          }
          return `할 일을 적어보세요…  (${SHIFT_ENTER} 하위 항목)`;
        },
      }),
    ],
    content: toChecklist(trimTrailingEmpty(todo.content || '')),
    // 맞춤법/오타 빨간 줄 끄기
    editorProps: {
      attributes: {
        spellcheck: 'false',
        autocorrect: 'off',
        autocapitalize: 'off',
      },
      // 붙여넣기로 빈 줄이 딸려 오는 걸 막는다 (워드·독스·브라우저가 흔히 그런다)
      transformPastedHTML: cleanPastedHTML,
      /*
       * 본문을 끌어서 복사할 때의 평문.
       * 직접 주지 않으면 ProseMirror 는 블록 사이를 빈 줄(`\n\n`)로 잇는다.
       * 본문이 '제목 문단 + 체크리스트(ul > li > p)' 구조라 경계마다 빈 줄이 끼고,
       * 선택 범위의 양 끝이 열려 있으면 위아래로도 붙는다. 한 줄(`\n`)로 잇고 앞뒤는 걷어낸다.
       * (중간의 빈 문단은 의도한 간격일 수 있어 한 줄까지는 남긴다 — trimTrailingEmpty 와 같은 기준)
       */
      clipboardTextSerializer: (slice) =>
        slice.content
          .textBetween(0, slice.content.size, '\n', (leaf) =>
            leaf.type.name === 'hardBreak' ? '\n' : '',
          )
          .replace(/\n{3,}/g, '\n\n')
          .replace(/^\n+/, '')
          .replace(/\n+$/, ''),
      // 키보드 흐름
      //   제목에서  Enter = 다음 할 일 · Shift+Enter = 하위 항목 추가
      //   하위에서  Enter = 다음 하위 항목 · 빈 하위에서 Enter = 목록을 빠져나가 다음 할 일
      //   어디서나  Alt(⌥)+Enter = 한 줄 내리기
      //   (Shift+Enter 를 하위 항목에 썼으므로 '진짜 줄바꿈' 자리를 따로 남겨둔다)
      handleKeyDown: (_view, event) => {
        const ed = editorRef.current;
        // 한글 조합 중의 Enter 는 '조합 확정'이므로 절대 가로채면 안 된다
        if (event.isComposing || event.keyCode === 229) return false;
        if (!ed) return false;

        const inTask = ed.isActive('taskItem');

        if (event.key === 'Enter' && event.altKey) {
          event.preventDefault();
          ed.chain().focus().setHardBreak().run();
          return true;
        }

        if (event.key === 'Enter' && event.shiftKey && !ed.isActive('codeBlock')) {
          if (ed.isEmpty) return true; // 제목도 없는데 하위부터 만들지 않는다
          event.preventDefault();
          addSubtask(ed);
          return true;
        }

        if (event.key === 'Enter' && !event.shiftKey && onEnter) {
          // 목록·코드블록 안에서는 기본 동작(다음 줄/다음 항목) 유지
          if (ed.isActive('listItem') || ed.isActive('codeBlock')) return false;
          if (inTask) {
            // 다 적고 빈 하위 항목에서 한 번 더 Enter → 목록을 닫고 다음 할 일로 넘어간다
            if (!isCurrentTaskEmpty(ed)) return false;
            event.preventDefault();
            removeCurrentTaskItem(ed);
            onEnter(todo.id);
            return true;
          }
          if (ed.isEmpty) return true; // 빈 항목에서 또 만들지 않는다
          event.preventDefault();
          onEnter(todo.id);
          return true;
        }

        if (event.key === 'Backspace' && onEmptyBackspace && ed.isEmpty) {
          event.preventDefault();
          onEmptyBackspace(todo.id);
          return true;
        }
        return false;
      },
    },
    autofocus: autoFocus ? 'end' : false,
    onUpdate: ({ editor }) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const html = trimTrailingEmpty(editor.getHTML());
        synced.current = html;
        onSave(todo.id, html);
      }, 700);
    },
    onBlur: ({ editor }) => {
      clearTimeout(timer.current);
      const trimmed = trimTrailingEmpty(editor.getHTML());
      // 고친 게 없으면 저장하지 않는다 — 안 그러면 그냥 클릭했다 나가는 것만으로도
      // 다른 기기가 방금 바꾼 내용을 이 창의 낡은 본문으로 덮어쓴다.
      if (trimmed !== synced.current) {
        synced.current = trimmed;
        onSave(todo.id, trimmed);
      }
      // 포커스가 빠지면 화면 에디터에서도 끝의 빈 줄을 즉시 제거
      if (trimmed !== editor.getHTML()) {
        editor.commands.setContent(trimmed, { emitUpdate: false });
      }
    },
  });

  editorRef.current = editor;

  /**
   * 기준선 잡기 (마운트 1회).
   * 예전에 여러 줄로 적어둔 본문은 toChecklist 로 모양이 바뀌므로, 그 결과를 한 번 저장해
   * 서버도 같은 형태가 되게 한다. 안 그러면 매 blur 마다 '고쳤다'고 판단해 저장이 나간다.
   */
  useEffect(() => {
    if (!editor) return;
    const normalized = trimTrailingEmpty(editor.getHTML());
    synced.current = normalized;
    if (normalized !== trimTrailingEmpty(todo.content || '')) onSave(todo.id, normalized);
    // 마운트 때 한 번만 — todo.content 변화는 아래 effect 가 맡는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  /**
   * 서버에서 새로 받은 본문을 에디터에 반영한다.
   * useEditor 의 content 는 최초 한 번만 읽히는데, DaySection 이 항목을 id 로 key 하므로
   * 재조회가 일어나도 이 인스턴스는 그대로 살아 있다 → 그냥 두면 화면이 낡은 채로 남고,
   * 그 상태에서 blur 하면 다른 기기가 방금 바꾼 내용을 낡은 본문으로 덮어쓴다.
   * 편집 중(포커스 상태)에는 커서가 튀므로 건드리지 않는다 — 그 경우는 last-write-wins.
   */
  useEffect(() => {
    if (!editor || !synced.current) return;
    const incoming = trimTrailingEmpty(todo.content || '');
    if (incoming === synced.current) return; // 내가 저장한 게 돌아온 것
    if (editor.isFocused) return;
    editor.commands.setContent(toChecklist(incoming), { emitUpdate: false });
    synced.current = trimTrailingEmpty(editor.getHTML());
  }, [todo.content, editor]);

  // 새로 만들어진 항목뿐 아니라 '지우고 위로 이동'한 경우에도 커서를 옮긴다
  useEffect(() => {
    if (!autoFocus || !editor) return;
    editor.commands.focus('end', { scrollIntoView: false });
    const frame = requestAnimationFrame(() => {
      // 브라우저의 스크롤 여백을 적용해 새 입력이 모바일 하단 탭바에 가리지 않게 한다.
      if (!editor.isDestroyed && editor.isFocused) {
        editor.view.dom.scrollIntoView({ block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [autoFocus, editor]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className="item-body" onClick={handleLinkClick}>
      <EditorContent editor={editor} />
    </div>
  );
}
