import { useEffect, useState } from 'react';

/**
 * 좁은 화면인가 (Tailwind 의 `sm` 미만).
 *
 * 화면 갈라치기는 원칙적으로 CSS 로 한다 — `max-sm:hidden` 이 싸고 리렌더가 없다.
 * 그런데 CSS 는 **감출 뿐 언마운트하지 않아서**, 같은 것을 양쪽에 두면 둘 다 살아 있다
 * (CLAUDE.md 의 `SettingsMenu` 사례). 그래서 **하나만 존재해야 하는 것**을 자리만 바꿔 놓을 때는
 * CSS 로 못 하고 여기서 갈라야 한다 — 캘린더의 '그날 패널'이 정확히 그렇다.
 * 넓은 화면에서는 달력 아래에, 좁은 화면에서는 시트 안에 놓이는데, 둘 다 렌더하면
 * 한 줄 입력창이 둘이 되고 `inputRef` 는 하나라 끌어서 채운 날짜가 엉뚱한 칸으로 간다.
 *
 * 640 은 Tailwind 의 `sm` 이다. **여기 한 곳에만 적는다** — 다른 파일에 같은 숫자를 복사하면
 * 브레이크포인트를 옮기는 날 CSS 와 JS 가 따로 논다.
 */
const NARROW = '(max-width: 639.98px)';

export function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);

  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const sync = () => setNarrow(mq.matches);
    // 붙이기 전에 한 번 맞춘다 — 첫 렌더와 effect 사이에 창이 바뀌었을 수 있다
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return narrow;
}
