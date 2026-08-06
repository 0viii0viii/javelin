import { addDays, dateToStr, daysBetween, localTodayStr, strToDate } from './date';
import type { CalEvent, EventKind } from './types';

/**
 * 일정 종류 — 달력에서 한눈에 구분하려고 색과 아이콘을 함께 준다.
 * `icon` 은 24x24 스트로크 SVG 의 path 데이터 (컴포넌트에서 <path d={...}> 로 그린다).
 */
export const EVENT_KINDS: { id: EventKind; label: string; icon: string }[] = [
  {
    id: 'event',
    label: '일정',
    icon: 'M4 6.5h16v13.5H4zM4 10.5h16M8 4v4M16 4v4',
  },
  {
    id: 'birthday',
    label: '생일',
    icon: 'M5 20.5h14v-6.5H5zM12 14V9.5M12 7.8V5.5',
  },
  {
    id: 'anniversary',
    label: '기념일',
    icon: 'M12 20.2s-7.2-4.6-7.2-9.3A3.9 3.9 0 0 1 12 8.4a3.9 3.9 0 0 1 7.2 2.5c0 4.7-7.2 9.3-7.2 9.3z',
  },
  {
    id: 'trip',
    label: '여행',
    icon: 'M21 3.8 3 10.9l7 3 3 7zM10 13.9 21 3.8',
  },
  {
    id: 'meeting',
    label: '약속',
    icon: 'M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM4.5 20.2a7.5 7.5 0 0 1 15 0',
  },
  {
    id: 'deadline',
    label: '마감',
    icon: 'M6 21V4M6 5h11l-2.2 3.6L17 12.2H6',
  },
];

const KIND_MAP = new Map(EVENT_KINDS.map((k) => [k.id, k]));

/** 모르는 값이 와도 기본 종류로 떨어뜨린다 (구버전 행 대비). */
export function kindOf(e: { kind?: string | null }): (typeof EVENT_KINDS)[number] {
  return KIND_MAP.get((e.kind ?? 'event') as EventKind) ?? EVENT_KINDS[0];
}

/** 달력 한 칸에 놓이는 '그 해의 일정' — 매년 반복이면 해마다 다시 만들어진다. */
export interface EventOccurrence {
  event: CalEvent;
  date: string; // 이번 회차 시작일
  endDate: string; // 이번 회차 마지막 날 (하루짜리면 date 와 같다)
  /** 매년 반복일 때 몇 번째인지. 원년이면 0, 그 다음 해가 1. */
  nth: number;
}

/** 여러 날 일정의 길이(일). 하루면 0. */
function spanDays(e: CalEvent): number {
  return e.end_date ? Math.max(0, daysBetween(e.end_date, e.date)) : 0;
}

/** 2월 29일이 없는 해는 2월 28일로 당긴다 (윤년 생일). */
function sameDayInYear(dateStr: string, year: number): string {
  const d = strToDate(dateStr);
  const month0 = d.getMonth();
  const day = d.getDate();
  const shifted = new Date(year, month0, day);
  // Date 는 2/29 → 3/1 로 넘겨버리므로, 달이 바뀌었으면 그 달의 마지막 날로 되돌린다
  if (shifted.getMonth() !== month0) return dateToStr(new Date(year, month0 + 1, 0));
  return dateToStr(shifted);
}

function occurrenceIn(e: CalEvent, year: number): EventOccurrence {
  const date = e.yearly ? sameDayInYear(e.date, year) : e.date;
  return {
    event: e,
    date,
    endDate: addDays(date, spanDays(e)),
    nth: e.yearly ? year - strToDate(e.date).getFullYear() : 0,
  };
}

/** [from, to] 구간에 걸치는 회차를 모두 편다. 매년 반복은 해마다 하나씩. */
export function occurrencesBetween(
  events: CalEvent[],
  from: string,
  to: string,
): EventOccurrence[] {
  const y0 = strToDate(from).getFullYear();
  const y1 = strToDate(to).getFullYear();
  const out: EventOccurrence[] = [];
  for (const e of events) {
    if (e.yearly) {
      // 원년보다 앞선 해는 아직 '있지도 않은' 일정이라 건너뛴다
      const first = strToDate(e.date).getFullYear();
      for (let y = Math.max(y0 - 1, first); y <= y1 + 1; y += 1) {
        const o = occurrenceIn(e, y);
        if (o.endDate >= from && o.date <= to) out.push(o);
      }
    } else {
      const o = occurrenceIn(e, 0);
      if (o.endDate >= from && o.date <= to) out.push(o);
    }
  }
  return out.sort(sortByDate);
}

function sortByDate(a: EventOccurrence, b: EventOccurrence): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  // 종일 일정을 먼저, 그 다음 시각 순
  const at = a.event.time ?? '';
  const bt = b.event.time ?? '';
  return at.localeCompare(bt);
}

/** 그 날 하루에 걸치는 회차 (여러 날 일정은 중간 날에도 걸린다). */
export function occurrencesOn(events: CalEvent[], dateStr: string): EventOccurrence[] {
  return occurrencesBetween(events, dateStr, dateStr);
}

/** 날짜별 회차 — 달력 셀에 제목을 한 줄씩 그리는 데 쓴다. 여러 날 일정은 걸치는 날마다 들어간다. */
export function groupByDate(occurrences: EventOccurrence[]): Record<string, EventOccurrence[]> {
  const map: Record<string, EventOccurrence[]> = {};
  for (const o of occurrences) {
    for (let d = o.date; d <= o.endDate; d = addDays(d, 1)) {
      (map[d] ??= []).push(o);
    }
  }
  return map;
}

/** 오늘 이후로 다가오는 회차 — 오늘 진행 중인 것도 포함한다. */
export function upcoming(
  events: CalEvent[],
  days: number,
  todayStr = localTodayStr(),
): EventOccurrence[] {
  return occurrencesBetween(events, todayStr, addDays(todayStr, days));
}

/** 남은 날짜 배지. 오늘/내일은 말로, 나머지는 D-n. */
export function eventDday(o: EventOccurrence, todayStr = localTodayStr()): string {
  if (o.date <= todayStr && todayStr <= o.endDate) return '오늘';
  const diff = daysBetween(o.date, todayStr);
  if (diff === 1) return '내일';
  if (diff > 0) return `D-${diff}`;
  return `D+${-diff}`;
}

/** 기념일 회차 표시 — 원년으로부터 몇 해가 지났는지. 원년(nth 0)엔 붙이지 않는다. */
export function nthLabel(o: EventOccurrence): string {
  if (!o.event.yearly || o.nth <= 0) return '';
  return `${o.nth}주년`;
}

/** 시각 표기 — 없으면 '종일'. */
export function timeLabel(e: CalEvent): string {
  return e.time ? e.time : '종일';
}
