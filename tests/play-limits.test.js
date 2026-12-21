import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { activityResponse } from '../cloud/worker.mjs';
import { createActivity } from '../scripts/activity.mjs';
import { Game } from '../src/game/game.js';
import { playLimitReminder } from '../src/shared/play-limit.js';

const loginName = '巡場小鹿';
const session = 'christmas';
const device = 'game-device';
const bindingId = 'game-binding';

function fixture(game) {
  let now = 1000;
  const activity = createActivity(() => now, { session, binding: { id: bindingId, device } }, undefined,
    { game, enforcePlayLimits: true });
  const call = (route, data) => activity.handle('/api/' + route, data ? 'POST' : 'GET', data, session, device);
  const player = () => call('admin/data')[1].players.find(p => p.name === loginName);
  const counts = () => { const { usedPlays, playLimit, playCount } = player(); return [usedPlays, playLimit, playCount]; };
  const topUp = (expectedLimit, amount) => call('admin/player', { playerId: player().playerId, action: 'add-plays', expectedLimit, amount });
  const start = (startId = randomUUID()) => call('start', { loginName, bindingId, startId });
  return { call, counts, topUp, start, advance: ms => { now += ms; } };
}

test('legacy counts initialize the limit and teachers add plays without changing scores', () => {
  const { call, counts, topUp, start } = fixture({ playCountsVersion: 1, plays: 15,
    players: [['legacy', { phone: 'legacy', name: loginName, score: 49440, playCount: 15 }]] });
  assert.deepEqual(counts(), [15, 15, 15]);
  assert.deepEqual(start(), [409, { error: playLimitReminder }]);
  assert.equal(topUp(15, 0)[0], 400);
  assert.equal(topUp(15, 1.5)[0], 400);
  assert.deepEqual(topUp(15, 2), [200, { usedPlays: 15, playLimit: 17 }]);
  assert.equal(topUp(15, 2)[0], 409);
  assert.deepEqual(call('board')[1], { rankings: [{ label: loginName, score: 49440, rank: 1, current: false }], totalPlays: 15 });
});

test('new players can register for top-up and a reserved play is charged only once on first launch', () => {
  const { call, counts, topUp, start, advance } = fixture();
  assert.equal(call('register', { loginName })[1].needsRealName, true);
  const [registered, profile] = call('register', { loginName, realName: '測試姓名', defer: true });
  assert.equal(registered, 200);
  assert.deepEqual([profile.usedPlays, profile.playLimit, profile.rankings], [0, 0, []]);
  assert.deepEqual(counts(), [0, 0, 0]);
  assert.deepEqual(start(), [409, { error: playLimitReminder }]);
  assert.equal(call('settle-device', { bindingId, id: 'offline-' + randomUUID(), loginName, score: 30 })[0], 410);
  topUp(0, 1);

  const id = randomUUID();
  assert.deepEqual(start(id), [201, { id, totalPlays: 0, requiresLaunch: true }]);
  assert.deepEqual(start(id)[1].id, id);
  assert.equal(start()[0], 409);
  assert.equal(call('settle-device', { id, bindingId, score: 30 })[0], 409);
  assert.deepEqual(counts(), [0, 1, 0]);
  call('leave', { id });
  const expired = start()[1].id;
  advance(90_001);
  assert.equal(call('launch', { id: expired })[0], 410);

  const zero = start()[1].id;
  assert.equal(call('launch', { id: zero })[0], 200);
  assert.equal(call('launch', { id: zero })[0], 200);
  advance(120_000); // A launched game can finish without a connection.
  assert.equal(call('settle-device', { id: zero, bindingId, score: 0 })[1].current.rank, null);
  assert.deepEqual(counts(), [1, 1, 0]);
  assert.deepEqual(start(), [409, { error: playLimitReminder }]);
  assert.deepEqual(call('board')[1].rankings, []);

  topUp(1, 1);
  const positive = start()[1].id;
  call('launch', { id: positive });
  const finish = () => call('settle-device', { id: positive, bindingId, score: 90 });
  assert.deepEqual([finish()[1].previous.rank, finish()[1].current.score], [null, 90]);
  assert.deepEqual(counts(), [2, 2, 1]);
  assert.equal(call('board')[1].totalPlays, 1);
});

test('the Worker authorizes staff top-ups and serializes competing starts for the final play', async () => {
  const origin = 'https://stage.example';
  const env = { ACTIVITY_ENVIRONMENT: 'test', ACTIVITY_SECRET: 'quota-test', PLAY_LIMITS: 'enabled' };
  let state = {}, game, version = 0, currentSession, cookie;
  const store = {
    async read(includeGame) { return { state: structuredClone(state), game: includeGame ? structuredClone(game) : undefined, version }; },
    async save(next, expected, data) {
      if (expected !== version) return false;
      state = structuredClone(next);
      if (data) game = structuredClone(data);
      version++;
      return true;
    },
  };
  const request = (path, data, role = false) => activityResponse(new Request(origin + '/api/' + path, {
    method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
    headers: { Origin: origin, Cookie: cookie ?? '', 'X-Activity-Session': currentSession ?? '' },
  }), env, store, async () => role);
  const manage = async action => (await request('admin', { session: currentSession ?? null, action }, 'owner')).json();
  const { password } = await manage('password');
  currentSession = (await manage('open')).session;
  cookie = (await request('status')).headers.get('Set-Cookie').split(';')[0];
  assert.equal((await request('unlock', { password })).status, 200);
  const status = await (await request('status')).json();
  assert.equal(status.playLimits, true);
  await request('register', { loginName, realName: '測試姓名' });
  const { players: [player] } = await (await request('admin/data', null, 'staff')).json();
  const grant = { playerId: player.playerId, action: 'add-plays', expectedLimit: 0, amount: 1 };
  assert.equal((await request('admin/player', grant)).status, 403);
  const grants = await Promise.all([request('admin/player', grant, 'staff'), request('admin/player', grant, 'staff')]);
  assert.deepEqual(grants.map(r => r.status).sort(), [200, 409]);
  const start = () => request('start', { loginName, bindingId: status.bindingId, startId: randomUUID() });
  const starts = await Promise.all([start(), start()]);
  assert.deepEqual(starts.map(r => r.status).sort(), [201, 409]);
});

test('an expired first countdown holds the ball until launch is authorized', () => {
  const game = new Game(() => {});
  game.action();
  game.update(4, { canLaunch: false });
  assert.equal(game.phase, 'countdown');
  assert.equal(game.hasLaunchedRun, false);
  game.update(0);
  assert.equal(game.phase, 'playing');
});
