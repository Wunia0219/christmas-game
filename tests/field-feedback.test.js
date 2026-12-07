import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldCheck } from '../src/shared/field-feedback.js';
import { bindAdminPhone } from '../src/shared/admin-phone-input.js';

test('typing, leaving the field and submitting share a check and ignore outdated replies', async () => {
  const requests = [], messages = [];
  let value = '甲';
  const check = fieldCheck({
    read: () => value && {key:value},
    check: ({key},signal) => {
      const task = Promise.withResolvers();
      requests.push({key,signal,...task});
      return task.promise;
    },
    show: message => messages.push(message),
  });
  check.schedule();
  value = '甲乙';
  check.schedule();
  const old = check.schedule(true);
  assert.deepEqual(requests.map(r=>r.key), ['甲乙']);
  assert.equal(check.schedule(true), old);
  value = '甲丙';
  const current = check.schedule(true);
  assert.equal(requests[0].signal.aborted,true);
  requests[1].resolve({message:'最新',error:true});
  assert.equal((await current).error,true);
  requests[0].resolve({message:'過期'});
  await old;
  assert.equal(messages.at(-1),'最新');
  assert.equal(messages.includes('過期'),false);
  check.reset();
  assert.equal(messages.at(-1),'');
});

test('admin phone paste and incomplete input show inline feedback without native validation bubbles', () => {
  const messages=[];
  const input={value:'',setCustomValidity(){},setSelectionRange(){},focus(){}};
  bindAdminPhone(input,{changed:()=>messages.push('changed'), invalid:m=>messages.push(m)});
  input.onpaste({preventDefault(){},clipboardData:{getData:()=>'無效'}});
  assert.deepEqual(messages,['請貼上手機號碼。']);
  let prevented=false;
  input.oninvalid({preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  input.onpaste({preventDefault(){},clipboardData:{getData:()=>'0900-000-001'}});
  assert.equal(messages.at(-1),'changed');
  assert.equal(input.value,'00-000-001');
});
