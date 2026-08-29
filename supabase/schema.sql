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

-- 메모(notes) 는 재설계를 위해 이 파일에서 뺐다.
-- ⚠️ 운영 DB 의 public.notes 테이블과 데이터는 그대로 남아 있다 (드롭하지 않았다).
-- 새 설계가 정해지면 그때 마이그레이션하거나 드롭할 것.

-- 일정 (캘린더 — 기념일·약속) --------------------------------------------------
-- 할 일과 따로 두는 이유: 일정엔 완료·이월 개념이 없고, 기념일은 매년 돌아오며
-- 날짜가 지나도 사라지면 안 된다. 업무/일상 공간 구분도 두지 않는다(일정은 하나로).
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

create index if not exists events_user_date_idx on public.events (user_id, date);
