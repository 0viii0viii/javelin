import { useMemo, useState } from 'react';
import { useCompletedHistory } from '../hooks/useCompletedHistory';
import { CONTEXT_LABEL, type Context } from '../lib/category';
import { dateToStr, dayLabel } from '../lib/date';
import { toChecklist, toPlainText } from '../lib/html';
import { Button } from './ui/button';
import { Sheet, SheetClose, SheetContent, SheetTrigger } from './ui/sheet';

interface Entry {
  id: string;
  text: string;
  searchable: string;
}

function normalize(text: string) {
  return text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function CompletedEntry({ text }: { text: string }) {
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'error'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('done');
    } catch {
      setCopyState('error');
    }
  }

  return (
    <li className="flex items-start gap-3 border-t border-border py-2">
      <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word text-sm">{text}</p>
      <div className="shrink-0 text-right">
        <Button onClick={copy}>{copyState === 'done' ? '복사됨' : '복사'}</Button>
        <p role="status" className={copyState === 'error' ? 'mt-1 text-xs text-destructive' : 'sr-only'}>
          {copyState === 'done' ? '클립보드에 복사했어요.' : copyState === 'error' ? '복사하지 못했어요.' : ''}
        </p>
      </div>
    </li>
  );
}

function CompletedSearchBody({ context }: { context: Context }) {
  const { history, retry } = useCompletedHistory(context);
  const [query, setQuery] = useState('');
  const [previewDate, setPreviewDate] = useState<string | null>(null);
  const needle = normalize(query);

  const byDate = useMemo(() => {
    const days = new Map<string, Entry[]>();
    if (history.status !== 'ready') return days;
    for (const record of history.records) {
      const text = toPlainText(toChecklist(record.content));
      if (!text) continue;
      const date = dateToStr(new Date(record.completed_at));
      const entries = days.get(date) ?? [];
      entries.push({ id: record.id, text, searchable: normalize(text.replace(/^- \[[ x]\] /gm, '')) });
      days.set(date, entries);
    }
    return days;
  }, [history]);

  const results = Array.from(byDate, ([date, entries]) => ({
    date,
    entries,
    matches: entries.filter((entry) => entry.searchable.includes(needle)),
  })).filter(({ matches }) => matches.length > 0);

  return (
    <>
      <label className="mb-3 block">
        <span className="sr-only">완료 기록 검색어</span>
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPreviewDate(null);
          }}
          placeholder="제목이나 체크리스트로 검색"
          className="w-full border border-input bg-background px-3 py-2 text-sm placeholder:text-faint"
        />
      </label>
      {history.status === 'loading' && <p role="status" className="text-sm text-muted-foreground">불러오는 중…</p>}
      {history.status === 'error' && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert" className="text-sm text-destructive">완료 기록을 불러오지 못했어요.</p>
          <Button onClick={retry}>다시 시도</Button>
        </div>
      )}
      {history.status === 'ready' && results.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {byDate.size === 0 ? '최근 30일 동안 완료한 항목이 없어요.' : '검색 결과가 없어요.'}
        </p>
      )}
      {results.map(({ date, entries, matches }) => {
        const preview = date === previewDate;
        const rows = preview ? entries : needle ? matches : [];
        return (
          <section key={date} className="border-b border-border">
            <div className="flex items-center justify-between gap-2 py-2">
              <h3 className="text-sm font-medium"><time dateTime={date}>{dayLabel(date)}</time></h3>
              <Button
                aria-expanded={preview}
                aria-label={`${dayLabel(date)} ${preview ? '미리보기 접기' : '미리보기'}`}
                onClick={() => setPreviewDate(preview ? null : date)}
              >
                {preview ? '미리보기 접기' : '날짜 미리보기'}
              </Button>
            </div>
            {rows.length > 0 && (
              <ul>
                {rows.map(({ id, text }) => <CompletedEntry key={id} text={text} />)}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}

/** 호출부에서 계정·공간을 key 로 줘서 조회 중 전환해도 검색과 미리보기를 함께 폐기한다. */
export function CompletedSearch({ context }: { context: Context }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button className="min-h-8 text-xs">완료 기록 검색</Button>
      </SheetTrigger>
      <SheetContent title="완료 기록 검색" className="mx-auto max-w-2xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-md font-semibold">완료 기록 검색</h2>
            <p className="text-xs text-muted-foreground">{CONTEXT_LABEL[context]} · 최근 30일</p>
          </div>
          <SheetClose asChild><Button>닫기</Button></SheetClose>
        </div>
        {open && <CompletedSearchBody context={context} />}
      </SheetContent>
    </Sheet>
  );
}
