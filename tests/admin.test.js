import test from 'node:test';
import assert from 'node:assert/strict';
import { createNameSearch } from '../src/activity/admin-name-search.js';

test('real-name search matches every entered character in any order and marks its original spelling', () => {
  function marked(parts) {
    return parts?.filter(part => part.matched).map(part => part.segment).join('');
  }

  const anyPosition = createNameSearch('明');
  for (const name of ['明小林', '林明小', '林小明']) assert.equal(marked(anyPosition(name)), '明');
  const reversed = createNameSearch('明 林');
  assert.equal(marked(reversed('林小明')), '林明');
  assert.equal(marked(reversed('明小林')), '明林');
  assert.equal(reversed('陳小明'), undefined);
  assert.equal(reversed(''), undefined);
  assert.equal(createNameSearch('明明')('林明小'), undefined);
  assert.equal(marked(createNameSearch('明明')('明小明')), '明明');
  assert.equal(marked(createNameSearch('e\u0301a')('Ａmé')), 'Ａé');
  assert.equal(createNameSearch('　 '), undefined);
});

test('admin guides first-time setup and restores controls after overlapping refresh and failed update', async (t) => {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {
        disabled: false,
        hidden: false,
        querySelector: element,
        querySelectorAll: () => [],
        replaceChildren() {},
        close() { this.open = false; },
      });
    }
    return elements.get(selector);
  }
  globalThis.document = { querySelector: element };
  globalThis.location = { pathname: '/', protocol: 'http:' };
  globalThis.ResizeObserver = class { observe() {} };
  const streams = [];
  globalThis.EventSource = class {
    constructor(path) { this.path = path; streams.push(this); }
    close() { this.closed = true; }
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.ResizeObserver;
    delete globalThis.EventSource;
  });

  const initial = { environment: 'test', passwordVersion: 0, session: null, bindingId: null, active: 0 };
  let current = initial;
  let reads = 0;
  const actions = [];
  const olderRead = Promise.withResolvers();
  const failedUpdate = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    if (request.method !== 'POST') {
      reads++;
      return reads === 2 ? olderRead.promise : Response.json(current);
    }
    const { action } = JSON.parse(request.body);
    actions.push(action);
    if (action === 'password') {
      current = { ...current, passwordVersion: 1 };
      return Response.json({ ...current, password: '012345' });
    }
    if (action === 'open') {
      current = { ...current, session: 'running' };
      return Response.json(current);
    }
    failedUpdate.resolve();
    return Response.json({ error: '測試連線問題' }, { status: 503 });
  });

  await import('../scripts/admin.js');
  assert.equal(streams.length, 0);
  const recent = element('#recent-play');
  recent.open = true;
  recent.ontoggle();
  assert.equal(streams.length, 1);
  assert.equal(streams[0].path, '/api/admin/recent');
  streams[0].onmessage({ data: '[]' });
  assert.equal(element('#recent-status').textContent, '目前還沒有完成的遊玩紀錄。');
  recent.open = false;
  recent.ontoggle();
  assert.equal(streams[0].closed, true);
  assert.equal(reads, 1);
  const toggle = element('#toggle');
  assert.equal(toggle.textContent, '產生活動密碼');
  assert.equal(toggle.disabled, false);
  assert.equal(element('#open-hint').hidden, false);
  await toggle.onclick();
  assert.equal(toggle.textContent, '開放活動');
  assert.equal(element('#new-password').textContent, '012345');
  await toggle.onclick();
  assert.equal(toggle.textContent, '關閉活動');

  const stale = element('#refresh-status').onclick();
  const change = toggle.onclick();
  await failedUpdate.promise;
  olderRead.resolve(Response.json(initial));
  await Promise.all([stale, change]);
  assert.deepEqual(actions, ['password', 'open', 'close']);
  assert.equal(reads, 3);
  assert.equal(toggle.textContent, '關閉活動');
  assert.equal(toggle.disabled, false);
  assert.equal(element('#error').textContent, '測試連線問題');
});
