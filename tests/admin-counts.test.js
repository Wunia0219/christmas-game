import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivity} from '../scripts/activity.mjs';

test('retained legacy receipts and unassignable history remain reconciled after expiry, new results and reloads',()=>{
  const control={session:'s',binding:{id:'b',device:'d'}};
  const game={plays:5,players:[['a',{phone:'a',name:'小鹿',score:100}],['b',{phone:'b',name:'雪球',score:0}]],
    runs:[['one',{phone:'a',result:{score:100},expires:1}],['zero',{phone:'a',result:{score:0},expires:1}],
    ['legacy',{phone:'b',launched:true,expires:999999}],['never',{phone:'a',expires:1}]]};
  let app=createActivity(()=>100,control,undefined,{game});
  const call=(path,data)=>app.handle('/api/'+path,data?'POST':'GET',data,'s','d');
  const check=(personal,historic,total)=>{
    const data=call('admin/data')[1];
    assert.deepEqual(Object.fromEntries(data.players.map(p=>[p.playerId,p.playCount])),personal);
    assert.equal(data.unattributedPlays,historic);assert.equal(data.totalPlays,total);
    assert.equal(data.players.reduce((s,p)=>s+p.playCount,0)+historic,total);
  };
  check({a:1,b:1},3,5);
  call('settle',{id:'legacy',score:30});
  check({a:1,b:1},3,5);
  for (const score of [0,60]) {
    const {id}=call('start',{loginName:'小鹿'})[1];call('settle',{id,score});call('settle',{id,score});
  }
  check({a:2,b:1},3,6);
  app=createActivity(()=>200,app.snapshotControl(),undefined,{game:app.snapshotGame()});
  check({a:2,b:1},3,6);
  assert.ok(call('board')[1].rankings.every(r=>!Object.hasOwn(r,'playCount')&&!Object.hasOwn(r,'realName')));
});
