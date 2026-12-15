import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { activityResponse, adminRole } from '../cloud/worker.mjs';
import { createActivity } from '../scripts/activity.mjs';
import { adminPhoneStorage } from '../cloud/admin-phone.mjs';

const phone = '0900000001', corrected = '0900000002';
const realName = '範例領獎人', note = '測試聯絡備註';
const ticket = () => 'guest-' + randomUUID();
function fixture() {
  const activity = createActivity(undefined, undefined, undefined, {
    playerKey: n => 'test-key-' + n.slice(-3), contactStorage: adminPhoneStorage('test-secret','test'),
  });
  const admin = action => activity.handle('/api/admin','POST',{action,session:activity.snapshotControl().session})[1];
  const {password} = admin('password');
  const {session} = admin('open');
  const call = (route,data) => activity.handle('/api/'+route,data?'POST':'GET',data,session,'device');
  call('unlock',{password});
  const {bindingId} = call('status')[1];
  const offline = (identity,score) => ({...identity,score,bindingId,id:'offline-'+randomUUID()});
  return {call,offline,activity,admin};
}

test('first registrations require an award name, returning players skip it, corrections retain all scores', () => {
  const {call,activity,admin} = fixture();
  const nick = '雪花';
  assert.deepEqual(call('register',{loginName:nick}),[200,{needsRealName:true}]);
  assert.equal(call('register',{phone,name:nick})[0],400);
  assert.equal(call('register',{loginName:nick,realName:'   '})[0],400);
  assert.equal(call('admin/data')[1].players.length,0);
  assert.equal(call('register',{loginName:nick,realName})[1].name,nick);
  assert.equal(call('register',{loginName:nick})[1].name,nick);
  const {id} = call('start',{loginName:nick})[1];
  const [first] = call('admin/data')[1].players;
  assert.equal(first.phone,null);
  assert.deepEqual([first.realName,first.note],[realName,'']);
  const {playerId} = first;
  assert.equal(call('admin/player',{playerId,revision:0,phone,note})[0],200);
  assert.equal(call('admin/player',{playerId,revision:0,note:'舊資料'})[0],409);
  assert.equal(call('register',{phone})[1].name,nick);
  assert.equal(call('settle',{id,score:90})[1].current.score,90);
  assert.equal(call('register',{phone:corrected,name:'雪人',realName})[0],200);
  assert.equal(call('admin/player',{playerId,revision:1,phone:corrected})[0],409);
  assert.equal(call('admin/player',{playerId,revision:1,score:99})[0],400);
  const newPhone = '0900000003';
  assert.equal(call('admin/player',{playerId,revision:1,phone:newPhone})[0],200);
  assert.deepEqual(call('register',{phone})[1],{needsName:true});
  assert.equal(call('register',{phone:newPhone})[1].name,nick);
  assert.equal(call('board')[1].totalPlays,1);
  for (const route of [call('register',{loginName:nick})[1],call('board')[1],call('settle',{id,score:90})[1],activity.snapshotGame()]) {
    const json=JSON.stringify(route);
    for (const secret of [phone,newPhone,note,realName]) assert.ok(!json.includes(secret));
  }
  admin('close');
  assert.equal(call('admin/player',{playerId,revision:2,note:''})[0],200);
  const saved=call('admin/data')[1].players.find(p=>p.playerId===playerId);
  assert.deepEqual([saved.phone,saved.realName,saved.note,saved.score,saved.playCount],[newPhone,realName,'',90,1]);
});

test('deferred signup stays out of the directory and board until a positive result', () => {
  for (const login of [{ loginName: '冬雨' }, { phone, name: '冬雨' }]) {
    const { call, offline, activity, admin } = fixture();
    const identity = { ...login, realName, profileVersion: 2, profileId: ticket() };
    const { bindingId } = call('status')[1];
    const start = () => call('start', { profileId: identity.profileId, bindingId })[1].id;
    const empty = activity.snapshotGame();
    assert.deepEqual(call('register', { ...identity, defer: true }), [200, { name: '冬雨', pending: true }]);
    assert.deepEqual(activity.snapshotGame(), empty);

    const abandoned = start();
    assert.equal(call('leave', { id: abandoned })[0], 200);
    assert.deepEqual(activity.snapshotGame(), empty);
    const zero = { ...identity, id: start(), bindingId, score: 0 };
    for (const record of [zero, zero, offline(identity, 0)]) {
      const [status, result] = call('settle-device', record);
      assert.equal(status, 200);
      assert.equal(result.current.rank, null);
      assert.deepEqual(result.rankings, []);
    }
    assert.deepEqual(call('admin/data')[1].players, []);
    const { recent, ...game } = activity.snapshotGame();
    const saved = JSON.stringify(game);
    for (const privateValue of ['冬雨', phone, realName, identity.profileId]) assert.ok(!saved.includes(privateValue));
    assert.deepEqual(recent.rows.map(({ name, completed }) => [name, completed]), [['冬雨', 2]]);
    for (const privateValue of [phone, realName, identity.profileId]) assert.ok(!JSON.stringify(recent).includes(privateValue));

    const scored = { ...identity, id: start(), bindingId, score: 250 };
    assert.equal(call('settle-device', { ...scored, profileId: ticket() })[0], 400);
    assert.deepEqual(call('admin/data')[1].players, []);
    admin('finish');
    for (const record of [scored, scored]) {
      const [status, result] = call('settle-device', record);
      assert.equal(status, 200);
      assert.equal(result.current.score, 250);
      assert.equal(result.current.label, '冬雨');
      assert.equal(result.totalPlays, 1);
      assert.equal(result.activityClosed, true);
    }
    const { players: [player] } = call('admin/data')[1];
    assert.equal(player.realName, realName);
    assert.equal(player.phone, login.phone || null);
    assert.equal(activity.recentView()[0].completed, 3);
  }
});

