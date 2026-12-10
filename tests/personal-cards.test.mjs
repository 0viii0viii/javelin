import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const password = 'dummy-card-password';
const dummyValueA = 'dummy-card-value-A';
const dummyValueB = 'dummy-card-value-B';
const mockOrigin = 'https://javelin-cards.invalid';
const user = { id: 'dummy-user', aud: 'authenticated', role: 'authenticated' };
const keyboardValue = 'dummy-edited-value';

let server;
let browser;
let appOrigin;
let lock;
let key;
let fixtures;
let decryptValue;

before(async () => {
  process.env.VITE_SUPABASE_URL = mockOrigin;
  process.env.VITE_SUPABASE_ANON_KEY = 'dummy-local-key';
  server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  appOrigin = `http://127.0.0.1:${server.httpServer.address().port}`;

  const crypto = await server.ssrLoadModule('/src/lib/crypto.ts');
  ({ lock, dek: key } = await crypto.createLock(password));
  ({ decryptValue } = crypto);
  fixtures = await Promise.all([
    ['a', '테스트 카드 A', '테스트 비밀번호 A', dummyValueA, 'work'],
    ['b', '테스트 카드 B', '테스트 비밀번호 B', dummyValueB, 'work'],
    ['c', '일상 카드', '테스트 비밀번호 C', 'dummy-card-value-C', 'life'],
  ].map(async ([id, title, label, value, category]) => ({
    id, title, category,
    user_id: user.id,
    pinned: false,
    used_at: null,
    lines: [{ id: 'shared-line-id', label, value: await crypto.encryptValue(key, value), masked: true }],
  })));
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function openApp(t, { mobile = false, copyGates = false, delayDecrypt = [], gateSaves = false } = {}) {
  const context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
    ...(mobile && { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
    serviceWorkers: 'block',
  });
  t.after(() => context.close());
  await context.route('**/*', (route) => {
    return new URL(route.request().url()).origin === appOrigin ? route.continue() : route.abort();
  });

  const cards = new Map(fixtures.map((card) => [card.id, structuredClone(card)]));
  const writes = [];
  const saveGates = [];
  await context.route(`${mockOrigin}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const headers = { 'access-control-allow-origin': appOrigin, 'access-control-allow-headers': '*' };
    if (method === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET, PATCH' } });
    } else if (method === 'GET') {
      const json = {
        '/rest/v1/todos': [],
        '/rest/v1/personal_info_keys': [lock],
        '/rest/v1/personal_info': [...cards.values()],
      }[url.pathname];
      assert.ok(json, `unexpected read at ${url.pathname}`);
      await route.fulfill({ headers, json });
    } else if (method === 'PATCH' && url.pathname === '/rest/v1/personal_info') {
      const id = url.searchParams.get('id').slice(3);
      const patch = request.postDataJSON();
      assert.ok(cards.has(id));
      writes.push({ id, patch });
      if (gateSaves) await new Promise((resolve) => saveGates.push(resolve));
      Object.assign(cards.get(id), patch);
      await route.fulfill({ status: 204, headers });
    } else {
      await route.fulfill({ status: 404, headers, json: { message: 'Unexpected test request' } });
    }
  });

  const delayedIvs = delayDecrypt.map((id) => {
    const card = cards.get(id);
    const value = card.lines[0].value;
    return Buffer.from(value.slice(2), 'base64').subarray(0, 12).toString('base64');
  });
  await context.addInitScript(({ user, delayedIvs, copyGates, gateSaves }) => {
    localStorage.setItem('sb-javelin-cards-auth-token', JSON.stringify({
      access_token: 'dummy-local-token', refresh_token: 'dummy-refresh-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    }));
    window.cardTest = { decrypts: [], copies: [] };
    const decrypt = SubtleCrypto.prototype.decrypt;
    SubtleCrypto.prototype.decrypt = async function (algorithm, ...args) {
      const iv = btoa(String.fromCharCode(...algorithm.iv));
      if (delayedIvs.includes(iv)) {
        await new Promise((resolve) => window.cardTest.decrypts.push(resolve));
      }
      return decrypt.call(this, algorithm, ...args);
    };
    if (copyGates) {
      navigator.clipboard.writeText = (value) => new Promise((resolve, reject) => {
        window.cardTest.copies.push({ value, resolve, reject });
      });
    }
    if (gateSaves) {
      const setTimeout = window.setTimeout.bind(window);
      window.setTimeout = (handler, delay, ...args) => {
        return setTimeout(handler, delay === 600 ? 60_000 : delay, ...args);
      };
    }
  }, { user, delayedIvs, copyGates, gateSaves });

  const page = await context.newPage();
  await page.goto(appOrigin);
  await page.getByRole('tab', { name: '개인정보' }).click();
  await page.getByLabel('잠금 비밀번호').fill(password);
  await page.getByRole('button', { name: '열기', exact: true }).click();
  const list = page.getByRole('navigation', { name: '카드 목록' });
  const cardA = list.getByRole('button', { name: '테스트 카드 A', exact: true });
  const cardB = list.getByRole('button', { name: '테스트 카드 B', exact: true });
  await expect(cardA).toBeVisible();
  return { page, cardA, cardB, writes, cards, saveGates };
}

test('복호화가 지연될 때 선택한 카드만 표시하고 늦은 결과를 버린다', async (t) => {
  const { page, cardA, cardB } = await openApp(t, { delayDecrypt: ['b'] });
  const value = page.getByRole('textbox', { name: '값', exact: true });
  await cardA.click();
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await expect(value).toHaveValue(dummyValueA);

  await cardB.click();
  await page.waitForFunction(() => window.cardTest.decrypts.length > 0);
  await expect(page.getByRole('heading', { name: /테스트 카드 B/ })).toBeFocused();
  await expect(page.getByText('카드 여는 중…')).toBeVisible();
  await expect(page.getByRole('button', { name: '테스트 비밀번호 A 복사' })).toHaveCount(0);
  await expect(value).toHaveCount(0);

  await cardA.click();
  await page.evaluate(async () => {
    for (const resume of window.cardTest.decrypts.splice(0)) resume();
    await new Promise(requestAnimationFrame);
  });
  await expect(page.getByRole('button', { name: '테스트 비밀번호 A 복사' })).toBeVisible();
  await expect(page.getByRole('button', { name: '테스트 비밀번호 B 복사' })).toHaveCount(0);
  await expect(value).toHaveCount(0);
});

test('키보드로 가린 값을 복사하고 값 없는 피드백을 알린다', async (t) => {
  const { page, cardA, writes } = await openApp(t);
  const view = page.getByRole('button', { name: '값 보기 및 편집' });
  const copy = page.getByRole('button', { name: '테스트 비밀번호 A 복사' });
  const value = page.getByRole('textbox', { name: '값', exact: true });
  await cardA.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /테스트 카드 A/ })).toBeFocused();
  await expect(view).toBeVisible();

  await page.getByRole('button', { name: '카드 삭제', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(copy).toBeFocused();
  await expect(value).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(page.getByRole('status')).toHaveText('복사됨');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), dummyValueA);
  await expect(value).toHaveCount(0);
  await expect.poll(() => writes.filter(({ patch }) => patch.used_at).map(({ id }) => id)).toEqual(['a']);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: '라벨' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(view).toBeFocused();
  await expect(value).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(value).toBeFocused();
  await expect(value).toHaveValue(dummyValueA);
  await page.keyboard.press('Escape');
  await expect(view).toBeFocused();
  await expect(value).toHaveCount(0);
  await view.click();
  await page.getByRole('textbox', { name: '개인정보 검색' }).focus();
  await expect(value).toHaveCount(0);
});

test('카드 전환과 연속 복사에서 마지막 요청에만 피드백을 표시한다', async (t) => {
  const { page, cardA, cardB, writes } = await openApp(t, { copyGates: true });
  const status = page.getByRole('status');
  await cardA.click();
  await page.getByRole('button', { name: '테스트 비밀번호 A 복사' }).click();
  await cardB.click();
  const copyB = page.getByRole('button', { name: '테스트 비밀번호 B 복사' });
  await copyB.click();
  await copyB.click();
  await page.evaluate(() => window.cardTest.copies[2].reject(new Error('dummy clipboard error')));
  await expect(status).toHaveText('복사하지 못했습니다.');
  await page.evaluate(async () => {
    window.cardTest.copies[1].resolve();
    window.cardTest.copies[0].resolve();
    await new Promise(requestAnimationFrame);
  });
  await expect(status).toHaveText('복사하지 못했습니다.');
  await expect.poll(() => writes.length).toBe(0);

  await copyB.click();
  await page.evaluate(() => window.cardTest.copies[3].resolve());
  await expect(status).toHaveText('복사됨');
  await expect.poll(() => writes.map(({ id }) => id)).toEqual(['b']);
  await expect(status).toBeEmpty();
});

test('카드를 옮겨 편집해도 제목·라벨·값이 각 카드에 저장된다', async (t) => {
  const { page, cardA, cardB, writes, cards } = await openApp(t);
  await cardA.click();
  await page.getByRole('button', { name: '테스트 카드 A 제목 편집' }).click();
  const title = page.getByRole('textbox', { name: '카드 제목' });
  await expect(title).toBeFocused();
  await title.fill('편집한 테스트 카드 A');
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: '라벨' }).fill('편집한 테스트 라벨');
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await page.getByRole('textbox', { name: '값', exact: true }).fill(keyboardValue);
  await cardB.click();
  await page.getByRole('textbox', { name: '라벨' }).fill('편집한 카드 B 라벨');
  await expect(page.getByText('저장됨', { exact: true })).toBeVisible();
  await expect.poll(() => writes.filter(({ patch }) => patch.lines).map(({ id }) => id).sort()).toEqual(['a', 'b']);

  const savedA = cards.get('a');
  assert.equal(savedA.title, '편집한 테스트 카드 A');
  assert.equal(savedA.lines[0].label, '편집한 테스트 라벨');
  assert.equal(savedA.lines[0].masked, true);
  assert.notEqual(savedA.lines[0].value, keyboardValue);
  assert.equal(await decryptValue(key, savedA.lines[0].value), keyboardValue);
  assert.equal(cards.get('b').lines[0].label, '편집한 카드 B 라벨');

  await page.getByRole('button', { name: '편집한 테스트 카드 A', exact: true }).click();
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await expect(page.getByRole('textbox', { name: '값', exact: true })).toHaveValue(keyboardValue);
});

test('좁은 화면에서 목록으로 돌아갈 때 선택했던 카드로 포커스를 돌린다', async (t) => {
  const { page, cardA } = await openApp(t, { mobile: true });
  await cardA.click();
  await expect(page.getByRole('heading', { name: /테스트 카드 A/ })).toBeFocused();
  await expect(cardA).toBeHidden();
  await page.getByRole('button', { name: '목록으로' }).click();
  await expect(cardA).toBeFocused();
});

test('편집 직후 잠그면 평문을 닫고 암호화 저장이 끝난 뒤 다시 연다', async (t) => {
  const { page, cardA, cards, writes, saveGates } = await openApp(t, { gateSaves: true });
  const value = page.getByRole('textbox', { name: '값', exact: true });
  await cardA.click();
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await value.fill(keyboardValue);
  assert.equal(writes.length, 0);
  await page.getByRole('button', { name: '잠그기', exact: true }).click();

  const passwordInput = page.getByLabel('잠금 비밀번호');
  await expect(passwordInput).toBeVisible();
  await expect(value).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '카드 목록' })).toHaveCount(0);
  assert.equal(await page.evaluate((secret) => {
    const storage = [localStorage, sessionStorage].map((store) => JSON.stringify({ ...store }));
    return [document.body.innerHTML, ...storage].some((content) => content.includes(secret));
  }, keyboardValue), false);
  await expect.poll(() => saveGates.length).toBe(1);
  const encrypted = writes[0].patch.lines[0].value;
  assert.notEqual(encrypted, keyboardValue);
  assert.equal(await decryptValue(key, encrypted), keyboardValue);

  await passwordInput.fill(password);
  await page.getByRole('button', { name: '열기', exact: true }).click();
  await expect(page.getByRole('button', { name: '여는 중…', exact: true })).toBeVisible();
  assert.notEqual(cards.get('a').lines[0].value, encrypted);
  saveGates.shift()();
  await cardA.click();
  await expect(value).toHaveCount(0);
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await expect(value).toHaveValue(keyboardValue);
});

test('즉시 탭을 오가며 편집해도 같은 카드의 암호화 저장 순서를 지킨다', async (t) => {
  const { page, cardA, cards, writes, saveGates } = await openApp(t, { gateSaves: true });
  const personal = page.getByRole('tab', { name: '개인정보', exact: true });
  const todos = page.getByRole('tab', { name: '할 일', exact: true });
  const value = page.getByRole('textbox', { name: '값', exact: true });
  const secondValue = 'dummy-edited-after-tab-switch';
  await cardA.click();
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await value.fill(keyboardValue);
  assert.equal(writes.length, 0);
  await todos.click();
  await expect(value).toHaveCount(0);
  await expect.poll(() => saveGates.length).toBe(1);

  await personal.click();
  await cardA.click();
  await page.getByRole('button', { name: '값 보기 및 편집' }).click();
  await expect(value).toHaveValue(keyboardValue);
  await value.fill(secondValue);
  await todos.click();
  assert.equal(writes.length, 1);
  saveGates.shift()();
  await expect.poll(() => saveGates.length).toBe(1);
  const encrypted = writes[1].patch.lines[0].value;
  assert.notEqual(encrypted, secondValue);
  assert.equal(await decryptValue(key, encrypted), secondValue);
  saveGates.shift()();
  await expect.poll(() => cards.get('a').lines[0].value).toBe(encrypted);
});
