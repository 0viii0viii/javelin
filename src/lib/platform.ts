/**
 * 데스크톱(Tauri) 안에서 도는지 여부.
 * 웹(PWA)에서는 트레이·전역 단축키·자동 실행·별도 창 같은 기능을 쓸 수 없으므로
 * 관련 호출을 아예 건너뛰고 UI 에서도 감춘다.
 */
export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in (window as object);
