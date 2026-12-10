/**
 * 할 일 본문 HTML 다루기.
 *
 * 본문은 '제목 한 줄 + 하위 체크리스트' 구조로 고정한다.
 * 첫 줄은 할 일 자체(바깥 체크박스가 담당)이고, 그 아래에 적는 줄은 전부 하위 할 일이 된다.
 */

const TASK_LIST = 'ul[data-type="taskList"]';
const TASK_ITEM = 'li[data-type="taskItem"]';

function parse(html: string): HTMLDivElement {
  const root = document.createElement('div');
  root.innerHTML = html || '';
  return root;
}

/** 눈에 보이는 내용이 없는 블록인가. */
function isBlank(el: Element): boolean {
  return !(el.textContent || '').replace(/ /g, ' ').trim() && !el.querySelector('img');
}

/** TipTap 이 만드는 것과 같은 모양의 하위 항목. (에디터 파싱·정적 렌더 양쪽에서 쓰인다) */
function taskItem(inner: string, checked: boolean): string {
  return (
    `<li data-type="taskItem" data-checked="${checked}">` +
    `<label><input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label>` +
    `<div>${inner}</div>` +
    `</li>`
  );
}

/** 하위 항목 하나짜리 빈 체크리스트 — 첫 하위 항목을 만들 때 넣는다. */
export const EMPTY_TASK_LIST = `<ul data-type="taskList">${taskItem('<p></p>', false)}</ul>`;

