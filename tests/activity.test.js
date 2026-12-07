import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createActivity, serveApi } from '../scripts/activity.mjs';

function fixture(clock, options) {
  const { handle } = createActivity(clock, undefined, undefined, options);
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

test('new player names count visible characters and allow mixed scripts and symbols', () => {
  const { admin, play } = fixture();
  admin('open');
  const phone = '0900000081';
  assert.deepEqual(play('register', { phone }), [200, { needsName: true }]);
  for (const name of ['', '   ', '小鹿★ㄅMia👩‍💻!', '小\t鹿']) {
    assert.equal(play('register', { realName: '測試姓名', phone, name })[0], 400);
  }
  const [status, player] = play('register', { realName: '測試姓名', phone, name: '  小鹿★ㄅMia👩‍💻  ' });
  assert.equal(status, 200);
  assert.equal(player.name, '小鹿★ㄅMia👩‍💻');
  const accented = play('register', { realName: '測試姓名', phone: '0900000082', name: '小鹿★ㄅMiae\u0301' });
  assert.equal(accented[0], 200);
  assert.equal(accented[1].name, '小鹿★ㄅMiaé');
  assert.equal(play('register', { realName: '測試姓名', phone: '0900000083', name: '★' })[0], 200);
});

test('previously registered longer names still log in and can start a round', () => {
  const phone = '0900000084';
  const name = '去年活動留下的長名字';
  const { admin, play } = fixture(undefined, { game: { players: [[phone, { phone, name, score: 120 }]] } });
  admin('open');
  const [status, player] = play('register', { phone });
  assert.equal(status, 200);
  assert.equal(player.name, name);
  assert.equal(play('start', { phone })[0], 201);
});

test('different phone numbers cannot register the same player name', () => {
  const { admin, play } = fixture();
  admin('open');
  const first = '0900000085';
  const second = '0900000086';
  const name = '小鹿 Mia';
  assert.equal(play('register', { realName: '測試姓名', phone: first, name })[0], 200);
  for (const candidate of [name, '  小鹿  ＭＩＡ  ']) {
    assert.deepEqual(play('register', { realName: '測試姓名', phone: second, name: candidate }),
      [409, { error: '這個暱稱有人用了，換一個試試。' }]);
  }
  assert.equal(play('register', { phone: first })[1].name, name);
  assert.deepEqual(play('register', { phone: second })[1], { needsName: true });
  assert.equal(play('register', { realName: '測試姓名', phone: second, name: '小鹿 Mina' })[0], 200);
});

test('new local activities count only registered players and actual plays', () => {
  const { handle } = createActivity();
  assert.deepEqual(handle('/api/admin/data', 'GET')[1], { environment: 'test', totalPlays: 0, players: [] });
  const { admin, play } = fixture();
  admin('open');
  assert.deepEqual(play('rankings'), [200, []]);
  assert.equal(play('register', { realName: '測試姓名', phone: '0900000085', name: '小麋鹿' })[1].rankings.length, 1);
  assert.equal(play('start', { phone: '0900000085' })[1].totalPlays, 0);
});

test('new player names screen common Taiwanese profanity without rejecting ordinary names', () => {
  const { admin, play } = fixture();
  admin('open');
  const phone = '0900000087';
  for (const name of [
    'SB', '小鹿Ｓ．Ｂ', 'S\u200bB', 'CNM88', 'NMSL', 'Shǎ bī', '小傻★逼', '雞掰', '幹你娘', 'FUCK',
    'e04', 'Ｅ０４', 'e.0.4', 'e04su3', 'e04小鹿', 'G8', 'ㄍㄢˋ', '幹',
    '媽的', '妈的', '他媽的', '媽・的啦', '操', '我操', '操你', '淦恁娘', '★膣屄', '靠北啦', '衝三小',
    'ㄇㄉ', 'ㄊㄇㄉ', 'ㄍㄋㄋ', 'ㄘㄠˋ', 'ㄇㄚ˙ㄉㄜ', 'ㄇㄚㄉㄜ˙', '小鹿ㄘㄠˋ',
    'cào', 'wocao', 'tamade', 'tsi-bai', 'khàu-pē', 'W.T.F.', 'shit',
  ]) {
    assert.deepEqual(play('register', { realName: '測試姓名', phone, name }), [400, { error: '這個暱稱不能用在排行榜上，換一個試試。' }], name);
  }
  const ordinaryNames = [
    'USB小鹿', 'XiaoLu', '幹部', 'Mia★ㄅ', 'MiaE04', 'Luna04', '操場', '操作員',
    '媽媽的愛', '雞排', '靠背墊', '三小時', 'Cáo', 'Gan', 'Class', 'Made', 'ㄅㄆㄇ',
  ];
  for (const [index, name] of ordinaryNames.entries()) {
    const playerPhone = '09' + String(800 + index).padStart(8, '0');
    assert.equal(play('register', { realName: '測試姓名', phone: playerPhone, name })[0], 200, name);
  }
});

test('closed activity rejects player data access and invalidates unfinished rounds across reopening', () => {
  const { status, admin, play } = fixture();
  const phone = '0900000001';
  assert.equal(status().session, null);
  assert.equal(play('rankings')[0], 403);
  assert.equal(play('register', { phone })[0], 403);
  assert.equal(play('start', { phone })[0], 403);
  const first = admin('open')[1].session;
  assert.equal(play('register', { realName: '測試姓名', phone, name: '測試玩家' })[0], 200);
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
  async function request(path, body, { cookie, session, origin = 'http://localhost:4276' } = {}) {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = body ? 'POST' : 'GET';
    req.socket = { localPort: 4276 };
    const host = 'localhost:' + req.socket.localPort;
    req.headers = { host, origin, cookie, 'x-activity-session': session };
    const res = {
      setHeader(name, value) { if (name === 'Set-Cookie') this.cookie = value; },
      writeHead(code) { this.code = code; },
      end(json) { this.data = JSON.parse(json); },
    };
    await serveApi(req, res, activity, '/api/' + path);
    return res;
  }
  let session = null;
  const manage = (action, extra = {}) => request('admin', { session, action, ...extra });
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
  assert.equal((await request('register', { realName: '測試姓名', phone: '0900000001', name: '測試玩家' }, a)).code, 200);
  const { id } = (await request('start', { phone: '0900000001' }, a)).data;
  for (const [path, body] of [['rankings', null], ['start', { phone: '0900000002' }], ['settle', { id, score: 99 }]]) {
    assert.equal((await request(path, body, b)).code, 403);
  }
  const rotated = (await manage('password')).data;
  assert.match(rotated.password, /^[0-9]{6}$/);
  assert.notEqual(rotated.password, password);
  assert.equal((await request('rankings', null, a)).code, 200);
  assert.equal((await request('unlock', { password: rotated.password }, b)).code, 409);
  assert.equal((await request('admin', { action: 'release', session }, { ...b, origin: 'https://example.test' })).code, 403);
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
  play('register', { realName: '測試姓名', phone, name: '測試玩家' });
  const first = play('start', { phone })[1];
  const second = play('start', { phone })[1];
  admin('finish');
  assert.equal(play('start', { phone })[0], 409);
  const result = play('settle', { id: first.id, score: 60 })[1];
  assert.equal(result.current.score, 60);
  assert.equal(result.activityClosed, false);
  assert.deepEqual(play('settle', { id: first.id, score: 60 })[1], result);
  const finalResult = play('settle', { id: second.id, score: 30 })[1];
  assert.equal(finalResult.current.score, 90);
  assert.equal(finalResult.activityClosed, true);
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
    play('register', { realName: '測試姓名', phone: '0900000003', name: '測試玩家' });
    const { id } = play('start', { phone: '0900000003' })[1];
    admin('finish');
    if (leave) play('leave', { id });
    else now += 91000;
    assert.equal(status().session, null);
  }
});

