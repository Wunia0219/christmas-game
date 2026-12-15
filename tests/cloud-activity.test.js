import test from 'node:test';
import assert from 'node:assert/strict';
import { activityResponse } from '../cloud/worker.mjs';
import { createHmac, randomUUID } from 'node:crypto';
import { firestore } from '../cloud/firestore.mjs';
import { netlifyRedirects, productionWorkerOrigin } from '../scripts/activity-environment.mjs';

test('production builds include the official proxy without extra environment setup', () => {
  const expected = '/api/* ' + productionWorkerOrigin + '/api/:splat 200!\n';
  assert.equal(netlifyRedirects('production'), expected);
  assert.equal(netlifyRedirects('build', productionWorkerOrigin + '/'), expected);
  assert.equal(netlifyRedirects('build'), '');
  assert.equal(netlifyRedirects('cloud', productionWorkerOrigin), '');
});

test('the release proxy cannot point to staging or an unexpected path', () => {
  for (const value of ['https://stage.example', productionWorkerOrigin + '/test', '']) {
    assert.throws(() => netlifyRedirects('production', value));
  }
});

test('cloud gate persists one binding across competing requests and enforces closure and release', async () => {
  let state = {}, game, version = 0;
  const reads = [];
  const store = {
    async read(includeGame) { reads.push(includeGame); return { state: structuredClone(state), game: includeGame ? structuredClone(game) : undefined, version }; },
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
  assert.deepEqual(reads.slice(-1), [false]);
  reads.length = 0;
  const versionBeforeBoard = version;
  assert.deepEqual(await (await request('board', null, winner)).json(), { rankings: [], totalPlays: 0 });
  assert.deepEqual(reads, [true]);
  assert.equal(version, versionBeforeBoard);
  const binding = await manage('password');
  await manage('release', { bindingId: binding.bindingId });
  assert.equal((await request('board', null, winner)).status, 403); // warmed hint cannot authorize a released binding
  assert.equal((await (await request('status', null, winner)).json()).authorized, false);
  assert.equal((await request('unlock', { password }, other)).status, 403);
  assert.equal((await request('unlock', { password: binding.password }, other)).status, 200);
  const call = async (route, body) => (await request(route, body, other)).json();
  const phone = '0900000001';
  assert.deepEqual(await call('rankings'), []);
  const beforeDraft = version;
  assert.deepEqual(await call('register', { defer: true, profileVersion: 2, profileId: 'guest-' + randomUUID(),
    loginName: '暫存玩家', realName: '測試姓名' }), { name: '暫存玩家', pending: true });
  assert.equal(version, beforeDraft);
  assert.deepEqual(await call('register', { phone }), { needsName: true });
  assert.equal((await request('start', { phone }, other)).status, 409);
  assert.equal((await request('register', { realName: '測試姓名', phone, name: '   ' }, other)).status, 400);
  assert.equal((await call('register', { realName: '測試姓名', phone, name: '  聖誕玩家  ' })).name, '聖誕玩家');
  const firstRun = await call('start', { phone });
  assert.equal(firstRun.totalPlays, 0);
  await call('launch', { id: firstRun.id });
  const settle = (id, score) => call('settle', { id, score });
  const results = await Promise.all([settle(firstRun.id, 150), settle(firstRun.id, 150)]);
  assert.deepEqual(results.map(result => result.current.score), [150, 150]);
  const creditedVersion = version;
  assert.equal((await settle(firstRun.id, 150)).current.score, 150);
  assert.equal(version, creditedVersion);
  const returning = await call('register', { phone });
  assert.equal(returning.name, '聖誕玩家');
  assert.equal(returning.rankings[0].score, 150);
  assert.deepEqual(Object.keys(returning.rankings[0]).sort(), ['current', 'label', 'rank', 'score']);
  // Simulate a real pre-upgrade record: the only stored phone identifier is a keyed hash.
  delete game.players[0][1].adminPhone;
  const adminData = async () => (await request('admin/data', null, '', true)).json();
  const beforeView = version;
  assert.equal((await adminData()).players[0].phone, null);
  assert.equal(version, beforeView);
  await call('register', { phone });
  assert.deepEqual((await adminData()).players[0], { playerId:game.players[0][0], name:'聖誕玩家', phone, playCount:1, realName:'測試姓名', note:'', revision:0, rank:1, score:150 });
  assert.equal((await adminData()).totalPlays, 1);
  assert.equal(version, beforeView + 1);
  await call('register', { phone });
  assert.equal(version, beforeView + 1);
  assert.equal((await call('register', { realName: '測試姓名', phone, name: '不同名稱' })).name, returning.name);
  const secondRun = await call('start', { phone });
  assert.equal((await settle(secondRun.id, 210)).current.score, 360);
  assert.ok(!JSON.stringify(game).includes(phone));
  const closed = await manage('close');
  assert.equal((await request('rankings', null, other)).status, 403);
  session = closed.session;
  session = (await manage('open')).session;
  assert.equal((await call('register', { phone })).rankings[0].score, 360);
  const contenders = [
    { phone: '0900000002', name: 'Mia★' },
    { phone: '0900000003', name: 'ＭＩＡ★' },
  ];
  const registrations = await Promise.all(contenders.map(player => request('register', { ...player, realName: '測試姓名' }, other)));
  assert.deepEqual(registrations.map(response => response.status).sort(), [200, 409]);
  const loser = contenders[registrations.findIndex(response => response.status === 409)];
  assert.deepEqual(await call('register', { phone: loser.phone }), { needsName: true });
  assert.equal((await call('register', { realName: '測試姓名', phone: loser.phone, name: 'Mina★' })).name, 'Mina★');

  const finalRun = await call('start', { phone });
  await manage('finish');
  assert.equal((await settle(finalRun.id, 90)).activityClosed, true);
  assert.equal((await request('settle', { id: finalRun.id, score: 90 }, winner)).status, 403);
  assert.equal((await request('rankings', null, other)).status, 403);
  assert.equal((await settle(finalRun.id, 90)).current.score, 450);
  assert.equal((await (await request('status', null, other)).json()).recoverySession, session);
  assert.equal((await (await request('status', null, winner)).json()).recoverySession, undefined);
  const offline = { id: 'offline-' + crypto.randomUUID(), bindingId: (await call('status')).bindingId,
    phone:'0900000048', name:'離線小鹿', score:120 };
  const baseline = game.plays;
  const duplicate = await Promise.all([0,1].map(() => request('settle-device',offline,other)));
  assert.deepEqual(duplicate.map(r => r.status), [200,200]);
  assert.equal(game.plays, baseline+1);
  assert.equal(game.players.find(([,p]) => p.name === offline.name)[1].score, 120);
  assert.ok(!JSON.stringify(game).includes(offline.phone));
  assert.equal((await adminData()).players.find(p => p.name === offline.name).phone, offline.phone);
  assert.equal((await request('settle-device',offline,winner)).status,403);
});

test('test and production use separate Firestore documents and the admin viewer only reads its own data', async (t) => {
  const origin = 'https://stage.example';
  const shared = { ACTIVITY_SECRET: 'integration-test', FIREBASE_PROJECT_ID: 'demo-xmas', FIREBASE_API_KEY: 'mock' };
  const stage = { ...shared, ACTIVITY_ENVIRONMENT: 'test' };
  const production = { ...shared, ACTIVITY_ENVIRONMENT: 'production' };
  const documents = new Map();
  const recentDocuments = new Map();
  const calls = [];
  let rejectNextCommit = false;
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    const url = new URL(address);
    if (url.hostname === 'identitytoolkit.googleapis.com') return Response.json({ idToken: 'mock', expiresIn: 3600 });
    assert.equal(url.hostname, 'firestore.googleapis.com');
    if (url.pathname.endsWith('/documents:commit')) {
      assert.equal(options.method, 'POST');
      const { writes: [activity, recent] } = JSON.parse(options.body);
      const id = activity.update.name.split('/').at(-1);
      assert.equal(recent.update.name, `projects/demo-xmas/databases/(default)/documents/recentPlay/${id}`);
      assert.deepEqual(activity.updateMask.fieldPaths, ['control', 'game']);
      calls.push(['COMMIT', id]);
      const doc = documents.get(id);
      if (rejectNextCommit) {
        rejectNextCommit = false;
        return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 });
      }
      assert.equal(activity.currentDocument.updateTime, doc.updateTime);
      documents.set(id, { fields: { ...doc.fields, ...activity.update.fields }, updateTime: new Date().toISOString() });
      recentDocuments.set(id, JSON.parse(recent.update.fields.rows.stringValue));
      return Response.json({});
    }
    assert.match(url.pathname, /^\/v1\/projects\/demo-xmas\/databases\/\(default\)\/documents\/activity\/(control|production)$/);
    const id = url.pathname.split('/').at(-1);
    const doc = documents.get(id);
    const method = options.method ?? 'GET';
    calls.push([method, id]);
    if (method === 'PATCH') {
      const { fields } = JSON.parse(options.body);
      documents.set(id, { fields: { ...doc?.fields, ...fields }, updateTime: new Date().toISOString() });
      return Response.json({});
    }
    if (!doc) return Response.json({}, { status: 404 });
    return Response.json(url.searchParams.has('mask.fieldPaths')
      ? { ...doc, fields: { control: doc.fields.control } } : doc);
  });
  function request(env, route, body, { admin = true, cookie = '', session = '' } = {}) {
    return activityResponse(new Request(origin + '/api/' + route, {
      method: body ? 'POST' : 'GET', headers: { Origin: origin, Cookie: cookie, 'X-Activity-Session': session },
      body: body ? JSON.stringify(body) : undefined,
    }), env, firestore(env), async () => admin);
  }
  const postAdmin = (env, action, session = null) => request(env, 'admin', { action, session });
  const { password } = await (await postAdmin(stage, 'password')).json();
  const { session } = await (await postAdmin(stage, 'open')).json();
  const status = await request(stage, 'status', null, { admin: false });
  const cookie = status.headers.get('Set-Cookie').split(';')[0];
  const player = { admin: false, cookie, session };
  assert.equal((await request(stage, 'unlock', { password }, player)).status, 200);
  const phone = '0900000001';
  assert.equal((await request(stage, 'register', { realName: '測試姓名', phone, name: '測試玩家' }, player)).status, 200);
  const { id } = await (await request(stage, 'start', { phone }, player)).json();
  assert.equal(recentDocuments.size, 0);
  rejectNextCommit = true;
  assert.equal((await request(stage, 'settle', { id, score: 90 }, player)).status, 200);
  assert.equal((await request(stage, 'settle', { id, score: 90 }, player)).status, 200);
  assert.deepEqual(calls.filter(([method]) => method === 'COMMIT'), [['COMMIT', 'control'], ['COMMIT', 'control']]);
  assert.deepEqual([...recentDocuments.keys()], ['control']);
  const [{ sealedName, at, ...recentRow }] = recentDocuments.get('control');
  assert.deepEqual(recentRow, { name: '測試玩家', completed: 1 });
  assert.ok(Number.isSafeInteger(at));
  assert.match(sealedName, /^v1\./);
  assert.ok(!JSON.stringify(recentDocuments.get('control')).includes('測試姓名'));
  const beforeNames = calls.length;
  const otherPrivateValue = JSON.parse(documents.get('control').fields.game.stringValue).players[0][1].awardName;
  const namesRequest = { sealedNames: [sealedName, otherPrivateValue] };
  assert.equal((await request(stage, 'admin/recent-names', namesRequest, player)).status, 403);
  assert.deepEqual(await (await request(stage, 'admin/recent-names', namesRequest)).json(), { names: ['測試姓名', null] });
  assert.deepEqual(await (await request(production, 'admin/recent-names', namesRequest)).json(), { names: [null, null] });
  assert.equal(calls.length, beforeNames);
  await postAdmin(stage, 'close', session);
  assert.deepEqual(await (await request(stage, 'admin/data')).json(), {
    environment: 'test', totalPlays: 1, players: [{ playerId:createHmac('sha256', shared.ACTIVITY_SECRET).update('player:' + phone).digest('hex'), name: '測試玩家', phone, playCount:1, realName:'測試姓名', note:'', revision:0, rank: 1, score: 90 }],
  });
  assert.equal((await request(stage, 'admin/data', null, player)).status, 403);
  assert.equal((await request(stage, 'admin/data', {}, {})).status, 405);
  const beforeRead = calls.length;
  assert.deepEqual(await (await request(production, 'admin/data')).json(), {
    environment: 'production', totalPlays: 0, players: [],
  });
  assert.deepEqual(calls.slice(beforeRead), [['GET', 'production']]);
  assert.deepEqual([...documents.keys()], ['control']);
  assert.equal((await postAdmin(production, 'password')).status, 200);
  assert.deepEqual([...documents.keys()], ['control', 'production']);
  assert.equal((await (await request(stage, 'admin/data')).json()).players[0].score, 90);
  assert.equal((await (await request(production, 'admin/data')).json()).players.length, 0);
  assert.throws(() => firestore({ ...shared, ACTIVITY_ENVIRONMENT: 'unknown' }), /Invalid activity environment/);
});
