import test from 'node:test';
import assert from 'node:assert/strict';
import { activityResponse } from '../cloud/worker.mjs';

test('cloud gate persists one binding across competing requests and enforces closure and release', async () => {
  let state = {}, version = 0;
  const store = {
    async read() { return { state: structuredClone(state), version }; },
    async save(next, expected) {
      if (expected !== version) return false;
      state = structuredClone(next);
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
  await manage('close');
  assert.equal((await request('rankings', null, other)).status, 403);
});
