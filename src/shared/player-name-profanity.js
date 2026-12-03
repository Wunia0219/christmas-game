const blockedPhrases = [
  '傻逼', '傻屄', '傻屌', '他媽的', '他妈的', '他奶奶的', '他娘的',
  '你媽死了', '你妈死了', '死全家', '王八蛋', '婊子', '混蛋',
  '白癡', '白痴', '北七', '白目', '北爛', '智障', '腦殘', '脑残',
  '雞掰', '鸡掰', '機掰', '机掰', '雞歪', '鸡歪', '雞巴', '鸡巴', '膣屄', '膣毴', '草枝擺',
  '靠夭', '靠邀', '靠杯', '靠爸', '哭爸', '哭枵', '哭夭',
  '啥潲', '啥洨', '三洨', '吃屎', '呷賽', '甲賽', '草泥馬', '草泥马',
];

const familyInsult = /[幹干淦操肏姦奸駛驶](?:爆|破|翻)?[你妳恁汝林](?:[娘媽妈]|老[母師师]|祖[嬤妈])/u;
const sanXiaoInsult = /[看講讲衝冲供幹干搞尬共殺杀]三小/u;

// 短詞只比對完整詞，保留「操場」、「媽媽的愛」、「三小時」等用法。
const standaloneInsult = /^(?:(?:我|哇)?[幹淦操肏]+[你妳]?|[他她你妳]?[媽妈馬马麻]的|靠[北背腰]|三小)[啊呀啦呦唷欸喔哦咧勒齁吼耶]*$/u;
const bopomofoInsult = /^(?:ㄍㄢˋ|ㄘㄠˋ|ㄨㄛˇ?ㄘㄠˋ|(?:ㄊㄚ)?ㄇㄚㄉㄜ|ㄇㄉ|ㄊㄇㄉ|ㄊㄋㄋㄉ|ㄍㄋㄋ|ㄍㄋㄇ|ㄑㄋㄇㄉ|ㄐㄅ|ㄎㄅ|ㄎㄠˋ(?:ㄅㄟˇ|ㄧㄠ)|ㄙㄒ|ㄇㄉㄈㄎ)[啊呀啦欸喔哦咧勒]*$/u;
const bopomofoFamilyInsult = /(?:ㄍㄢˋ?|ㄘㄠˋ)ㄋㄧˇ?(?:ㄇㄚ|ㄋㄧㄤˊ?)/u;
const keyboardInsult = /(?:^|[^a-z0-9])(?:(?:e04)+(?:su3)?|g8|c8)(?![a-z0-9])/;

const blockedRomanWords = new Set([
  'sb', 'cnm', 'wcnm', 'nmsl', 'tmd', 'ntmd', 'tnnd', 'shabi', 'shadiao', 'caonima', 'nimasile',
  'tamade', 'wocao', 'gannima', 'kanninia', 'tsibai', 'chibai', 'jibai', 'khaupe', 'khauiau',
  'sanxiao', 'sansiao',
  'ass', 'asshole', 'bastard', 'bitch', 'bullshit', 'cunt', 'damn', 'dammit', 'dickhead',
  'fuck', 'fucked', 'fucker', 'fucking', 'fuckyou', 'jackass', 'pussy', 'shit', 'shitty', 'slut', 'stfu', 'wtf',
]);
const accentedRomanInsults = new Set(['cào', 'gàn', 'māde']);

export function hasPlayerNameProfanity(nameKey) {
  const normalized = nameKey.replace(/\p{Cf}/gu, '');
  const joined = normalized.replace(/[\p{P}\p{S}\s]/gu, '');
  if (blockedPhrases.some((phrase) => joined.includes(phrase)) ||
    familyInsult.test(joined) || sanXiaoInsult.test(joined) || bopomofoFamilyInsult.test(joined)) return true;

  // 全半形正規化會把注音輕聲拆成空白加上結合點。
  const bopomofo = normalized.replace(/\s*\u0307/gu, '');
  const chineseWords = bopomofo.match(/\p{Script=Han}+|[\p{Script=Bopomofo}ˇˊˋ]+/gu) ?? [];
  if ([joined.replace(/\u0307/gu, ''), ...chineseWords].some((word) =>
    standaloneInsult.test(word) || bopomofoInsult.test(word))) return true;

  // 忽略拼音聲調與分隔符號，仍會以完整英文字段比對。
  return [normalized, joined].some((text) => {
    if ((text.match(/\p{Script=Latin}+/gu) ?? []).some((word) => accentedRomanInsults.has(word))) return true;
    const roman = text.normalize('NFD').replace(/\p{M}/gu, '');
    return keyboardInsult.test(roman) || (roman.match(/[a-z]+/g) ?? []).some((word) => blockedRomanWords.has(word));
  });
}
