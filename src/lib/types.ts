/** 반복 규칙 — 완료 시 다음 회차가 생긴다. */
export type RepeatRule = 'daily' | 'weekdays' | 'weekly' | 'monthly';

/** 할 일 분류: 업무 / 일상. */
export type Category = 'work' | 'life';

/** DB `todos` 행 한 개 (서버 원본 그대로). */
export interface Todo {
  id: string;
  user_id: string;
  content: string;
  done: boolean;
  target_date: string; // YYYY-MM-DD
  created_at: string;
  completed_at: string | null;
  sort_order: number;
  category: Category;
  remind_at: string | null;
  remind_rule: RepeatRule | null; // 알림 반복 (null 이면 1회성)
  due_date: string | null; // YYYY-MM-DD
  repeat: RepeatRule | null;
}

/** 화면용 Todo — carried_over 는 클라이언트가 계산해 붙인 파생 플래그. */
export interface TodoView extends Todo {
  carried_over: boolean;
}

/**
 * DB `events` 행 한 개 — 캘린더 일정.
 * `yearly` 면 `date` 는 '원년'이다 (1998-03-12 → 매년 3월 12일, 몇 번째인지도 계산할 수 있다).
 */
export type EventKind = 'event' | 'birthday' | 'anniversary' | 'trip' | 'meeting' | 'deadline';

export interface CalEvent {
  id: string;
  user_id: string;
  title: string;
  date: string; // YYYY-MM-DD
  end_date: string | null;
  time: string | null; // 'HH:MM' — 없으면 종일
  yearly: boolean;
  kind: EventKind;
  note: string;
  created_at: string;
  updated_at: string;
}