test('offline nickname profiles survive a lost registration response, collisions and replay', () => {
  const {call,offline} = fixture();
  const profile={loginName:'冬冬',realName,profileId:ticket(),profileVersion:2};
  assert.equal(call('register',profile)[0],200);
  const original=offline(profile,40);
  assert.equal(call('settle-device',original)[1].current.label,'冬冬');
  const collision={...profile,profileId:ticket(),realName:'另一位玩家'};
  assert.equal(call('register',collision)[0],409);
  const r=offline(collision,60), r2=offline(collision,30);
  assert.equal(call('settle-device',r)[1].current.label,'冬冬2');
  assert.equal(call('settle-device',r2)[1].current.score,90);
  assert.equal(call('settle-device',r2)[1].current.score,90);
  assert.equal(call('settle-device',offline({loginName:'冬冬'},10))[1].current.score,50);
  assert.equal(call('settle-device',offline({loginName:'沒有登記'},10))[0],400);
  assert.equal(call('board')[1].totalPlays,4);
  const data=call('admin/data')[1];
  assert.equal(data.players.length,2);
  assert.deepEqual(data.players.map(p=>p.playCount),[2,2]);
  assert.equal(data.players.reduce((s,p)=>s+p.playCount,0),data.totalPlays);
});

test('an offline zero-score receipt cannot change after the player later joins the board', () => {
  const { call, offline, activity } = fixture();
  const identity = { loginName: '新雪', realName, profileId: ticket(), profileVersion: 2 };
  const zero = offline(identity, 0);
  assert.equal(call('settle-device', zero)[1].current.rank, null);
  const { recent, ...game } = activity.snapshotGame();
  const raw = JSON.stringify(game);
  for (const privateValue of [identity.loginName, realName, identity.profileId]) assert.ok(!raw.includes(privateValue));
  assert.deepEqual(recent.rows.map(({ name, completed }) => [name, completed]), [['新雪', 1]]);
  assert.equal(activity.recentView()[0].realName, realName);
  assert.equal(call('settle-device', offline(identity, 30))[1].current.score, 30);
  for (const score of [0, 90]) {
    const [status, replay] = call('settle-device', { ...zero, score });
    assert.equal(status, 200);
    assert.equal(replay.current.rank, null);
    assert.equal(replay.totalPlays, 1);
    assert.equal(replay.rankings[0].score, 30);
  }
  assert.equal(activity.recentView()[0].completed, 2);
});

test('recent play groups consecutive completions and retains the five latest turns', () => {
  const { call, activity } = fixture();
  const names = ['小麋鹿', '雪球'];
  const ended = Date.now() - 60_000;
  for (const loginName of names) assert.equal(call('register', { loginName, realName })[0], 200);
  for (const loginName of [names[0], names[0], names[1], names[0]]) {
    const { id } = call('start', { loginName })[1];
    assert.equal(call('settle', { id, score: 30, ended })[0], 200);
  }
  assert.deepEqual(activity.recentView().map(({ name, completed }) => [name, completed]),
    [['小麋鹿', 1], ['雪球', 1], ['小麋鹿', 2]]);
  assert.equal(activity.recentView()[0].at, ended);
  for (const loginName of [names[1], names[0], names[1]]) {
    const { id } = call('start', { loginName })[1];
    assert.equal(call('settle', { id, score: 30 })[0], 200);
  }
  assert.deepEqual(activity.recentView().map(({ name, completed }) => [name, completed]),
    [['雪球', 1], ['小麋鹿', 1], ['雪球', 1], ['小麋鹿', 1], ['雪球', 1]]);
});

