import { todoPage } from './todo-page-fixture.mjs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const mockOrigin = 'https://javelin-find.invalid';
const storageKey = 'sb-javelin-find-auth-token';
const today = '2026-12-10';
const now = new Date(`${today}T12:00:00+09:00`);
const historyStart = '2026-11-10T15:00:00.000Z';
const historyEnd = '2026-12-10T15:00:00.000Z';
const task = (text) => `<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>${text}</p></div></li></ul>`;

let server;
let browser;
let appOrigin;

before(async () => {
  process.env.VITE_SUPABASE_URL = mockOrigin;
  process.env.VITE_SUPABASE_ANON_KEY = 'dummy-local-key';
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  appOrigin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

function session(id) {
  return {
    access_token: `dummy-${id}`, refresh_token: `dummy-refresh-${id}`,
    expires_at: Math.floor(now.getTime() / 1000) + 3600,
    user: { id, aud: 'authenticated', role: 'authenticated' },
  };
}

function todo(id, content, fields = {}) {
  return {
    id, content, user_id: 'account-a', target_date: today, created_at: now.toISOString(),
    done: false, completed_at: null, sort_order: 0, category: 'work', repeat: null,
    due_date: null, remind_at: null, remind_rule: null, ...fields,
  };
}

async function openApp(t, { narrow = false, empty = false, holdHistory = false } = {}) {
  const context = await browser.newContext({
    timezoneId: 'Asia/Seoul',
    viewport: narrow ? { width: 320, height: 640 } : { width: 1000, height: 700 },
    isMobile: narrow, hasTouch: narrow,
    permissions: ['clipboard-read', 'clipboard-write'],
    serviceWorkers: 'block',
  });
  t.after(() => context.close());
  await context.route('**/*', (route) => new URL(route.request().url()).origin === appOrigin
    ? route.continue()
    : route.abort());

  const rows = empty ? [] : [
    todo('same-a', '<p>동일 제목</p>'),
    todo('routine', '<p>매일 반복</p>', { repeat: 'daily' }),
    ...Array.from({ length: 18 }, (_, index) => todo(`filler-${index}`, `<p>합성 할 일 ${index}</p>`)),
    todo('same-b', `<p>동일 제목</p>${task('검토 Ａ Beta 자료')}`),
    todo('legacy', '<p>이월 항목</p><ol><li>이전 형식 체크리스트</li></ol>', { target_date: '2026-12-01' }),
    todo('life', '<p>일상만 표시</p>', { category: 'life' }),
    todo('scheduled', '<p>미래 예약 회차</p>', { target_date: '2026-12-11' }),
    todo('recent-a', `<p>완료 보고서</p>${task('요약 내용')}`, { done: true, completed_at: now.toISOString() }),
    todo('recent-b', '<p>같은 날 완료한 항목</p>', { done: true, completed_at: now.toISOString() }),
    todo('boundary', '<p>30일 첫날 기록</p>', { done: true, completed_at: historyStart }),
    todo('old', '<p>31일 전 기록</p>', { done: true, completed_at: '2026-11-10T14:59:59.999Z' }),
    todo('life-closed', '<p>일상 완료</p>', { category: 'life', done: true, completed_at: now.toISOString() }),
    todo('other-account', '<p>계정 B 할 일</p>', { user_id: 'account-b' }),
  ].map((row, sort_order) => ({ ...row, sort_order }));
  const writes = [];
  const historyQueries = [];
  let releaseHistory;
  const historyGate = new Promise((resolve) => { releaseHistory = resolve; });
  t.after(releaseHistory);

  await context.route(`${mockOrigin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const params = url.searchParams;
    const headers = { 'access-control-allow-origin': appOrigin, 'access-control-allow-headers': '*' };
    const json = (value) => route.fulfill({ headers, json: value });
    const noContent = () => route.fulfill({ headers, status: 204 });
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET, POST, PATCH, DELETE' } });
    }
    if (url.pathname === '/rest/v1/personal_info_keys' || url.pathname === '/rest/v1/personal_info') return json([]);
    assert.equal(url.pathname, '/rest/v1/todos');
    const account = request.headers().authorization?.replace('Bearer dummy-', '');
    let records = rows.filter((row) => row.user_id === account);
    const rowId = params.get('id')?.slice(3);
    switch (request.method()) {
      case 'GET': {
        const category = params.get('category')?.slice(3);
        if (category) {
          historyQueries.push({ account, category, bounds: params.getAll('completed_at') });
          if (holdHistory && account === 'account-a') await historyGate;
          records = records.filter((row) => row.category === category)
            .sort((a, b) => a.id.localeCompare(b.id));
        }
        return json(todoPage(records, params));
      }
      case 'PATCH': {
        const patch = request.postDataJSON();
        const row = records.find(({ id }) => id === rowId);
        assert.ok(row);
        Object.assign(row, patch);
        writes.push({ id: rowId, patch });
        return noContent();
      }
      case 'POST': {
        const row = todo('new-row', '', { ...request.postDataJSON(), user_id: account });
        rows.push(row);
        return json(row);
      }
      case 'DELETE':
        rows.splice(rows.findIndex((row) => row.id === rowId && row.user_id === account), 1);
        return noContent();
      default:
        throw new Error(`Unexpected ${request.method()} request`);
    }
  });

  await context.addInitScript(({ storageKey, initialSession }) => {
    localStorage.setItem(storageKey, JSON.stringify(initialSession));
  }, { storageKey, initialSession: session('account-a') });

  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  await page.goto(appOrigin);
  const trigger = page.getByRole('button', { name: '빠른 찾기' });
  const dialog = page.getByRole('dialog', { name: '빠른 찾기' });
  const input = dialog.getByRole('searchbox', { name: '할 일 검색어' });
  const results = dialog.getByRole('list', { name: '미완료 검색 결과' });
  await expect(trigger).toBeVisible();
  return { page, trigger, dialog, input, results, writes, historyQueries, releaseHistory };
}

test('제목과 체크리스트를 검색하고 키보드로 같은 제목의 원본 행을 구분한다', async (t) => {
  const { page, trigger, dialog, input, results, historyQueries } = await openApp(t);
  await expect(trigger).toHaveCount(1);
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await expect(results.getByRole('button', { name: /일상만|완료 보고서|미래 예약/ })).toHaveCount(0);
  assert.deepEqual(historyQueries, []);

  await input.fill('이전   형식 체크리스트');
  await expect(results.getByRole('button', { name: /이월 항목 이전 형식 체크리스트/ })).toBeVisible();
  await input.fill('bETA');
  await expect(results.getByRole('button', { name: /동일 제목 검토 Ａ Beta 자료/ })).toHaveCount(1);
  await input.fill('동일 제목'.normalize('NFD'));
  const matches = results.getByRole('button', { name: /동일 제목/ });
  await expect(matches).toHaveCount(2);
  await expect(matches.nth(0)).toContainText('오늘 목록 2번째');
  await expect(matches.nth(1)).toContainText('오늘 목록 21번째');

  await page.keyboard.press('ArrowDown');
  await expect(matches.nth(0)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(input).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(matches.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  const row = page.locator('#todo-same-b');
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(row.getByRole('button', { name: '순서 변경 (방향키로 이동)' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => row.evaluate((element) => element.nextElementSibling?.id)).toBe('todo-filler-17');

  await trigger.click();
  await input.fill('없는 결과');
  await expect(dialog.getByRole('status')).toHaveText('검색 결과가 없어요.');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('집중 보기에서 검색 취소는 필터를 유지하고 미선택 원본으로 이동하면 전체 목록을 복원한다', async (t) => {
  const { page, trigger, dialog, input, results } = await openApp(t);
  const focusView = page.getByRole('button', { name: '오늘 집중', exact: true });
  const selected = page.locator('#todo-same-a');
  const hidden = page.locator('#todo-same-b');
  await selected.getByRole('button', { name: '집중 항목' }).click();
  await focusView.click();
  await expect(hidden).toHaveCount(0);

  await trigger.click();
  await input.fill('동일 제목');
  await expect(results.getByRole('button', { name: /동일 제목/ })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(focusView).toHaveAttribute('aria-pressed', 'true');
  await expect(hidden).toHaveCount(0);

  await trigger.click();
  await input.fill('Beta');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(focusView).toHaveAttribute('aria-pressed', 'false');
  await expect(hidden).toBeFocused();
  await expect(selected.getByRole('button', { name: '집중 항목' })).toHaveAttribute('aria-pressed', 'true');
  await expect(hidden.getByRole('button', { name: '집중 항목' })).toHaveAttribute('aria-pressed', 'false');
});

test('320px 화면에서 검색 시트가 넘치지 않고 터치 후 원본에 포커스한다', async (t) => {
  const { page, trigger, dialog, input, results } = await openApp(t, { narrow: true });
  await expect(trigger).toHaveCount(1);
  await trigger.tap();
  await expect(dialog.getByRole('button', { name: '닫기' })).toBeFocused();
  await input.tap();
  await input.fill('Beta');
  const result = results.getByRole('button', { name: /동일 제목/ });
  await expect(result).toBeInViewport({ ratio: 1 });
  assert.equal(await dialog.evaluate((sheet) => sheet.scrollWidth <= sheet.clientWidth), true);
  await result.tap();
  const row = page.locator('#todo-same-b');
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport({ ratio: 1 });
  const rowBottom = (await row.boundingBox()).y + (await row.boundingBox()).height;
  const tabsTop = (await page.getByRole('tablist', { name: '뷰 선택' }).boundingBox()).y;
  assert.ok(rowBottom <= tabsTop);

  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('완료 기록은 최근 30일을 검색하고 날짜 전체 미리보기와 복사를 제공한다', async (t) => {
  const { page, trigger, dialog, input, historyQueries } = await openApp(t);
  await trigger.click();
  await input.fill('요약 내용');
  const completed = dialog.getByRole('button', { name: '완료 기록 · 최근 30일' });
  await completed.focus();
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('요약 내용');
  await expect(dialog.getByText('완료 보고서', { exact: false })).toBeVisible();
  await expect(dialog.getByText('같은 날 완료한 항목')).toHaveCount(0);
  const preview = dialog.getByRole('button', { name: /미리보기/ });
  await preview.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('같은 날 완료한 항목')).toBeVisible();
  const copy = dialog.getByRole('listitem').filter({ hasText: '완료 보고서' }).getByRole('button', { name: '복사', exact: true });
  await copy.focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByText('클립보드에 복사했어요.')).toHaveCount(1);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '완료 보고서\n- [ ] 요약 내용');

  await input.fill('30일 첫날');
  await expect(dialog.getByText('30일 첫날 기록')).toBeVisible();
  assert.deepEqual(historyQueries[0], {
    account: 'account-a', category: 'work', bounds: [`gte.${historyStart}`, `lt.${historyEnd}`],
  });
  await input.fill('31일 전');
  await expect(dialog.getByRole('status')).toHaveText('검색 결과가 없어요.');
  await input.clear();
  await expect(dialog.getByRole('button', { name: /미리보기/ })).toHaveCount(2);
});

test('공간과 계정이 바뀌면 열린 검색과 늦게 도착한 완료 기록을 폐기한다', async (t) => {
  const { page, trigger, dialog, input, results, historyQueries, releaseHistory } = await openApp(t, { holdHistory: true });
  await trigger.click();
  await input.fill('동일');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '일상', exact: true }).click();
  await trigger.click();
  await expect(input).toHaveValue('');
  await expect(results.getByRole('button', { name: /일상만 표시/ })).toBeVisible();
  await expect(results.getByRole('button', { name: /동일 제목/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: '완료 기록 · 최근 30일' }).click();
  await expect.poll(() => historyQueries.length).toBe(1);
  assert.equal(historyQueries[0].category, 'life');
  const next = session('account-b');
  await page.evaluate(({ storageKey, next }) => {
    localStorage.setItem(storageKey, JSON.stringify(next));
    const channel = new BroadcastChannel(storageKey);
    channel.postMessage({ event: 'SIGNED_IN', session: next });
    channel.close();
  }, { storageKey, next });
  await expect(dialog).toHaveCount(0);
  releaseHistory();
  await page.getByRole('button', { name: '업무', exact: true }).click();
  await trigger.click();
  await expect(input).toHaveValue('');
  await expect(results.getByRole('button', { name: /계정 B 할 일/ })).toBeVisible();
  await expect(results.getByRole('button', { name: /동일 제목/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: '완료 기록 · 최근 30일' }).click();
  await expect(dialog.getByRole('status')).toHaveText('최근 30일 동안 완료한 항목이 없어요.');
});

test('검색 중 IME 확정 키를 무시하며 원본 편집의 기존 키 동작을 유지한다', async (t) => {
  const { page, trigger, dialog, input, results, writes } = await openApp(t);
  await trigger.click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '동일 제모', selectionStart: 5, selectionEnd: 5 });
  await expect(input).toHaveValue('동일 제모');
  await expect(dialog.getByRole('status')).toHaveText('검색 결과가 없어요.');
  await cdp.send('Input.insertText', { text: '동일 제목' });
  await expect(results.getByRole('button', { name: /동일 제목/ })).toHaveCount(2);
  await input.dispatchEvent('compositionstart');
  await input.press('ArrowDown');
  await expect(input).toBeFocused();
  await input.press('Enter');
  await input.press('Escape');
  await expect(dialog).toBeVisible();
  await input.dispatchEvent('compositionend');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
  await input.press('Enter');
  await expect(input).toBeFocused();
  await expect(results.getByRole('button', { name: /동일 제목/ })).toHaveCount(2);
  await input.press('ArrowDown');
  await page.keyboard.press('Enter');
  const row = page.locator('#todo-same-a');
  await expect(row).toBeFocused();
  const editor = row.locator('[contenteditable="true"]');
  const title = editor.locator('p').first();
  await title.click({ position: { x: 4, y: 8 } });
  await page.keyboard.press('Alt+Enter');
  await page.keyboard.insertText('줄 바꿈');
  await expect(title.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(1);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('새 체크리스트');
  await expect(editor.locator('[data-type="taskList"] li').getByText('새 체크리스트')).toBeVisible();
  const plainRow = page.locator('#todo-filler-17');
  const plainEditor = plainRow.locator('[contenteditable="true"]');
  await plainEditor.locator('p').click({ position: { x: 4, y: 8 } });
  await page.keyboard.press('Enter');
  const newRow = page.locator('#todo-new-row');
  await expect(newRow.locator('[contenteditable="true"]')).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(newRow).toHaveCount(0);
  await expect(plainEditor).toBeFocused();
  await expect.poll(() => writes.some(({ id, patch }) => id === 'same-a' && patch.content?.includes('새 체크리스트'))).toBe(true);
  await page.keyboard.press('Control+=');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('javelin.zoom'))).toBe('1.25');
});

test('현재 공간에 미완료 할 일이 없을 때 완료 기록도 열 수 있다', async (t) => {
  const { trigger, dialog } = await openApp(t, { empty: true });
  await trigger.click();
  await expect(dialog.getByRole('status')).toHaveText('찾을 수 있는 미완료 할 일이 없어요.');
  await dialog.getByRole('button', { name: '완료 기록 · 최근 30일' }).click();
  await expect(dialog.getByRole('status')).toHaveText('최근 30일 동안 완료한 항목이 없어요.');
});
