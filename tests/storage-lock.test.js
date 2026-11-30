import assert from 'node:assert/strict';
import test from 'node:test';
import { withStorageLock } from '../src/shared/storage-lock.js';

test('a denied lock still commits the local update once', async () => {
  let commits = 0;
  const locks = { request: async () => { throw new Error('denied'); } };
  const result = await withStorageLock('players', () => ++commits, () => locks);
  assert.equal(result, 1);
  assert.equal(commits, 1);
});

test('a failed commit is never replayed after acquiring the lock', async () => {
  let commits = 0;
  const locks = { request: async (_key, commit) => commit() };
  await assert.rejects(withStorageLock('players', () => {
    commits++;
    throw new Error('commit failed');
  }, () => locks), /commit failed/);
  assert.equal(commits, 1);
});
