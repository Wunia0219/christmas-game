import test from 'node:test';
import assert from 'node:assert/strict';
import { activityResponse } from '../cloud/worker.mjs';

test('cloud gate persists one binding across competing requests and enforces closure and release', async () => {
  let state = {}, game, version = 0;
  const store = {
    async read(includeGame) { return { state: structuredClone(state), game: includeGame ? structuredClone(game) : undefined, version }; },
    async save(next, expected, nextGame) {
      if (expected !== version) return false;
      state = structuredClone(next);
      if (nextGame) game = structuredClone(nextGame);
      version++;
      return true;
    },
  };
  const origin = 'https://stage.example';
  const env = { ACTIVITY_SECRET: 'integration-test', PLAYER_ORIGIN: origin };
  let session = null;
  const request = (route, body, cookie = '', admin = false) => activityResponse(new Request(origin + '/api/' + route, {
    method: body ? 'POST' : 'GET', headers: { Origin: origin, Cookie: cookie, 'X-Activity-Session': session ?? '' },
    body: body ? JSON.stringify(body) : undefined,
  }), env, store, async () => admin);
  const manage = async (action, extra) => (await request('admin', { session, action, ...extra }, '', true)).json();
  assert.equal((await request('admin')).status, 403);
  const { password } = await manage('password');
  session = (await manage('open')).session;
  const cookies = await Promise.all([0, 1].map(async () =>
    (await request('status')).headers.get('Set-Cookie').split(';')[0]));
  const race = await Promise.all(cookies.map(cookie => request('unlock', { password }, cookie)));
  assert.deepEqual(race.map(res => res.status).sort(), [200, 409]);
  const winner = cookies[race.findIndex(res => res.ok)];
  const other = cookies.find(c => c !== winner);
  assert.equal((await (await request('status', null, winner)).json()).authorized, true);
  assert.equal((await request('start', {}, other)).status, 403);
  const binding = await manage('password');
  await manage('release', { bindingId: binding.bindingId });
  assert.equal((await (await request('status', null, winner)).json()).authorized, false);
  assert.equal((await request('unlock', { password }, other)).status, 403);
  assert.equal((await request('unlock', { password: binding.password }, other)).status, 200);
  const call = async (route, body) => (await request(route, body, other)).json();
  const phone = '0900000001';
  assert.deepEqual(await call('rankings'), []);
  assert.deepEqual(await call('register', { phone }), { needsName: true });
  assert.equal((await request('start', { phone }, other)).status, 409);
  assert.equal((await request('register', { phone, name: '   ' }, other)).status, 400);
  assert.equal((await call('register', { phone, name: '  聖誕玩家  ' })).name, '聖誕玩家');
  const firstRun = await call('start', { phone });
  assert.equal(firstRun.totalPlays, 1);
  await call('launch', { id: firstRun.id });
  const settle = (id, score) => call('settle', { id, score });
  const results = await Promise.all([settle(firstRun.id, 150), settle(firstRun.id, 150)]);
  assert.deepEqual(results.map(result => result.current.score), [150, 150]);
  const returning = await call('register', { phone });
  assert.equal(returning.name, '聖誕玩家');
  assert.equal(returning.rankings[0].score, 150);
  assert.equal((await call('register', { phone, name: '不同名稱' })).name, returning.name);
  const secondRun = await call('start', { phone });
  assert.equal((await settle(secondRun.id, 210)).current.score, 360);
  assert.ok(!JSON.stringify(game).includes(phone));
  const closed = await manage('close');
  assert.equal((await request('rankings', null, other)).status, 403);
  session = closed.session;
  session = (await manage('open')).session;
  assert.equal((await call('register', { phone })).rankings[0].score, 360);
});
