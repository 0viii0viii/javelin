import { addDays, dateToStr, localTodayStr, strToDate } from './date';
import type { EventKind } from './types';

/**
 * 한 줄로 적은 일정을 읽어낸다 — `8/10-13 제주도 여행`, `내일 3시 팀 미팅`, `3/12 엄마 생신`.
 *
 * 이 앱은 할 일도 메모도 알람도 전부 '한 줄 적고 엔터'다. 일정만 폼을 채우게 하지 않으려고 둔다.
 * 잘못 읽을 위험은 **저장 전에 해석 결과를 그대로 보여주는 것**으로 막는다 (CalendarView 미리보기).
 */
export interface ParsedEvent {
  title: string;
  date: string;
  end_date: string | null;
  time: string | null;
  yearly: boolean;
  kind: EventKind;
  /** 문장에서 날짜를 실제로 읽어냈는지. 못 읽었으면 달력에서 고른 날을 쓴다. */
  hasDate: boolean;
}

const WEEKDAYS = '일월화수목금토';

/** 제목에 든 낱말로 종류를 짐작한다. 위에서부터 먼저 걸리는 것이 이긴다. */
const KIND_WORDS: [EventKind, RegExp][] = [
  ['birthday', /생일|생신|돌잔치/],
  ['anniversary', /기념일|결혼|주년|백일/],
  ['trip', /여행|휴가|출장|캠핑|워케이션|MT/],
  ['deadline', /마감|제출|접수|납부|결제|신청|만료|마지막/],
  ['meeting', /미팅|회의|약속|회식|모임|면접|상담|데이트|점심|저녁|술/],
];

interface Hit {
  index: number;
  length: number;
  date: string;
}

/**
 * 연도 없이 적은 날짜를 '가장 가까운 앞날'로 맞춘다.
 * 며칠 지난 날짜는 올해 그대로 둔다 — 지난주 일을 적는 경우가 더 흔하고,
 * `8/10` 을 치는 도중의 `8/1` 이 내년으로 튀어 보이지 않게 하려는 것도 있다.
 */
const GRACE_DAYS = 45;

function resolveMonthDay(month: number, day: number, todayStr: string): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const year = strToDate(todayStr).getFullYear();
  const make = (y: number) => {
    const d = new Date(y, month - 1, day);
    return d.getMonth() === month - 1 ? dateToStr(d) : null; // 2/30 같은 없는 날짜
  };
  const now = make(year);
  if (now && now >= addDays(todayStr, -GRACE_DAYS)) return now;
  return make(year + 1) ?? now;
}

/** 날짜 없이 '10일'만 적었을 때 — 이번 달, 지났으면 다음 달. */
function resolveDayOnly(day: number, todayStr: string, anchor?: string): string | null {
  if (day < 1 || day > 31) return null;
  const base = strToDate(anchor ?? todayStr);
  const make = (offset: number) => {
    const d = new Date(base.getFullYear(), base.getMonth() + offset, day);
    return d.getMonth() === (((base.getMonth() + offset) % 12) + 12) % 12 ? dateToStr(d) : null;
  };
  const limit = anchor ?? todayStr;
  const now = make(0);
  if (now && now >= limit) return now;
  return make(1) ?? now;
}

/** '다음주 월요일' 같은 요일 표현. 접두어가 없으면 '오늘 이후 가장 가까운 그 요일'. */
function resolveWeekday(prefix: string | undefined, wd: number, todayStr: string): string {
  const today = strToDate(todayStr);
  const sunday = addDays(todayStr, -today.getDay());
  const next = /다음|담|차/.test(prefix ?? '');
  let d = addDays(sunday, wd + (next ? 7 : 0));
  if (!next && d < todayStr) d = addDays(d, 7);
  return d;
}

interface Pattern {
  re: RegExp;
  get(m: RegExpExecArray, todayStr: string, anchor?: string): string | null;
}

