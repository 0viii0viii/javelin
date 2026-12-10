-- Javelin — Supabase 스키마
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

-- 반복 회차 전환 (기존 DB 에는 이 트랜잭션만 실행할 수 있다) -----------------------
begin;

alter table public.todos
  add column if not exists routine_previous_id uuid,
  add column if not exists routine_completed_once boolean not null default false;

-- 이전 버전의 완료 행에는 후속 회차 ID가 없다. 제목 등으로 추정하면 동명 루틴을
-- 합칠 수 있으므로, 완료 이력만 보존하고 기존 미완료 행은 각자 독립 회차로 둔다.
update public.todos
set routine_completed_once = true
where done and repeat is not null and not routine_completed_once;

-- 원본 삭제 후에도 회차의 식별자를 보존한다. 각 원본은 후속 행을 최대 하나 가질 수 있다.
create unique index if not exists todos_routine_previous_idx
  on public.todos (user_id, routine_previous_id)
  where routine_previous_id is not null;

create or replace function public.preserve_routine_history()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.routine_previous_id := old.routine_previous_id;
  -- 후속 회차를 삭제하거나 원본을 다시 열어도 최초 완료 이력은 유지한다.
  -- RPC 출시 전에 구버전 앱이 직접 완료한 경우도 같은 이력으로 처리한다.
  new.routine_completed_once := old.routine_completed_once
    or (old.done and old.repeat is not null)
    or (new.done and new.repeat is not null);
  return new;
end;
$$;

revoke execute on function public.preserve_routine_history() from public, anon, authenticated;

drop trigger if exists todos_preserve_routine_history on public.todos;
create trigger todos_preserve_routine_history
  before update of done, repeat, routine_previous_id, routine_completed_once on public.todos
  for each row execute function public.preserve_routine_history();

create or replace function public.set_todo_completion(
  p_id uuid,
  p_done boolean,
  p_local_today date,
  p_source_content text,
  p_next_content text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  source public.todos%rowtype;
  next_day date;
  first_month date;
  next_month date;
  monthly_day integer;
begin
  -- 같은 원본의 완료/해제 요청을 직렬화한다. 기존 SELECT/UPDATE/INSERT RLS를 적용한다.
  select * into source
  from public.todos
  where id = p_id and user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'Todo not found' using errcode = 'PT404';
  end if;
  if source.done = p_done then
    return;
  end if;

  update public.todos
  set done = p_done, completed_at = case when p_done then statement_timestamp() end
  where id = p_id;

  if not p_done or source.repeat is null or source.routine_completed_once then
    return;
  end if;

  -- 체크리스트는 브라우저 DOM으로 풀기 때문에 변환에 쓴 본문이 최신인지 확인한다.
  if source.content is distinct from p_source_content then
    raise exception 'Todo content changed during completion' using errcode = 'PT409';
  end if;
  if p_local_today is null or not isfinite(p_local_today) then
    raise exception 'A local completion date is required' using errcode = '22023';
  end if;

  case source.repeat
    when 'daily' then
      next_day := greatest(source.target_date, p_local_today) + 1;
    when 'weekdays' then
      next_day := greatest(source.target_date, p_local_today) + 1;
      next_day := next_day + case extract(isodow from next_day)
        when 6 then 2 when 7 then 1 else 0 end;
    when 'weekly' then
      next_day := source.target_date + (greatest(p_local_today - source.target_date, 0) / 7 + 1) * 7;
    when 'monthly' then
      first_month := (date_trunc('month', source.target_date::timestamp) + interval '1 month')::date;
      next_month := greatest(first_month, date_trunc('month', p_local_today::timestamp)::date);

      -- 한 번 줄어든 일자는 이후에도 유지된다. 연속한 두 해의 2월 중 적어도
      -- 하나는 28일까지이므로, 처음 24개월 이후에는 일자가 더 줄어들지 않는다.
      select least(
        extract(day from source.target_date)::integer,
        min(extract(day from month_start + interval '1 month - 1 day')::integer)
      )
      into monthly_day
      from generate_series(
        first_month::timestamp,
        least(next_month::timestamp, first_month + interval '23 months'),
        interval '1 month'
      ) as months(month_start);

      next_day := next_month + monthly_day - 1;
      if next_day <= p_local_today then
        next_month := (next_month + interval '1 month')::date;
        next_day := next_month + least(
          monthly_day,
          extract(day from next_month + interval '1 month - 1 day')::integer
        ) - 1;
      end if;
  end case;

  insert into public.todos (routine_previous_id, content, target_date, sort_order, category, repeat, due_date)
  values (
    source.id, p_next_content, next_day, source.sort_order, source.category, source.repeat,
    case when source.due_date is not null then next_day end
  );
end;
$$;

revoke execute on function public.set_todo_completion(uuid, boolean, date, text, text)
  from public, anon, authenticated;
grant execute on function public.set_todo_completion(uuid, boolean, date, text, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
-- 반복 회차 전환 끝 --------------------------------------------------------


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
-- 옛 메모 테이블은 2026-08-29 에 드롭했다. 이 줄은 다른 환경에 남아 있을 경우를 위해 둔다.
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
