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
  routine_previous_id: string | null;
  routine_completed_once: boolean;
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
  category: Category;
  created_at: string;
  updated_at: string;
}

/**
 * 카드 안의 줄 하나 — 라벨과 값 한 쌍 (`ID: heon@work`).
 *
 * `label` 은 평문이다. 검색이 제목과 라벨로만 되기 때문이고, 그래서 여기 뜻이 드러나는 말을
 * 적어야 나중에 찾을 수 있다.
 *
 * `value` 는 **예외 없이 암호화돼 있다** (`1.` + base64(iv ‖ 암호문+태그)).
 * 한때는 가린 값만 암호화했는데, 그 근거였던 '값도 검색해야 한다'가 사실이 아니었다 —
 * 검색은 제목과 라벨만 본다. 그래서 평문으로 둘 이유가 없었다.
 *
 * `masked` 는 저장 방식이 아니라 **화면에서 가릴지**만 정한다. 어깨너머 가리개지 잠금이 아니다.
 */
export interface InfoLine {
  id: string;
  label: string;
  value: string;
  masked: boolean;
}

/** DB `personal_info` 행 한 개 — 카드 하나(제목 + 줄 여러 개). */
export interface PersonalInfo {
  id: string;
  user_id: string;
  title: string;
  lines: InfoLine[];
  pinned: boolean;
  used_at: string | null;
  category: Category;
  created_at: string;
  updated_at: string;
}