const PATTERNS: Pattern[] = [
  // 2026/8/10 · 2026.8.10
  {
    re: /(\d{4})[./](\d{1,2})[./](\d{1,2})/,
    get: (m) => {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return d.getMonth() === Number(m[2]) - 1 ? dateToStr(d) : null;
    },
  },
  // 8/10 · 8.10
  { re: /(\d{1,2})[./](\d{1,2})/, get: (m, today) => resolveMonthDay(Number(m[1]), Number(m[2]), today) },
  // 8월 10일
  { re: /(\d{1,2})\s*월\s*(\d{1,2})\s*일?/, get: (m, today) => resolveMonthDay(Number(m[1]), Number(m[2]), today) },
  // 10일
  { re: /(\d{1,2})\s*일/, get: (m, today, anchor) => resolveDayOnly(Number(m[1]), today, anchor) },
  // 오늘 · 내일 · 모레 · 글피
  {
    re: /(오늘|내일|낼|모레|글피)/,
    get: (m, today) => addDays(today, { 오늘: 0, 내일: 1, 낼: 1, 모레: 2, 글피: 3 }[m[1]] ?? 0),
  },
  // (다음주) 월요일
  {
    re: /(이번\s*주|다음\s*주|담주|차주)?\s*([월화수목금토일])요일/,
    get: (m, today) => resolveWeekday(m[1], WEEKDAYS.indexOf(m[2]), today),
  },
  // 다음주 월 — 접두어가 있을 때만 (그냥 '월'은 8월의 월일 수 있다)
  {
    re: /(이번\s*주|다음\s*주|담주|차주)\s*([월화수목금토일])(?!요일)/,
    get: (m, today) => resolveWeekday(m[1], WEEKDAYS.indexOf(m[2]), today),
  },
];

/** 문장에서 가장 앞에 나오는 날짜 표현 하나. 같은 자리면 길게 잡은 쪽이 이긴다. */
function findDate(s: string, todayStr: string, anchor?: string): Hit | null {
  let best: Hit | null = null;
  for (const p of PATTERNS) {
    const m = p.re.exec(s);
    if (!m) continue;
    if (best && (m.index > best.index || (m.index === best.index && m[0].length <= best.length))) continue;
    const date = p.get(m, todayStr, anchor);
    if (!date) continue;
    best = { index: m.index, length: m[0].length, date };
  }
  return best;
}

