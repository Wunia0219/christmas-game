import test from 'node:test';
import assert from 'node:assert/strict';
import { limitPlayerNameEdit as edit, checkPlayerName } from '../src/shared/player-name.js';

test('typing and pasting cannot displace the suffix of an eight-character nickname', () => {
  assert.equal(edit('dwwwwwwww').value, 'dwwwwwww');
  assert.deepEqual(edit('123X45678', 4), { value:'12345678', caret:3, length:8 });
  assert.deepEqual(edit('123xyz678', 6), { value:'123xy678', caret:5, length:8 });
  assert.equal(edit('冬天聖誕快樂平安夜').value, '冬天聖誕快樂平安');
  assert.equal(edit('1234567 ').length, 8);
  assert.ok(checkPlayerName('123456789').error);
});
test('Chinese commits, emoji sequences and accented letters occupy whole graphemes', () => {
  const emoji = '👩🏽‍🚀', accent = 'e\u0301';
  const full = '123456'+emoji+accent;
  assert.equal(edit(full+'雪').value, full);
  assert.equal(edit('123456新名字8',9).value, '123456新8');
  assert.equal(edit(full).length, 8);
  assert.equal(edit('1234567'+emoji).value, '1234567'+emoji);
});
