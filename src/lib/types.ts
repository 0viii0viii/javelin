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
 * 노트 안의 항목 한 줄.
 * `키: 값` 으로 입력하면 첫 콜론 기준으로 갈라지고, 콜론이 없으면 k 가 빈 문자열(메모 줄).
 */
export interface NoteEntry {
  id: string;
  k: string;
  v: string;
  at: string; // 추가 시각 ISO
}

/** DB `notes` 행 한 개 — 영구 기록(포스트잇). */
export interface Note {
  id: string;
  user_id: string;
  title: string;
  content: string; // 레거시(구버전 tiptap html) — 신규 저장은 entries 로만
  entries: NoteEntry[];
  tags: string[];
  category: Category;
  pinned: boolean;
  deleted_at: string | null;
  used_at: string | null;
  created_at: string;
  updated_at: string;
}
