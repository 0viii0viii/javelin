# UI 재설계에서 살아남아야 하는 것

`src/App.css` 는 재설계로 사라졌다. 그 안에 섞여 있던 **디자인이 아닌 것** — 라이브러리 결합,
플랫폼 사실, JS 가 전제하고 있는 레이아웃 — 은 아래처럼 옮겨 살아 있다.
색과 형태를 또 바꾸더라도 이것들은 그대로 지켜야 한다.

| 어디로 갔나 | |
|---|---|
| TipTap 결합 (2·3번) | `src/styles/editor.css` |
| 안전 영역 · 신호등 자리 (6·6-1번) | `src/theme.css` 의 `@theme` 토큰 |
| 모바일 16px 입력칸 · 스크롤바 (9번) | `src/theme.css` 의 `@layer base` |
| 나머지 | 각 컴포넌트의 유틸리티 클래스 |

각 항목에 **깨졌는지 확인하는 법**을 같이 적었다. 새 UI 를 세운 뒤 이 목록으로 훑을 것.

---

## 1. ⚠️ 스크롤 컨테이너는 TodoApp 의 내부 div 하나다

**가장 깨지기 쉽고, 가장 티가 안 나는 것.**

처음에는 **문서 전체**가 스크롤 컨테이너였다. 그런데 문서가 스크롤하면 모바일 브라우저가
스크롤 상태에 따라 툴바를 접었다 폈다 하고, 그때마다 웹뷰 높이가 변해 **하단 탭바가 화면에서
오르내렸다** — 뷰만 바꿔도 움직였다 (저널은 '오늘'로 스크롤하고 캘린더는 맨 위라, 전환마다
스크롤 상태가 달라진다). 그래서 지금은:

- `body` 는 `overflow: hidden` (`theme.css`) — **문서는 스크롤하지 않는다.**
- 스크롤은 `TodoApp` 의 바깥 div(`scrollRef`, `h-dvh overflow-y-auto`) **하나**가 맡는다.
- TodoApp 밖에서 넘칠 수 있는 화면(로그인)은 자기 `h-dvh overflow-y-auto` 컨테이너를 가진다.

`TodoApp` 의 스크롤 로직 네 곳이 전부 `scrollRef` 를 잰다:

```ts
scrollRef.current.scrollHeight          // 과거 로드 후 높이 보정
scrollRef.current.scrollTop += diff     // 늘어난 만큼 밀어 위치 유지
scrollRef.current.scrollTop = …Height   // 최초 진입 시 맨 아래(오늘)로
el.scrollIntoView({ block: 'start' })   // '오늘' 섹션으로 점프 (조상 컨테이너를 스크롤한다)
```

이 넷을 `window`/`documentElement` 기준으로 되돌리거나, 본문에 **두 번째** overflow
컨테이너를 만들면 전부 조용히 무력화된다. 에러도 안 난다 — 그냥 안 움직인다.

- 무한 스크롤(위로 과거 로드)이 안 걸리거나, 걸려도 스크롤 위치가 튄다
- 첫 진입 시 '오늘'이 아니라 맨 과거가 보인다
- 공간·뷰를 바꿔도 오늘로 안 간다

**확인법**: 과거로 위로 스크롤 → 새 날짜가 붙는 순간 화면이 튀지 않는가.
앱을 껐다 켜면 '오늘'이 맨 위에 오는가.
모바일 브라우저 **탭**에서 저널을 아무리 스크롤해도 하단 탭바가 제자리에 있는가.

## 2. 하위 체크리스트 HTML 은 `lib/html.ts` 와 짝이다

`ul[data-type="taskList"]` · `li[data-checked]` · `li > label` + `li > div` 구조는
TipTap 이 만들고 `src/lib/html.ts` 가 **문자열로 직접 생성·파싱**한다. CSS 만의 약속이 아니다.

```
lib/html.ts 의 taskItem() 이 뱉는 모양  ⇄  CSS 셀렉터  ⇄  TipTap 이 파싱하는 모양
```

