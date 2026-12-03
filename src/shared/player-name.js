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
  if (!length || length > playerNameLimit) {
    error = `請輸入 1～${playerNameLimit} 個字元的玩家名稱。`;
  } else if (/[\p{Cc}\p{Bidi_Control}]/u.test(name)) {
    error = '玩家名稱含有不支援的字元。';
  } else if (hasPlayerNameProfanity(playerNameKey(name))) {
    error = '請換一個適合公開顯示的名字。';
  }
  return { name, length, error };
}
