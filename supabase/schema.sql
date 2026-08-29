-- Todo App — Supabase 스키마
-- Supabase 대시보드 → SQL Editor 에 붙여넣고 실행하세요.
-- (테이블 + RLS 정책 + 인덱스 생성)

-- 테이블 -----------------------------------------------------------------
create table if not exists public.todos (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade default auth.uid(),
  content      text not null check (char_length(content) between 1 and 1000),
  done         boolean not null default false,
  target_date  date not null,                 -- 클라이언트가 '로컬 오늘' 날짜(YYYY-MM-DD)로 세팅
  created_at   timestamptz not null default now(),
  completed_at timestamptz,                    -- 완료 시 now(), 해제 시 null
  sort_order   integer not null default 0,     -- 미완료 항목 수동 정렬 순서
  remind_at    timestamptz,                    -- 다음에 울릴 알림 시각 (반복이 없으면 울린 뒤 null)
  remind_rule  text                            -- 알림 반복. null 이면 1회성
                 check (remind_rule in ('daily', 'weekdays', 'weekly', 'monthly')),
  due_date     date,                           -- 마감일 (D-day 배지)
  repeat       text                            -- 반복 규칙 — 완료하면 다음 회차를 자동 생성
                 check (repeat in ('daily', 'weekdays', 'weekly', 'monthly')),
  category     text not null default 'work'    -- 'work'(업무) | 'life'(일상)
                 check (category in ('work', 'life'))
);

-- RLS: 본인 데이터만 접근 --------------------------------------------------
alter table public.todos enable row level security;

drop policy if exists "select own" on public.todos;
drop policy if exists "insert own" on public.todos;
drop policy if exists "update own" on public.todos;
drop policy if exists "delete own" on public.todos;

create policy "select own" on public.todos
  for select using (auth.uid() = user_id);
create policy "insert own" on public.todos
  for insert with check (auth.uid() = user_id);
create policy "update own" on public.todos
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own" on public.todos
  for delete using (auth.uid() = user_id);

-- 조회 성능 --------------------------------------------------------------
create index if not exists todos_user_idx on public.todos (user_id, done, target_date);


-- 일정 (캘린더 — 기념일·약속) --------------------------------------------------
-- 할 일과 따로 두는 이유: 일정엔 완료·이월 개념이 없고, 기념일은 매년 돌아오며
-- 날짜가 지나도 사라지면 안 된다.
create table if not exists public.events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title      text not null check (char_length(title) between 1 and 200),
  date       date not null,                     -- 시작일. 기념일이면 '원년'(1998-03-12)
  end_date   date,                              -- 여러 날 걸치는 일정의 마지막 날
  time       text,                              -- 'HH:MM' — 없으면 종일
  yearly     boolean not null default false,    -- 매년 반복(생일·기념일)
  kind       text not null default 'event'      -- 달력에 아이콘·색으로 구분해 표시
               check (kind in ('event','birthday','anniversary','trip','meeting','deadline')),
  note       text not null default '',
  category   text not null default 'work'        -- 'work'(업무) | 'life'(일상)
               check (category in ('work', 'life')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.events enable row level security;

drop policy if exists "events select own" on public.events;
drop policy if exists "events insert own" on public.events;
drop policy if exists "events update own" on public.events;
drop policy if exists "events delete own" on public.events;

create policy "events select own" on public.events for select using (auth.uid() = user_id);
create policy "events insert own" on public.events for insert with check (auth.uid() = user_id);
create policy "events update own" on public.events for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "events delete own" on public.events for delete using (auth.uid() = user_id);

create index if not exists events_user_date_idx on public.events (user_id, category, date);

-- 개인정보 (계정·주소·계좌 — 꺼내 쓰는 값) ------------------------------------
-- 옛 notes 를 백지에서 다시 설계한 것. 적어두는 곳이 아니라 꺼내 쓰는 곳이라
-- 검색과 복사가 전부다. 범위와 근거는 docs/product-spec.md.
--
-- ⚠️ 아래 drop 은 되돌릴 수 없다. 옛 메모 데이터를 버리기로 한 결정에 따른 것이고,
--    이 파일을 처음 실행하는 순간 사라진다. 이미 지웠다면 두 번째부터는 아무 일도 없다.
drop table if exists public.notes;

-- 열쇠 (사용자당 한 행) -------------------------------------------------------
-- 값을 잠금 비밀번호로 직접 암호화하지 않는 이유: 비밀번호를 바꿀 때마다 모든 값을
-- 다시 암호화해야 한다. 랜덤 데이터키(DEK)를 따로 두고 그것만 감싸면 이 한 행만 바뀐다.
-- salt·wrapped_dek 는 공개돼도 안전하다 — 잠금 비밀번호 없이는 쓸모가 없다.
create table if not exists public.personal_info_keys (
  user_id     uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  salt        text not null,                    -- base64. PBKDF2 salt (16바이트)
  wrapped_dek text not null,                    -- base64(iv ‖ 암호문+태그). KEK 로 감싼 DEK
  created_at  timestamptz not null default now()
);

alter table public.personal_info_keys enable row level security;

drop policy if exists "personal_info_keys select own" on public.personal_info_keys;
drop policy if exists "personal_info_keys insert own" on public.personal_info_keys;
drop policy if exists "personal_info_keys update own" on public.personal_info_keys;

create policy "personal_info_keys select own" on public.personal_info_keys for select using (auth.uid() = user_id);
create policy "personal_info_keys insert own" on public.personal_info_keys for insert with check (auth.uid() = user_id);
create policy "personal_info_keys update own" on public.personal_info_keys for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- delete 정책이 없는 것은 의도다. 열쇠를 지우면 남은 값을 영영 못 읽는다.

-- 카드 (제목 + 줄 여러 개) ----------------------------------------------------
-- title 과 각 줄의 label 은 평문이다 — 그래야 검색이 된다.
-- 각 줄의 value 는 예외 없이 암호문이다. 서버는 그 내용을 모른다.
-- 줄을 별도 테이블로 빼지 않은 이유: 카드 하나를 고치는 건 한 행의 단일 쓰기여야 한다.
create table if not exists public.personal_info (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title      text not null default '',
  lines      jsonb not null default '[]'::jsonb, -- [{id, label, value, masked}]
  pinned     boolean not null default false,
  used_at    timestamptz,                        -- 마지막으로 값을 꺼낸 시각 (정렬에 쓴다)
  category   text not null default 'work'        -- 'work'(업무) | 'life'(일상)
               check (category in ('work', 'life')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.personal_info enable row level security;

drop policy if exists "personal_info select own" on public.personal_info;
drop policy if exists "personal_info insert own" on public.personal_info;
drop policy if exists "personal_info update own" on public.personal_info;
drop policy if exists "personal_info delete own" on public.personal_info;

create policy "personal_info select own" on public.personal_info for select using (auth.uid() = user_id);
create policy "personal_info insert own" on public.personal_info for insert with check (auth.uid() = user_id);
create policy "personal_info update own" on public.personal_info for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "personal_info delete own" on public.personal_info for delete using (auth.uid() = user_id);

create index if not exists personal_info_user_idx
  on public.personal_info (user_id, category, pinned desc, used_at desc nulls last);
