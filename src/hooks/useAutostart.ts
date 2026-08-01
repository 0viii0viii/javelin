import { useCallback, useEffect, useState } from 'react';
import { enable, disable, isEnabled } from '@tauri-apps/plugin-autostart';
import { isTauri } from '../lib/platform';

/**
 * 로그인 시 자동 실행.
 * 개발 빌드에서는 플러그인을 등록하지 않으므로(= dev 바이너리 경로가 박히는 걸 막으려고)
 * 호출이 실패한다. 그 경우 available=false 로 두고 UI 에서 안내한다.
 */
export function useAutostart() {
  const [enabled, setEnabledState] = useState(false);
  const [available, setAvailable] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isTauri) {
      setAvailable(false);
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const on = await isEnabled();
        if (!alive) return;
        setEnabledState(on);
        // 앱을 다른 폴더로 옮기면 등록된 경로가 어긋나 조용히 안 켜진다 → 현재 경로로 다시 등록.
        if (on) await enable().catch(() => {});
      } catch {
        if (alive) setAvailable(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const toggle = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (enabled) {
        await disable();
        setEnabledState(false);
      } else {
        await enable();
        setEnabledState(true);
      }
    } catch (e) {
      console.error('자동 실행 설정 실패', e);
      setAvailable(false);
    } finally {
      setBusy(false);
    }
  }, [enabled, busy]);

  return { enabled, available, busy, toggle };
}
