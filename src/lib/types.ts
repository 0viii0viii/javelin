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

/**
 * 카드 안의 줄 하나 — 라벨과 값 한 쌍 (`ID: heon@work`).
 *
 * `label` 은 평문이다. 검색이 제목과 라벨로만 되기 때문이고, 그래서 여기 뜻이 드러나는 말을
 * 적어야 나중에 찾을 수 있다. `secret` 이면 `value` 는 평문이 아니라
 * base64(iv ‖ 암호문+태그) 다 — `src/lib/crypto.ts` 를 거쳐야 읽힌다.
 */
export interface InfoLine {
  id: string;
  label: string;
  value: string;
  secret: boolean;
}

/** DB `personal_info` 행 한 개 — 카드 하나(제목 + 줄 여러 개). */
export interface PersonalInfo {
  id: string;
  user_id: string;
  title: string;
  lines: InfoLine[];
  pinned: boolean;
  used_at: string | null;
  created_at: string;
  updated_at: string;
}
