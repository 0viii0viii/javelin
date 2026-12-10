/**
 * 데스크톱(Tauri) 안에서 도는지 여부.
 * 웹(PWA)에서는 트레이·전역 단축키·자동 실행·별도 창 같은 기능을 쓸 수 없으므로
 * 관련 호출을 아예 건너뛰고 UI 에서도 감춘다.
 */
export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in (window as object);

// Tauri 이벤트 이름은 마침표를 허용하지 않는다.
export const QUICK_TODO_ADDED_EVENT = 'javelin:added';

/**
 * macOS 데스크톱인지. 신호등 버튼 자리를 비울지 판단하는 데만 쓴다 —
 * `titleBarStyle: Overlay` 가 macOS 전용이라 Windows 는 기본 타이틀바가 그대로 남고 비울 자리도 없다.
 * OS 판별을 여기 두는 이유는 isTauri 와 같다: 플랫폼 분기의 출처를 이 파일 하나로 묶어둔다.
 */
export const isMacDesktop =
  isTauri && typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