/** 시각 표현 → 'HH:MM'. 오후·저녁이 붙거나 1~6시면 오후로 읽는다 (3시 미팅 = 15:00). */
function findTime(s: string): { index: number; length: number; time: string } | null {
  const colon = /(\d{1,2})\s*:\s*(\d{2})/.exec(s);
  if (colon) {
    const h = Number(colon[1]);
    const min = Number(colon[2]);
    if (h < 24 && min < 60)
      return {
        index: colon.index,
        length: colon[0].length,
        time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      };
  }
  // '8시간 집중' 의 '8시' 를 시각으로 읽지 않게 '시간' 은 뺀다
  const m = /(오전|오후|아침|점심|저녁|밤|새벽)?\s*(\d{1,2})\s*시(?!간)\s*(반|(\d{1,2})\s*분)?/.exec(s);
  if (!m) return null;
  let h = Number(m[2]);
  if (h > 23) return null;
  const mark = m[1];
  if (/오후|저녁|밤/.test(mark ?? '') && h < 12) h += 12;
  else if (mark === '점심' && h < 6) h += 12;
  else if (!mark && h >= 1 && h <= 6) h += 12; // 말할 때의 '3시'는 대개 오후
  const min = m[3] === '반' ? 30 : Number(m[4] ?? 0);
  if (min > 59) return null;
  return {
    index: m.index,
    length: m[0].length,
    time: `${String(h % 24).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
  };
}

/** 읽어낸 자리를 공백으로 지운다 — 남는 글자가 곧 제목이 된다. */
function blank(s: string, index: number, length: number): string {
  return s.slice(0, index) + ' '.repeat(length) + s.slice(index + length);
}

function cleanTitle(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)(에|까지|부터|쯤|경)(\s|$)/g, ' ')
    .replace(/^[\s~\-–—·,.]+|[\s~\-–—·,.]+$/g, '')
    .trim();
}

export function parseEventLine(
  input: string,
  picked: string,
  todayStr = localTodayStr(),
): ParsedEvent {
  let s = input;

  const yearlyM = /매년|해마다|매해/.exec(s);
  if (yearlyM) s = blank(s, yearlyM.index, yearlyM[0].length);

  // 기간 — '3박 4일'(밤 수) 또는 '4일간'(날 수). 날짜보다 먼저 걷어내야 '4일'을 날짜로 읽지 않는다.
  let nights: number | null = null;
  const nightM = /(\d{1,2})\s*박\s*(?:(\d{1,2})\s*일)?/.exec(s);
  const durM = /(\d{1,2})\s*일\s*(?:간|동안)/.exec(s);
  if (nightM) {
    nights = Number(nightM[1]);
    s = blank(s, nightM.index, nightM[0].length);
  } else if (durM) {
    nights = Math.max(0, Number(durM[1]) - 1);
    s = blank(s, durM.index, durM[0].length);
  }

  // 시각 — '3시'가 '3일'로 읽히지 않게 날짜보다 먼저
  const timeHit = findTime(s);
  if (timeHit) s = blank(s, timeHit.index, timeHit.length);
  const allDay = /종일|하루\s*종일/.exec(s);
  if (allDay) s = blank(s, allDay.index, allDay[0].length);

  let date: string | null = null;
  let end: string | null = null;

  const d1 = findDate(s, todayStr);
  if (d1) {
    date = d1.date;
    const after = s.slice(d1.index + d1.length);
    const sep = /^\s*(?:~|-|–|—|부터)\s*/.exec(after);
    s = blank(s, d1.index, d1.length);
    if (sep) {
      const restAt = d1.index + d1.length + sep[0].length;
      const rest = s.slice(restAt);
      // '8/10-13' 처럼 끝 날짜에 달을 안 적으면 시작일의 달에서 센다
      const bare = /^(\d{1,2})\s*일?(?!\s*[:시월.\/])/.exec(rest);
      const d2 = bare
        ? { index: 0, length: bare[0].length, date: resolveDayOnly(Number(bare[1]), todayStr, date) }
        : findDate(rest, todayStr, date);
      if (d2?.date && d2.index === 0) {
        end = d2.date;
        s = blank(s, d1.index + d1.length, sep[0].length + d2.length);
      }
    }
  }

  if (!date) date = picked;
  if (!end && nights !== null) end = addDays(date, nights);
  if (end && end <= date) end = null;

  const title = cleanTitle(s);

  let kind: EventKind = 'event';
  for (const [id, re] of KIND_WORDS) {
    if (re.test(title)) {
      kind = id;
      break;
    }
  }
  // '금요일까지 세금계산서' — 마감으로 읽는다 (다른 낱말이 없고, 기간이 아닐 때만)
  if (kind === 'event' && !end && /까지/.test(input)) kind = 'deadline';

  return {
    title,
    date,
    end_date: end,
    time: allDay ? null : (timeHit?.time ?? null),
    yearly: Boolean(yearlyM) || kind === 'birthday' || kind === 'anniversary',
    kind,
    hasDate: Boolean(d1),
  };
}

/** 달력에서 끌어 고른 구간을 입력창 문구로 — '8/10-13' · '8/28-9/2'. */
export function rangeToText(from: string, to: string): string {
  const a = strToDate(from);
  const b = strToDate(to);
  const head = `${a.getMonth() + 1}/${a.getDate()}`;
  if (from === to) return `${head} `;
  const tail =
    a.getMonth() === b.getMonth() ? String(b.getDate()) : `${b.getMonth() + 1}/${b.getDate()}`;
  return `${head}-${tail} `;
}
