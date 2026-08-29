# javelin — 작업 규칙

가볍고 컴팩트한 데스크톱/웹 할 일 앱. React 하나로 Tauri 데스크톱과 PWA 두 껍데기를 돌리고,
백엔드는 Supabase(Postgres + Auth)뿐이다. 서버 코드는 없고 보안은 DB의 RLS가 강제한다.

이 파일은 **지켜야 할 규칙**만 담는다. 설명이 필요하면 아래를 본다.

| 알고 싶은 것 | 볼 곳 |
|---|---|
| 구조가 어떻게 생겼나 | [`docs/architecture.md`](docs/architecture.md) |
| 테이블·컬럼·localStorage 키 | [`docs/data-model.md`](docs/data-model.md) |
| 무엇을 만들고 무엇을 안 만드나 | [`docs/product-spec.md`](docs/product-spec.md) |
| 배포 파이프라인 상세 | [`docs/release.md`](docs/release.md) |
| 재설계에서 지켜야 할 동작 | [`docs/ui-invariants.md`](docs/ui-invariants.md) |
| **왜 그렇게 짰나** | **해당 코드의 주석** — 이 프로젝트는 근거를 코드에 둔다 |

---

# 변경 검증

작업이 끝나면 반드시:

```
npm run check      # 타입 + 규칙 가드 + 데스크톱 빌드 + 웹 빌드
```

개별로 돌릴 때: `npx tsc --noEmit` · `npm run guard` · `npm run build` · `npm run build:web`.
자동화 테스트는 없다. 위 넷이 검증의 전부다.

# 배포

**배포·푸시는 사람이 말할 때만 한다.** 검증까지만 하고 멈춘다.
`main` 에 푸시한다고 배포되지 않는다 — 데스크톱과 웹 모두 `v*` 태그에서만 나간다.
절차와 CI 함정은 [`docs/release.md`](docs/release.md).

# 스코프

[`docs/product-spec.md`](docs/product-spec.md) 의 **Out of scope** 를 임의로 구현하지 않는다.
요청이 있을 때만 확장한다.

---

# 스타일

## 주석은 WHY, 짧게

- 코드를 풀어 설명하지 않는다. **왜 이렇게 했는지**만 적는다.
- 가능하면 한 줄. 이 프로젝트의 아키텍처 근거는 전부 주석에 산다 — 그래서 주석이 곧 문서다.
- 판단이 갈렸던 곳(왜 뻔한 대안을 안 썼는지)은 반드시 남긴다.

## 이름

`helpers` · `utils` · `common` · `misc` 같은 이름을 쓰지 않는다. 무엇이 들었는지 말해주지 않고
잡동사니 서랍이 된다. 담고 있는 개념으로 이름을 짓는다 (`parseEvent.ts`, `find.ts`).

## 기존 것을 먼저 찾는다

새 함수·훅·컴포넌트를 만들기 전에 이미 하는 게 있는지 본다. 특히 `src/lib/date.ts` 는
날짜에 관한 모든 것을 이미 가지고 있다.

---

# 반드시 지킬 것

## 날짜 경계는 클라이언트 로컬 기준

Postgres 는 UTC라 `current_date` 로 "오늘"을 판단하면 KST와 9시간 어긋난다.

- 날짜 계산은 **전부 `src/lib/date.ts` 를 거친다.**
- `new Date().toISOString().slice(0, 10)` 을 새로 짜지 않는다 — UTC로 잘려 자정 근처에 하루가 틀어진다.
- `target_date` 는 클라이언트가 로컬 날짜로 계산해 insert 하고, 이월돼도 원본을 보존한다.

## 쿼리에 `user_id` 를 넣지 않는다

RLS 가 거른다. `.eq('user_id', …)` 를 쓰면 "RLS 없이도 안전한 것처럼" 보이게 만들어 오해를 부른다.
insert 시 `user_id` 도 보내지 않는다 (`default auth.uid()`).
훅이 받는 `userId` 는 필터가 아니라 "로그인이 바뀌었나"를 감지하는 용도다.

## 편집 중에는 refetch 하지 않는다

타이핑 중 재조회하면 에디터가 리렌더되며 커서가 튄다.

- 사용자가 입력 중에 바뀔 수 있는 필드는 **낙관적 로컬 갱신만** 하고 재조회하지 않는다.
- 새 변경 작업을 추가할 때 "이 필드는 입력 중에 바뀌나"를 먼저 묻는다.

## 데스크톱 API 는 `isTauri` 뒤에

