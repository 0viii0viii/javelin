import { useEffect, useState } from 'react';
import { monthGrid, strToDate } from '../lib/date';
import type { Category } from '../lib/types';

interface Props {
  todayStr: string;
  tab: Category;
  onPick: (dateStr: string) => void;
  fetchMonthCounts: (year: number, month0: number, category: Category) => Promise<Record<string, number>>;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const monthFmt = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });

/** 설정 드롭다운 안에 펼쳐지는 달력 — 날짜를 고르면 그 날 섹션으로 이동. */
export function CalendarPanel({ todayStr, tab, onPick, fetchMonthCounts }: Props) {
  const today = strToDate(todayStr);
  const [year, setYear] = useState(today.getFullYear());
  const [month0, setMonth0] = useState(today.getMonth());
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    void fetchMonthCounts(year, month0, tab).then((c) => {
      if (alive) setCounts(c);
    });
    return () => {
      alive = false;
    };
  }, [year, month0, tab, fetchMonthCounts]);

  function shiftMonth(delta: number) {
    const d = new Date(year, month0 + delta, 1);
    setYear(d.getFullYear());
    setMonth0(d.getMonth());
  }

  return (
    <div className="cal-panel">
      <div className="cal-head">
        <button type="button" className="cal-nav" onClick={() => shiftMonth(-1)} aria-label="이전 달">‹</button>
        <span className="cal-title">{monthFmt.format(new Date(year, month0, 1))}</span>
        <button type="button" className="cal-nav" onClick={() => shiftMonth(1)} aria-label="다음 달">›</button>
      </div>

      <div className="cal-grid cal-weekdays">
        {WEEKDAYS.map((w) => (
          <span key={w} className="cal-wd">{w}</span>
        ))}
      </div>

      <div className="cal-grid">
        {monthGrid(year, month0).map((c) => {
          const count = counts[c.str] ?? 0;
          return (
            <button
              type="button"
              key={c.str}
              className={`cal-cell${c.inMonth ? '' : ' outside'}${c.str === todayStr ? ' today' : ''}`}
              onClick={() => onPick(c.str)}
            >
              <span className="cal-day">{c.day}</span>
              {count > 0 && <span className="cal-count">{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
