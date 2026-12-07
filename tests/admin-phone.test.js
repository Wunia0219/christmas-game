import assert from 'node:assert/strict';
import test from 'node:test';
import { adminPhoneStorage } from '../cloud/admin-phone.mjs';
test('admin contact ciphertext is randomized and bound to its player, environment and key', () => {
  const store = adminPhoneStorage('test-key', 'test'), id = 'playerA', phone = '0900000001';
  const a = store.seal(phone, id), b = store.seal(phone, id);
  assert.notEqual(a,b);
  assert.equal(store.open(a,id),phone);
  for (const [codec, player] of [[store,'playerB'],[adminPhoneStorage('test-key','production'),id],[adminPhoneStorage('other','test'),id]]) {
    assert.equal(codec.open(a,player),null);
  }
  assert.equal(store.open(undefined,id),null);
});