셋이 같이 움직여야 한다. 클래스로 갈아끼우고 싶어도 **`data-type`/`data-checked` 속성은 유지**할 것.

살려야 하는 동작 셋:

| 규칙 | 없으면 |
|---|---|
| `li > label { flex-shrink: 0 }` 로 체크박스만 잡기 | 라벨이 줄 전체로 늘어나 **글자를 클릭해도 토글**된다 |
| `li > div { flex: 1; min-width: 0 }` | 긴 하위 항목이 칸을 밀고 나간다 |
| `.item-body.static input[type=checkbox] { pointer-events: none }` | 완료·지난 날짜에서 **눌리는데 저장은 안 되는** 체크박스가 된다 |

**확인법**: 하위 항목의 글자 부분을 클릭 → 체크가 토글되면 안 된다.
지난 날짜 섹션의 체크박스를 클릭 → 아무 일도 없어야 한다.

## 3. TipTap 이 요구하는 셀렉터

Placeholder 확장과 ProseMirror 가 **정확히 이 이름**을 쓴다. 임의로 못 바꾼다.

```css
.ProseMirror { outline: none }                          /* 없으면 포커스 시 브라우저 기본 테두리 */
p.is-editor-empty:first-child::before,
p.is-empty::before { content: attr(data-placeholder) }  /* 안내 문구가 나오는 유일한 경로 */
.ProseMirror:not(.ProseMirror-focused) > p:last-child:empty { display: none }
```

마지막 줄은 **포커스가 없을 때 끝의 빈 줄을 감추는 것**이다. 없으면 모든 항목 아래에
빈 줄만큼의 공백이 생겨 목록이 성글어 보인다.

**확인법**: 항목을 적다가 다른 데를 클릭 → 아래에 빈 줄이 남아 보이면 안 된다.
빈 항목에 안내 문구가 뜨는가.

## 4. 캘린더 행 높이는 미리 고정해야 한다

```
CalendarView 의 날짜 칸:  h-18   (좁은 화면 max-sm:h-16)
```

공휴일과 일정이 **비동기로** 들어온다. 높이를 내용에 맡기면 줄이 생기는 순간 그 행만
커지면서 아래 칸 전체가 밀린다 — 달력을 열 때마다 보인다.

여러 날 일정 막대가 칸을 가로질러 이어지는 것도 이 고정 높이에 의존한다
(lane 계산 자체는 `lib/event.ts` 의 `layoutMonth`).

**확인법**: 달력 탭을 처음 열 때 격자가 한 번 덜컹이지 않는가.
여러 날 일정 막대가 날짜 칸을 넘어가며 같은 높이로 이어지는가.

## 5. 별도 창(quick · alarm)은 투명 배경이어야 한다

Tauri 가 `transparent: true, decorations: false` 로 띄우는 창이다.

```css
html, body { background: transparent; overflow: hidden }
```

불투명하면 화면 한가운데 **테두리 없는 검은 사각형**이 뜬다.

그리고 이 두 창은 **메인 창의 `data-theme` 이 닿지 않는다** (별도 문서다).

- `quick.css` — `quick.tsx` 가 localStorage 의 `javelin.theme` 을 직접 읽어 `dataset.theme` 에 꽂는다.
  창을 숨겼다 재사용하므로 **포커스를 받을 때마다 다시 읽는다**
- `alarm.css` — `alarm.html?theme=light` 쿼리를 `alarm.tsx` 가 읽어 `dataset.theme` 에 꽂는다
  (알람 창은 매번 새로 만들므로 쿼리로 충분하다)

새 디자인 시스템을 이 창들에도 적용할지는 **별도 결정**이다. 독립 번들이고 매우 단순해서
Tailwind 없이 두는 선택도 합리적이다.

**확인법**: 전역 단축키로 빠른 추가 → 입력 바 바깥이 비쳐 보이는가.
라이트/다크를 바꾼 뒤 빠른 추가·알람 창도 같이 바뀌는가.

## 6. iOS PWA 안전 영역

