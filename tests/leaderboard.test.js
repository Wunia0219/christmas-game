import assert from 'node:assert/strict';
import test from 'node:test';
import { createLeaderboardStore } from '../src/ranking/leaderboard.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
  };
}

test('a new phone starts at zero and settlement adds to its standing across reloads', async () => {
  const storage = memoryStorage();
  const firstPhone = '0900000011';
  const secondPhone = '0900000022';
  const leaderboard = createLeaderboardStore(() => storage, () => undefined);
  await leaderboard.register(firstPhone);
  const rankings = await leaderboard.register(secondPhone);
  assert.equal(rankings[0].label, '小麋鹿');
  assert.deepEqual(rankings.at(-1), { phone: secondPhone, label: '未命名玩家', score: 0, rank: 12 });

  const firstRun = await leaderboard.settle(secondPhone, 30);
  assert.equal(firstRun.previous.rank, 12);
  assert.equal(firstRun.current.rank, 11);
  assert.equal(firstRun.current.score, 30);
  await leaderboard.register(secondPhone);

  const reloaded = createLeaderboardStore(() => storage, () => undefined);
  const nextRun = await reloaded.settle(secondPhone, 60);
  assert.equal(nextRun.previous.score, 30);
  assert.equal(nextRun.current.score, 90);
  assert.equal(nextRun.previous.rank, nextRun.current.rank);
  assert.equal(reloaded.rankings().filter(({ phone }) => phone === secondPhone).length, 1);

  const leadRun = await reloaded.settle(secondPhone, 19000);
  assert.equal(leadRun.rankings[0].label, '未命名玩家');
});

test('alternating phones keep independent cumulative scores', async () => {
  const storage = memoryStorage();
  const leaderboard = createLeaderboardStore(() => storage, () => undefined);
  const first = '0900000033';
  const second = '0900000044';
  await leaderboard.settle(first, 120);
  await leaderboard.settle(second, 80);
  await leaderboard.register(first);
  const next = await leaderboard.settle(first, 50);
  assert.equal(next.previous.score, 120);
  assert.equal(next.current.score, 170);
  assert.equal(leaderboard.rankings().find(({ phone }) => phone === second).score, 80);
});
