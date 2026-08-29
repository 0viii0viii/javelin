import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_HOTKEY,
  prettyAccelerator,
  toAccelerator,
  type HotkeyStatus,
} from '../hooks/useHotkey';

interface Props {
  hotkey: string;
  setHotkey: (accel: string) => void;
  status: HotkeyStatus;
  error?: string | null;
}

/** 전역 단축키 지정 — 키를 눌러 녹음한다. */
export function HotkeyPanel({ hotkey, setHotkey, status, error }: Props) {
  const [recording, setRecording] = useState(false);
  const boxRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecording(false);
        return;
      }
      const accel = toAccelerator(e);
      if (!accel) return; // 조합키만 눌린 상태 — 계속 대기
      setHotkey(accel);
      setRecording(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, setHotkey]);

  return (
    <div className="px-1 pb-1">
      <p className="mb-3 text-xs text-muted-foreground">
        어디서든 이 키를 누르면 한 줄 입력창이 뜹니다.
      </p>

      <button
        ref={boxRef}
        type="button"
        className={`mb-2 w-full border py-2.5 text-sm ${
          recording
            ? 'border-foreground text-foreground'
            : 'border-input text-muted-foreground hover:border-foreground hover:text-foreground'
        }`}
        onClick={() => setRecording((v) => !v)}
      >
        {recording ? '키를 누르세요…' : prettyAccelerator(hotkey) || '꺼짐'}
      </button>

      {status === 'conflict' && (
        <>
          <p className="mb-1 text-2xs text-destructive">
            등록하지 못했어요. 다른 조합을 골라보세요.
          </p>
          {error && <p className="mb-2 text-2xs break-all text-faint">{error}</p>}
        </>
      )}
      {status === 'ok' && !recording && (
        <p className="mb-2 text-2xs text-muted-foreground">사용 중</p>
      )}

      <div className="flex gap-1">
        <button
          type="button"
          className="flex-1 border border-input py-1.5 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground"
          onClick={() => setHotkey(DEFAULT_HOTKEY)}
        >
          기본값으로
        </button>
        <button
          type="button"
          className="flex-1 border border-input py-1.5 text-2xs text-muted-foreground hover:border-foreground hover:text-foreground"
          onClick={() => setHotkey('')}
        >
          끄기
        </button>
      </div>

      <p className="mt-2.5 text-2xs leading-relaxed text-faint">
        Raycast·Alfred 처럼 키를 가로채는 앱이 있으면 충돌로 잡히지 않아도 그쪽이 먼저 먹을 수
        있어요.
      </p>
    </div>
  );
}