```css
--sat/--sar/--sab/--sal: env(safe-area-inset-*, 0px)
```

브라우저 탭·데스크톱에서는 0 이고 **홈 화면 PWA(standalone)에서만** 값이 잡힌다.
상단 sticky 영역(`--sat`)·하단 탭바(`--sab`)·모달 위치가 이 값을 먹는다.
sticky 요소는 **자기가** `--sat` 를 안아야 한다 — 감싸는 쪽에 여백을 줘도 스크롤하면 다시 0 에 붙는다.

⚠️ **위와 아래를 같이 다루지 않는다. 넷 중 `--sab` 만 다르다.**

- **위·좌·우** — 탭에서도 `env()` 를 그대로 쓴다. 주소창이 아래에 있는 Safari 는 본문을
  **상태바·노치 밑까지** 올리므로, 탭에서도 `--sat` 에 값이 잡히고 그게 필요하다.
- **아래(`--sab`)** — 탭에서는 값이 **오간다.** 아래 툴바가 접히는 순간 홈 인디케이터 몫이
  들어왔다가 펼쳐지면 다시 0 이 된다. 하단 탭바가 그걸 안쪽 여백으로 먹어서 스크롤할 때마다
  탭바 아래 여백이 늘었다 줄었다 했다. 그래서 기본은 `0px` 이고
  `@media (display-mode: standalone)` 안에서만 `env()` 를 넣는다.

넷을 한꺼번에 standalone 으로 묶어봤다가 **상단바가 노치에 가렸다.** 아래만 묶는다.

**확인법**: iPhone 홈 화면에 추가한 앱에서 상단 요소가 노치에 가리지 않는가.
Safari 탭에서 위아래로 스크롤하며 툴바를 접었다 폈다 할 때 **하단 탭바가 제자리에 있는가.**

## 6-1. 타이틀바를 없앤 창은 '끌 자리'와 '신호등 자리'를 앱이 책임진다

메인 창은 `titleBarStyle: "Overlay"` + `hiddenTitle` 이다. **macOS 전용 옵션이라**
Windows·Linux 에는 기본 타이틀바가 그대로 남는다.

- **신호등 자리** — `--titlebar` (`src/theme.css`). 기본 0 이고, `src/main.tsx` 가
  macOS 데스크톱에서만 `<html data-titlebar="overlay">` 를 세워 값이 잡힌다.
  LNB 상단과 본문 상단이 이 값을 같이 먹어 눈높이를 맞춘다.
- **끌 자리** — 타이틀바가 없으니 창을 옮길 손잡이가 앱 안에 있어야 한다.
  `data-tauri-drag-region` 을 LNB 상단·빈 공간과 본문 상단 띠에 걸어뒀다.
  ⚠️ 이 속성은 **`core:window:allow-start-dragging` 권한이 없으면 에러도 없이 안 먹는다**
  (`core:window:default` 에 포함돼 있지 않다). `src-tauri/capabilities/default.json` 참고.
- `minWidth` 는 700 이다. Tailwind `sm`(640px) 아래로 줄면 데스크톱 창에서 모바일 레이아웃
  (하단 탭바)이 나오고, 신호등이 상단바 위에 겹친다.

**확인법**: LNB 위쪽 빈 곳을 잡고 창이 끌리는가. 신호등이 LNB 내용과 겹치지 않는가.

## 7. 한글 폰트는 generic `monospace` 보다 앞에

```css
--font-sans: 'IBM Plex Sans KR', ui-sans-serif, system-ui, sans-serif;
```

취향이 아니라 플랫폼 사실이다. 뒤에 두면 한글이 플랫폼 대체 폰트로 떨어져
**줄마다 굵기와 크기가 튄다.** 새 폰트를 고르더라도 한글 폰트를 generic 앞에 두는 순서는 유지.
(`src/theme.css` 의 `@theme`.)

**확인법**: 한글과 영문이 섞인 항목에서 줄마다 굵기가 달라 보이지 않는가.

## 8. 팝오버는 직접 짜지 않는다

