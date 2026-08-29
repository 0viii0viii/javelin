# 데이터 모델

찾아보는 자료. 구조 설명은 [`architecture.md`](architecture.md), 규칙은 [`../CLAUDE.md`](../CLAUDE.md).

기준 파일은 `supabase/schema.sql` 하나다. 마이그레이션 도구를 쓰지 않는다 —
이 파일을 Supabase SQL Editor 에 붙여넣어 실행하는 방식이고, 그래서 전부 `if not exists` /
`drop policy if exists` 로 **여러 번 실행해도 안전하게** 적혀 있다.

TS 쪽 대응 타입은 전부 `src/lib/types.ts` 에 모여 있다.

## 테이블 2개

```
auth.users (Supabase 제공)
    │ user_id (on delete cascade, default auth.uid())
    ├──────────────► todos    할 일   — 완료·이월·반복·알림·마감이 있는 것
    └──────────────► events   일정    — 날짜에 붙는 것 (생일·여행·마감)
```

두 테이블은 **서로 참조하지 않는다.** 조인이 없고, 각 훅이 자기 테이블만 본다.

### `todos`

| 컬럼 | 타입 | 메모 |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | `default auth.uid()` — insert 시 클라이언트가 안 보낸다 |
| `content` | text | **HTML** 이다. TipTap 이 만든 `<p>제목</p><ul data-type="taskList">…` |
| `done` | boolean | |
| `target_date` | date | 클라이언트 로컬 오늘. 이월돼도 **원본을 보존**한다(히스토리) |
| `created_at` | timestamptz | |
| `completed_at` | timestamptz | 완료 시각. 해제하면 null. 완료 항목의 "어느 날 칸에 놓일지"를 정한다 |
| `sort_order` | integer | 미완료 항목 수동 정렬 |
| `remind_at` | timestamptz | 다음에 울릴 알림 시각 |
| `remind_rule` | text? | `daily`\|`weekdays`\|`weekly`\|`monthly`. null 이면 1회성 |
| `due_date` | date? | D-day 배지 |
| `repeat` | text? | 반복 규칙. **완료하는 순간 다음 회차 행이 생긴다** |
| `category` | text | `work` \| `life` |

인덱스: `todos_user_idx (user_id, done, target_date)`

> `content` 가 HTML 이라는 게 이 스키마에서 가장 중요한 사실이다.
> 첫 줄이 할 일 제목, 그 아래 `taskList` 가 하위 할 일이다.
> HTML 을 다루는 규칙은 전부 `src/lib/html.ts` 에 모아뒀다 — 파싱은 브라우저 DOM 으로 한다.

### `events`

| 컬럼 | 타입 | 메모 |
|---|---|---|
| `title` | text | 1~200자 |
| `date` | date | 시작일. `yearly` 면 **'원년'** (1998-03-12 → 매년 3/12, N주년 계산 가능) |
| `end_date` | date? | 여러 날 일정의 마지막 날 |
| `time` | text? | `'HH:MM'`. 없으면 종일 |
| `yearly` | boolean | 매년 반복(생일·기념일) |
| `kind` | text | `event`\|`birthday`\|`anniversary`\|`trip`\|`meeting`\|`deadline` |
| `note` | text | |

인덱스: `events_user_date_idx (user_id, date)`

`category` 컬럼이 **없다** — 일정은 업무/일상을 나누지 않는다([architecture.md](architecture.md) 참고).
반복 회차를 DB 에 행으로 만들지 않고 **클라이언트가 계산해서 펼친다**(`src/lib/event.ts`).

## RLS — 보안 모델 전부

두 테이블 모두 같은 모양이다:

```sql
alter table public.X enable row level security;
create policy "X select own" on public.X for select using (auth.uid() = user_id);
create policy "X insert own" on public.X for insert with check (auth.uid() = user_id);
create policy "X update own" on public.X for update using (auth.uid() = user_id) with check (...);
create policy "X delete own" on public.X for delete using (auth.uid() = user_id);
```

여기서 나오는 두 가지 결과를 알고 있어야 한다:

1. **클라이언트 쿼리에 `user_id` 조건이 없다.** `useJournal` / `useEvents`
   어디에도 `.eq('user_id', …)` 가 없다. RLS 가 알아서 거른다. 훅이 `userId` 를 인자로
   받는 건 필터용이 아니라 **"로그인했나 / 계정이 바뀌었나"를 감지해 다시 로드하기 위한 것**이다.
2. **insert 에 `user_id` 를 넣지 않는다.** `default auth.uid()` 가 채운다.

anon key 는 클라이언트에 박혀도 안전하다(공개용). `service_role` 키는 절대 넣지 않는다.

## 서버에 없는 상태

전부가 DB 에 있는 건 아니다. 다음은 **기기 로컬**(localStorage)에만 있고 동기화되지 않는다:

| 키 | 내용 | 정의 위치 |
|---|---|---|
| `todo-theme` | 다크/라이트 | `src/lib/theme.ts` |
| `todo.context` | 업무/일상 | `src/lib/category.ts` |
| `todo.view` | 할 일/캘린더 | `src/lib/category.ts` |
| `todo.hotkey` | 전역 단축키 조합 | `src/hooks/useHotkey.ts` |
| `todo.zoom` | 화면 배율 | `src/hooks/useZoom.ts` |
| `todo.alarms` | 예약된 독립 알람 목록 | `src/hooks/useAlarms.ts` |
| `sb-*-auth-token` | Supabase 세션 | supabase-js 가 관리 |

**독립 알람이 기기 로컬인 것은 설계상 그렇다** — "지금부터 10분 뒤"는 이 기기 앞에 앉은
사람에게만 의미가 있다. 반면 **할 일에 건 알림(`remind_at`)은 DB 에 있어서 기기 간에 따라온다.**
알람과 알림이 다른 곳에 사는 이유가 이것이다.
