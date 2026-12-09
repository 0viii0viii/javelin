import { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauri } from '../lib/platform';

/**
 * 창이 다시 앞으로 나올 때 콜백을 부른다.
 *
 * 웹 이벤트(focus·visibilitychange)만으로는 Tauri 네이티브 창 포커스를 놓치는 경우가 있어
 * 데스크톱에서는 `onFocusChanged` 도 같이 듣는다. 셋이 겹쳐 울릴 수 있으니
 * 콜백은 여러 번 불려도 괜찮아야 한다.
 *
 * `enabled` 가 false 면 아무것도 듣지 않는다 — 편집 중처럼 갱신되면 곤란할 때 끄기 위한 것.
 */
export function useWindowFocus(onFocus: () => void, enabled = true) {
  const ref = useRef(onFocus);
  ref.current = onFocus;

  useEffect(() => {
    if (!enabled) return;
    const fire = () => ref.current();
    const onVisible = () => {
      if (document.visibilityState === 'visible') fire();
    };
    window.addEventListener('focus', fire);
    document.addEventListener('visibilitychange', onVisible);

    let disposed = false;
    let unlisten: (() => void) | undefined;
    if (isTauri)
      getCurrentWindow()
        .onFocusChanged(({ payload: focused }) => {
          if (focused && !disposed) fire();
        })
        .then((fn) => {
          // StrictMode 에서 등록이 정리보다 늦게 끝나도 리스너를 남기지 않는다.
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => {});

    return () => {
      disposed = true;
      window.removeEventListener('focus', fire);
      document.removeEventListener('visibilitychange', onVisible);
      unlisten?.();
    };
  }, [enabled]);
}
