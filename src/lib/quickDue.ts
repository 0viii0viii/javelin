import { addDays, dateToStr, localTodayStr, strToDate } from './date';

const weekdays = '일월화수목금토';
const deadline = /(?:^|\s)(?:(오늘|내일|모레)|(?:(이번|다음)\s*주\s*)?([일월화수목금토])요일|(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일|(\d{4}-\d{2}-\d{2}))\s*까지(?=$|[\s,.!?。])/;
const otherDate = /[일월화수목금토]요일|오늘|내일|모레|어제|주말|말일|(?:내후|내|작|금)년|올해|[내이]달|\d\s*(?:년|월|일|[./-]\s*\d)|(?:다다음|다음|지난|저번|매|이번)\s*(?:주|달|월|년)/;
const unsupportedQualifier = /(?:^|\s)(?:다음|이번|지난|저번|다다음|오는|다가오는|격주)$/;
const alternative = /^[\s,.]*(?:또는|혹은|아니면)\s/;

/** 빠른 추가에서는 단일 날짜에 붙은 '까지'만 마감으로 제안한다. */
export function quickDueSuggestion(text: string, today = localTodayStr()): string | null {
  const normalized = text.normalize('NFC');
  const match = deadline.exec(normalized);
  if (!match) return null;

  const before = normalized.slice(0, match.index);
  const after = normalized.slice(match.index + match[0].length);
  if (otherDate.test(before) || otherDate.test(after) || /까지/.test(before + after)) return null;
  // 지원하지 않는 수식어 뒤에서 '금요일'만 골라 다른 날짜로 해석하지 않는다.
  if (unsupportedQualifier.test(before.trimEnd()) || alternative.test(after)) return null;

  const [, relative, week, weekday, year, month, day, iso] = match;
  const current = strToDate(today);
  if (relative) return addDays(today, ['오늘', '내일', '모레'].indexOf(relative));
  if (weekday) {
    const target = weekdays.indexOf(weekday);
    // '다음 주'는 오늘로부터 7일 뒤가 아니라 다음 월요일에 시작한다.
    const offset = week
      ? (target + 6) % 7 - (current.getDay() + 6) % 7 + (week === '다음' ? 7 : 0)
      : (target - current.getDay() + 7) % 7;
    return offset >= 0 ? addDays(today, offset) : null;
  }

  // 연도가 없는 날짜는 올해 안에서만 해석한다. Date의 월·일 자동 보정도 거부한다.
  const date = iso ?? `${year ?? today.slice(0, 4)}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return date >= today && dateToStr(strToDate(date)) === date ? date : null;
}