const BLOCKS = new Set(['P', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

/**
 * 하위 항목의 알맹이로 넣을 수 있게 블록으로 만든다.
 * 이미 블록(<p> 등)만으로 이뤄져 있으면 그대로 둔다 — 안 그러면 <p><p>…</p></p> 로 중첩된다.
 */
function asBlocks(html: string): string {
  const el = parse(html);
  const onlyElements = el.childNodes.length === el.children.length && el.children.length > 0;
  const allBlocks = Array.from(el.children).every((c) => BLOCKS.has(c.tagName));
  return onlyElements && allBlocks ? html : `<p>${html}</p>`;
}

/** 하위 항목 안의 알맹이(문단들)를 꺼낸다. TipTap 은 <label>…</label><div>본문</div> 로 그린다. */
function itemInner(li: Element): string {
  const box = li.querySelector(':scope > div');
  if (box) return box.innerHTML;
  const clone = li.cloneNode(true) as Element;
  clone.querySelector(':scope > label')?.remove();
  return clone.innerHTML;
}

/** 본문의 한 줄. `keep` 이 있으면 이미 하위 항목이라 그대로 쓰면 된다(체크 상태 보존). */
interface Line {
  html: string;
  checked: boolean;
  keep?: string;
}

/** 블록 하나를 '줄' 목록으로 편다. 목록은 항목 하나하나가 한 줄이 된다. */
function toLines(el: Element): Line[] {
  if (el.matches(TASK_LIST)) {
    return Array.from(el.children)
      .filter((li) => !isBlank(li))
      .map((li) => ({
        html: itemInner(li),
        checked: li.getAttribute('data-checked') === 'true',
        keep: li.outerHTML,
      }));
  }
  if (el.tagName === 'UL' || el.tagName === 'OL') {
    return Array.from(el.children)
      .filter((li) => !isBlank(li))
      .map((li) => ({ html: asBlocks(li.innerHTML), checked: false }));
  }
  if (isBlank(el)) return [];
  return [{ html: el.outerHTML, checked: false }];
}

/** 첫 줄은 할 일 자체다 — 바깥 체크박스가 있으니 문단 하나로 만든다. */
function toTitle(html: string): string {
  const el = parse(html);
  const first = el.firstElementChild;
  if (el.children.length === 1 && first && BLOCKS.has(first.tagName)) {
    return `<p>${first.innerHTML}</p>`;
  }
  return `<p>${html}</p>`;
}

/**
 * 어떤 본문이든 '제목 문단 + 하위 체크리스트' 로 정규화한다.
 * 예전에 여러 줄로 적어둔 본문·글머리 목록도 두 번째 줄부터 전부 체크박스가 된다.
 */
export function toChecklist(html: string): string {
  const lines = Array.from(parse(html).children).flatMap(toLines);
  if (!lines.length) return '';

  const [head, ...rest] = lines;
  const title = toTitle(head.html);
  if (!rest.length) return title;

  const items = rest.map((l) => l.keep ?? taskItem(l.html, l.checked));
  return `${title}<ul data-type="taskList">${items.join('')}</ul>`;
}

/**
 * 끝에 남는 빈 줄과 빈 하위 항목을 지운다.
 * 저장·로드를 반복하며 빈 줄이 쌓이는 걸 막는다. (중간의 빈 줄은 의도된 간격일 수 있어 두지만,
 * 하위 항목은 '적다 만 것'이라 중간이라도 빈 항목을 남길 이유가 없다.)
 */
export function trimTrailingEmpty(html: string): string {
  if (!html) return '';
  const root = parse(html);

  root.querySelectorAll(TASK_LIST).forEach((ul) => {
    Array.from(ul.children).forEach((li) => {
      if (isBlank(li)) li.remove();
    });
    if (!ul.children.length) ul.remove();
  });

  let last = root.lastElementChild;
  while (last && isBlank(last)) {
    last.remove();
    last = root.lastElementChild;
  }

  return root.innerHTML;
}

/** 블록의 글자만 뽑는다. <br> 은 줄바꿈으로 살린다(textContent 는 그냥 붙여버린다). */
function blockText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('br').forEach((br) => br.replaceWith(document.createTextNode('\n')));
  return (clone.textContent || '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

export function normalizeSearchText(text: string) {
  return text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function todoSearchFields(html: string) {
  const root = parse(toChecklist(html));
  const title = root.firstElementChild ? blockText(root.firstElementChild) : '';
  const list = root.querySelector(`:scope > ${TASK_LIST}`);
  const checklist = Array.from(list?.children ?? [], blockText).filter(Boolean);
  return { title, checklist };
}

/** 복사용 평문 — 제목 아래에 하위 항목을 `- [ ] …` 로 편다. */
export function toPlainText(html: string): string {
  const root = parse(html);
  const lines: string[] = [];
  for (const el of Array.from(root.children)) {
    if (el.matches(TASK_LIST)) {
      Array.from(el.children).forEach((li) => {
        const text = blockText(li);
        if (!text) return;
        const mark = li.getAttribute('data-checked') === 'true' ? 'x' : ' ';
        // 여러 줄짜리 하위 항목은 이어지는 줄을 들여써서 항목 경계를 지킨다
        lines.push(`- [${mark}] ${text.replace(/\n/g, '\n      ')}`);
      });
    } else {
      const text = blockText(el);
      if (text) lines.push(text);
    }
  }
  return lines.join('\n');
}

/**
 * 붙여넣은 HTML 청소.
 * 워드·구글독스·브라우저에서 복사하면 빈 문단과 `<br>` 만 든 줄이 잔뜩 딸려 와서,
 * 그대로 넣으면 본문 위아래로 빈 줄이 수북이 쌓인다. 눈에 보이는 것만 남긴다.
 */
export function cleanPastedHTML(html: string): string {
  if (!html) return '';
  const root = parse(html);

  // 워드·독스는 내용을 <b style="font-weight:normal"> 같은 껍데기로 한 번 감싸 보낸다
  let scope: Element = root;
  while (scope.children.length === 1) {
    const only: Element = scope.children[0];
    if (!/^(B|SPAN|DIV|SECTION|ARTICLE)$/.test(only.tagName)) break;
    if (only.children.length === 0) break;
    scope = only;
  }

  // 눈에 보이는 게 없는 블록은 통째로 버린다 (안에 이미지·체크박스가 있으면 남긴다)
  scope.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6').forEach((el) => {
    if (el.querySelector('img, input, ul, ol, p, div')) return;
    if (!(el.textContent || '').replace(/ /g, ' ').trim()) el.remove();
  });

  // 블록 사이에 홀로 남은 <br> — 줄바꿈이 아니라 여백용으로 딸려온 것
  scope.querySelectorAll('br').forEach((br) => {
    const parentTag = br.parentElement?.tagName ?? '';
    if (!/^(P|DIV|LI|H[1-6]|SPAN)$/.test(parentTag)) br.remove();
  });

  // 앞뒤로 남은 빈 줄 정리까지 한 번에
  return trimTrailingEmpty(scope.innerHTML).replace(/^(?:<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>)+/i, '');
}

/** 한 줄로 요약 — 트레이 메뉴·알람 창처럼 좁은 곳에 쓴다. */
export function toSummary(html: string, max: number): string {
  const text = toPlainText(html)
    .replace(/^- \[[ x]\] /gm, '') // 체크박스 표시는 한 줄 요약에선 군더더기
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' · ');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 하위 항목의 체크를 모두 푼다 — 반복 할 일의 다음 회차를 만들 때. */
export function resetChecklist(html: string): string {
  if (!html || !html.includes('taskItem')) return html;
  const root = parse(html);
  root.querySelectorAll(TASK_ITEM).forEach((li) => {
    li.setAttribute('data-checked', 'false');
    const box = li.querySelector('input[type="checkbox"]');
    box?.removeAttribute('checked');
  });
  return root.innerHTML;
}

/** 하위 항목 진행도 — 배지에 `2/5` 로 보여준다. */
export function subtaskProgress(html: string): { done: number; total: number } {
  if (!html || !html.includes('taskItem')) return { done: 0, total: 0 };
  const items = parse(html).querySelectorAll(TASK_ITEM);
  let done = 0;
  items.forEach((li) => {
    if (li.getAttribute('data-checked') === 'true') done += 1;
  });
  return { done, total: items.length };
}
