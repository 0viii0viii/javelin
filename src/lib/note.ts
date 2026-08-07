import type { NoteEntry } from './types';

// 주소는 '호스트 + (있으면) :포트번호 + 경로' 까지만 잡는다.
// `\S+` 로 통째로 잡으면 `깃랩:https://gitlab.com:내계정` 에서 뒤 칸까지 주소가 삼켜버린다.
const URL_RE = /\bhttps?:\/\/[^\s:]+(?::\d+)?[^\s:]*/gi;

/**
 * 한 줄을 칸으로 가른다. 콜론은 몇 개든 쓸 수 있다 — `피그마:ID:PW` → 세 칸.
 *
 * 두 경우는 구분자로 보지 않는다:
 * - 주소 안의 콜론 — `http://localhost:8080` 의 포트까지 통째로 지킨다
 * - `14:30` 처럼 숫자 사이의 콜론 (시각)
 */
export function splitFields(line: string): string[] {
  // 주소가 차지하는 구간은 통째로 건드리지 않는다
  const urls: [number, number][] = [];
  for (const m of line.matchAll(URL_RE)) {
    if (m.index !== undefined) urls.push([m.index, m.index + m[0].length]);
  }
  const inUrl = (i: number) => urls.some(([s, e]) => i >= s && i < e);

  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === ':' && !inUrl(i)) {
      const time = /\d/.test(line[i - 1] ?? '') && /\d/.test(line[i + 1] ?? '');
      if (!time) {
        out.push(buf);
        buf = '';
        continue;
      }
    }
    buf += c;
  }
  out.push(buf);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** 편집용 칸 목록 — 적는 중의 빈 칸도 그대로 살린다. */
export function rawFields(e: NoteEntry): string[] {
  if (e.f) return e.f;
  return [e.k, e.v].map((s) => (s ?? '').trim()).filter(Boolean);
}

/** 표시용 칸 목록 — 빈 칸은 걸러낸다. */
export function fieldsOf(e: NoteEntry): string[] {
  return rawFields(e).map((s) => s.trim()).filter(Boolean);
}

/** 첫 칸은 라벨 노릇을 한다 (칸이 둘 이상일 때만). */
export function labelOf(e: NoteEntry): string {
  const f = fieldsOf(e);
  return f.length > 1 ? f[0] : '';
}

/** 라벨을 뺀 알맹이들. 칸이 하나면 그 하나가 알맹이다. */
export function valuesOf(e: NoteEntry): string[] {
  const f = fieldsOf(e);
  return f.length > 1 ? f.slice(1) : f;
}

/** 목록에서 ⌘C 로 집을 대표값. */
export function primaryValue(e: NoteEntry): string {
  return valuesOf(e)[0] ?? '';
}

/** 검색·복사용 한 줄 표현. */
export function entryText(e: NoteEntry): string {
  return fieldsOf(e).join(': ');
}

/** 여러 줄 항목인지 — 마지막 칸이 덩어리 글이다. */
export function isMultiline(e: NoteEntry): boolean {
  return e.m === true;
}

/** 카드처럼 좁은 자리에 넣을 때 — 줄바꿈을 공백으로 눌러 한 줄로 만든다. */
export function flatten(v: string): string {
  return v.replace(/\s*\n+\s*/g, ' ').trim();
}

/**
 * 한 줄 ↔ 여러 줄 전환.
 * 여러 줄로 갈 땐 라벨만 남기고 나머지 칸을 줄바꿈으로 이어 한 덩어리로 만들고,
 * 한 줄로 돌아올 땐 줄바꿈을 공백으로 눌러 편다.
 */
export function toggleMultiline(e: NoteEntry): NoteEntry {
  const f = fieldsOf(e);
  if (isMultiline(e)) {
    const flat = f.map(flatten).filter(Boolean);
    return { ...withFields(e, flat.length ? flat : ['']), m: false };
  }
  const label = f.length > 1 ? f[0] : '';
  const body = (f.length > 1 ? f.slice(1) : f).join('\n');
  return { ...withFields(e, label ? [label, body] : [body]), m: true };
}

/**
 * 노트 하나를 글로 옮긴다 — 제목 한 줄 + 항목 한 줄씩.
 *
 * 적어 넣을 때와 같은 모양(`라벨: 값: 값`)이라 이 글을 다시 붙여넣으면
 * 항목과 칸이 그대로 되살아난다.
 */
export function noteToText(title: string, entries: NoteEntry[]): string {
  const lines = entries.map(entryText).filter(Boolean);
  return [title.trim(), ...lines].filter(Boolean).join('\n');
}

/** 칸을 갈아끼운다. 옛 형식(k/v)도 같이 채워 호환을 유지한다. */
export function withFields(e: NoteEntry, f: string[]): NoteEntry {
  const clean = f.map((s) => s.trim()).filter(Boolean);
  return {
    ...e,
    f,
    k: clean.length > 1 ? clean[0] : '',
    v: clean.length > 1 ? clean.slice(1).join(': ') : (clean[0] ?? ''),
  };
}

/**
 * 붙여넣은 덩어리를 항목 여러 개로 가른다 — 줄 하나가 항목 하나.
 * 계정 정보는 거의 늘 여러 줄로 오는데, 한 줄 입력칸에 붙이면 줄바꿈이 사라져
 * 전부 한 덩어리로 뭉쳐버린다. 빈 줄은 버린다.
 */
export function entriesFromText(text: string): NoteEntry[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(newEntry);
}

export function newEntry(line: string): NoteEntry {
  return withFields(
    { id: crypto.randomUUID(), k: '', v: '', at: new Date().toISOString() },
    splitFields(line),
  );
}

/** 여러 줄 항목 하나 — 라벨(있으면)과 아직 빈 본문. */
export function newMultilineEntry(label = ''): NoteEntry {
  const base: NoteEntry = { id: crypto.randomUUID(), k: '', v: '', at: new Date().toISOString() };
  const name = label.trim();
  return { ...withFields(base, name ? [name, ''] : ['']), m: true };
}

export function isUrl(v: string): boolean {
  return /^https?:\/\/\S+$/i.test(v);
}
