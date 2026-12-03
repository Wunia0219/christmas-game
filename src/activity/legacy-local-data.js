// 已啟動的舊版測試程序只把資料存在記憶體，先過濾示範資料即可保留玩家。
const sampleScores = new Map([
  ['小麋鹿', 18450], ['雪花隊長', 15280], ['叮噹', 12760],
  ['星星', 10320], ['暖暖', 9840], ['小雪球', 8960],
  ['薑餅人', 8410], ['紅圍巾', 7750], ['冬日松果', 7120],
  ['月亮糖', 6380],
]);
const samplePlays = 327;
let seededSession = false;

export function actualLocalActivityData(path, data) {
  if (path === 'admin/data' && data.environment === 'test') {
    return { ...data, totalPlays: Math.max(0, data.totalPlays - samplePlays) };
  }
  if (path === 'start' && seededSession) return { ...data, totalPlays: data.totalPlays - samplePlays };
  const rankings = path === 'rankings' ? data : data.rankings;
  if (!rankings) return data;

  const samples = new Map(sampleScores);
  const players = rankings.filter(({ label, score, current }) => {
    if (current || samples.get(label) !== score) return true;
    samples.delete(label);
    return false;
  });
  seededSession = samples.size === 0;
  if (!seededSession) return data;

  const actualRanks = players.map((player, index) => ({ ...player, rank: index + 1 }));
  if (path === 'rankings') return actualRanks;
  if (path !== 'settle') return { ...data, rankings: actualRanks };

  const previous = { ...data.previous };
  for (const score of sampleScores.values()) {
    if (score >= previous.score) previous.rank--;
  }
  return { ...data, previous, current: actualRanks.find((player) => player.current), rankings: actualRanks };
}