`src/components/ui/popover.tsx` (shadcn/ui = Radix) 를 쓴다. 손으로 짜면 매번 같은 것을 빠뜨린다:

| 손으로 짜면 빠지던 것 | 실제로 치른 대가 |
|---|---|
| 트리거 기준 위치 계산 | 위치가 `top-9 right-0` 로 박혀서, LNB 로 옮길 때 `placement` prop 을 새로 만들어야 했다 |
| 화면 밖 충돌 회피 | 좁은 화면을 `max-sm:fixed inset-x-2.5 top-14` 로 흉내 냈고, 노치가 생기자 그 `top` 을 손으로 고쳐야 했다 |
| 포털 | `absolute` 라 조상에 `overflow-hidden` 이 생기면 잘린다 |
| 닫을 때 포커스 복귀 | Escape 로 닫아도 포커스가 허공에 남았다 |

바깥 클릭과 Escape 만 듣는 건 절반이다.

**포커스 트랩은 일부러 안 쓴다.** 팝오버·툴팁은 곁에 떠 있는 메뉴·피커라, Tab 으로 밖으로
나가면 갇히지 않고 그대로 닫히는 게 맞는 동작이다 — Radix `modal` 의 트랩은 화면을 덮는
오버레이용이다. 비모달에서도 Escape 로 닫으면 포커스는 트리거로 돌아온다 (`onCloseAutoFocus`).
(저널이 문서 스크롤에 얹혀 있던 시절에는 `modal` 의 `react-remove-scroll` 문서 잠금이
스크롤을 흔드는 실해도 있었다 — 1번이 내부 컨테이너로 바뀌며 그 이유는 사라졌지만,
트랩이 안 맞는다는 이유는 그대로다.)

좁은 화면의 '그날 패널'은 `src/components/ui/sheet.tsx`(Radix Dialog)를 쓴다.
**여기만 `modal` 을 켠다** — 화면을 덮는 오버레이라 트랩이 맞고, 바깥 포인터를 막아
시트 뒤가 스크롤되지 않는다. 기준: **곁에 뜨는 메뉴·피커는 비모달, 화면을 덮으면 모달.**
`onOpenAutoFocus` 는 막아둔다: 열자마자 입력칸을 잡으면 날짜를 누를 때마다 키보드가 올라온다.

**예외 없다** — 설정 · 일정(알림·마감·반복) · 캘린더 종류 고르기 셋 다 이걸 쓴다.
`npm run guard` 가 `components/` 안의 바깥 클릭 리스너를 막는다 (`components/ui/` 만 예외).
바깥 클릭 리스너는 '떠 있는 패널을 직접 만들고 있다'는 신호라서 그걸 감지 지점으로 삼았다.

**확인법**: 팝오버를 키보드(Enter)로 열고 **Escape 로 닫았을 때 포커스가 열었던 버튼으로
돌아오는가**. 좁은 화면에서 팝오버가 화면 밖으로 삐져나가지 않는가.

---

## 8-1. 키보드 초점은 전역 규칙 하나가 책임진다

```css
/* src/theme.css 의 @layer base */
:where(button, [role='button'], [role='tab'], a, summary):focus-visible {
  outline: 2px solid var(--color-ring);
}
```

버튼·탭 46개에 초점 스타일이 하나도 없어서 Tab 으로 옮겨 다닐 때 지금 어디에 있는지
보이지 않았다. 컴포넌트마다 붙이지 않고 여기 한 줄로 두는 이유는, 새 버튼을 만들 때마다
잊어버리는 종류의 것이기 때문이다.

- **입력칸은 뺐다** — 이미 `focus:border-foreground` 로 표시하고, 그래서 일부러 `outline-none` 을
  걸어둔 자리다. 둘 다 켜면 표시가 겹친다.
- `:where()` 라 특이도가 0 이다. 컴포넌트가 자기 초점 스타일을 주면 그쪽이 이긴다.

**확인법**: 마우스를 쓰지 않고 Tab 만으로 헤더·팝오버·항목을 훑을 때 초점이 늘 보이는가.

