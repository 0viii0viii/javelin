# 아키텍처

이 코드베이스가 실제로 어떻게 생겼는지. 규칙은 [`../CLAUDE.md`](../CLAUDE.md),
테이블은 [`data-model.md`](data-model.md), 범위는 [`product-spec.md`](product-spec.md).

**왜 그렇게 짰는지는 해당 코드의 주석에 있다.** 이 문서는 흩어져 있어서 코드만 봐서는
안 보이는 것 — 전체 배치, 상태의 소유, 화면이 조립되는 순서 — 만 다룬다.

- [한 장으로](#한-장으로)
- [진입점 3개](#진입점-3개)
- [화면 구조 — 2축](#화면-구조--2축)
- [코드 배치](#코드-배치)
- [상태는 누가 가지고 있나](#상태는-누가-가지고-있나)
- [할 일 화면이 만들어지는 방식](#할-일-화면이-만들어지는-방식)
- [변경의 두 패턴](#변경의-두-패턴)
- [반복과 알림](#반복과-알림)
- [일정](#일정)
- [동기화](#동기화)
- [데스크톱 셸](#데스크톱-셸)
- [웹으로 갈라지는 지점](#웹으로-갈라지는-지점)
- [이 앱이 하지 않는 것](#이-앱이-하지-않는-것)

## 한 장으로

```
                         ┌──────────────────────────────────────────┐
                         │              같은 React 코드             │
                         │        src/ (TypeScript + Vite)          │
                         └───────────────┬──────────────────────────┘
                                         │  빌드 시 VITE_WEB 으로 갈림
                    ┌────────────────────┴────────────────────┐
                    ▼                                         ▼
    ┌───────────────────────────────┐          ┌──────────────────────────────┐
    │  데스크톱 — Tauri 2.x         │          │  웹 — PWA (GitHub Pages)     │
    │  npm run tauri build          │          │  npm run build:web           │
    │                               │          │                              │
    │  창 3개                       │          │  탭/홈화면 1개               │
    │   main   index.html           │          │   index.html                 │
    │   quick  quick.html           │          │   (quick·alarm 은 빌드 제외) │
    │   alarm  alarm.html           │          │                              │
    │                               │          │  서비스워커로 껍데기만 캐시  │
    │  트레이 · 전역 단축키 ·       │          │  데이터는 항상 서버에서      │
    │  자동 실행 · 자동 업데이트     │          │  알림은 Notification API     │
    └───────────────┬───────────────┘          └──────────────┬───────────────┘
                    └────────────────────┬────────────────────┘
                                         ▼
                         ┌──────────────────────────────────────────┐
                         │              Supabase                    │
                         │   Auth(JWT, email/password)              │
                         │   Postgres: todos · events               │
                         │   RLS 로 계정별 격리                     │
                         └──────────────────────────────────────────┘
```

백엔드 코드는 한 줄도 없다. `@supabase/supabase-js` 가 브라우저에서 PostgREST 를 직접 부르고,
"남의 데이터를 못 본다"는 보장은 전부 Postgres 의 RLS 가 한다.

| 계층 | 위치 | 하는 일 |
|---|---|---|
| 셸 | `src-tauri/` (Rust + `tauri.conf.json`) | 창 띄우기(타이틀바 없는 창), 트레이, 닫기→숨김, 자동 실행 등록. **비즈니스 로직 없음** |
| UI + 로직 | `src/` | 화면, 상태, Supabase 호출, 날짜·반복·알림 계산 전부 |
| 저장소 | Supabase | 테이블 4개 + RLS. 함수·트리거·엣지 함수 없음 |

Rust 쪽은 사실상 고정 코드다. 기능 작업은 거의 항상 `src/` 안에서 끝난다.

## 진입점 3개

빌드 산출물이 HTML 3장이고, 각각 독립된 React 루트다. 서로 상태를 공유하지 않는다 —
공유하는 건 **localStorage** 와 **Supabase 세션** 뿐이다.

| HTML | 진입 TS | 창 라벨 | 언제 뜨나 | 웹 빌드 |
|---|---|---|---|---|
| `index.html` | `src/main.tsx` → `App.tsx` | `main` | 앱 본체 | ○ |
| `quick.html` | `src/quick.tsx` | `quick` | 전역 단축키(기본 `⌃⌥Space`) | ✕ |
| `alarm.html` | `src/alarm.tsx` | `alarm-<uuid>` | 알람·알림이 울릴 때 | ✕ |

`vite.config.ts` 의 `build.rollupOptions.input` 이 `VITE_WEB` 여부로 이 목록을 갈아끼운다.

## 화면 구조 — 2축

```
App
├─ AuthForm                                  (세션 없음)
└─ TodoApp                                   (세션 있음)
   ├─ Navigation                             화면 전환 chrome
   │  ├─ SideNav      (≥sm) 좌측 LNB — 공간 전환 · 뷰 · SettingsMenu
   │  ├─ MobileTopBar (<sm) 공간 전환 · SettingsMenu
   │  └─ MobileTabBar (<sm) 하단 뷰 탭
   │     SettingsMenu ├─ AlarmPanel · HotkeyPanel · ZoomPanel
   │     ⚠️ SettingsMenu 는 위 둘에 **각각** 있고 감추는 건 CSS 뿐이라 항상 둘 다 마운트된다.
   │        그래서 알람·배율·자동 실행 훅은 TodoApp 이 하나만 들고 내려준다.
   ├─ 업데이트 배너                          useUpdater
   │
   ├─ view=todos     ─ DaySection × N ─ TodoItem ─ ScheduleButton
   ├─ view=calendar  ─ CalendarView ─ EventForm
   └─ view=personal  ─ PersonalInfoView ─ CardEditor · LockForm
```

화면 전환 chrome 은 폭에 따라 갈린다 (`src/components/Navigation.tsx`). Tailwind `sm`(640px)
위는 좌측 LNB 하나, 아래는 상단바(공간·설정) + 하단 탭바(뷰)다. 데스크톱 창은 `minWidth: 700`
이라 항상 LNB 쪽에 있다.

축이 둘이다 (`src/lib/category.ts`):

- **공간(Context)** = `work` | `life` — 데이터를 완전히 분리한다.
- **뷰(View)** = `todos` | `calendar` | `personal` — 공간 안의 탭.

**세 뷰가 전부 공간을 나눈다.** 한때 일정은 예외로 두었는데(어디에 넣을지 고민하게
만들지 않으려고), 써보니 반대였다 — 일상 공간에서 회사 일정이 계속 눈에 걸렸다.
고르는 부담보다 섞이는 부담이 컸다.

거르는 곳은 **서버가 아니라 클라이언트**다. 세 훅 모두 데이터를 통째로 받아오므로,
쿼리를 공간별로 나누면 공간을 오갈 때마다 왕복만 늘어난다.

## 코드 배치

```
src/
├── main.tsx / App.tsx    메인 창 진입 · 세션 분기
├── quick.tsx / alarm.tsx 별도 창 (독립 React 앱)
├── theme.css             디자인 토큰 · preflight · 앱 전역
├── styles/editor.css     TipTap 결합 스타일 (유틸리티로 못 옮기는 것)
├── lib/                  순수 함수 · 상수 · 타입 (React 의존 없음)
├── hooks/                상태 + 부수효과 (Supabase, Tauri, 타이머)
└── components/           화면
    └── ui/               shadcn/ui — popover · tooltip · button (Radix 위에 덮은 얇은 껍데기)
```

`components/ui/` 는 우리가 쓴 코드가 아니라 **shadcn 에서 복사해 온 것**이다 — 화면 컴포넌트는
여기에 의존하지만 그 반대는 없다. **쓰는 곳이 있는 것만** 여기에 둔다 — Dialog·Select·Card 는 이 앱에 대응하는 화면이 없어서 안 받았다.
`@/` 별칭을 쓰는 곳도 이 폴더뿐이다 (`shadcn add` 가 그 형태로 뱉는다). 저널·캘린더처럼
이 앱 고유의 화면은 shadcn 에 대응물이 없어서 직접 짠다.

의존 방향은 `components` → `hooks` → `lib` 한쪽뿐이다. `lib` 은 React 를 import 하지 않는다
(`html.ts` 만 브라우저 DOM 을 파서로 쓴다).

`lib` 에서 자주 찾게 되는 것:

| 파일 | 역할 |
|---|---|
| `date.ts` | **날짜에 관한 모든 것.** 로컬 날짜, 반복 다음 회차, D-day, 달력 격자, 상대 시각 |
| `html.ts` | 할 일 본문 HTML ↔ '제목 + 하위 체크리스트' 정규화, 요약, 붙여넣기 청소, 진행도 |
| `event.ts` | 일정 회차 펼치기, 달력 lane 배치, 기간/N주년 라벨 |
| `parseEvent.ts` | 한 줄 자연어 → 일정 (`8/10-13 제주도 여행`) |
| `platform.ts` | `isTauri` · `isMacDesktop` — 플랫폼 분기의 유일한 출처 |

## 상태는 누가 가지고 있나

상태 관리 라이브러리도 Context 도 쓰지 않는다. `TodoApp` 이 컨테이너 역할을 하며
콜백을 아래로 내려준다. **"어디를 고치지"의 답이 대개 이 표에 있다.**

| 훅 | 소유자 | 무엇을 가지고 있나 |
|---|---|---|
| `useAuth` | `App` | Supabase 세션 |
| `useTheme` | `App` | 테마 → `<html data-theme>` + localStorage |
| `useWorkspace` | `TodoApp` | 공간 · 뷰 |
| `useJournal` | `TodoApp` | **할 일 전부** — 조회, 날짜 섹션 조립, 모든 변경 작업 |
| `useEvents` | `CalendarView` | 일정 전량 + CRUD |
| `usePersonalInfo` | `TodoApp` | 개인정보 카드 + 잠금 상태. **탭을 벗어나도 열쇠가 살아 있어야 해서** 뷰가 아니라 여기서 부른다 |
| `useHolidays` | `CalendarView` | 한국 공휴일 (연도별 캐시) |
| `useAlarms` | `SettingsMenu` | 독립 알람(localStorage) + 1초 틱 발화 |
| `useReminders` | `TodoApp` | 할 일 알림(`remind_at`) 감시 |
| `useTrayMenu` | `TodoApp` | 트레이 메뉴 갱신 |
| `useHotkey` | `TodoApp` | 전역 단축키 (**여기서만 부른다**) |
| `useUpdater` | `TodoApp` | 데스크톱 자동 업데이트 |
| `useZoom` · `useAutostart` | `SettingsMenu` | 배율 · 자동 실행 |
| `useWindowFocus` | `TodoApp` | 창이 앞으로 나올 때 refetch |

## 할 일 화면이 만들어지는 방식

이 코드베이스에서 가장 비직관적인 부분이다. 전부 `src/hooks/useJournal.ts` 안에 있다.

**쿼리는 둘뿐이다.**

```ts
// ① 미완료 — 날짜 조건 없음. 언제 적었든 끝나지 않은 건 전부
.eq('done', false).order('sort_order').order('created_at')

// ② 완료 — fromDate 00:00(로컬) 이후 완료된 것만
.eq('done', true).gte('completed_at', dayStartISO(fromDate)).order('completed_at')
```

**날짜 섹션은 클라이언트가 조립한다.**

```
fromDate ────────────────────────────────────────► todayStr
   │                                                   │
   ▼                                                   ▼
 ┌────────┐ ┌────────┐ ┌────────┐   …   ┌────────┐ ┌──────────────┐
 │ 8/18   │ │ 8/19   │ │ 8/20   │       │ 8/27   │ │ 8/28 (오늘)  │
 │ 그날   │ │ 그날   │ │ (빈 날)│       │ 그날   │ │ 미완료 전부  │
 │ 완료분 │ │ 완료분 │ │        │       │ 완료분 │ │ + 오늘 완료분│
 └────────┘ └────────┘ └────────┘       └────────┘ └──────────────┘
   위쪽 = 과거                                          아래쪽 = 오늘
   ▲ sentinel 이 보이면 loadMore() → fromDate 를 14일 더 과거로
```

규칙 셋:

1. **완료 항목은 `completed_at` 의 로컬 날짜 칸에 놓인다** (`target_date` 가 아니라).
   어제 적어 오늘 끝낸 일은 오늘 칸에 남는다.
2. **미완료는 전부 오늘 칸에 모인다. 이게 이월이다** — 날짜를 밀어주는 배치 작업이 없다.
   `target_date` 는 원본 그대로 두고 화면에서만 오늘로 끌어온다.
3. **빈 날도 섹션을 만든다.** 오늘부터 `fromDate` 까지 하루씩 내려가며 만든 뒤 뒤집는다.

필터 둘:

```ts
incomplete.filter(t => t.target_date <= todayStr)   // 미래 예약분은 그 날까지 숨긴다
carried_over = !t.done && !t.repeat && t.target_date < todayStr   // 반복은 이월로 보지 않는다
```

**할 일의 공간 필터만 훅 밖에 있다.** `useJournal` 은 업무/일상을 가리지 않고 전부 가져오고,
`TodoApp` 이 날짜 섹션은 그대로 둔 채 항목만 거른다. 그래서 공간을 바꿔도 달력 뼈대가
흔들리지 않는다. 트레이 메뉴는 걸러진 것을, 알림 감시는 **거르지 않은 전부**를 본다 —
일상 알림이 업무 공간에 있다고 안 울리면 안 되니까.

`useEvents` 와 `usePersonalInfo` 는 반대로 **훅 안에서** 거른다. 이쪽은 걸러지지 않은
전량이 필요한 곳이 없어서, 밖으로 내보낼 이유가 없다. 세 훅 모두 서버가 아니라
클라이언트에서 거르는 건 같다 — 어차피 통째로 받아오므로 쿼리를 나누면 왕복만 는다.

## 변경의 두 패턴

| 패턴 | 쓰는 곳 | 이유 |
|---|---|---|
| update → `load()` 재조회 | `add` · `toggle` · `remove` | 순서·회차 생성 등 서버 결과를 반영해야 함 |
| 낙관적 갱신, 재조회 없음 | `updateContent` · `setDue` · `setRepeat` · `setReminder` · `reorder` | **커서를 지키려고** ([CLAUDE.md 규칙](../CLAUDE.md)) |

정렬(`sort_order`)에서 미묘한 곳: 화면에는 현재 공간 항목만 보이는데 `sort_order` 는
전체가 공유한다. 그래서 `reorder` 는 **숨겨진 항목을 원래 슬롯에 고정한 채** 보이는
항목만 그 자리들 안에서 재배치한다.

```
전체 미완료:  [업무A] [일상X] [업무B] [업무C] [일상Y]
업무 탭 화면:  업무A          업무B   업무C
C 를 맨 앞으로 끌면
전체 미완료:  [업무C] [일상X] [업무A] [업무B] [일상Y]
               ▲ 일상 항목의 자리(index 1, 4)는 그대로
```

## 반복과 알림

**반복 항목은 완료하는 순간 다음 회차 행이 생긴다.**

```
[반복 항목 체크]
   ├─ done=true, completed_at=now 로 update
   └─ 완료로 바뀌는 경우에만:
        nextOccurrence(target_date, repeat, today)   ← 오늘보다 뒤가 될 때까지 굴린다
        resetChecklist(content)                      ← 하위 체크를 전부 푼다
             ├─ 같은 (date, content, category) 미완료가 이미 있나? → 있으면 중단
             └─ 없으면 insert (due_date 도 같이 민다)
```

방어 셋: 밀린 항목을 뒤늦게 완료해도 과거 날짜가 생기지 않고, 완료↔해제를 반복해도
회차가 겹쳐 쌓이지 않고, 하위 체크가 다음 회차로 넘어가지 않는다.

**알람과 알림은 둘 다 1초 틱으로 시각을 비교한다** (이유는 [CLAUDE.md 규칙](../CLAUDE.md)).

```
useAlarms    localStorage 'javelin.alarms'  ──┐
                                            ├─► 1초 틱 → 시각이 지났나?
useReminders todos 의 remind_at          ──┘        │
                                                    ▼
                                          openAlarmWindow(message)
                                            ├ 데스크톱: alarm-<uuid> 창을 정중앙에
                                            └ 웹:       Notification API
```

`useReminders` 에만 **유예(5분)** 가 있다 — 앱이 꺼져 있던 사이 한참 지난 알림은 소음이라
조용히 정리한다. 발화 후처리는 `TodoApp.handleFired` 가 한다: 반복이면 다음 시각, 아니면 해제.

**독립 알람은 기기 로컬, 할 일 알림은 DB에 있다.** "지금부터 10분 뒤"는 이 기기 앞에 앉은
사람에게만 의미가 있어서다.

## 일정

전량 fetch 후 클라이언트가 회차를 펼친다. 기간으로 잘라 받지 않는 이유는 **매년 반복**
때문이다. 원년이 1998년인 생일을 2026년 달력에 띄우려면 결국 전부 필요하다.
`layoutMonth` 가 lane 을 먼저 잡는 이유는, 칸마다 따로 정렬하면 중간에 공휴일 하나만 껴도
막대가 어긋나 끊겨 보이기 때문.

한 줄 입력(`parseEventLine`)은 오해할 수 있는 파싱이라, **저장 전에 해석 결과를 그대로
보여주는 미리보기 줄**이 안전장치다.

## 동기화

멀티 기기 + 항상 온라인 + 단일 유저 → last-write-wins, 충돌 처리 없음.
Realtime 구독은 쓰지 않는다.

| 계기 | 무엇이 다시 읽히나 |
|---|---|
| `window` focus / `visibilitychange` | 할 일 |
| Tauri `onFocusChanged` | 위와 같음 (네이티브 포커스를 웹 이벤트가 놓치는 경우 대비) |
| Tauri 이벤트 `javelin.added` | 빠른 추가 창이 넣었을 때 |

세 신호가 겹쳐 울릴 수 있으므로 **콜백은 여러 번 불려도 괜찮아야 한다.**

캘린더에는 포커스 재조회가 없다. 그래서 `useEvents.update`/`remove` 는 실패 시 직접
롤백한다 — 안 그러면 탭을 나갔다 올 때까지 서버와 어긋난 채로 남는다.

## 데스크톱 셸

`src-tauri/src/lib.rs` 가 하는 일은 넷뿐이다.

```
run()
 ├ 플러그인 등록      opener · process · updater · global-shortcut
 │                    autostart 는 배포 빌드에서만 (dev 경로가 로그인 항목에 박히는 걸 막으려고)
 ├ setup()
 │   ├ --autostart 인자가 없으면 main 창을 show()   (conf 는 visible:false 로 시작)
 │   └ 트레이 아이콘 생성 (id: "main")
 ├ on_window_event   CloseRequested + label=="main" → hide() + prevent_close()
 └ macOS Dock 클릭(Reopen) → 창 열기
```

닫기 가로채기에 `label() == "main"` 조건이 있는 이유: 알람·빠른 추가 창까지 가로채면
`close()` 가 먹히지 않고 숨은 창이 쌓인다.

**창 사이 통신은 Tauri 전역 이벤트로만 한다.**

```
 quick 창                          main 창
   └── emit('javelin.added') ───────► TodoApp   → refetch()
 alarm 창
   └── emit('alarm-snooze') ─────► SettingsMenu → useAlarms.schedule()
```

스누즈를 알람 창이 직접 예약하지 않는 이유: 알람 목록은 메인 창이 가지고 있고,
알람 창은 곧 닫히므로 예약을 맡길 수 없다.

**트레이 메뉴는 Rust 가 만들고 JS 가 갈아끼운다.** `useTrayMenu` 가 `TrayIcon.getById('main')`
으로 잡아 통째로 교체한다. 다시 만들 시점은 **내용 서명**으로 판단한다 — 길이만 비교하면
"같은 길이로 오타 수정"을 놓쳐 메뉴가 낡은 채로 남는다.

## 웹으로 갈라지는 지점

빌드 타임 하나(`VITE_WEB`), 런타임 하나(`isTauri`). 그게 전부다.

| | 데스크톱 | 웹 |
|---|---|---|
| `base` | `/` | `/javelin/` |
| 진입 HTML | index · quick · alarm | index 만 |
| PWA 플러그인 | 없음 | `VitePWA` |

| 기능 | 웹에서 | 처리하는 곳 |
|---|---|---|
| 트레이 · 전역 단축키 · 빠른 추가 창 | 없음 | 각 훅에서 즉시 return |
| 알람 창 | **Notification API 로 대체** | `openAlarmWindow` |
| 자동 실행 | 없음 | `useAutostart` → `available=false` |
| 화면 배율 | 브라우저 자체 확대 | `applyZoom` 즉시 return |
| 자동 업데이트 | 서비스워커가 담당 | `useUpdater` 즉시 return |
| 신호등 자리(`--titlebar`) | 0 (타이틀바가 없다) | `main.tsx` → `isMacDesktop` 일 때만 `data-titlebar` |
| 링크 열기 | `<a>` 기본 동작 | `openUrl` 실패 시 `window.open` 폴백 |

**서비스워커를 직접 등록하는 이유** (`src/lib/pwa.ts`): 홈 화면에 추가한 PWA 는 앱을
껐다 켜도 '재개'만 되어 새 탐색이 없을 수 있다. 그래서 앱이 앞으로 올 때·30분마다
업데이트를 직접 확인하고, 새 워커가 제어권을 잡으면 **입력 중이 아닐 때** 한 번 새로고침한다.

데이터는 캐시하지 않는다. 오프라인 미지원이 전제라, 캐시된 옛 데이터를 보여주느니
실패하는 편이 낫다.

## 이 앱이 하지 않는 것

구조를 읽을 때 "왜 없지?" 하게 되는 것들 — 전부 의도된 부재다.

- 오프라인 캐시 · 로컬 DB · 병합 로직
- 충돌 해결 (last-write-wins)
- Realtime 구독 (포커스 refetch 로 충분하다고 판단)
- 상태 관리 라이브러리 · Context (훅 + prop drilling)
- 라우터 (탭 상태는 localStorage 의 문자열 하나)
- 테스트 러너 (`npm run check` 가 검증의 전부)
