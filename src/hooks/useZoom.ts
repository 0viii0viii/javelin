import { useCallback, useEffect, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { isTauri } from '../lib/platform';

export const ZOOM_KEY = 'javelin.zoom';

/** 100% ~ 200%. 노안 대비로 위쪽을 넉넉히 둔다. */
export const ZOOM_STEPS = [1, 1.1, 1.25, 1.4, 1.6, 1.8, 2] as const;
export const DEFAULT_ZOOM = 1;

export function readZoom(): number {
  const v = Number(localStorage.getItem(ZOOM_KEY));
  return ZOOM_STEPS.includes(v as (typeof ZOOM_STEPS)[number]) ? v : DEFAULT_ZOOM;
}

/** 창 하나에 저장된 배율을 적용한다 (빠른 추가·알람 창도 이걸 쓴다). */
export function applyZoom(scale: number) {
  if (!isTauri) return; // 웹에서는 브라우저 자체 확대를 쓴다
  void getCurrentWebview()
    .setZoom(scale)
    .catch((e) => console.error('확대 적용 실패', e));
}

/**
 * 화면 배율 — CSS 가 아니라 웹뷰 자체를 확대한다.
 * 글자뿐 아니라 체크박스·아이콘·여백까지 비율대로 커지고, 100vh 같은 단위도 그대로 맞는다.
 */
export function useZoom() {
  const [zoom, setZoomState] = useState<number>(() => readZoom());

  useEffect(() => {
    applyZoom(zoom);
    localStorage.setItem(ZOOM_KEY, String(zoom));
  }, [zoom]);

  const setZoom = useCallback((next: number) => {
    const clamped = ZOOM_STEPS.reduce((best, s) =>
      Math.abs(s - next) < Math.abs(best - next) ? s : best,
    );
    setZoomState(clamped);
  }, []);

  const step = useCallback((dir: -1 | 1) => {
    setZoomState((cur) => {
      const i = ZOOM_STEPS.indexOf(cur as (typeof ZOOM_STEPS)[number]);
      const next = Math.min(ZOOM_STEPS.length - 1, Math.max(0, (i === -1 ? 0 : i) + dir));
      return ZOOM_STEPS[next];
    });
  }, []);

  const reset = useCallback(() => setZoomState(DEFAULT_ZOOM), []);

  // ⌘+ / ⌘- / ⌘0 — 브라우저와 같은 감각
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        step(1);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        step(-1);
      } else if (e.key === '0') {
        e.preventDefault();
        reset();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, reset]);

  return { zoom, setZoom, step, reset };
}
