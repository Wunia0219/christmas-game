import { hasPlayerNameProfanity } from './player-name-profanity.js';

export const playerNameLimit = 8;

const characters = new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' });

export function playerNameKey(name) {
  return name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function checkPlayerName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  const length = Array.from(characters.segment(name)).length;
  let error = '';
  if (!length) {
    error = '請輸入暱稱。';
  } else if (length > playerNameLimit) {
    error = `暱稱最多 ${playerNameLimit} 個字。`;
  } else if (/[\p{Cc}\p{Bidi_Control}]/u.test(name)) {
    error = '這個暱稱裡有不能用的字元。';
  } else if (hasPlayerNameProfanity(playerNameKey(name))) {
    error = '這個暱稱不能用在排行榜上，換一個試試。';
  }
  return { name, length, error };
}
