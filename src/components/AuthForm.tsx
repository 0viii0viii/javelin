import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

type Mode = 'signin' | 'signup';

export function AuthForm() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const { error } =
      mode === 'signin'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });

    if (error) {
      setError(error.message);
    } else if (mode === 'signup') {
      // 이메일 확인이 켜져 있으면 세션이 바로 생기지 않을 수 있음
      setNotice('가입 완료. 이메일 확인이 필요할 수 있어요. 로그인해 주세요.');
      setMode('signin');
    }
    setBusy(false);
  }

  return (
    // 문서가 스크롤하지 않으므로(theme.css 의 body overflow) 넘칠 수 있는 화면은 자기 컨테이너로 스크롤한다
    <div className="h-dvh overflow-y-auto font-sans">
    <form className="relative mx-auto flex min-h-full max-w-xs flex-col justify-center gap-2 px-6" onSubmit={handleSubmit}>
      {/* 로그인 화면에는 LNB 가 없다 — 타이틀바를 없앤 창을 끌 자리를 여기서 따로 준다 */}
      <div data-tauri-drag-region className="fixed inset-x-0 top-0 h-[var(--titlebar)]" />
      {/* 마크는 아이콘 파일이 아니라 여기 직접 그린다 — 로그인 화면은 색이 테마를 따라야 하고,
          PNG 를 쓰면 다크에서 뒤집을 방법이 없다. 좌표는 src-tauri/icons 의 원본과 같다. */}
      <div className="mb-9 flex flex-col items-center gap-3.5">
        <svg viewBox="0 0 32 32" width="52" height="52" aria-hidden="true" className="text-foreground">
          <polygon points="27.00,5.00 20.64,14.19 5.00,27.00 17.81,11.36" fill="currentColor" />
          <line x1="16.18" y1="11.72" x2="20.28" y2="15.82" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        <h1 className="text-lg font-semibold tracking-tight">Javelin</h1>
      </div>
      {/* 모드 안내 문구를 두지 않는다 — 제출 버튼이 '로그인'/'회원가입'을 이미 말한다 */}

      <input
        type="email"
        placeholder="이메일"
        className="w-full border border-input px-3 py-2 text-base outline-none placeholder:text-control focus:border-foreground"
        value={email}
        autoComplete="email"
        required
        onChange={(e) => setEmail(e.target.value)}
      />
      <input
        type="password"
        placeholder="비밀번호"
        className="w-full border border-input px-3 py-2 text-base outline-none placeholder:text-control focus:border-foreground"
        value={password}
        autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
        required
        minLength={6}
        onChange={(e) => setPassword(e.target.value)}
      />

      {error && (
        <p className="border border-destructive px-3 py-2 text-2xs text-destructive">{error}</p>
      )}
      {notice && (
        <p className="border border-input px-3 py-2 text-2xs text-muted-foreground">{notice}</p>
      )}

      <button
        type="submit"
        className="mt-1 bg-foreground py-2 text-sm text-background disabled:opacity-40"
        disabled={busy}
      >
        {busy ? '처리 중…' : mode === 'signin' ? '로그인' : '회원가입'}
      </button>

      <button
        type="button"
        className="mt-1 text-2xs text-muted-foreground hover:text-foreground"
        onClick={() => {
          setMode(mode === 'signin' ? 'signup' : 'signin');
          setError(null);
          setNotice(null);
        }}
      >
        {mode === 'signin' ? '계정이 없나요? 회원가입' : '이미 계정이 있나요? 로그인'}
      </button>
    </form>
    </div>
  );
}
