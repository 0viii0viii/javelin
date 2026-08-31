#!/usr/bin/env node
/**
 * 규칙 가드 — CLAUDE.md 의 '반드시 지킬 것' 중 기계로 검사할 수 있는 것만.
 *
 * 산문으로만 적힌 규칙은 지나치기 쉽다. 여기 있는 것들은 어기면 `npm run check` 가 막는다.
 * 규칙을 새로 세울 때, 검사할 수 있는 모양인지 먼저 따져볼 것.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, basename } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const failures = [];

function fail(rule, file, line, msg) {
  failures.push({ rule, where: line ? `${file}:${line}` : file, msg });
}

/** src/ 아래 .ts·.tsx 전부. */
function sources(dir = join(ROOT, 'src'), out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const files = sources().map((p) => ({
  path: p,
  rel: relative(ROOT, p),
  text: readFileSync(p, 'utf8'),
}));

/** 한 파일에서 정규식에 걸리는 줄 번호들. */
function hits(text, re) {
  return text
    .split('\n')
    .map((l, i) => (re.test(l) ? i + 1 : 0))
    .filter(Boolean);
}

// ── 1. 날짜 경계는 lib/date.ts 를 거친다 ──────────────────────────────
// toISOString() 을 잘라 'YYYY-MM-DD' 를 만들면 UTC 로 잘려 자정 근처에 하루가 틀어진다.
for (const f of files) {
  for (const line of hits(f.text, /toISOString\(\)\s*\.\s*(slice|substring|split)\s*\(/)) {
    fail('날짜', f.rel, line, 'toISOString() 을 잘라 날짜를 만들지 말 것 — lib/date.ts 의 dateToStr/localTodayStr 사용');
  }
}

// ── 2. 쿼리에 user_id 를 넣지 않는다 (RLS 가 거른다) ──────────────────
for (const f of files) {
  for (const line of hits(f.text, /\.(eq|match|filter)\(\s*['"`]user_id/)) {
    fail('RLS', f.rel, line, "쿼리에 user_id 조건을 넣지 말 것 — RLS 가 거른다");
  }
  for (const line of hits(f.text, /insert\([\s\S]{0,120}?\buser_id\s*:/)) {
    fail('RLS', f.rel, line, 'insert 에 user_id 를 보내지 말 것 — default auth.uid() 가 채운다');
  }
}

// ── 3. 데스크톱 API 는 isTauri 뒤에 ───────────────────────────────────
// 웹에서 부르면 던지거나 조용히 실패하는 모듈만 본다.
// plugin-opener 는 catch 로 window.open 폴백이 가능해 제외한다.
const DESKTOP_ONLY = /@tauri-apps\/(api\/(window|webview|webviewWindow|tray|menu|dpi)|plugin-(global-shortcut|autostart|updater|process))/;
// 데스크톱 전용 번들이라 분기가 필요 없는 진입점.
const DESKTOP_ENTRIES = new Set(['src/quick.tsx', 'src/alarm.tsx']);
for (const f of files) {
  if (DESKTOP_ENTRIES.has(f.rel)) continue;
  if (!DESKTOP_ONLY.test(f.text)) continue;
  if (!/\bisTauri\b/.test(f.text)) {
    fail('플랫폼', f.rel, 0, '데스크톱 전용 Tauri API 를 쓰면서 isTauri 분기가 없다 (lib/platform.ts)');
  }
}

// ── 4. 새 창은 capabilities 에 등록한다 ───────────────────────────────
const caps = JSON.parse(readFileSync(join(ROOT, 'src-tauri/capabilities/default.json'), 'utf8'));
const allowed = caps.windows ?? [];
const covered = (label) =>
  allowed.some((p) => (p.endsWith('*') ? label.startsWith(p.slice(0, -1)) : p === label));

for (const f of files) {
  // new WebviewWindow('quick'  /  new WebviewWindow(`alarm-${…}`
  for (const m of f.text.matchAll(/new WebviewWindow\(\s*['"`]([^'"`$]*)/g)) {
    const label = m[1];
    if (!label || covered(label)) continue;
    fail(
      'capabilities',
      f.rel,
      0,
      `창 라벨 '${label}' 이 src-tauri/capabilities/default.json 의 windows 에 없다 — 그 창에서 Tauri API 가 조용히 실패한다`,
    );
  }
}

// ── 5. 잡동사니 이름 금지 ─────────────────────────────────────────────
const VAGUE = /^(helpers?|utils?|common|misc|shared|stuff)\.(ts|tsx)$/i;
for (const f of files) {
  if (VAGUE.test(basename(f.path))) {
    fail('이름', f.rel, 0, '담고 있는 개념으로 이름을 지을 것 — helpers/utils/common 은 잡동사니 서랍이 된다');
  }
}

// ── 6. 토큰 잠금을 임의값으로 빠져나가지 않는다 ─────────────────────
// theme.css 가 rounded-*/shadow-*/색 스케일을 지워뒀는데,
// `rounded-[4px]` 같은 임의값은 그 잠금을 우회한다.
const ESCAPE = /className=[^>\n]*\b(rounded|shadow|drop-shadow|blur|text|bg|border)-\[/;
const HEX_IN_CLASS = /className="[^"]*#[0-9a-fA-F]{3,8}/;
for (const f of files) {
  for (const line of hits(f.text, ESCAPE)) {
    fail('토큰', f.rel, line, '임의값(-[…])으로 토큰 잠금을 우회하지 말 것 — src/theme.css 에 토큰을 추가해서 쓴다');
  }
  for (const line of hits(f.text, HEX_IN_CLASS)) {
    fail('토큰', f.rel, line, 'className 안에 색을 직접 적지 말 것 — src/theme.css 에 토큰을 추가해서 쓴다');
  }
}

// ── 7. 팝오버를 손으로 짜지 않는다 ───────────────────────────────────
// 바깥 클릭 리스너는 '떠 있는 패널을 직접 만들고 있다'는 확실한 신호다.
// 그렇게 짜면 위치 계산·화면 밖 회피·포털·포커스 트랩을 매번 빠뜨린다 (docs/ui-invariants.md 8번).
// components/ui/ 는 Radix 를 감싼 곳이라 예외.
const HANDROLLED_POPOVER = /addEventListener\(\s*['"`]mousedown['"`]/;
for (const f of files) {
  if (!f.rel.startsWith('src/components/') || f.rel.startsWith('src/components/ui/')) continue;
  for (const line of hits(f.text, HANDROLLED_POPOVER)) {
    fail('오버레이', f.rel, line, '팝오버를 직접 만들지 말 것 — src/components/ui/popover.tsx (Radix) 를 쓴다');
  }
}

// ── 8. 화면이 그려졌다고 포커스를 주지 않는다 ─────────────────────────
// 값 없는 autoFocus 는 '마운트 = 포커스'다. 모바일에서 포커스는 곧 키보드라
// 탭을 열기만 해도 키보드가 올라온다. 의도가 있으면 autoFocus={조건} 으로 값을 밝힌다.
// JSX 의 '값 없는 어트리뷰트' 모양만 잡는다 — 뒤가 줄 끝·태그 닫힘·다음 어트리뷰트인 경우.
// (autoFocus ? …, autoFocus && …, 주석 속 언급, 구조 분해는 걸리지 않는다.)
for (const f of files) {
  // 빠른 추가·알람 창은 전역 단축키/알림으로 열린다 — '열림'이 곧 '입력 시작'이라 예외
  if (DESKTOP_ENTRIES.has(f.rel)) continue;
  for (const line of hits(f.text, /autoFocus(?=\s*($|\/?>)|\s+[A-Za-z-]+=)/)) {
    fail('포커스', f.rel, line, "값 없는 autoFocus 금지 — 사용자가 입력을 시작한 행동에만 autoFocus={조건} 으로 준다 (CLAUDE.md '포커스')");
  }
}

// ── 결과 ──────────────────────────────────────────────────────────────
if (failures.length === 0) {
  console.log(`규칙 가드 통과 — ${files.length}개 파일, 위반 없음`);
  process.exitCode = 0;
} else {
  console.error(`규칙 가드 실패 — ${failures.length}건\n`);
  for (const f of failures) console.error(`  [${f.rule}] ${f.where}\n      ${f.msg}`);
  console.error('\n규칙의 근거는 CLAUDE.md 의 "반드시 지킬 것" 을 볼 것.');
  process.exitCode = 1;
}
