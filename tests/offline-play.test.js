import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createActivity } from '../scripts/activity.mjs';
import { acknowledge, drain, enqueue, project, queued } from '../src/activity/outbox.js';
import { sealPhone, unsealPhone } from '../src/activity/device-contact.js';

function fixture() {
  let time = 0;
  let activity = createActivity(() => time);
  const admin = (action, extra = {}) => activity.handle('/api/admin', 'POST', {
    action, session: activity.snapshotControl().session, ...extra
  })[1];
  const password = admin('password').password;
  const session = admin('open').session;
  const call = (p, data, device = 'site') => activity.handle('/api/' + p, data ? 'POST' : 'GET', data, session, device);
  call('unlock', { password });
  const { bindingId } = call('status')[1];
  const make = (name, phone, score) => ({ session, bindingId, id: 'offline-' + randomUUID(), ended: ++time, name, phone, score });
  const post = r => call('settle-device', r);
  const restart = () => { activity = createActivity(() => time, activity.snapshotControl(), undefined, { game: activity.snapshotGame() }); };
  return { admin, call, make, post, restart, session, bindingId, advance: n => time += n, password };
}
function store() {
  return Object.create({
    getItem(k) { return this[k] ?? null; }, setItem(k,v) { this[k] = v; }, removeItem(k) { delete this[k]; }
  });
}
test('a lost acknowledgement, another tab and a restarted service credit each offline game only once', async () => {
  const f = fixture(), disk = store();
  const a = f.make('小鹿','0900000041',90), b = f.make('小熊','0900000042',120), c = f.make('小鹿',a.phone,240), z = f.make('小熊',b.phone,0);
  for (const r of [z,b,a,c]) enqueue(r, disk);
  const pending = () => queued(f.session, f.bindingId, disk);
  const send = async record => { const [code, result] = f.post(record); assert.equal(code,200); return result; };
  const done = r => acknowledge(r,disk);
  assert.deepEqual(pending().map(r=>r.id), [a,b,c,z].map(r=>r.id));
  await assert.rejects(drain(pending(), async r => { await send(r); throw Error('reply lost'); }, done));
  assert.equal(pending().length,4);
  f.advance(24 * 3600000);
  f.restart();
  const otherTab = [...pending()];
  await Promise.all([drain(pending(),send,done), drain(otherTab,send,done)]);
  assert.deepEqual(pending(),[]);
  assert.deepEqual(f.call('board')[1], { totalPlays:3, rankings:[
    {label:'小鹿',score:330,rank:1,current:false}, {label:'小熊',score:120,rank:2,current:false}
  ] });
});
test('online starts survive extended outage, abandoned IDs cannot be credited, and old binding is rejected', () => {
  const f = fixture(), record = f.make('麋鹿','0900000007',240);
  f.call('register', { loginName: record.name, realName: '測試姓名' });
  const start = () => f.call('start', { loginName: record.name, bindingId: f.bindingId })[1].id;
  const abandoned = start(), id = start();
  f.call('leave',{id:abandoned});
  f.advance(2*3600000);
  assert.equal(f.post({...record,id:abandoned})[0],410);
  assert.equal(f.post({...record,id})[1].current.score,240);
  assert.equal(f.call('settle-device',record,'stranger')[0],403);
  f.admin('release',{bindingId:f.bindingId}); f.call('unlock',{password:f.password});
  assert.equal(f.post(record)[0],403);
  assert.equal(f.call('board')[1].totalPlays,1);
});
test('an offline batch may recover after scheduled finish and cannot enter a different or forced-closed session', () => {
  const f = fixture(), a = f.make('雪球','0900000044',60), b = f.make('雪人','0900000045',90);
  f.admin('finish');
  assert.equal(f.post(a)[1].current.label,'雪球');
  assert.equal(f.post(b)[1].current.label,'雪人');
  assert.equal(f.post(f.make(a.name,a.phone,60))[1].current.score,120);
  f.admin('open'); assert.equal(f.post(a)[0],403);
  const g = fixture(), c = g.make('冬雪','0900000046',60);
  g.admin('force'); assert.equal(g.post(c)[0],403);
});
test('offline tie order and isolated activity storage', () => {
  const board = [{label:'甲',score:120,rank:1},{label:'乙',score:60,rank:2}];
  const result = project(board,{name:'乙',score:60});
  assert.deepEqual(result.rankings.map(r=>[r.label,r.rank]),[['甲',1],['乙',1]]);
  assert.equal(result.previous.score,60);
  assert.equal(project(result.rankings,{name:'乙',score:0}).current.position,2);
  const first = project(board, {name:'新玩家',score:90});
  assert.equal(first.previous.rank,null);
  assert.equal(first.current.rank,2);
  const unranked = project(board, {name:'新玩家',score:0});
  assert.equal(unranked.current.rank,null);
  assert.equal(unranked.provisional,true);
  assert.deepEqual(unranked.rankings,board.map(row => ({...row,current:false})));
  const disk = store(); enqueue({id:'a',session:'a',bindingId:'b',ended:1},disk);
  assert.equal(queued('a','c',disk).length,0); assert.equal(queued('other','b',disk).length,0);
  assert.equal(queued('a','b',disk).length,1);
});
test('queued contact is encrypted uniquely and bound to its activity, device and game', async () => {
  const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const phone = '0900000042', scope = 'activity:binding:game';
  const contact = await sealPhone(phone,scope,key);
  assert.ok(!JSON.stringify(contact).includes(phone));
  assert.notDeepEqual(await sealPhone(phone,scope,key),contact);
  assert.equal(await unsealPhone(contact,scope,key),phone);
  await assert.rejects(unsealPhone(contact,'another-game',key));
});
test('a rejected record is retained separately and never blocks other valid finished games', async () => {
  const disk = store();
  for (let i = 0; i < 3; i++) enqueue({id:''+i,session:'s',bindingId:'b',ended:i},disk);
  disk['ds-xmas:outbox:s:b:broken'] = '{';
  const ok = [];
  await drain(queued('s','b',disk), async r => {
    if (r.id === '1') throw Object.assign(Error(),{status:410});
  }, r => { ok.push(r.id); acknowledge(r,disk); }, r => enqueue({...r,blocked:true},disk));
  assert.deepEqual(ok,['0','2']);
  assert.deepEqual(queued('s','b',disk),[]);
  assert.equal(JSON.parse(disk['ds-xmas:outbox:s:b:1']).blocked,true);
});
