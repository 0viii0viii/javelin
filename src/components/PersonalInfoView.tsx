import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePersonalInfo } from '../hooks/usePersonalInfo';
import type { InfoLine, PersonalInfo } from '../lib/types';

const MASK = '••••••••';

/** 저장된 값은 암호문이라 편집할 수 없다 — 카드를 고를 때 한 번 풀어 이 모양으로 들고 있는다. */
interface Draft {
  id: string;
  title: string;
  lines: InfoLine[]; // value 는 전부 평문
}

function newLine(): InfoLine {
  return { id: crypto.randomUUID(), label: '', value: '', secret: false };
}

/** 라벨만 보고도 가려야 할 값인지 — 새 줄의 기본값을 정하는 데만 쓴다. 언제든 손으로 바꾼다. */
function looksSecret(label: string): boolean {
  return /pw|비번|비밀번호|password|pin|암호|otp|보안/i.test(label);
}

export function PersonalInfoView({ userId }: { userId: string }) {
  const {
    items,
    lockState,
    error,
    setup,
    unlock,
    lock,
    add,
    update,
    remove,
    touch,
    reveal,
    sealLines,
  } = usePersonalInfo(userId);

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);

  // 제목과 라벨로만 찾는다. 값은 암호화돼 있어 애초에 찾을 수단이 없다.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((c) =>
      (c.title + ' ' + c.lines.map((l) => l.label).join(' ')).toLowerCase().includes(q),
    );
  }, [items, query]);

  const selected = items.find((c) => c.id === selectedId) ?? null;

  // 카드를 고르면 비밀 값을 풀어 편집용 사본을 만든다
  useEffect(() => {
    if (!selected) {
      setDraft(null);
      return;
    }
    let alive = true;
    void (async () => {
      const lines = await Promise.all(
        selected.lines.map(async (l) => ({ ...l, value: (await reveal(l)) ?? '' })),
      );
      if (alive) {
        setDraft({ id: selected.id, title: selected.title, lines });
        setShown(new Set());
      }
    })();
    return () => {
      alive = false;
    };
    // selected.id 로만 다시 만든다 — items 가 갱신될 때마다 풀면 편집 중 커서가 튄다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  /** 편집은 전부 여기로 모인다. 타이핑이 멈추면 잠가서 한 행으로 저장한다. */
  const edit = useCallback(
    (next: Draft) => {
      setDraft(next);
      setSaved(false);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void (async () => {
          const sealed = await sealLines(next.lines);
          if (!sealed) return; // 잠긴 사이에 저장하려 하면 그냥 넘긴다
          await update(next.id, { title: next.title, lines: sealed });
          setSaved(true);
        })();
      }, 600);
    },
    [sealLines, update],
  );

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  async function copy(line: InfoLine) {
    try {
      await navigator.clipboard.writeText(line.value);
      setCopied(line.id);
      window.setTimeout(() => setCopied(null), 1300);
      if (draft) void touch(draft.id);
    } catch {
      setCopied(null);
    }
  }

  async function handleAdd() {
    const card = await add('제목 없음');
    if (card) setSelectedId(card.id);
  }

  if (lockState === 'loading') return null;
  if (lockState === 'empty') return <LockForm mode="setup" onSubmit={setup} error={error} />;
  if (lockState === 'locked') return <LockForm mode="unlock" onSubmit={unlock} error={error} />;

  return (
    <div className="flex flex-col">
      {error && (
        <p className="my-2 border border-destructive px-3 py-2 text-sm text-destructive">{error}</p>
      )}

      <div className="flex items-center gap-2 border-b border-border py-2">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-faint">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="제목이나 라벨로 찾기"
          aria-label="개인정보 검색"
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="shrink-0 border border-input px-2 py-0.5 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground"
        >
          새 카드
        </button>
        <button
          type="button"
          onClick={() => {
            // 고른 카드의 평문이 draft 에 남아 있다 — 잠그면서 같이 버린다
            setSelectedId(null);
            lock();
          }}
          aria-label="다시 잠그기"
          className="shrink-0 p-1 text-faint hover:text-foreground"
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6">
            <rect x="4" y="10" width="16" height="11" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          </svg>
        </button>
      </div>

      <div className="grid grid-cols-3">
        {/* 목록 — 제목만. 카드가 몇 장이든 이 칸의 모양이 변하지 않는 게 이 배치의 이유다 */}
        <nav
          className={`col-span-3 border-border sm:col-span-1 sm:border-r ${
            selected ? 'hidden sm:block' : ''
          }`}
          aria-label="카드 목록"
        >
          {visible.length === 0 && (
            <p className="px-1 py-6 text-sm text-faint">
              {items.length === 0 ? '아직 비어 있습니다.' : '찾는 게 없습니다.'}
            </p>
          )}
          {visible.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-current={c.id === selectedId}
              onClick={() => setSelectedId(c.id)}
              className={`flex w-full items-baseline gap-2 border-b border-border px-1 py-2 text-left text-sm ${
                c.id === selectedId ? 'bg-muted font-medium text-foreground' : 'text-sub hover:text-foreground'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{c.title || '제목 없음'}</span>
              <span className="shrink-0 font-mono text-2xs text-faint">{c.lines.length}</span>
            </button>
          ))}
        </nav>

        {/* 상세 — 긴 값이 잘리지 않도록 넓은 쪽을 준다 */}
        <section className={`col-span-3 sm:col-span-2 ${selected ? '' : 'hidden sm:block'}`}>
          {!draft ? (
            <p className="px-4 py-6 text-sm text-faint">왼쪽에서 카드를 고르세요.</p>
          ) : (
            <CardEditor
              draft={draft}
              card={selected}
              shown={shown}
              copied={copied}
              saved={saved}
              onEdit={edit}
              onShow={setShown}
              onCopy={copy}
              onBack={() => setSelectedId(null)}
              onPin={() => selected && void update(selected.id, { pinned: !selected.pinned })}
              onDelete={() => {
                if (!selected) return;
                void remove(selected.id);
                setSelectedId(null);
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}

interface EditorProps {
  draft: Draft;
  card: PersonalInfo | null;
  shown: Set<string>;
  copied: string | null;
  saved: boolean;
  onEdit: (next: Draft) => void;
  onShow: (next: Set<string>) => void;
  onCopy: (line: InfoLine) => void;
  onBack: () => void;
  onPin: () => void;
  onDelete: () => void;
}

function CardEditor({
  draft,
  card,
  shown,
  copied,
  saved,
  onEdit,
  onShow,
  onCopy,
  onBack,
  onPin,
  onDelete,
}: EditorProps) {
  function setLine(id: string, patch: Partial<InfoLine>) {
    onEdit({ ...draft, lines: draft.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  }

  function toggleShown(id: string) {
    const next = new Set(shown);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onShow(next);
  }

  /**
   * 지금 막 비밀로 바꾼 줄은 계속 보이게 둔다.
   * 안 그러면 값을 적기도 전에 가려지고 읽기 전용이 돼서 아예 입력을 못 한다.
   * (라벨에 'PW' 를 치면 자동으로 비밀이 되는 경로에서 특히 그렇다.)
   */
  function keepVisible(id: string) {
    if (shown.has(id)) return;
    const next = new Set(shown);
    next.add(id);
    onShow(next);
  }

  return (
    <div className="flex flex-col gap-3 px-1 py-3 sm:px-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="목록으로"
          className="p-1 text-faint hover:text-foreground sm:hidden"
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <input
          type="text"
          value={draft.title}
          onChange={(e) => onEdit({ ...draft, title: e.target.value })}
          placeholder="제목"
          aria-label="카드 제목"
          className="min-w-0 flex-1 bg-transparent text-md font-semibold text-foreground outline-none placeholder:text-faint"
        />
        <button
          type="button"
          onClick={onPin}
          aria-label={card?.pinned ? '고정 해제' : '위에 고정'}
          className={`p-1 ${card?.pinned ? 'text-foreground' : 'text-control hover:text-foreground'}`}
        >
          <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
            <path d="M12 2 9 9l-7 3 7 3 3 7 3-7 7-3-7-3z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label="카드 삭제"
          className="p-1 text-control hover:text-destructive"
        >
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13" />
          </svg>
        </button>
      </div>

      <div className="flex flex-col">
        {draft.lines.map((line) => {
          const hidden = line.secret && !shown.has(line.id);
          return (
            <div key={line.id} className="flex items-center gap-2 border-t border-border py-1.5">
              <input
                type="text"
                value={line.label}
                onChange={(e) => {
                  const label = e.target.value;
                  // 라벨을 처음 적을 때만 비밀 여부를 추측한다 — 이미 값을 적었으면 건드리지 않는다
                  const guess = !line.value && looksSecret(label);
                  if (guess) keepVisible(line.id);
                  setLine(line.id, guess ? { label, secret: true } : { label });
                }}
                placeholder="라벨"
                aria-label="라벨"
                className="w-16 shrink-0 bg-transparent text-xs text-muted-foreground outline-none placeholder:text-faint"
              />
              <input
                type="text"
                value={hidden ? MASK : line.value}
                readOnly={hidden}
                onChange={(e) => setLine(line.id, { value: e.target.value })}
                placeholder="값"
                aria-label="값"
                className="min-w-0 flex-1 bg-transparent font-mono text-sm text-foreground outline-none placeholder:text-faint"
              />
              {copied === line.id && <span className="shrink-0 text-2xs text-muted-foreground">복사됨</span>}
              <button
                type="button"
                onClick={() => {
                  if (!line.secret) keepVisible(line.id);
                  setLine(line.id, { secret: !line.secret });
                }}
                aria-label={line.secret ? '비밀 해제' : '비밀로'}
                aria-pressed={line.secret}
                className={`shrink-0 p-1 ${line.secret ? 'text-foreground' : 'text-control hover:text-foreground'}`}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <rect x="4" y="10" width="16" height="11" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                </svg>
              </button>
              {line.secret && (
                <button
                  type="button"
                  onClick={() => toggleShown(line.id)}
                  aria-label={hidden ? '보기' : '가리기'}
                  className="shrink-0 p-1 text-control hover:text-foreground"
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z" />
                    <circle cx="12" cy="12" r="2.6" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                onClick={() => onCopy(line)}
                aria-label="복사"
                className="shrink-0 p-1 text-control hover:text-foreground"
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7">
                  <rect x="9" y="9" width="12" height="12" />
                  <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => onEdit({ ...draft, lines: draft.lines.filter((l) => l.id !== line.id) })}
                aria-label="줄 삭제"
                className="shrink-0 p-1 text-control-sub hover:text-destructive"
              >
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-3 border-t border-border pt-2">
        <button
          type="button"
          onClick={() => onEdit({ ...draft, lines: [...draft.lines, newLine()] })}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          + 줄 추가
        </button>
        <span className="ml-auto text-2xs text-faint">{saved ? '저장됨' : ''}</span>
      </div>
    </div>
  );
}

/** 잠금을 처음 걸 때와 풀 때는 화면이 거의 같다 — 다른 건 확인 입력칸과 경고뿐이다. */
function LockForm({
  mode,
  onSubmit,
  error,
}: {
  mode: 'setup' | 'unlock';
  onSubmit: (password: string) => Promise<boolean>;
  error: string | null;
}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const isSetup = mode === 'setup';
  const ready = password.length >= 4 && (!isSetup || password === confirm);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setFailed(false);
    // PBKDF2 60만 회는 기기에 따라 1초 가까이 걸린다 — 그동안 버튼을 잠가둔다
    const ok = await onSubmit(password);
    setBusy(false);
    if (!ok) {
      setFailed(true);
      setPassword('');
      setConfirm('');
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xs flex-col gap-3 py-16">
      <h2 className="text-md font-semibold text-foreground">
        {isSetup ? '잠금 비밀번호 정하기' : '개인정보 잠금 해제'}
      </h2>

      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="비밀번호"
        aria-label="잠금 비밀번호"
        autoFocus
        className="border-b border-input bg-transparent pb-2 font-mono text-md text-foreground outline-none placeholder:text-faint focus:border-foreground"
      />

      {isSetup && (
        <input
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="한 번 더"
          aria-label="비밀번호 확인"
          className="border-b border-input bg-transparent pb-2 font-mono text-md text-foreground outline-none placeholder:text-faint focus:border-foreground"
        />
      )}

      <button
        type="submit"
        disabled={!ready || busy}
        className="bg-primary py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
      >
        {busy ? '여는 중…' : isSetup ? '잠금 걸기' : '열기'}
      </button>

      {failed && (
        <p className="text-xs text-destructive">
          {isSetup ? '잠금을 걸지 못했습니다.' : '비밀번호가 맞지 않습니다.'}
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}

      {isSetup ? (
        // 이 경고를 작게 숨기지 않는 것은 의도다. 복구 경로가 없다는 사실은
        // 비밀번호를 정하는 이 순간에 읽혀야 한다.
        <p className="text-xs leading-relaxed text-holiday">
          잊으면 되돌릴 수 없습니다. 서버도 이 비밀번호를 모르기 때문에, 잊으면 저장한 값을
          아무도 읽을 수 없습니다.
        </p>
      ) : (
        <p className="text-xs leading-relaxed text-faint">
          앱을 켠 뒤 한 번만 묻습니다. 로그인 비밀번호와는 다른 것입니다.
        </p>
      )}
    </form>
  );
}