웹에서 `@tauri-apps/*` 호출은 예외를 던지거나 조용히 실패한다.
분기의 유일한 출처는 `src/lib/platform.ts` 의 `isTauri` 하나다. 다른 감지 방법을 새로 만들지 않는다.
(`quick.tsx` · `alarm.tsx` 는 데스크톱 전용 번들이라 예외.)

## 새 창을 만들면 capabilities 에 등록한다

`src-tauri/capabilities/default.json` 의 `windows` 배열에 라벨(또는 `prefix-*`)이 없으면
그 창에서 Tauri API 가 **에러도 없이** 안 먹는다.

## 타이머는 `setTimeout` 이 아니라 1초 틱 + 시각 비교

창이 트레이로 숨거나 맥이 잠들면 웹뷰 타이머가 억제·정지된다. 지금 방식은 깨어난 직후 바로
울린다 — 늦을 수는 있어도 유실되지 않는다. "정확히 N분 뒤 콜백"이 필요해 보여도 이 규칙을 깨지 않는다.
근거: `src/hooks/useAlarms.ts` 주석.

## 트레이 메뉴 항목에 `id` 를 주지 않는다

Rust 의 전역 `on_menu_event`(`"quit"`, `"show"`)와 충돌한다. `action` 콜백만 쓴다.
메뉴를 교체하면 이전 메뉴·항목을 직접 `close()` 해야 한다 — Rust 리소스라 GC 되지 않는다.
근거: `src/hooks/useTrayMenu.ts` 주석.

## 색·모서리는 `src/theme.css` 토큰만

Tailwind 기본 스케일을 **지워뒀다** — `rounded-lg`·`shadow-sm`·`bg-slate-100` 은
클래스 자체가 생성되지 않는다. 산문 규칙이 아니라 표현이 불가능한 상태다.

- 새 색이 필요하면 `src/theme.css` 의 `@theme` 에 토큰을 추가하고 그 이름으로 쓴다.
- `rounded-[4px]` 같은 임의값으로 우회하지 않는다 (`npm run guard` 가 막는다).
- 모서리는 항상 각지다(`--radius: 0`). 그림자 대신 헤어라인(`border-border`).
- 다크는 `:root[data-theme='dark']` 에서 **토큰만** 다시 잡는다. 컴포넌트는 안 고친다.

## 스타일은 Tailwind 유틸리티로 쓴다

`App.css` 는 없다. 화면 스타일은 전부 컴포넌트의 `className` 에 있고, 예외는 둘뿐이다:

- `src/theme.css` — 토큰 원본 + preflight + 앱 전역(body·스크롤바·안전영역·모바일 16px 입력칸)
- `src/styles/editor.css` — TipTap 이 만드는 마크업. **className 을 붙일 자리가 없어서** CSS 로 남는다

새 CSS 파일을 만들기 전에 "이건 우리가 JSX 로 쓰는 요소인가"를 먼저 물을 것.
답이 '그렇다' 면 유틸리티로 쓴다.

`quick.css` / `alarm.css` 는 별도 창(독립 번들)이라 Tailwind 없이 자체 CSS 를 쓴다.
팔레트를 바꿀 때 여기 값도 손으로 맞춰야 한다 — `theme.css` 가 닿지 않는다.

## 전역 단축키는 한 번만 등록한다

`useHotkey` 인스턴스가 둘이면 서로의 등록을 해제한다. `TodoApp` 에서만 부르고,
필요한 곳에는 값을 prop 으로 내려준다.

## StrictMode 이중 실행을 전제한다

개발 모드에서 effect 가 두 번 돈다. 새 부수효과를 넣을 때도 같은 가정을 한다
(알람은 `fired` Set, 단축키는 등록·해제를 한 줄로 세워 방어한다).

**"이미 있나 검사 → 없으면 만든다" 는 방어가 아니다.** 두 실행이 검사를 모두 통과한 뒤
둘 다 만들려 들면 뒤엣놈이 실패한다. 단축키가 정확히 그래서 정상 동작하는데도 충돌로
표시됐다 — 검사와 실행 사이를 벌리지 말고 **직렬화**할 것. 근거: `src/hooks/useHotkey.ts` 주석.

---

# 환경

- Node 20+, Rust(rustup).
- `.env` 는 git 제외. `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` 만 넣는다.
- **anon key 는 클라이언트에 있어도 안전하다** (공개용). `service_role` 키는 절대 넣지 않는다.
- 스키마 기준은 `supabase/schema.sql` 하나다. 마이그레이션 도구를 쓰지 않으므로
  여러 번 실행해도 안전하게(`if not exists` / `drop policy if exists`) 유지한다.
