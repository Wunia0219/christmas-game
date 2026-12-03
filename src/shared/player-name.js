export const playerNameLimit = 8;

const characters = new Intl.Segmenter('zh-Hant', { granularity: 'grapheme' });
const blockedChinese = /傻[逼屄]|[幹干操肏]你[娘媽妈]|[雞鸡]掰|你[媽妈]死了|王八蛋|婊子/u;
const blockedRomanWords = new Set([
  'sb', 'cnm', 'nmsl', 'tmd', 'shabi', 'caonima', 'nimasile',
  'asshole', 'bitch', 'bullshit', 'fuck', 'fucked', 'fucker', 'fucking', 'fuckyou', 'shit',
]);

export function playerNameKey(name) {
  return name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

function hasBlockedWords(name) {
  const normalized = playerNameKey(name).normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '');
  const joined = normalized.replace(/[\p{P}\p{S}\s]/gu, '');
  if (blockedChinese.test(joined)) return true;
  // 比對完整的英文字段，以免 SB 誤擋 USB 這類名稱。
  return [normalized, joined].some((text) =>
    (text.match(/[a-z]+/g) ?? []).some((word) => blockedRomanWords.has(word)));
}

export function checkPlayerName(value) {
  const name = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  const length = Array.from(characters.segment(name)).length;
  let error = '';
  if (!length || length > playerNameLimit) {
    error = `請輸入 1～${playerNameLimit} 個字元的玩家名稱。`;
  } else if (/[\p{Cc}\p{Bidi_Control}]/u.test(name)) {
    error = '玩家名稱含有不支援的字元。';
  } else if (hasBlockedWords(name)) {
    error = '請換一個適合公開顯示的名字。';
  }
  return { name, length, error };
}
