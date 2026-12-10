import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const mockOrigin = 'https://javelin-focus.invalid';
const startTime = new Date('2026-12-10T12:00:00+09:00');
const today = '2026-12-10';
const tomorrow = '2026-12-11';
const firstAccount = 'test-first';
const secondAccount = 'test-second';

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

function todo(id, sortOrder, patch = {}) {
  return {
    id, sort_order: sortOrder, content: `<p>Test task ${id}</p>`, category: 'work',
    done: false, target_date: today, due_date: today, repeat: null,
    created_at: '2026-12-09T10:00:00Z', completed_at: null,
    remind_at: null, remind_rule: null,
    routine_previous_id: null, routine_completed_once: false,
    ...patch,
  };
}

async function login(page, id) {
  await page.getByPlaceholder('이메일').fill(`${id}@example.invalid`);
  await page.getByPlaceholder('비밀번호').fill('dummy-password');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(focusView(page)).toBeVisible();
}

const row = (page, id) => page.locator(`#todo-${id}`);
const focusItem = (page, id) => row(page, id).getByRole('button', { name: '집중 항목' });
const focusView = (page) => page.getByRole('button', { name: '오늘 집중', exact: true });
const openTaskOrder = (page) => page.locator('li[id^="todo-"]').evaluateAll((rows) => rows.map((el) => el.id));
const selection = (page, account = firstAccount) => page.evaluate(
  (id) => JSON.parse(localStorage.getItem(`javelin.todayFocus.${id}`)),
  account,
);