## 8-2. 브레이크포인트로 감춘 컴포넌트도 살아서 돈다

넓은 화면용 `SideNav` 와 좁은 화면용 `MobileTopBar` 는 `max-sm:hidden` / `sm:hidden` 으로
갈라져 있다. 이건 **CSS 일 뿐 언마운트가 아니다** — 둘 다 항상 마운트되고 effect 도 둘 다 돈다.

둘 다 `SettingsMenu` 를 렌더하므로, 그 안에서 `useAlarms()` 를 부르면 틱이 두 개 돌고
같은 알람이 두 번 울린다. 그래서 알람·배율·자동 실행은 `TodoApp` 이 하나씩만 들고 prop 으로 내린다
(`useHotkey` 와 같은 방식).

**확인법**: 1분 뒤 알람을 걸고 창을 넓은 폭으로 둔 채 기다린다 — 알람 창이 **하나만** 떠야 한다.

## 9. iOS 입력칸은 16px 미만이면 안 된다

```css
/* src/theme.css 의 @layer base */
@media (max-width: 640px) {
  input, textarea, [contenteditable='true'] { font-size: 16px }
}
```

iOS Safari 는 글자가 16px 보다 작은 입력칸에 포커스가 가면 **화면을 자동으로 확대**한다.
한 번 확대되면 사용자가 직접 되돌려야 한다. 그래서 화면에 뜰 수 있는 입력칸은 예외 없이
모바일에서 16px 로 맞춘다.

`viewport` 에 `maximum-scale` 을 거는 방법도 있지만 손가락 확대까지 막혀서 쓰지 않는다.

전에는 입력칸을 하나씩 나열했는데 새로 만들 때마다 빠뜨렸다. **요소 단위로 거는 지금 방식은
빠뜨릴 자리가 없다** — 목록으로 되돌리지 말 것.

**확인법**: iPhone 에서 각 입력칸을 탭 → 화면이 확대되지 않는가.


## 10. 앱 아이콘과 트레이 아이콘은 다른 파일이다

트레이가 `default_window_icon()` 을 쓰면 메뉴바에 **잉크 사각형이 박힌다** — 앱 아이콘은
배경이 있는 판이기 때문이다. 트레이는 배경 없는 마크(`icons/tray.png`)를 따로 쓰고,
`icon_as_template(true)` 로 넘겨 macOS 가 메뉴바 밝기에 맞춰 칠하게 한다.
이걸 빼면 다크 메뉴바에서 검은 마크가 보이지 않는다.

로고 원본은 `src-tauri/icons/` 에 래스터로만 있다. 다시 만들 일이 생기면 축은 정확히 45°,
최대 폭은 팁에서 35% 지점, 그립은 축 위 정중앙이다 — 이 셋이 어긋나면 눈에 띄게 어색해진다.

**확인법**: 라이트/다크 메뉴바 양쪽에서 트레이 아이콘이 보이는가. Dock 아이콘이 사각형인가.

---

## 재설계에서 신경 안 써도 되는 것

- **화면 배율** — CSS 가 아니라 웹뷰 자체를 확대한다(`setZoom`).
  `px` 를 쓰든 `rem` 을 쓰든 배율은 그대로 맞는다.
  단, `useZoom` 이 `devicePixelRatio` 를 배율만큼 덮어쓴다는 건 알고 있어야 한다 —
  Floating UI 가 팝오버 좌표를 그 값으로 반올림하는데, 웹뷰가 배율을 걸어도 그 값을
  갱신하지 않아 팝오버 글자가 뭉갰다. 근거는 `src/hooks/useZoom.ts` 주석.
- **캘린더 lane 계산 · 반복 회차 · 날짜 라벨** — 전부 `src/lib/` 의 순수 함수다. CSS 와 무관.
- **다크/라이트 전환 방식** — `<html data-theme>` 속성 + localStorage.
  Tailwind 의 다크 모드도 같은 속성을 쓰도록 설정하면 그대로 이어진다.
