/**
 * 단축키 표기 — 쓰는 OS 에 맞춰 보여준다.
 * macOS 는 기호(⇧↵)로, 그 밖에는 글자(Shift+Enter)로 쓰는 게 각 플랫폼의 관례다.
 */

// userAgentData 가 있으면 그걸 쓰고(navigator.platform 은 폐기 예정), 없으면 예전 방식으로.
const ua = navigator as Navigator & { userAgentData?: { platform?: string } };
const platform = ua.userAgentData?.platform ?? navigator.platform ?? '';

export const isMac = /mac/i.test(platform);

export const KEY = {
  shift: isMac ? '⇧' : 'Shift+',
  alt: isMac ? '⌥' : 'Alt+',
  ctrl: isMac ? '⌃' : 'Ctrl+',
  /** 화면 배율·복사처럼 '주 조합키'를 쓰는 자리 — macOS 는 ⌘, 그 밖엔 Ctrl. */
  mod: isMac ? '⌘' : 'Ctrl+',
  enter: isMac ? '↵' : 'Enter',
  tab: isMac ? '⇥' : 'Tab',
} as const;

/** `⇧↵` / `Shift+Enter` */
export const SHIFT_ENTER = `${KEY.shift}${KEY.enter}`;
/** `⌥↵` / `Alt+Enter` */
export const ALT_ENTER = `${KEY.alt}${KEY.enter}`;
