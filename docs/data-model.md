# 데이터 모델

찾아보는 자료. 구조 설명은 [`architecture.md`](architecture.md), 규칙은 [`../CLAUDE.md`](../CLAUDE.md).

기준 파일은 `supabase/schema.sql` 하나다. 마이그레이션 도구를 쓰지 않는다 —
이 파일을 Supabase SQL Editor 에 붙여넣어 실행하는 방식이고, 그래서 전부 `if not exists` /
`drop policy if exists` 로 **여러 번 실행해도 안전하게** 적혀 있다.

TS 쪽 대응 타입은 전부 `src/lib/types.ts` 에 모여 있다.

## 테이블

```
auth.users (Supabase 제공)
    │ user_id (on delete cascade, default auth.uid())
    ├──────────────► todos      할 일  — 완료·이월·반복·알림·마감이 있는 것
    ├──────────────► events     일정   — 날짜에 붙는 것 (생일·여행·마감)
    ├──────────────► personal_info       개인정보 — 꺼내 쓰는 값
    └──────────────► personal_info_keys  열쇠     — 사용자당 1행
```

테이블끼리 **서로 참조하지 않는다.** 조인이 없고, 각 훅이 자기 테이블만 본다.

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
| `routine_previous_id` | uuid? | 이 회차를 생성한 원본 할 일 ID. 원본이 삭제되어도 보존 |
| `routine_completed_once` | boolean | 반복이 설정된 상태에서 완료한 이력. 완료 해제 후에도 보존 |

`todos_user_idx (user_id, done, target_date)`로 조회한다.
`todos_routine_previous_idx (user_id, routine_previous_id)`는 같은 원본의 후속 회차를 한 개로 제한한다.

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
| `category` | text | `work` \| `life` |

인덱스: `events_user_date_idx (user_id, category, date)`

반복 회차를 DB 에 행으로 만들지 않고 **클라이언트가 계산해서 펼친다**(`src/lib/event.ts`).

### `personal_info` · `personal_info_keys`

용도·화면 구조·범위는 [`product-spec.md`](product-spec.md) 를 먼저 볼 것.

화면에서는 `개인정보` 탭이고, 코드에서는 `personal_info` 다.
한 행이 카드 하나(제목 + 줄 여러 개)에 대응한다.

#### `personal_info` — 카드 하나

| 컬럼 | 타입 | 메모 |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | `default auth.uid()` |
| `title` | text | **평문.** 검색 대상이라 암호화하지 않는다 |
| `lines` | jsonb | 줄 목록. 아래 형식 |
| `pinned` | boolean | 상단 고정 |
| `used_at` | timestamptz? | 마지막으로 복사한 시각 — 자주 쓰는 걸 위로 올리는 데 쓴다 |
| `created_at` / `updated_at` | timestamptz | |

세 테이블 모두 `category` 를 갖는다 (`work` | `life`). 서버에서 거르지 않고
**전부 받아온 뒤 클라이언트에서 거른다** — 어차피 통째로 받는 데이터라
쿼리를 나누면 공간을 오갈 때마다 왕복만 늘어난다.

줄 하나의 모양:

```jsonc
{ "id": "…", "label": "PW", "value": "1.…", "masked": true }
```

- `label` 은 **평문**이다. 검색이 제목과 라벨로만 되기 때문이다
- `value` 는 **예외 없이 암호문**이다 — `1.` + base64(iv ‖ 암호문+태그).
  앞의 `1.` 은 형식 표시라, 나중에 방식을 바꿔도 옛 값을 계속 읽을 수 있다
- `masked` 는 **화면에서 가릴지**만 정한다. 저장 방식과 무관한 별개다 (어깨너머 가리개)

줄을 별도 테이블로 빼지 않고 `jsonb` 로 둔 이유: 카드 하나의 줄은 몇 개뿐이고,
카드를 고치는 건 **한 행의 단일 쓰기**여야 한다. 별도 테이블이면 순서 컬럼과
여러 번의 쿼리가 생기는데 얻는 게 없다.

#### `personal_info_keys` — 사용자당 한 행

