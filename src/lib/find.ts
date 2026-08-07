import { flatten, isSecret, labelOf, MASK, valuesOf } from './note';
import type { Category, Note } from './types';

/**
 * 찾기 결과 한 줄 — '노트' 가 아니라 **값** 하나다.
 *
 * 꺼내 쓸 때 필요한 건 노트가 아니라 그 안의 값 하나다. 노트를 찾아 펼치고
 * 그 안에서 다시 값을 고르는 두 단계를, 한 단계로 줄이려고 값 단위로 편다.
 */
export interface Hit {
  key: string;
  noteId: string;
  category: Category;
  title: string;
  label: string;
  value: string; // 복사할 원래 값
  display: string; // 눈에 보이는 글 (가린 값은 마스크)
  secret: boolean;
  score: number;
}

/** 마지막으로 손댄 시각 — 같은 점수면 최근에 쓴 걸 위로 올린다. */
function lastTouched(n: Note): string {
  const used = n.used_at ?? '';
  return used > n.updated_at ? used : n.updated_at;
}

/**
 * 점수 — 낮을수록 위.
 *
 * 사람은 대개 '무엇의' 값인지(제목)로 찾는다. `피그` 를 치면 피그마 노트가
 * 먼저 와야지, 어떤 값 한가운데 우연히 `피그` 가 든 게 먼저 오면 안 된다.
 */
function scoreOf(title: string, label: string, value: string, q: string): number {
  const t = title.toLowerCase();
  const l = label.toLowerCase();
  const v = value.toLowerCase();
  if (t.startsWith(q)) return 0;
  if (t.includes(q)) return 1;
  if (l.startsWith(q)) return 2;
  if (l.includes(q)) return 3;
  if (v.startsWith(q)) return 4;
  if (v.includes(q)) return 5;
  return -1; // 안 걸림
}

/**
 * 값 단위로 찾는다. 공간(업무/일상)은 가리지 않는다 —
 * 꺼내 쓸 때까지 '이걸 어디 넣었더라' 를 떠올리게 만들면 안 된다.
 *
 * 검색어가 비면 최근에 손댄 것부터 보여준다. 열자마자 뭐가 있는지 보이게.
 */
export function findValues(notes: Note[], query: string, limit = 8): Hit[] {
  const q = query.trim().toLowerCase();
  const hits: Hit[] = [];

  for (const n of notes) {
    for (const e of n.entries) {
      const label = labelOf(e);
      const secret = isSecret(e);
      valuesOf(e).forEach((v, i) => {
        const score = q ? scoreOf(n.title, label, v, q) : 6;
        if (score < 0) return;
        hits.push({
          key: `${e.id}:${i}`,
          noteId: n.id,
          category: n.category,
          title: n.title,
          label,
          value: v,
          display: secret ? MASK : flatten(v),
          secret,
          score,
        });
      });
    }
    // 값이 하나도 없는(제목만 있는) 노트도 제목으로는 찾히게 한다
    if (!n.entries.some((e) => valuesOf(e).length)) {
      const score = q ? scoreOf(n.title, '', '', q) : 6;
      if (score >= 0)
        hits.push({
          key: `${n.id}:title`,
          noteId: n.id,
          category: n.category,
          title: n.title,
          label: '',
          value: n.title,
          display: n.title || '제목 없음',
          secret: false,
          score,
        });
    }
  }

  const at = new Map(notes.map((n) => [n.id, lastTouched(n)]));
  return hits
    .sort(
      (a, b) =>
        a.score - b.score || (at.get(b.noteId) ?? '').localeCompare(at.get(a.noteId) ?? ''),
    )
    .slice(0, limit);
}
