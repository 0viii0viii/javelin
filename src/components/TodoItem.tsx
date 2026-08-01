import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import { openUrl } from '@tauri-apps/plugin-opener';
import { trimTrailingEmpty } from '../lib/html';
import { ScheduleButton } from './ScheduleButton';
import { ddayLabel, isDueUrgent, reminderLabel } from '../lib/date';
import type { RepeatRule, TodoView } from '../lib/types';

interface Props {
  todo: TodoView;
  index: number;
  editable: boolean;
  autoFocus: boolean;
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
  { todo, index, editable, autoFocus, onToggle, onDelete, onSave, onRemind, onDue, onRepeat, onEnter, onEmptyBackspace, style, dragHandle },
  ref,
) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const html = trimTrailingEmpty(todo.content || '');
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const text = (tmp.textContent || '').trim();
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

  return (
    <li
      ref={ref}
      className={`item${todo.done ? ' done' : ''}`}
      style={{ '--i': index, ...style } as CSSProperties}
    >
      {dragHandle}
      <input type="checkbox" checked={todo.done} onChange={() => onToggle(todo)} aria-label="완료" />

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
          className="item-body"
          onClick={handleLinkClick}
          dangerouslySetInnerHTML={{
            __html: trimTrailingEmpty(todo.content) || '<p class="ph">빈 항목</p>',
          }}
        />
      )}

      <span className="item-badges">
        {todo.carried_over && (
          <span className="badge" title={`원래 날짜: ${todo.target_date}`}>이월</span>
        )}

        {todo.repeat && <span className="badge repeat" title="반복 항목">↻</span>}

        {todo.due_date && (
          <span
            className={`badge due${isDueUrgent(todo.due_date) ? ' urgent' : ''}`}
            title={`마감: ${todo.due_date}`}
          >
            {ddayLabel(todo.due_date)}
          </span>
        )}

        {todo.remind_at && !todo.done && (
          <span className="badge remind" title="알림">
            {reminderLabel(todo.remind_at, todo.remind_rule)}
          </span>
        )}
      </span>

      <span className="item-actions">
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

      <button
        type="button"
        className={`act copy${copied ? ' copied' : ''}`}
        aria-label={copied ? '복사됨' : '복사'}
        title={copied ? '복사됨' : '복사'}
        onClick={handleCopy}
      >
        {copied ? (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15V5a2 2 0 0 1 2-2h10" />
          </svg>
        )}
      </button>

      <button type="button" className="act del" aria-label="삭제" onClick={() => onDelete(todo.id)}>
        ×
      </button>
      </span>
    </li>
  );
});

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

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: 'noopener noreferrer' },
      }),
      Placeholder.configure({ placeholder: '할 일을 적어보세요…  (URL 은 자동 링크)' }),
    ],
    content: trimTrailingEmpty(todo.content || ''),
    // 맞춤법/오타 빨간 줄 끄기
    editorProps: {
      attributes: {
        spellcheck: 'false',
        autocorrect: 'off',
        autocapitalize: 'off',
      },
      // 키보드만으로 연달아 적기: Enter = 다음 할 일, Shift+Enter = 줄바꿈
      handleKeyDown: (_view, event) => {
        const ed = editorRef.current;
        // 한글 조합 중의 Enter 는 '조합 확정'이므로 절대 가로채면 안 된다
        if (event.isComposing || event.keyCode === 229) return false;

        if (event.key === 'Enter' && !event.shiftKey && onEnter) {
          // 목록·코드블록 안에서는 기본 동작(다음 줄/다음 항목) 유지
          if (ed?.isActive('listItem') || ed?.isActive('codeBlock')) return false;
          if (ed?.isEmpty) return true; // 빈 항목에서 또 만들지 않는다
          event.preventDefault();
          onEnter(todo.id);
          return true;
        }

        if (event.key === 'Backspace' && onEmptyBackspace && ed?.isEmpty) {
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
      const html = trimTrailingEmpty(editor.getHTML());
      timer.current = setTimeout(() => onSave(todo.id, html), 700);
    },
    onBlur: ({ editor }) => {
      clearTimeout(timer.current);
      const trimmed = trimTrailingEmpty(editor.getHTML());
      onSave(todo.id, trimmed);
      // 포커스가 빠지면 화면 에디터에서도 끝의 빈 줄을 즉시 제거
      if (trimmed !== editor.getHTML()) {
        editor.commands.setContent(trimmed, { emitUpdate: false });
      }
    },
  });

  editorRef.current = editor;

  // 새로 만들어진 항목뿐 아니라 '지우고 위로 이동'한 경우에도 커서를 옮긴다
  useEffect(() => {
    if (autoFocus && editor) editor.commands.focus('end');
  }, [autoFocus, editor]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className="item-body" onClick={handleLinkClick}>
      <EditorContent editor={editor} className="editor" />
    </div>
  );
}
