import assert from 'node:assert/strict';
import test from 'node:test';
import { createLeaderboardStore } from '../src/ranking/leaderboard.js';
import { actualLocalActivityData } from '../src/activity/legacy-local-data.js';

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
  assert.deepEqual(rankings.map(({ phone }) => phone), [firstPhone, secondPhone]);
  assert.deepEqual(rankings.at(-1), { phone: secondPhone, label: '未命名玩家', score: 0, rank: 1 });

  const firstRun = await leaderboard.settle(secondPhone, 30);
  assert.equal(firstRun.previous.rank, 1);
  assert.equal(firstRun.previous.position, 2);
  assert.equal(firstRun.current.rank, 1);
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

test('ties keep achievement order and skip the occupied places across reloads', async () => {
  const storage = memoryStorage();
  const earlierRegistration = '0900000033';
  const earlierScore = '0900000044';
  const lowerScore = '0900000055';
  const legacyLeaders = Array.from({ length: 21 }, (_, index) => ({
    phone: '09' + String(index).padStart(8, '0'), score: 300 - index,
  }));
  storage.setItem('christmas-game:players', JSON.stringify(legacyLeaders));
  const leaderboard = createLeaderboardStore(() => storage, () => undefined);
  await leaderboard.register(earlierRegistration);
  await leaderboard.settle(earlierScore, 100);
  await leaderboard.settle(lowerScore, 90);
  const tied = await leaderboard.settle(earlierRegistration, 100);
  assert.equal(tied.previous.rank, 24);
  assert.equal(tied.current.rank, 22);
  assert.equal(tied.current.position, 23);

  const reloaded = createLeaderboardStore(() => storage, () => undefined);
  await reloaded.settle(earlierScore, 0);
  assert.deepEqual(reloaded.rankings().slice(-3).map(({ phone, rank }) => [phone, rank]), [
    [earlierScore, 22], [earlierRegistration, 22], [lowerScore, 24],
  ]);
});

test('previously started local test sessions can omit demo players without hiding real players', () => {
  const rankings = [
    ['小麋鹿', 18450], ['雪花隊長', 15280], ['叮噹', 12760],
    ['星星', 10320], ['暖暖', 9840], ['小雪球', 8960],
    ['薑餅人', 8410], ['紅圍巾', 7750], ['冬日松果', 7120],
    ['月亮糖', 6380], ['月亮糖', 6380], ['玩家', 0],
  ].map(([label, score], index) => ({ label, score, rank: index + 1, current: index === 10 }));

  assert.deepEqual(actualLocalActivityData('rankings', rankings), [
    { label: '月亮糖', score: 6380, rank: 1, current: true },
    { label: '玩家', score: 0, rank: 2, current: false },
  ]);
  assert.equal(actualLocalActivityData('start', { totalPlays: 328 }).totalPlays, 1);
  assert.equal(actualLocalActivityData('admin/data', { environment: 'test', totalPlays: 327 }).totalPlays, 0);
  const settlement = actualLocalActivityData('settle', {
    previous: { rank: 12, score: 0 }, current: rankings[10], rankings,
  });
  assert.equal(settlement.previous.rank, 1);
  assert.equal(settlement.previous.position, 2);
  assert.equal(settlement.current.rank, 1);
});
