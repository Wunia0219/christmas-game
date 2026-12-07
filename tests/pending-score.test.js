import test from 'node:test';
import assert from 'node:assert/strict';
import { saveFinished, findFinished, forgetFinished } from '../src/activity/pending-score.js';

function storage() {
  return Object.create({
    setItem(k, v) { this[k] = String(v); }, getItem(k) { return this[k] ?? null; }, removeItem(k) { delete this[k]; },
  });
}

test('finished scores survive reload, prefer their own tab and do not cross activities', t => {
  globalThis.localStorage = storage(); globalThis.sessionStorage = storage();
  t.after(() => { delete globalThis.localStorage; delete globalThis.sessionStorage; });
  const record = { id: 'first', session: 'open', phase: 'lost', score: 900 };
  assert.equal(findFinished('open'), undefined);
  assert.equal(saveFinished(record), true);
  saveFinished({ ...record, id: 'second' });
  assert.equal(findFinished('open').id, 'second');
  forgetFinished('second');
  assert.deepEqual(findFinished('open'), record);
  globalThis.sessionStorage = storage();
  assert.deepEqual(findFinished('open'), record);
  assert.equal(findFinished('new'), undefined);
});

test('unavailable local storage does not throw or claim the score was persisted', () => {
  assert.equal(saveFinished({ id: 'run' }), false);
  assert.equal(findFinished('open'), undefined);
  assert.doesNotThrow(() => forgetFinished('run'));
});
