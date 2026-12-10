import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect, webkit } from '@playwright/test';
import { createServer } from 'vite';

const mockOrigin = 'https://javelin-quick.invalid';
let server;
let browser;
let appOrigin;
let quickDueSuggestion;

before(async () => {
  process.env.VITE_SUPABASE_URL = mockOrigin;
  process.env.VITE_SUPABASE_ANON_KEY = 'dummy-local-key';
  server = await createServer({ optimizeDeps: { entries: ['quick.html'] }, server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  appOrigin = `http://127.0.0.1:${server.httpServer.address().port}`;
  ({ quickDueSuggestion } = await server.ssrLoadModule('/src/lib/quickDue.ts'));
  browser = await (process.env.QUICK_TEST_BROWSER === 'webkit' ? webkit : chromium).launch();
});

after(async () => {
  await browser?.close();
  await server?.close();
});

test('한국어 기한과 로컬 달력 경계', () => {
  const cases = [
    ['금요일까지 견적 보내기', '2026-12-10', '2026-12-11'],
    ['견적을 금요일까지 보내기'.normalize('NFD'), '2026-12-11', '2026-12-11'],
    ['초안 보내기 금요일까지', '2026-12-12', '2026-12-18'],
    ['다음 주 월요일까지 초안 보내기', '2026-12-31', '2027-01-04'],
    ['다음주 월요일까지 제출', '2027-01-03', '2027-01-04'],
    ['이번 주 일요일까지 제출', '2027-01-03', '2027-01-03'],
    ['모레까지 제출', '2026-01-30', '2026-02-01'],
    ['2028년 2월 29일까지 제출', '2028-02-28', '2028-02-29'],
    ['1월 31일까지 제출', '2026-01-30', '2026-01-31'],
    ['2027-01-01까지 제출', '2026-12-31', '2027-01-01'],
    ['1월 1일까지 제출', '2026-12-31', null],
    ['이번 주 금요일까지 제출', '2026-12-12', null],
    ['2027-02-29까지 제출', '2027-01-01', null],
    ['2027년 4월 31일까지 제출', '2027-01-01', null],
    ['금요일이나 토요일까지 제출', '2026-12-10', null],
    ['금요일까지 또는 주말 제출', '2026-12-10', null],
    ['금요일부터 토요일까지 행사', '2026-12-10', null],
    ['금요일까지 초안, 토요일까지 견적', '2026-12-10', null],
    ['다다음 주 월요일까지 제출', '2026-12-10', null],
    ['다음 금요일까지 제출', '2026-12-10', null],
    ['격주 금요일까지 제출', '2026-12-10', null],
    ['내년 12월 31일까지 제출', '2026-12-10', null],
    ['금요일 일정 정리', '2026-12-10', null],
    ['다음 주까지 자료 보내기', '2026-12-10', null],
  ];
  for (const [text, today, expected] of cases) {
    assert.equal(quickDueSuggestion(text, today), expected, `${today} / ${text}`);
  }
});

async function openQuick(t, { width = 560, failFirst = false, now = '2026-12-30T15:30:00Z' } = {}) {
  const context = await browser.newContext({ timezoneId: 'Asia/Seoul', viewport: { width, height: 160 } });
  t.after(() => context.close());
  const writes = [];
  await context.route('**/*', (route) => {
    return new URL(route.request().url()).origin === appOrigin ? route.continue() : route.abort();
  });
  await context.route(`${mockOrigin}/rest/v1/todos**`, async (route) => {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': appOrigin,
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET, POST',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
    } else if (request.method() === 'GET') {
      await route.fulfill({ headers, json: [{ sort_order: 5 }] });
    } else {
      assert.equal(request.method(), 'POST');
      writes.push(request.postDataJSON());
      if (failFirst && writes.length === 1) {
        await route.fulfill({ status: 503, headers, json: { message: '테스트 저장 실패' } });
      } else {
        await route.fulfill({ status: 201, headers });
      }
    }
  });

  await context.addInitScript(() => {
    localStorage.setItem('sb-javelin-quick-auth-token', JSON.stringify({
      access_token: 'dummy-local-token', refresh_token: 'dummy-refresh-token',
      expires_at: 1_893_456_000,
      user: { id: 'dummy-user' },
    }));
    const callbacks = new Map();
    let height = 112;
    window.quickTest = { events: [], sizes: [], listeners: {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'quick' }, currentWebview: { label: 'quick' } },
      transformCallback: (callback) => callbacks.set(callbacks.size + 1, callback).size,
      async invoke(command, args) {
        switch (command) {
          case 'plugin:window|inner_size': return { width: 560, height };
          case 'plugin:window|scale_factor': return 1;
          case 'plugin:window|set_size': {
            height = args.value.toJSON().Logical.height;
            window.quickTest.sizes.push(height);
            return;
          }
          case 'plugin:event|emit': window.quickTest.events.push(args.event); return;
          case 'plugin:event|listen':
            window.quickTest.listeners[args.event] = callbacks.get(args.handler);
            return args.handler;
          case 'plugin:window|hide':
          case 'plugin:webview|set_webview_zoom': return;
          default: throw new Error(`Unexpected Tauri command: ${command}`);
        }
      },
    };
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(now));
  await page.goto(`${appOrigin}/quick.html`);
  return { page, input: page.getByRole('textbox'), writes };
}

test('제안을 적용하지 않으면 마감 없이 원문을 저장한다', async (t) => {
  const { page, input, writes } = await openQuick(t);
  await input.fill('금요일까지 견적 <A&B> 보내기');
  await expect(page.getByRole('button', { name: '내일 · 2027-01-01 제안' })).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(2);
  await input.press('Tab');
  await input.press('Enter');
  await expect(page.getByRole('status')).toHaveText('추가됨');
  assert.deepEqual(writes, [{
    content: '<p>금요일까지 견적 &lt;A&amp;B&gt; 보내기</p>',
    target_date: '2026-12-31',
    due_date: null,
    sort_order: 6,
    category: 'life',
  }]);
  assert.deepEqual(await page.evaluate(() => window.quickTest.events), ['javelin:added']);
});

test('작은 창에서 제안에 키보드로 접근하고 해제하거나 오늘·내일로 바꿀 수 있다', async (t) => {
  const { page, input, writes } = await openQuick(t, { width: 360, now: '2026-11-29T15:30:00Z' });
  await input.fill('다음 주 월요일까지 초안 보내기');
  const suggestion = page.getByRole('button', { name: '2026-12-07 제안' });
  await input.press('ArrowDown');
  await expect(suggestion).toBeFocused();
  await expect.poll(() => page.evaluate(() => {
    const bottom = document.querySelector('.quick-wrap').getBoundingClientRect().bottom;
    return window.quickTest.sizes.at(-1) === Math.ceil((bottom + 8) * (560 / innerWidth));
  })).toBe(true);
  const viewport = page.viewportSize();
  const bounds = await suggestion.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width && bounds.y + bounds.height <= viewport.height);
  await page.keyboard.press('Enter');
  const applied = page.getByRole('button', { name: '2026-12-07', exact: true });
  await expect(applied).toHaveAttribute('aria-pressed', 'true');
  await input.fill('다음 주 월요일까지 초안 다시 보내기');
  await expect(applied).toBeVisible();
  await input.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(suggestion).toHaveAttribute('aria-pressed', 'false');
  await suggestion.click();
  await input.fill('다음 주 화요일까지 초안 보내기');
  await expect(page.getByRole('button', { name: '2026-12-08 제안' })).toHaveAttribute('aria-pressed', 'false');
  await input.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  const tomorrow = page.getByRole('button', { name: '내일', exact: true });
  await expect(tomorrow).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(input).toBeFocused();
  await tomorrow.click();
  await input.fill('초안 수정');
  await input.press('Enter');
  await expect(page.getByRole('status')).toHaveText('추가됨');
  assert.equal(writes[0].due_date, '2026-12-01');
});