| 컬럼 | 타입 | 메모 |
|---|---|---|
| `user_id` | uuid PK | |
| `salt` | text | base64. 사용자당 랜덤 16바이트 |
| `wrapped_dek` | text | 데이터 키를 잠금 비번으로 감싼 것 |
| `created_at` | timestamptz | |

암호는 **직접 만들지 않는다.** WebCrypto 내장만 쓰고 라이브러리를 더하지 않는다.

```
잠금 비밀번호 ──PBKDF2-SHA256(salt, 600k)──► KEK
                                              │ 감싼다/푼다
랜덤 DEK (AES-256-GCM) ───────────────────────┘   → wrapped_dek 로 저장
DEK + 값마다 새 IV(12B) ──AES-GCM──► 각 줄의 secret 값
```

**열쇠를 두 겹으로 두는 이유**가 핵심이다. 잠금 비밀번호로 값을 직접 암호화하면
비밀번호를 바꿀 때마다 **모든 값을 다시 암호화**해야 한다. 데이터 키를 따로 두면
그 키를 새 비밀번호로 다시 감싸기만 하면 된다 — 한 행만 바뀐다.

로그인 비밀번호에서 열쇠를 뽑지 않는 이유: 세션이 복원될 때 supabase-js 는 토큰만
갖고 있고 비밀번호는 없다. 그리고 비밀번호 재설정이 곧 **데이터 소실**이 된다.

`salt` 와 `wrapped_dek` 는 공개돼도 안전하다 — 잠금 비밀번호 없이는 쓸모가 없다.
`DEK` 는 **메모리에만 두고 저장하지 않는다.** 잠금은 앱을 켠 뒤 한 번만 푼다 —
디스크에 쓰지 않으므로 앱이 죽으면 자연히 다시 잠긴다.

여기서 나오는 결과 둘:

- **트레이 상주 앱은 '켠 뒤'가 몇 주가 될 수 있다.** 자동 잠금을 넣지 않기로 한
  선택의 대가다. 자주 물어보는 쪽이 성가시다고 판단했다
- **빠른 추가 창(`quick.html`)에서는 비밀 값을 다룰 수 없다.** 별도 문서라
  메인 창의 메모리를 공유하지 않는다. 개인정보는 메인 창 기능이다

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

### RLS 로 부족한 곳이 하나 있다

RLS 는 **다른 사용자**로부터 지킨다. 지키지 못하는 것은 DB 를 정당하게 볼 수 있는
쪽이다 — Supabase 콘솔, 백업 파일, 그리고 계정 자체가 뚫린 경우.

`personal_info` 의 비밀 값이 암호화된 채 들어가는 이유가 이것이다. 이 값들에 한해서는
**RLS 가 마지막 방어선이 아니다.**

## 서버에 없는 상태

전부가 DB 에 있는 건 아니다. 다음은 **기기 로컬**(localStorage)에만 있고 동기화되지 않는다:

| 키 | 내용 | 정의 위치 |
|---|---|---|
| `javelin.theme` | 다크/라이트 | `src/lib/theme.ts` |
| `javelin.context` | 업무/일상 | `src/lib/category.ts` |
| `javelin.view` | 할 일/캘린더/개인정보 | `src/lib/category.ts` |
| `javelin.todayFocus.<userId>` | 로컬 날짜와 공간별 오늘 집중 항목 ID | `src/hooks/useTodayFocus.ts` |
| `javelin.hotkey` | 전역 단축키 조합 | `src/hooks/useHotkey.ts` |
| `javelin.zoom` | 큰 글씨 여부 (`1` 또는 `1.25`) | `src/hooks/useZoom.ts` |
| `javelin.alarms` | 예약된 독립 알람 목록 | `src/hooks/useAlarms.ts` |
| `sb-*-auth-token` | Supabase 세션 | supabase-js 가 관리 |

**독립 알람이 기기 로컬인 것은 설계상 그렇다** — "지금부터 10분 뒤"는 이 기기 앞에 앉은
사람에게만 의미가 있다. 반면 **할 일에 건 알림(`remind_at`)은 DB 에 있어서 기기 간에 따라온다.**
알람과 알림이 다른 곳에 사는 이유가 이것이다.
