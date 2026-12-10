import { useCallback, useEffect, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { isTauri } from '../lib/platform';

export const ZOOM_KEY = 'javelin.zoom';

/**
 * 배율은 기본과 '큰 글씨' 둘뿐이다.
 *
 * 연속 배율(100~200% 7단계)이었는데 실제로 쓰는 건 둘뿐이었고, 중간값은 대가가 있었다 —
 * 웹뷰 배율이 정수배가 아니면 팝오버 좌표가 실제 픽셀 사이에 걸려 글자가 뭉갠다.
 * 지금은 아래 syncDevicePixelRatio 로 그 격자를 맞춰 125% 도 또렷하지만, 고를 값이 둘뿐이면
 * 애초에 어긋날 자리가 하나로 줄어든다.
 */
export const DEFAULT_ZOOM = 1;
export const LARGE_ZOOM = 1.25;

export function readZoom(): number {
  return localStorage.getItem(ZOOM_KEY) === String(LARGE_ZOOM) ? LARGE_ZOOM : DEFAULT_ZOOM;
}

/**
 * 웹뷰가 알려주는 화면 배율. 아래에서 덮어쓰기 전에 잡아둔다.
 * (CSS zoom 은 써봤다가 뺐다 — 팝오버 위치 계산이 깨진다.)
 */
const REAL_DPR = typeof window !== 'undefined' ? window.devicePixelRatio : 1;

/**
 * WKWebView 는 setZoom 을 걸어도 `devicePixelRatio` 를 갱신하지 않는다.
 *
 * Floating UI 는 팝오버 좌표를 `1/devicePixelRatio` 격자로 반올림하는데, 그 격자가 배율을
 * 모르면 좌표가 실제 픽셀 사이에 걸린다 — 레티나(DPR 2)에서 0.5 CSS px 단위로 반올림하니
 * 125% 에서는 1.25 픽셀, 즉 4분의 1 픽셀씩 어긋난다. 팝오버는 transform 으로 앉는 별도
 * 레이어라 그 어긋남이 리샘플링으로 나타난다 — 글자가 뭉갠다.
 * 정수배(100%·200%)에서만 멀쩡했던 게 이 때문이다.
 *
 * 그래서 배율을 반영한 값을 돌려주게 한다. 이 앱에서 devicePixelRatio 를 읽는 곳은
 * Floating UI 뿐이라 부작용이 없다.
 */
function syncDevicePixelRatio(scale: number) {
  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true,
    get: () => REAL_DPR * scale,
  });
}

/** 창 하나에 저장된 배율을 적용한다 (빠른 추가·알람 창도 이걸 쓴다). */
export async function applyZoom(scale: number) {
  if (!isTauri) return; // 웹에서는 브라우저 자체 확대를 쓴다
  syncDevicePixelRatio(scale);
  await getCurrentWebview()
    .setZoom(scale)
    .catch((e) => console.error('확대 적용 실패', e));
}

/**
 * 화면 배율 — CSS 가 아니라 웹뷰 자체를 확대한다.
 * 글자뿐 아니라 체크박스·아이콘·여백까지 비율대로 커지고, 100vh 같은 단위도 그대로 맞는다.
 */
export function useZoom() {
  const [large, setLargeState] = useState(() => readZoom() === LARGE_ZOOM);
  const zoom = large ? LARGE_ZOOM : DEFAULT_ZOOM;

  useEffect(() => {
    applyZoom(zoom);
    localStorage.setItem(ZOOM_KEY, String(zoom));
  }, [zoom]);

  const setLarge = useCallback((on: boolean) => setLargeState(on), []);

  // ⌘+ / ⌘- / ⌘0 — 브라우저와 같은 감각. 단계가 둘뿐이라 +는 켜기, -와 0은 끄기다.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setLargeState(true);
      } else if (e.key === '-' || e.key === '_' || e.key === '0') {
        e.preventDefault();
        setLargeState(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return { zoom, large, setLarge };
}
