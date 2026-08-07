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
 * 노트 안의 항목 한 줄 — 칸(field) 여러 개로 이뤄진다.
 * `피그마:ID:PW` 처럼 콜론을 몇 개든 쓸 수 있고, 콜론이 없으면 그냥 한 줄 메모다.
 *
 * `k`/`v` 는 칸이 둘뿐이던 시절의 형식. 새 저장에도 함께 채워 넣는다 —
 * 웹(PWA)과 데스크톱이 서로 다른 버전으로 돌아가는 동안 옛 클라이언트가 내용을 못 읽는 걸 막으려고.
 */
export interface NoteEntry {
  id: string;
  f?: string[]; // 칸 목록 (없으면 k/v 에서 만든다)
  k: string;
  v: string;
  at: string; // 추가 시각 ISO
  // 마지막 칸이 여러 줄인지. 주소·계좌 안내문처럼 덩어리로 있어야 뜻이 사는 글을 위한 것.
  // 옛 클라이언트는 이 값을 몰라도 그냥 한 줄로 보여줄 뿐이라 안전하다.
  m?: boolean;
  // 카드 미리보기에서 값을 가릴지. 화면을 띄워둔 채 회의하는 일이 잦아서 둔다.
  // 가려도 복사는 그대로 되고, 노트를 펼치면 보인다 — 잠금이 아니라 '어깨너머' 가리개다.
  s?: boolean;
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
