/**
 * 웹(PWA) 자동 업데이트.
 *
 * vite-plugin-pwa 가 기본으로 넣어주는 등록 코드는 페이지 로드 시 한 번 register 만 한다.
 * 홈 화면에 추가한 PWA 는 앱을 껐다 켜도 '재개'만 되어 새 탐색이 없을 수 있어서,
 * 그대로 두면 새 버전이 나와도 지웠다 다시 추가해야 반영된다.
 * 그래서 (1) 앱이 앞으로 올 때·주기적으로 업데이트를 직접 확인하고
 *      (2) 새 서비스워커가 제어권을 잡으면 새 자산을 쓰도록 한 번 새로고침한다.
 */
const CHECK_INTERVAL_MS = 30 * 60_000;

function isEditing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
}

export function setupPwaUpdates() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  // 최초 설치 때도 controllerchange 가 뜨는데, 그때는 새로고침할 이유가 없다.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;

  const reloadWhenSafe = () => {
    if (reloading) return;
    // 입력 중이면 끊지 않는다 — 앱으로 다시 돌아올 때 적용
    if (isEditing() || document.visibilityState !== 'visible') {
      const onVisible = () => {
        if (document.visibilityState === 'visible' && !isEditing() && !reloading) {
          reloading = true;
          document.removeEventListener('visibilitychange', onVisible);
          window.location.reload();
        }
      };
      document.addEventListener('visibilitychange', onVisible);
      return;
    }
    reloading = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) reloadWhenSafe();
  });

  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then((reg) => {
        const check = () => {
          if (navigator.onLine) void reg.update().catch(() => {});
        };
        // 앱을 다시 열거나 창으로 돌아올 때가 업데이트를 확인하기 가장 좋은 순간
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check();
        });
        window.addEventListener('focus', check);
        setInterval(check, CHECK_INTERVAL_MS);
      })
      .catch(() => {
        /* 서비스워커를 못 쓰는 환경이면 그냥 일반 웹으로 동작 */
      });
  });
}