test('field checks are read-only, hide personal data, allow namesakes and keep phone lookups admin-only', () => {
  const {call,activity}=fixture();
  call('register',{phone,name:'Snow',realName});
  const owner=call('admin/data')[1].players[0].playerId;
  const before=activity.snapshotGame();
  for (const [field,value,matched] of [['nickname',' ＳＮＯＷ ',true],['nickname','雪兔',false],
      ['realName','  '+realName,true],['realName','另一人',false]]) {
    assert.deepEqual(call('check-player',{field,value}),[200,{matched}]);
  }
  assert.equal(call('check-player',{field:'phone',value:phone})[0],400);
  assert.equal(call('check-player',{field:'realName',value:' '})[0],400);
  assert.equal(activity.handle('/api/check-player','POST',{field:'nickname',value:'Snow'},activity.snapshotControl().session,'other')[0],403);
  assert.deepEqual(call('admin/check-phone',{value:phone,playerId:owner}),[200,{matched:false}]);
  assert.deepEqual(call('admin/check-phone',{value:phone,playerId:'another'}),[200,{matched:true}]);
  assert.deepEqual(activity.snapshotGame(),before);
  assert.equal(call('register',{phone,name:'不同暱稱',realName,profileVersion:2,profileId:ticket()})[0],409);
  assert.equal(call('register',{phone})[1].name,'Snow');
  assert.equal(call('register',{phone:corrected,name:'snow',realName})[0],409);
  assert.equal(call('register',{phone:corrected,name:'雪兔',realName})[0],200);
  assert.equal(call('admin/data')[1].totalPlays,0);
});

test('configured colleague can view and edit player details without activity controls or device credentials', async () => {
  const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url)));
  for (const env of [config.vars,config.env.production.vars]) {
    const claims={email:'giraffe.dongshi.hyper@gmail.com',email_verified:true,firebase:{sign_in_provider:'google.com'}};
    assert.equal(adminRole(claims,env),'staff');
    assert.equal(adminRole({...claims,email:env.ADMIN_EMAIL},env),'owner');
    assert.equal(adminRole({...claims,email:'other@example.org'},env),false);
    assert.equal(adminRole({...claims,email_verified:false},env),false);
    assert.equal(adminRole({...claims,firebase:{sign_in_provider:'password'}},env),false);
  }
  const {activity,call,admin}=fixture();
  call('register',{loginName:'霜霜',realName});
  admin('close');
  let state=activity.snapshotControl(),game=activity.snapshotGame(),version=0;
  const store={read:async full=>({state,version,game:full?structuredClone(game):undefined}),
    save:async(next,expected,nextGame)=>{assert.equal(expected,version++);state=next;game=nextGame;return true;}};
  const request=(path,body,role='staff')=>activityResponse(new Request('https://test.example/api/admin'+path,{
    method:body?'POST':'GET',headers:{Origin:'https://test.example'},body:body?JSON.stringify(body):undefined,
  }),{ACTIVITY_SECRET:'test-secret',ACTIVITY_ENVIRONMENT:'test'},store,async()=>role);
  assert.deepEqual(await(await request('')).json(),{role:'staff',environment:'test'});
  assert.equal((await request('',{action:'password'})).status,403);
  assert.equal((await request('/data',null,false)).status,403);
  const {players:[p]}=await(await request('/data')).json();
  assert.equal((await request('/check-phone',{playerId:p.playerId,value:phone},false)).status,403);
  assert.deepEqual(await(await request('/check-phone',{playerId:p.playerId,value:phone})).json(),{matched:false});
  assert.equal(version,0);
  const patch={playerId:p.playerId,revision:0,note};
  assert.equal((await request('/player',patch,false)).status,403);
  assert.equal((await request('/player',patch)).status,200);
  assert.equal((await request('/player',patch)).status,409);
  assert.equal((await(await request('/data')).json()).players[0].note,note);
});