test('late background requests and settlement retries keep the score and play count unchanged', () => {
  let now = 0;
  const { admin, play } = fixture(() => now);
  const phone = '0900000004';
  admin('open');
  play('register', { realName: '測試姓名', phone, name: '測試玩家' });
  const first = play('start', { phone })[1];
  now = 89000;
  const [code, result] = play('settle', { id: first.id, score: 120 });
  assert.equal(code, 200);
  now = 91000;
  assert.deepEqual(play('heartbeat', { id: first.id }), [200, {}]);
  assert.deepEqual(play('launch', { id: first.id }), [200, {}]);
  assert.deepEqual(play('settle', { id: first.id, score: 120 }), [200, result]);
  assert.equal(play('start', { phone })[1].totalPlays, first.totalPlays + 1);
});

test('lost heartbeat releases the active slot but a finished score can still settle once', () => {
  let now = 0;
  const { admin, play } = fixture(() => now);
  admin('open');
  const phone = '0900000064';
  play('register', { realName: '測試姓名', phone, name: '雪鹿' });
  const { id } = play('start', { phone })[1];
  play('launch', { id });
  now = 125000;
  assert.equal(admin('open')[1].active, 0);
  assert.equal(play('settle', { id, score: 600 })[1].current.score, 600);
  now += 100000;
  assert.equal(play('settle', { id, score: 600 })[1].current.score, 600);
  assert.equal(play('start', { phone })[1].totalPlays, 1);
});

