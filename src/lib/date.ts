// 날짜 경계 판단은 항상 '클라이언트 로컬' 기준으로 한다 (Supabase 기본 UTC 주의, CLAUDE.md §6).

/** Date → 로컬 YYYY-MM-DD. */
export function dateToStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 로컬 오늘 날짜를 YYYY-MM-DD 로. */
export function localTodayStr(d = new Date()): string {
  return dateToStr(d);
}

/** YYYY-MM-DD → 그 날 자정(로컬) Date. */
export function strToDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

/** 그 날짜 00:00:00(로컬)의 ISO timestamptz. */
export function dayStartISO(s: string): string {
  return strToDate(s).toISOString();
}

/** 그 날짜의 '끝'(= 다음날 00:00, 로컬)의 ISO timestamptz. */
export function dayEndISO(s: string): string {
  return strToDate(addDays(s, 1)).toISOString();
}

/** 로컬 오늘 00:00 ISO (오늘 완료분 하한). */
export function localTodayStartISO(d = new Date()): string {
  return dayStartISO(dateToStr(d));
}

/** YYYY-MM-DD 에 n일 더한 YYYY-MM-DD (음수 가능). */
export function addDays(s: string, n: number): string {
  const d = strToDate(s);
  d.setDate(d.getDate() + n);
  return dateToStr(d);
}

/** 표시용 라벨: "7월 2일 수요일". */
const labelFmt = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
});
export function dayLabel(s: string): string {
  return labelFmt.format(strToDate(s));
}

/** '오늘/어제/내일' 상대 라벨 (없으면 null). */
export function relativeLabel(s: string, todayStr = localTodayStr()): string | null {
  if (s === todayStr) return '오늘';
  if (s === addDays(todayStr, -1)) return '어제';
  if (s === addDays(todayStr, 1)) return '내일';
  return null;
}

/** 짧은 상대 시각: "방금 · 5분 전 · 3시간 전 · 어제 · 5일 전 · 2026-06-30". */
const shortDateFmt = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric' });
export function relativeTime(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const min = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day === 1) return '어제';
  if (day < 7) return `${day}일 전`;
  if (then.getFullYear() !== now.getFullYear()) return dateToStr(then);
  return shortDateFmt.format(then);
}

/** 두 날짜(YYYY-MM-DD) 사이의 일수. a 가 b 보다 뒤면 양수. */
export function daysBetween(a: string, b: string): number {
  return Math.round((strToDate(a).getTime() - strToDate(b).getTime()) / 86_400_000);
}

/** 마감일 D-day 라벨: "D-DAY" · "D-3" · "D+2"(지남). */
export function ddayLabel(due: string, todayStr = localTodayStr()): string {
  const diff = daysBetween(due, todayStr);
  if (diff === 0) return 'D-DAY';
  return diff > 0 ? `D-${diff}` : `D+${-diff}`;
}

/** 마감이 지났거나 오늘인지 (배지를 붉게 칠할 기준). */
export function isDueUrgent(due: string, todayStr = localTodayStr()): boolean {
  return due <= todayStr;
}

/**
 * 반복 규칙에 따른 다음 회차 날짜.
 * 밀린 항목(과거 target_date)을 완료해도 과거 날짜가 다시 생기지 않도록,
 * 오늘보다 뒤가 될 때까지 규칙을 반복 적용한다.
 */
export function nextOccurrence(
  from: string,
  rule: 'daily' | 'weekdays' | 'weekly' | 'monthly',
  todayStr = localTodayStr(),
): string {
  let d = from;
  let guard = 0;
  do {
    if (rule === 'daily') d = addDays(d, 1);
    else if (rule === 'weekly') d = addDays(d, 7);
    else if (rule === 'weekdays') {
      do {
        d = addDays(d, 1);
      } while ([0, 6].includes(strToDate(d).getDay())); // 토·일 건너뜀
    } else {
      // 매월 같은 날. 말일이 없는 달(2/31 등)은 그 달의 마지막 날로 맞춘다.
      const base = strToDate(d);
      const day = base.getDate();
      const t = new Date(base.getFullYear(), base.getMonth() + 1, 1);
      const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
      t.setDate(Math.min(day, last));
      d = dateToStr(t);
    }
  } while (d <= todayStr && ++guard < 400);
  return d;
}

/**
 * 반복 알림의 다음 시각 — 시:분은 유지하고 날짜만 규칙대로 민다.
 * 앱이 꺼져 있어 여러 회차를 놓쳤어도 '지금 이후'가 될 때까지 진행한다.
 */
export function nextReminderAt(
  iso: string,
  rule: 'daily' | 'weekdays' | 'weekly' | 'monthly',
  now = Date.now(),
): string {
  const d = new Date(iso);
  let guard = 0;
  do {
    if (rule === 'daily') d.setDate(d.getDate() + 1);
    else if (rule === 'weekly') d.setDate(d.getDate() + 7);
    else if (rule === 'weekdays') {
      do {
        d.setDate(d.getDate() + 1);
      } while (d.getDay() === 0 || d.getDay() === 6); // 토·일 건너뜀
    } else {
      // 매월 같은 날. 그 날이 없는 달이면 말일로.
      const day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, last));
    }
  } while (d.getTime() <= now && ++guard < 500);
  return d.toISOString();
}

/** 반복 알림 표시: "매일 14:00" · "매주 금 15:00" · "평일 09:00" · "매월 1일 10:00". */
const weekdayFmt = new Intl.DateTimeFormat('ko-KR', { weekday: 'short' });
export function reminderLabel(iso: string, rule: 'daily' | 'weekdays' | 'weekly' | 'monthly' | null): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (!rule) return time;
  if (rule === 'daily') return `매일 ${time}`;
  if (rule === 'weekdays') return `평일 ${time}`;
  if (rule === 'weekly') return `매주 ${weekdayFmt.format(d)} ${time}`;
  return `매월 ${d.getDate()}일 ${time}`;
}

/**
 * 달력 그리드용 6주(42칸) 날짜 배열. 일요일 시작.
 * 각 칸은 { str, day, inMonth }.
 */
export function monthGrid(year: number, month0: number) {
  const first = new Date(year, month0, 1);
  const start = new Date(year, month0, 1 - first.getDay()); // 그 주 일요일
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return {
      str: dateToStr(d),
      day: d.getDate(),
      inMonth: d.getMonth() === month0,
      dow: d.getDay(), // 0=일 … 6=토
    };
  });
}
