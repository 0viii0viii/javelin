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
    <div className="hotkey-panel">
      <p className="hotkey-desc">어디서든 이 키를 누르면 한 줄 입력창이 뜹니다.</p>

      <button
        ref={boxRef}
        type="button"
        className={`hotkey-box${recording ? ' recording' : ''}`}
        onClick={() => setRecording((v) => !v)}
      >
        {recording ? '키를 누르세요…' : prettyAccelerator(hotkey)}
      </button>

      {status === 'conflict' && (
        <>
          <p className="hotkey-warn">등록하지 못했어요. 다른 조합을 골라보세요.</p>
          {error && <p className="hotkey-err">{error}</p>}
        </>
      )}
      {status === 'ok' && !recording && <p className="hotkey-ok">사용 중</p>}

      <div className="hotkey-actions">
        <button type="button" className="hotkey-reset" onClick={() => setHotkey(DEFAULT_HOTKEY)}>
          기본값으로
        </button>
        <button type="button" className="hotkey-reset" onClick={() => setHotkey('')}>
          끄기
        </button>
      </div>

      <p className="hotkey-note">
        Raycast·Alfred 처럼 키를 가로채는 앱이 있으면 충돌로 잡히지 않아도 그쪽이 먼저 먹을 수 있어요.
      </p>
    </div>
  );
}
