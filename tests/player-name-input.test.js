import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlayerName } from '../src/shared/player-name.js';

test('new nicknames are limited to eight visible characters', () => {
  assert.equal(checkPlayerName('冬天聖誕快樂平安').error, '');
  assert.equal(checkPlayerName('冬天聖誕快樂平安夜').length, 9);
  assert.equal(checkPlayerName('1234567 ').length, 7);
  assert.ok(checkPlayerName('123456789').error);
});
test('Chinese commits, emoji sequences and accented letters occupy whole graphemes', () => {
  const emoji = '👩🏽‍🚀', accent = 'e\u0301';
  const full = '123456'+emoji+accent;
  assert.ok(checkPlayerName(full + '雪').error);
  assert.equal(checkPlayerName(full).length, 8);
  assert.equal(checkPlayerName(full).name, full.normalize('NFC'));
  assert.equal(checkPlayerName('1234567' + emoji).error, '');
});