async function openApp(t, { mobile = false } = {}) {
  const context = await browser.newContext({
    timezoneId: 'Asia/Seoul',
    serviceWorkers: 'block',
    ...(mobile && { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true }),
  });
  t.after(() => context.close());
  // 개발 서버에는 PWA 번들이 없으므로 시계 이동이 앱 업데이트를 실행하지 않게 한다.
  await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
  const rows = [
    todo('carried', 0, { target_date: '2026-12-09', due_date: '2026-12-09' }),
    todo('other', 1, { due_date: null }),
    todo('routine', 2, { repeat: 'daily' }),
    todo('personal', 3, { category: 'life' }),
    todo('history', 4, { done: true, completed_at: '2026-12-09T10:00:00Z' }),
    todo('future', 5, { target_date: tomorrow }),
  ];
  const accounts = {
    [firstAccount]: rows,
    // 같은 행 ID를 의도적으로 재사용해 계정 키가 없으면 바로 드러나게 한다.
    [secondAccount]: [todo('carried', 0, { content: '<p>Second account task</p>' })],
  };
  const mutations = [];
  const errors = [];
  let failReads = false;
  let pageLimit = Infinity;
  await context.route('**/*', (route) => (
    new URL(route.request().url()).origin === appOrigin ? route.continue() : route.abort()
  ));
  await context.route(`${mockOrigin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const headers = {
      'access-control-allow-origin': appOrigin,
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET, POST, DELETE',
    };
    const reply = (json, status = 200) => route.fulfill({ headers, json, status });
    const empty = () => route.fulfill({ headers, status: 204 });
    if (method === 'OPTIONS' || url.pathname === '/auth/v1/logout') return empty();
    if (url.pathname === '/auth/v1/token') {
      const id = request.postDataJSON().email.split('@')[0];
      assert.ok(accounts[id]);
      return reply({
        access_token: id, refresh_token: 'dummy-refresh-token', token_type: 'bearer',
        expires_in: 864000, user: { id, aud: 'authenticated', role: 'authenticated' },
      });
    }
    const tasks = accounts[request.headers().authorization?.slice('Bearer '.length)];
    assert.ok(tasks, 'todos must use an authenticated test account');
    if (method === 'GET' && url.pathname === '/rest/v1/personal_info_keys') return reply([]);
    if (method === 'GET' && url.pathname === '/rest/v1/todos') {
      if (failReads) return reply({ message: 'Synthetic read failure' }, 500);
      const done = url.searchParams.get('done') === 'eq.true';
      let filtered = tasks.filter((task) => task.done === done);
      if (done) return reply(filtered.sort((a, b) => a.completed_at.localeCompare(b.completed_at)));
      const order = url.searchParams.get('order');
      const cursor = url.searchParams.get('or');
      if (cursor) {
        const match = /^\(created_at\.gt\.([^,]+),and\(created_at\.eq\.\1,id\.gt\.([^)]+)\)\)$/.exec(cursor);
        assert.ok(match, `unexpected incomplete cursor: ${cursor}`);
        const [, date, id] = match;
        filtered = filtered.filter((task) => task.created_at > date || (task.created_at === date && task.id > id));
      }
      filtered.sort(order.startsWith('sort_order')
        ? (a, b) => a.sort_order - b.sort_order
        : (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      const requested = Number(url.searchParams.get('limit') ?? Infinity);
      return reply(filtered.slice(0, Math.min(requested, pageLimit)));
    }
    if (method === 'POST' && url.pathname === '/rest/v1/rpc/set_todo_completion') {
      const body = request.postDataJSON();
      mutations.push({ method, id: body.p_id, body });
      const task = tasks.find(({ id }) => id === body.p_id);
      assert.ok(task);
      task.done = body.p_done;
      task.completed_at = body.p_done ? startTime.toISOString() : null;
      if (body.p_done && task.repeat && !task.routine_completed_once) {
        task.routine_completed_once = true;
        tasks.push(todo('successor', task.sort_order, {
          repeat: task.repeat, target_date: tomorrow, due_date: tomorrow,
          content: body.p_next_content, routine_previous_id: task.id,
        }));
      }
      return empty();
    }
    if (method === 'POST' && url.pathname === '/rest/v1/todos') {
      const body = request.postDataJSON();
      const created = todo('added', body.sort_order, { ...body, content: '', due_date: null });
      mutations.push({ method, id: created.id, body });
      tasks.push(created);
      return reply(created, 201);
    }
    if (method === 'DELETE' && url.pathname === '/rest/v1/todos') {
      const id = url.searchParams.get('id').slice(3);
      mutations.push({ method, id });
      tasks.splice(tasks.findIndex((task) => task.id === id), 1);
      return empty();
    }
    errors.push(`${method} ${url.pathname}`);
    return reply({ message: 'Unexpected test request' }, 404);
  });
  t.after(() => assert.deepEqual(errors, []));

  async function launch(time = startTime) {
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.clock.install({ time });
    await page.goto(appOrigin);
    return page;
  }

  const page = await launch();
  await login(page, firstAccount);
  return {
    page, rows, mutations, launch,
    setReadFailure: (fail) => { failReads = fail; },
    setPageLimit: (limit) => { pageLimit = limit; },
  };
}

test('기존 순서와 일정으로 전체 및 집중 목록을 오가고 선택은 ID만 저장한다', async (t) => {
  const { page, rows, mutations } = await openApp(t, { mobile: true });
  const original = structuredClone(rows);
  const order = ['todo-routine', 'todo-carried', 'todo-other'];
  assert.deepEqual(await openTaskOrder(page), order);
  await expect(page.getByText('과녁으로 고른 일은 이 기기에만 저장되며 다음 날 초기화돼요.')).toBeVisible();
  await expect(row(page, 'future')).toHaveCount(0);
  await focusItem(page, 'other').press('Space');
  await focusItem(page, 'routine').tap();
  await expect(focusItem(page, 'other')).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual(await selection(page), { date: today, work: ['other', 'routine'], life: [] });

  await focusView(page).tap();
  await expect(focusView(page)).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual(await openTaskOrder(page), ['todo-routine', 'todo-other']);
  await expect(page.getByText('Test task history', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '순서 변경 (방향키로 이동)' })).toHaveCount(0);
  await page.getByText('마감 모아보기').click();
  await expect(page.getByRole('button', { name: /Test task routine/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Test task carried/ })).toHaveCount(0);

  await focusItem(page, 'other').click();
  await expect(row(page, 'other')).toHaveCount(0);
  await focusView(page).click();
  assert.deepEqual(await openTaskOrder(page), order);
  await expect(focusItem(page, 'other')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: /Test task carried/ })).toBeVisible();
  assert.deepEqual(rows, original);
  assert.deepEqual(mutations, []);

  await focusView(page).click();
  await page.getByRole('button', { name: '할 일 추가', exact: true }).click();
  await expect(focusView(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(row(page, 'added').locator('[contenteditable="true"]')).toBeFocused();
  await expect(focusItem(page, 'added')).toHaveAttribute('aria-pressed', 'false');
  assert.deepEqual(await selection(page), { date: today, work: ['routine'], life: [] });
});

test('API가 요청보다 작은 페이지를 반환해도 마지막 페이지의 집중 선택을 유지한다', async (t) => {
  const { page, setPageLimit, mutations } = await openApp(t);
  await focusItem(page, 'routine').click();
  assert.deepEqual(await selection(page), { date: today, work: ['routine'], life: [] });

  // 미완료 행의 생성 시각이 같아 각 페이지는 ID까지 비교해야 이어진다.
  setPageLimit(2);
  await page.reload();
  await expect(focusItem(page, 'routine')).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual(await openTaskOrder(page), ['todo-routine', 'todo-carried', 'todo-other']);
  await focusView(page).click();
  assert.deepEqual(await openTaskOrder(page), ['todo-routine']);
  assert.deepEqual(await selection(page), { date: today, work: ['routine'], life: [] });
  assert.deepEqual(mutations, []);
});

test('저장소 쓰기 실패를 알리고 선택 표시와 날짜 초기화를 정확히 유지한다', async (t) => {
  const { page } = await openApp(t);
  await page.evaluate(() => {
    window.blockFocusWrites = true;
    for (const method of ['setItem', 'removeItem']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (key, ...args) {
        if (window.blockFocusWrites && key.startsWith('javelin.todayFocus.')) {
          throw new DOMException('Synthetic storage failure', 'QuotaExceededError');
        }
        return original.call(this, key, ...args);
      };
    }
  });
  const saveError = page.getByText('집중 선택을 저장하지 못했어요. 다시 시도해 주세요.');
  const cleanupError = page.getByText('이 기기에 저장한 집중 선택을 정리하지 못했어요.');
  const allowWrites = (allow) => page.evaluate((value) => { window.blockFocusWrites = !value; }, allow);

  await focusItem(page, 'carried').click();
  await expect(saveError).toBeVisible();
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'false');
  assert.equal(await selection(page), null);

  await allowWrites(true);
  await focusItem(page, 'carried').click();
  await expect(saveError).toHaveCount(0);
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'true');

  await allowWrites(false);
  await focusView(page).click();
  await focusItem(page, 'carried').click();
  await expect(saveError).toBeVisible();
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual(await selection(page), { date: today, work: ['carried'], life: [] });

  await row(page, 'carried').getByRole('checkbox', { name: '완료' }).click();
  await expect(cleanupError).toBeVisible();
  await expect(page.getByText(/아직 집중할 일이 없어요/)).toBeVisible();
  await focusView(page).click();
  await page.locator('li').filter({ hasText: 'Test task carried' }).getByRole('checkbox', { checked: true }).click();
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'false');
  assert.deepEqual(await selection(page), { date: today, work: ['carried'], life: [] });

  await allowWrites(true);
  await focusItem(page, 'other').click();
  await expect(cleanupError).toHaveCount(0);
  assert.deepEqual(await selection(page), { date: today, work: ['other'], life: [] });

  await allowWrites(false);
  await focusView(page).click();
  await page.clock.fastForward('12:00:01');
  await expect(cleanupError).toBeVisible();
  await expect(focusView(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(focusItem(page, 'other')).toHaveAttribute('aria-pressed', 'false');
  assert.deepEqual(await selection(page), { date: today, work: ['other'], life: [] });
});

test('완료·삭제가 선택에서 빠지고 완료 해제와 다음 루틴에 선택을 물려주지 않는다', async (t) => {
  const { page, rows, mutations } = await openApp(t);
  await focusItem(page, 'carried').click();
  await focusItem(page, 'other').click();
  await focusItem(page, 'routine').click();
  await focusView(page).click();

  await row(page, 'carried').getByRole('checkbox', { name: '완료' }).click();
  await expect(row(page, 'carried')).toHaveCount(0);
  await row(page, 'other').getByRole('button', { name: '삭제' }).click();
  await expect(row(page, 'other')).toHaveCount(0);
  await row(page, 'routine').getByRole('checkbox', { name: '완료' }).click();
  await expect(page.getByText(/아직 집중할 일이 없어요/)).toBeVisible();
  assert.deepEqual(await selection(page), { date: today, work: [], life: [] });
  await expect(row(page, 'successor')).toHaveCount(0);
  assert.deepEqual(mutations.map(({ id }) => id), ['carried', 'other', 'routine']);
  assert.equal(mutations[2].body.p_local_today, today);
  assert.equal(rows.find(({ id }) => id === 'successor').routine_previous_id, 'routine');

  await focusView(page).click();
  await page.locator('li').filter({ hasText: 'Test task carried' }).getByRole('checkbox', { checked: true }).click();
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'false');
  await focusItem(page, 'carried').click();
  await focusView(page).click();
  await page.clock.fastForward('12:00:01');
  await expect(focusView(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(focusItem(page, 'successor')).toHaveAttribute('aria-pressed', 'false');
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'false');
  assert.equal(await selection(page), null);
});

test('같은 기기에서 다시 열어도 복원하고 공간과 로그인 계정 사이에서는 공유하지 않는다', async (t) => {
  const { page, launch, setReadFailure } = await openApp(t);
  await focusItem(page, 'carried').click();
  await focusView(page).click();
  await page.getByRole('button', { name: '일상', exact: true }).click();
  await expect(focusView(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(focusItem(page, 'personal')).toHaveAttribute('aria-pressed', 'false');
  await focusItem(page, 'personal').click();
  await page.getByRole('button', { name: '업무', exact: true }).click();
  await expect(focusItem(page, 'carried')).toHaveAttribute('aria-pressed', 'true');

  await page.close();
  setReadFailure(true);
  const restarted = await launch();
  await expect(restarted.getByText('Synthetic read failure')).toBeVisible();
  assert.deepEqual(await selection(restarted), { date: today, work: ['carried'], life: ['personal'] });
  setReadFailure(false);
  await restarted.reload();
  await expect(focusItem(restarted, 'carried')).toHaveAttribute('aria-pressed', 'true');
  await restarted.getByRole('button', { name: '일상', exact: true }).click();
  await expect(focusItem(restarted, 'personal')).toHaveAttribute('aria-pressed', 'true');
  await restarted.getByRole('button', { name: '업무', exact: true }).click();

  async function logout() {
    await restarted.getByRole('button', { name: '설정', exact: true }).click();
    await restarted.getByRole('button', { name: '로그아웃', exact: true }).click();
  }
  await logout();
  await login(restarted, secondAccount);
  await expect(focusItem(restarted, 'carried')).toHaveAttribute('aria-pressed', 'false');
  await focusItem(restarted, 'carried').click();
  assert.deepEqual(await selection(restarted, secondAccount), { date: today, work: ['carried'], life: [] });
  await logout();
  await login(restarted, firstAccount);
  await expect(focusItem(restarted, 'carried')).toHaveAttribute('aria-pressed', 'true');

  await restarted.close();
  const nextDay = await launch(new Date('2026-12-11T00:01:00+09:00'));
  await expect(focusItem(nextDay, 'carried')).toHaveAttribute('aria-pressed', 'false');
  await nextDay.getByRole('button', { name: '일상', exact: true }).click();
  await expect(focusItem(nextDay, 'personal')).toHaveAttribute('aria-pressed', 'false');
  assert.equal(await selection(nextDay), null);
});
