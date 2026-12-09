import test from 'node:test';
import assert from 'node:assert/strict';

test('a failed lobby import shows a retry and only reloads on click', async (t) => {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        hidden: false,
        addEventListener(event, listener) { this[event] = listener; },
      });
    }
    return elements.get(id);
  }
  const template = element('activity-game');
  template.content = { cloneNode() { return { querySelectorAll() { return []; } }; } };
  template.replaceWith = () => {};
  element('activity-content').hidden = true;

  let reloads = 0;
  let redirects = 0;
  let statusReads = 0;
  let poll;
  globalThis.document = { getElementById: element, addEventListener() {}, hidden: false };
  globalThis.window = { addEventListener() {} };
  globalThis.location = {
    reload() { reloads++; },
    replace() { redirects++; },
  };
  globalThis.matchMedia = () => { throw Error('Simulated lobby dependency failure'); };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.location;
    delete globalThis.matchMedia;
  });
  t.mock.method(globalThis, 'fetch', async () => {
    statusReads++;
    return Response.json({ session: 'open-test-session', authorized: true, bound: true });
  });
  t.mock.method(globalThis, 'setInterval', (callback) => { poll = callback; });
  t.mock.method(console, 'error', () => {});

  await import('../src/activity/gate.js');
  assert.equal(element('gate-title').textContent, '暫時無法載入大廳');
  assert.equal(element('activity-content').hidden, true);
  assert.equal(element('refresh-gate').disabled, false);
  poll();
  assert.equal(statusReads, 1);
  assert.equal(redirects, 0);
  assert.equal(reloads, 0);
  element('refresh-gate').click();
  assert.equal(reloads, 1);
});
