import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivity} from '../scripts/activity.mjs';
import {formatAdminPhone,formatPhoneEdit,phoneSuffix,skipPhoneSeparator} from '../src/shared/phone.js';
import {bindAdminPhone} from '../src/shared/admin-phone-input.js';

test('admin phone keeps the fixed prefix, including suffixes beginning in 09, and accepts full formatted paste',()=>{
  for(const [n,display] of [['0906945916','0906-945-916'],['0909123456','0909-123-456']]){
    assert.equal(formatAdminPhone(n),display);
    assert.equal(phoneSuffix(display),display.slice(2));
    assert.equal(phoneSuffix(n.slice(2)),display.slice(2));
  }
  const input={value:'',setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;},setCustomValidity(){}};
  bindAdminPhone(input);
  input.onpaste({preventDefault(){},clipboardData:{getData:()=>'０９０６-９４５-９１６'}});
  assert.equal(input.value,'06-945-916');
  assert.equal(formatAdminPhone(null),'');
});

test('phone editing preserves full-width digits, caret positions and the lobby input limit', () => {
  assert.deepEqual(formatPhoneEdit('０９０６-９４５-９１６', 2, true), {value:'06-945-916',caret:0});
  assert.deepEqual(formatPhoneEdit('09-123-456', 5, true), {value:'09-123-456',caret:5});
  assert.deepEqual(formatPhoneEdit('123456789', 9, true), {value:'12-345-678',caret:10});
  assert.deepEqual(formatPhoneEdit('123456789', 9), {value:'12-345-6789',caret:11});
  for (const [pos,inputType,range] of [[3,'deleteContentBackward',[1,3]],[2,'deleteContentForward',[2,4]]]) {
    const input={value:'12-345-678',selectionStart:pos,selectionEnd:pos,setSelectionRange:(a,b)=>assert.deepEqual([a,b],range)};
    let selected = false;
    const select = input.setSelectionRange;
    input.setSelectionRange = (a,b) => { selected = true; select(a,b); };
    skipPhoneSeparator(input,{inputType,cancelable:true});
    assert.ok(selected);
  }
});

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
