import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createActivity, serveApi } from '../scripts/activity.mjs';

function fixture(clock) {
  const { handle } = createActivity(clock);
  const status = () => handle('/api/status', 'GET')[1];
  const change = (action) => handle('/api/admin', 'POST', { action, session: status().session });
  const password = change('password')[1].password;
  const admin = (action) => {
    const result = change(action);
    if (action === 'open') handle('/api/unlock', 'POST', { password }, status().session, 'fixture-device');
    return result;
  };
  const play = (path, data, session = status().session) =>
    handle('/api/' + path, data ? 'POST' : 'GET', data, session, 'fixture-device');
  return { status, admin, play };
}

test('closed activity rejects player data access and invalidates unfinished rounds across reopening', () => {
  const { status, admin, play } = fixture();
  const phone = '0900000001';
  assert.equal(status().session, null);
  assert.equal(play('rankings')[0], 403);
  assert.equal(play('register', { phone })[0], 403);
  assert.equal(play('start', { phone })[0], 403);
  const first = admin('open')[1].session;
  assert.equal(play('register', { phone, name: '測試玩家' })[0], 200);
  const { id } = play('start', { phone })[1];
  assert.equal(admin('close')[1].confirm, true);
  assert.equal(status().session, first);
  admin('force');
  assert.equal(play('settle', { id, score: 150 }, first)[0], 403);
  const second = admin('open')[1].session;
  assert.notEqual(first, second);
  assert.equal(play('rankings', undefined, first)[0], 403);
  assert.equal(play('settle', { id, score: 150 }, second)[0], 410);
  assert.equal(play('rankings')[1].at(-1).score, 0);
});

test('two browsers compete for one binding, rotation preserves it, release revokes old rounds and credentials', async () => {
  const activity = createActivity();
  // 以獨立的 Cookie 模擬兩個瀏覽器，包含重新整理、輪替及舊局重送。
  async function request(path, body, { cookie, session, admin = false } = {}) {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = body ? 'POST' : 'GET';
    req.socket = { localPort: admin ? 4275 : 4274 };
    const host = 'localhost:' + req.socket.localPort;
    req.headers = { host, origin: 'http://' + host, cookie, 'x-activity-session': session };
    const res = {
      setHeader(name, value) { if (name === 'Set-Cookie') this.cookie = value; },
      writeHead(code) { this.code = code; },
      end(json) { this.data = JSON.parse(json); },
    };
    await serveApi(req, res, activity, '/api/' + path, admin);
    return res;
  }
  let session = null;
  const manage = (action, extra = {}) => request('admin', { session, action, ...extra }, { admin: true });
  const { data: { password } } = await manage('password');
  assert.match(password, /^[0-9]{6}$/);
  session = (await manage('open')).data.session;
  const devices = [];
  for (let n = 0; n < 2; n++) {
    const status = await request('status');
    assert.match(status.cookie, /HttpOnly; SameSite=Strict/);
    assert.equal(status.data.authorized, false);
    devices.push({ cookie: status.cookie.split(';')[0], session });
  }
  assert.notEqual(devices[0].cookie, devices[1].cookie);
  assert.equal((await request('unlock', { password: 'incorrect' }, devices[0])).code, 403);
  const claims = await Promise.all(devices.map((device) => request('unlock', { password }, device)));
  assert.deepEqual(claims.map((claim) => claim.code).sort(), [200, 409]);
  const a = devices[claims.findIndex((claim) => claim.code === 200)];
  const b = devices.find((candidate) => candidate !== a);
  assert.equal((await request('status', null, a)).data.authorized, true);
  assert.equal((await request('register', { phone: '0900000001', name: '測試玩家' }, a)).code, 200);
  const { id } = (await request('start', { phone: '0900000001' }, a)).data;
  for (const [path, body] of [['rankings', null], ['start', { phone: '0900000002' }], ['settle', { id, score: 99 }]]) {
    assert.equal((await request(path, body, b)).code, 403);
  }
  const rotated = (await manage('password')).data;
  assert.match(rotated.password, /^[0-9]{6}$/);
  assert.notEqual(rotated.password, password);
  assert.equal((await request('rankings', null, a)).code, 200);
  assert.equal((await request('unlock', { password: rotated.password }, b)).code, 409);
  assert.equal((await request('admin', { action: 'release', session }, b)).code, 404);
  assert.equal((await manage('release', { bindingId: rotated.bindingId })).code, 200);
  assert.equal((await request('status', null, a)).data.authorized, false);
  assert.equal((await request('settle', { id, score: 99 }, a)).code, 403);
  assert.equal((await request('unlock', { password }, b)).code, 403);
  assert.equal((await request('unlock', { password: rotated.password }, b)).code, 200);
  assert.equal((await request('settle', { id, score: 99 }, b)).code, 410);
  assert.equal((await manage('release', { bindingId: rotated.bindingId })).code, 409);
  session = (await manage('close')).data.session;
  assert.equal((await request('rankings', null, b)).code, 403);
  assert.equal((await request('rankings', null, { ...b, session: (await manage('open')).data.session })).code, 200);
});

test('waiting for players blocks new rounds, records each score once, and closes after the last round', () => {
  const { status, admin, play } = fixture();
  const phone = '0900000002';
  admin('open');
  play('register', { phone, name: '測試玩家' });
  const first = play('start', { phone })[1];
  const second = play('start', { phone })[1];
  admin('finish');
  assert.equal(play('start', { phone })[0], 409);
  const result = play('settle', { id: first.id, score: 60 })[1];
  assert.equal(result.current.score, 60);
  assert.deepEqual(play('settle', { id: first.id, score: 60 })[1], result);
  assert.equal(play('settle', { id: second.id, score: 30 })[1].current.score, 90);
  assert.equal(status().session, null);
  admin('open');
  const rows = play('rankings')[1];
  assert.equal(rows.find((row) => row.label === '測試玩家').score, 90);
  assert.ok(!JSON.stringify(rows).includes(phone));
});

test('leaving or losing the last game releases a pending close', () => {
  let now = 0;
  const { status, admin, play } = fixture(() => now);
  for (const leave of [true, false]) {
    admin('open');
    play('register', { phone: '0900000003', name: '測試玩家' });
    const { id } = play('start', { phone: '0900000003' })[1];
    admin('finish');
    if (leave) play('leave', { id });
    else now += 91000;
    assert.equal(status().session, null);
  }
});