test('합성 조합 이벤트와 확정 Enter 229 동안 제안과 저장을 보류한다', async (t) => {
  const { page, input, writes } = await openQuick(t);
  await input.dispatchEvent('compositionstart');
  await input.fill('다음 주 월요일까지 초안 보내기');
  await expect(page.getByRole('button')).toHaveCount(2);
  await input.dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true });
  await input.press('Escape');
  await input.press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('다음 주 월요일까지 초안 보내기');
  await input.dispatchEvent('compositionend');
  await expect(page.getByRole('button', { name: '2027-01-04 제안' })).toBeVisible();
  await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
  await expect(page.getByRole('status')).toContainText('Enter 추가');
  assert.deepEqual(writes, []);
});

test('저장 실패 후 다시 열어도 승인 날짜와 원문은 유지되고 재시도할 수 있다', async (t) => {
  const { page, input, writes } = await openQuick(t, { failFirst: true });
  const content = '다음 주 월요일까지 초안 보내기';
  await input.fill(content);
  await page.getByRole('button', { name: '2027-01-04 제안' }).click();
  await input.press('Enter');
  await expect(page.getByRole('status')).toHaveText('테스트 저장 실패');
  await page.evaluate(() => {
    window.quickTest.listeners['tauri://blur']({});
    window.quickTest.listeners['tauri://focus']({});
  });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(content);
  await expect(page.getByRole('button', { name: '2027-01-04', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await input.press('Enter');
  await expect(page.getByRole('status')).toHaveText('추가됨');
  assert.equal(writes.length, 2);
  assert.equal(writes[1].due_date, '2027-01-04');
  assert.equal(writes[1].content, `<p>${content}</p>`);
  assert.deepEqual(writes[1], writes[0]);
});

test('내일 버튼에 합쳐진 제안을 선택하면 자정이 지나도 승인한 날짜를 저장한다', async (t) => {
  const { page, input, writes } = await openQuick(t);
  await input.fill('내일까지 서류 보내기');
  await page.getByRole('button', { name: '내일 · 2027-01-01 제안' }).click();
  await page.clock.setFixedTime(new Date('2026-12-31T15:30:00Z'));
  await page.evaluate(() => window.quickTest.listeners['tauri://focus']({}));
  await expect(page.getByRole('button', { name: '오늘', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button')).toHaveCount(2);
  await input.fill('내일까지 서류 다시 보내기');
  await input.press('Enter');
  await expect(page.getByRole('status')).toHaveText('추가됨');
  assert.equal(writes[0].target_date, '2027-01-01');
  assert.equal(writes[0].due_date, '2027-01-01');
});