test('device handles new and returning offline players and retires a corrected phone after a successful lookup', async t => {
  const { registerPlayer, observeStatus, disconnected, acceptBoard, checkPlayerField } = await import('../src/activity/device-play.js');
  const state={authorized:true,bindingId:'fixture'};
  observeStatus(state);
  acceptBoard([{rank:1,label:'老暱稱',score:80}]);
  disconnected();
  assert.equal((await registerPlayer({loginName:'老暱稱'})).name,'老暱稱');
  assert.equal((await registerPlayer({phone})).needsName,true);
  const guest=await registerPlayer({phone,name:'小鈴',realName});
  const signal = new AbortController().signal;
  assert.equal((await checkPlayerField('realName',realName,signal)).matched,true);
  assert.equal((await checkPlayerField('nickname','小鈴',signal)).matched,true);
  assert.deepEqual(await checkPlayerField('realName','雲端未核對',signal),{matched:false,offline:true});
  assert.ok(guest.offline);
  assert.equal((await registerPlayer({phone})).identity.profileId,guest.identity.profileId);
  assert.equal((await registerPlayer({loginName:'小鈴'})).identity.profileId,guest.identity.profileId);
  assert.equal((await registerPlayer({loginName:'未登記'})).needsRealName,true);
  await assert.rejects(registerPlayer({phone:corrected,name:'小鈴',realName}));
  const another=await registerPlayer({loginName:'未登記',realName});
  assert.notEqual(another.identity.profileId,guest.identity.profileId);
  observeStatus({...state,bindingId:'next'});
  const original = Object.getOwnPropertyDescriptor(globalThis,'location');
  Object.defineProperty(globalThis,'location',{configurable:true,value:{hostname:'game.example'}});
  t.after(()=>{if(original) Object.defineProperty(globalThis,'location',original); else delete globalThis.location;});
  t.mock.method(globalThis,'fetch',async()=>Response.json({name:'老暱稱',rankings:[]}));
  await registerPlayer({phone});
  await registerPlayer({phone:corrected});
  disconnected();
  assert.equal((await registerPlayer({phone})).needsName,true);
  assert.equal((await registerPlayer({phone:corrected})).name,'老暱稱');

  observeStatus({...state,bindingId:'draft'});
  t.mock.method(globalThis,'fetch',async (_url, request) => {
    const draft = JSON.parse(request.body);
    assert.equal(draft.defer,true);
    assert.equal(draft.realName,realName);
    return Response.json({name:'新玩家',pending:true});
  });
  const draft = await registerPlayer({loginName:'新玩家',realName});
  assert.match(draft.identity.profileId,/^guest-/);
  assert.equal((await registerPlayer({loginName:'新玩家'})).identity.profileId,draft.identity.profileId);
});

test('abandoning a draft releases both login methods without evicting a later player', async () => {
  const { observeStatus, disconnected, registerPlayer, discardDraft, checkPlayerField } =
    await import('../src/activity/device-play.js');
  observeStatus({ authorized: true, bindingId: 'abandon' });
  disconnected();
  const name = '小松果';
  const draft = await registerPlayer({ phone, name, realName });
  discardDraft({ name, identity: draft.identity });
  assert.equal((await registerPlayer({ phone })).needsName, true);
  assert.equal((await registerPlayer({ loginName: name })).needsRealName, true);
  assert.equal((await checkPlayerField('realName', realName)).matched, false);
  const next = await registerPlayer({ phone, name, realName: '另一位玩家' });
  discardDraft(draft);
  assert.equal((await registerPlayer({ loginName: name })).identity.profileId, next.identity.profileId);
  assert.notEqual(next.identity.profileId, draft.identity.profileId);
});

test('only scored offline receipts can restore a signup after a player change', async t => {
  const { observeStatus, disconnected, registerPlayer, discardDraft, checkPlayerField,
    openRun, prepareFinish, hasPendingBoard } = await import('../src/activity/device-play.js');
  const { joinSession } = await import('../src/activity/client.js');
  // Exercise the real encryption and queue with an in-memory browser key store.
  const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
  const tx = { objectStore: () => ({ get() {
    const request = { result: key };
    queueMicrotask(() => { request.onsuccess(); tx.oncomplete(); });
    return request;
  } }) };
  const indexedDB = { open() {
    const request = { result: { transaction: () => tx, close() {} } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } };
  const localStorage = Object.create({
    setItem(k,v) { this[k] = v; }, getItem(k) { return this[k]; }, removeItem(k) { delete this[k]; },
  });
  for (const [name,value] of Object.entries({ indexedDB, localStorage })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => { if (previous) Object.defineProperty(globalThis,name,previous); else delete globalThis[name]; });
  }
  joinSession('local');
  observeStatus({ authorized: true, bindingId: 'queue' });
  disconnected();
  for (const score of [0, 90]) {
    const name = '小雪花';
    const draft = await registerPlayer({ phone, name, realName });
    const run = await openRun(draft);
    discardDraft(draft);
    assert.ok(prepareFinish(run, 'lost', score).saved);
    assert.ok(hasPendingBoard());
    assert.equal((await checkPlayerField('nickname', name)).matched, score > 0);
    assert.equal((await checkPlayerField('realName', realName)).matched, score > 0);
    const byName = await registerPlayer({ loginName: name });
    const byPhone = await registerPlayer({ phone });
    if (score === 0) {
      assert.equal(byName.needsRealName, true);
      assert.equal(byPhone.needsName, true);
    } else {
      assert.equal(byName.identity.profileId, draft.identity.profileId);
      assert.equal(byPhone.identity.profileId, draft.identity.profileId);
    }
  }
});