test('only a first positive settlement counts, including after offline recovery', () => {
  let now = 0;
  const { admin, play } = fixture(() => now);
  const phone = '0900000066';
  admin('open');
  play('register', { realName: '測試姓名', phone, name: '計次雪人' });
  const count = () => play('admin/data')[1].totalPlays;
  const start = () => play('start', { phone })[1].id;
  const abandoned = start();
  play('launch', { id: abandoned });
  play('leave', { id: abandoned });
  assert.equal(count(), 0);
  const zero = start();
  play('settle', { id: zero, score: 0 });
  play('settle', { id: zero, score: 0 });
  assert.equal(count(), 0);
  const scored = start();
  now += 125_000;
  assert.equal(count(), 0);
  assert.equal(play('settle', { id: scored, score: 480 })[1].current.score, 480);
  assert.equal(count(), 1);
  play('settle', { id: scored, score: 480 });
  assert.equal(count(), 1);
  assert.equal(play('start', { phone })[1].totalPlays, 1);
});

test('scheduled closure permits only recovery of the old round and a new session revokes it', () => {
  let now = 0;
  const { status, admin, play } = fixture(() => now);
  const previous = admin('open')[1].session, phone = '0900000064';
  play('register', { realName: '測試姓名', phone, name: '雪鹿' });
  const { id } = play('start', { phone })[1];
  admin('finish');
  now = 121000;
  assert.equal(status().session, null);
  assert.equal(play('rankings', undefined, previous)[0], 403);
  const post = () => play('settle', { id, score: 450 }, previous);
  assert.equal(post()[1].activityClosed, true);
  assert.equal(post()[1].current.score, 450);
  admin('open');
  assert.equal(post()[0], 403);
  assert.equal(play('settle', { id, score: 450 })[0], 410);
});

test('abandoned, expired and explicitly voided rounds cannot be recovered', () => {
  let now = 0;
  const { admin, play } = fixture(() => now);
  const first = admin('open')[1].session, phone = '0900000064';
  play('register', { realName: '測試姓名', phone, name: '雪鹿' });
  const start = () => play('start', { phone })[1].id;
  let id = start();
  play('leave', { id });
  assert.equal(play('settle', { id, score: 90 })[0], 410);
  id = start(); now += 30 * 60000 + 1;
  assert.equal(play('settle', { id, score: 90 })[0], 410);
  id = start(); admin('force');
  assert.equal(play('settle', { id, score: 90 }, first)[0], 403);
});

test('activity rankings use settlement order for equal scores, even within the same millisecond', () => {
  const { admin, play } = fixture(() => 300);
  admin('open');
  const firstRegistration = '0900000006';
  const firstScore = '0900000007';
  const third = '0900000008';
  play('register', { realName: '測試姓名', phone: firstRegistration, name: '甲測試' });
  play('register', { realName: '測試姓名', phone: firstScore, name: '乙測試' });
  play('register', { realName: '測試姓名', phone: third, name: '丙測試' });
  const scoreRound = (phone, score) => {
    const { id } = play('start', { phone })[1];
    const [status, result] = play('settle', { id, score });
    assert.equal(status, 200);
    return { id, result };
  };
  const first = scoreRound(firstScore, 90);
  const second = scoreRound(firstRegistration, 90);
  scoreRound(third, 30);
  assert.equal(first.result.current.position, 1);
  assert.equal(second.result.current.position, 2);
  assert.equal(second.result.current.rank, 1);
  assert.equal(play('settle', { id: first.id, score: 90 })[1].current.position, 1);
  assert.deepEqual(play('rankings')[1].map(({ label, rank }) => [label, rank]), [
    ['乙測試', 1], ['甲測試', 1], ['丙測試', 3],
  ]);
  assert.deepEqual(play('admin/data')[1].players.map(({ rank }) => rank), [1, 1, 3]);
});

test('repeated activity cycles preserve scores and allow a scheduled close to be canceled', () => {
  const { status, admin, play } = fixture();
  const phone = '0900000005';
  let previousSession;
  for (let cycle = 0; cycle < 10; cycle++) {
    const { session } = admin('open')[1];
    assert.notEqual(session, previousSession);
    const [, profile] = play('register', { realName: '測試姓名', phone, name: '測試玩家' });
    assert.equal(profile.rankings.find(row => row.current).score, cycle * 30);
    const { id } = play('start', { phone })[1];
    assert.equal(admin('close')[1].confirm, true);
    assert.equal(admin('finish')[1].closing, true);
    assert.equal(play('start', { phone })[0], 409);
    assert.equal(admin('open')[1].closing, false);
    assert.equal(status().session, session);
    assert.equal(play('settle', { id, score: 30 })[1].current.score, (cycle + 1) * 30);
    assert.equal(admin('close')[1].session, null);
    assert.equal(play('rankings', undefined, session)[0], 403);
    previousSession = session;
  }
});
