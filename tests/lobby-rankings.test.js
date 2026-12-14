import test from 'node:test';
import assert from 'node:assert/strict';
import { createLobbyRankings } from '../src/ranking/lobby-rankings.js';

test('a change notification refreshes a visible lobby and retains its own player highlight', async () => {
  const channel = new EventTarget();
  let notice, rendered;
  channel.postMessage = data => { notice = data; channel.dispatchEvent(new Event('message')); };
  const rankings = createLobbyRankings({
    channel, visible: () => true,
    read: async () => [{ label: '甲', score: 60 }, { label: '乙', score: 30 }],
    render: rows => { rendered = rows; },
  });
  rankings.show([{ label: '乙', score: 0, current: true }]);
  rankings.notify();
  await Promise.resolve();
  assert.equal(notice, 'changed');
  assert.deepEqual(rendered.map(row => [row.score, row.current]), [[60, false], [30, true]]);
});

test('late rankings cannot replace a more recent refresh or player selection', async () => {
  const pending = [];
  let rendered;
  const rankings = createLobbyRankings({
    visible: () => true, render: rows => { rendered = rows; },
    read: () => new Promise(resolve => pending.push(resolve)),
  });
  const first = rankings.refresh(), second = rankings.refresh();
  pending[1]([{ label: '甲', score: 90 }]);
  await second;
  pending[0]([]);
  await first;
  assert.equal(rendered[0].score, 90);
  const third = rankings.refresh();
  rankings.show([{ label: '乙', current: true }]);
  pending[2]([]);
  await third;
  assert.equal(rendered[0].label, '乙');
});

test('an older board reply cannot undo a settled score in the offline cache', async t => {
  const { observeStatus, readBoard, accepted, disconnected } = await import('../src/activity/device-play.js');
  observeStatus({ authorized: true, bindingId: 'ranking-test' });
  const reply = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', () => reply.promise);
  const beforeSettlement = readBoard();
  const rankings = [{ label: '小鹿', score: 280, rank: 1 }];
  accepted({ session: 'test', bindingId: 'ranking-test', id: 'test-run' }, { rankings });
  reply.resolve(Response.json({ rankings: [{ label: '小鹿', score: 30, rank: 1 }] }));
  assert.deepEqual(await beforeSettlement, rankings);
  disconnected();
  assert.deepEqual(await readBoard(), rankings);
});

test('a hidden lobby skips reads and catches up when it becomes visible', async () => {
  let visible = false, reads = 0, rendered;
  const rankings = createLobbyRankings({
    visible: () => visible, render: rows => { rendered = rows; },
    read: async () => { reads++; return [{ label: '甲', score: 120 }]; },
  });
  await rankings.refresh();
  assert.equal(reads, 0);
  visible = true;
  await rankings.refresh();
  assert.equal(rendered[0].score, 120);
});
