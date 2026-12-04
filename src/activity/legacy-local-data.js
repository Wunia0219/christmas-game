import { rankSortedPlayers } from '../ranking/leaderboard.js';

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

  const actualRanks = rankSortedPlayers(players);
  if (path === 'rankings') return actualRanks;
  if (path !== 'settle') return { ...data, rankings: actualRanks };

  const score = data.previous.score;
  const rank = 1 + actualRanks.filter((player) => !player.current && player.score > score).length;
  const samplesAbove = [...sampleScores.values()].filter((value) => value >= score).length;
  const position = (data.previous.position ?? data.previous.rank) - samplesAbove;
  const previous = { ...data.previous, rank, position };
  const currentIndex = actualRanks.findIndex((row) => row.current);
  const current = { ...actualRanks[currentIndex], position: currentIndex + 1 };
  return { ...data, previous, current, rankings: actualRanks };
}
