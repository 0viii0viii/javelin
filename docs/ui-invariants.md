# UI 재설계에서 살아남아야 하는 것

`src/App.css` 는 재설계로 사라졌다. 그 안에 섞여 있던 **디자인이 아닌 것** — 라이브러리 결합,
플랫폼 사실, JS 가 전제하고 있는 레이아웃 — 은 아래처럼 옮겨 살아 있다.
색과 형태를 또 바꾸더라도 이것들은 그대로 지켜야 한다.

| 어디로 갔나 | |
|---|---|
| TipTap 결합 (2·3번) | `src/styles/editor.css` |
| 안전 영역 · 모바일 16px 입력칸 · 스크롤바 (6·9번) | `src/theme.css` 의 `@layer base` |
| 나머지 | 각 컴포넌트의 유틸리티 클래스 |

각 항목에 **깨졌는지 확인하는 법**을 같이 적었다. 새 UI 를 세운 뒤 이 목록으로 훑을 것.

---

## 1. ⚠️ 저널은 '문서 전체'가 스크롤 컨테이너다

**가장 깨지기 쉽고, 가장 티가 안 나는 것.**

`TodoApp` 의 스크롤 로직이 전부 문서 스크롤을 전제한다:

```ts
document.documentElement.scrollHeight   // 과거 로드 후 높이 보정
window.scrollBy(0, diff)                // 늘어난 만큼 밀어 위치 유지
window.scrollTo(0, …scrollHeight)       // 최초 진입 시 맨 아래(오늘)로
el.scrollIntoView({ block: 'start' })   // '오늘' 섹션으로 점프
```

재설계에서 **`overflow: auto` 인 내부 컨테이너로 감싸는 건 아주 흔한 선택**인데,
그렇게 하면 위 넷이 전부 조용히 무력화된다. 에러도 안 난다 — 그냥 안 움직인다.

- 무한 스크롤(위로 과거 로드)이 안 걸리거나, 걸려도 스크롤 위치가 튄다
- 첫 진입 시 '오늘'이 아니라 맨 과거가 보인다
- 공간·뷰를 바꿔도 오늘로 안 간다

**바꾸려면**: 내부 컨테이너로 갈 거면 `TodoApp` 의 스크롤 4곳을 그 ref 기준으로 함께 고쳐야 한다.
둘 중 하나만 하면 안 된다.

**확인법**: 과거로 위로 스크롤 → 새 날짜가 붙는 순간 화면이 튀지 않는가.
앱을 껐다 켜면 '오늘'이 맨 위에 오는가.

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

```css
.cal .cal-grid:not(.cal-weekdays) { grid-auto-rows: 74px }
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

- `quick.css` — `quick.tsx` 가 localStorage 의 `todo-theme` 을 직접 읽어 `dataset.theme` 에 꽂는다.
  창을 숨겼다 재사용하므로 **포커스를 받을 때마다 다시 읽는다**
- `alarm.css` — `alarm.html?theme=light` 쿼리를 `alarm.tsx` 가 읽어 `dataset.theme` 에 꽂는다
  (알람 창은 매번 새로 만들므로 쿼리로 충분하다)

새 디자인 시스템을 이 창들에도 적용할지는 **별도 결정**이다. 독립 번들이고 매우 단순해서
Tailwind/shadcn 없이 두는 선택도 합리적이다.

**확인법**: 전역 단축키로 빠른 추가 → 입력 바 바깥이 비쳐 보이는가.
라이트/다크를 바꾼 뒤 빠른 추가·알람 창도 같이 바뀌는가.

## 6. iOS PWA 안전 영역

```css
--sat/--sar/--sab/--sal: env(safe-area-inset-*, 0px)
```

브라우저 탭·데스크톱에서는 0 이고 **홈 화면 PWA(standalone)에서만** 값이 잡힌다.
현재는 모바일 미디어쿼리 안에서 상단바·모달 위치에 더해 쓰고 있다.

**확인법**: iPhone 홈 화면에 추가한 앱에서 상단 요소가 노치에 가리지 않는가.

## 7. 한글 폰트는 generic `monospace` 보다 앞에

```css
--font-ui: 'DM Mono', ui-monospace, …, 'Apple SD Gothic Neo', monospace;
```

취향이 아니라 플랫폼 사실이다. 뒤에 두면 한글이 플랫폼 대체 폰트로 떨어져
**줄마다 굵기와 크기가 튄다.** 새 폰트를 고르더라도 한글 폰트를 generic 앞에 두는 순서는 유지.

**확인법**: 한글과 영문이 섞인 항목에서 줄마다 굵기가 달라 보이지 않는가.

## 8. 오버레이는 아래를 막지 않는다

```css
.toast-area { pointer-events: none }
.toast      { pointer-events: auto }
```

컨테이너가 화면을 덮으므로 자신은 클릭을 통과시키고 토스트만 받는다.
새 오버레이(토스트·배너·플로팅)를 만들 때마다 같은 처리가 필요하다.

**확인법**: 토스트가 떠 있는 동안 그 뒤의 항목을 클릭할 수 있는가.

---

## 9. iOS 입력칸은 16px 미만이면 안 된다

```css
@media (…) { .cal-compose-input, .sched-date, .auth input, … { font-size: 16px } }
```

iOS Safari 는 글자가 16px 보다 작은 입력칸에 포커스가 가면 **화면을 자동으로 확대**한다.
한 번 확대되면 사용자가 직접 되돌려야 한다. 그래서 화면에 뜰 수 있는 입력칸은 예외 없이
모바일에서 16px 로 맞춘다.

`viewport` 에 `maximum-scale` 을 거는 방법도 있지만 손가락 확대까지 막혀서 쓰지 않는다.

**새 입력칸을 만들 때마다 이 목록에 추가해야 한다** — 빠뜨리면 그 칸에서만 화면이 튄다.

**확인법**: iPhone 에서 각 입력칸을 탭 → 화면이 확대되지 않는가.

---

## 재설계에서 신경 안 써도 되는 것

- **화면 배율** — CSS 가 아니라 웹뷰 자체를 확대한다(`setZoom`).
  `px` 를 쓰든 `rem` 을 쓰든 배율은 그대로 맞는다.
- **캘린더 lane 계산 · 반복 회차 · 날짜 라벨** — 전부 `src/lib/` 의 순수 함수다. CSS 와 무관.
- **다크/라이트 전환 방식** — `<html data-theme>` 속성 + localStorage.
  Tailwind 의 다크 모드도 같은 속성을 쓰도록 설정하면 그대로 이어진다.

## 같이 정리할 것

- ⚠️ **`heon:theme-imperialdramon` 스킬이 아직 옛 배색(황제드라몬)을 규정하고 있다.**
  새 토큰은 `src/theme.css` 로 옮겨갔으므로 이 스킬은 이제 틀린 지시다.
  그대로 두면 에이전트가 계속 금색을 가져온다 — CLAUDE.md 보다 먼저 먹히는 자리라 꼭 정리할 것.
- ~~`docs/architecture.md` 의 "코드 배치" 절 갱신~~ — 완료.
