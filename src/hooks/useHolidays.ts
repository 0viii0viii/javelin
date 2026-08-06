import { useEffect, useState } from 'react';
import { getHolidayPreset } from '@hyunbinseo/holidays-kr';

export type HolidayMap = Record<string, readonly string[]>;

/**
 * 데이터에는 들어 있지만 '쉬는 날'이 아닌 것 — 빨갛게 칠하면 거짓말이 된다.
 * 제헌절은 국경일이지만 2008년부터 공휴일이 아니다.
 * (근로자의 날인 노동절은 관공서는 열지만 대부분의 직장은 쉬므로 그대로 둔다.)
 */
const NOT_A_DAY_OFF = new Set(['제헌절']);

export function isDayOff(names: readonly string[] | undefined): boolean {
  return Boolean(names?.some((n) => !NOT_A_DAY_OFF.has(n)));
}

// 연도별로 한 번만 불러와 재사용한다 (달을 넘길 때마다 다시 부르지 않게).
const cache = new Map<number, HolidayMap>();

async function loadYear(year: number): Promise<HolidayMap> {
  const hit = cache.get(year);
  if (hit) return hit;
  try {
    const preset = await getHolidayPreset(String(year));
    const map = preset as HolidayMap;
    cache.set(year, map);
    return map;
  } catch {
    // 패키지에 없는 연도(과거·먼 미래)는 '공휴일 없음'으로 둔다.
    // 연말에 패키지를 올리면 다음 해가 채워진다 — 그때까지 달력이 깨지진 않는다.
    cache.set(year, {});
    return {};
  }
}

/**
 * 한국 공휴일 — 우주항공청 월력요항 기반 (`@hyunbinseo/holidays-kr`).
 * 달력 격자가 앞뒤 달을 걸치므로 해가 바뀌는 구간을 위해 여러 해를 한꺼번에 받는다.
 */
export function useHolidays(years: number[]): HolidayMap {
  const [map, setMap] = useState<HolidayMap>({});
  const key = years.join(',');

  useEffect(() => {
    let alive = true;
    void Promise.all(years.map(loadYear)).then((maps) => {
      if (alive) setMap(Object.assign({}, ...maps) as HolidayMap);
    });
    return () => {
      alive = false;
    };
    // years 는 매 렌더 새 배열이라 내용으로 비교한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return map;
}
