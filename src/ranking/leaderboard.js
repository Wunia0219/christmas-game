const format = new Intl.NumberFormat('zh-TW');
export const formatScore = (score) => format.format(score);

export function rankSortedPlayers(players) {
  let rank = 0;
  return players.map((player, index) => {
    if (index === 0 || player.score !== players[index - 1].score) rank = index + 1;
    return { ...player, rank };
  });
}

export function rankPlayers(players) {
  const ordered = [...players].sort((a, b) => b.score - a.score || (a.scoreOrder ?? 0) - (b.scoreOrder ?? 0));
  return rankSortedPlayers(ordered.map(({ phone, score, name }) => ({ phone, score, label: name || '未命名玩家' })));
}

export function addPlayerScore(player, score, players) {
  if (score === 0) return;
  // 以成功結算的順序處理同分，舊資料沿用原有的儲存順序。
  let lastOrder = 0;
  for (const row of players) lastOrder = Math.max(lastOrder, row.scoreOrder ?? 0);
  player.score += score;
  player.scoreOrder = lastOrder + 1;
}

export function playerStanding(rankings, label) {
  const index = rankings.findIndex(row => row.label === label);
  if (index < 0) return unrankedSettlement(rankings, label).current;
  return { ...rankings[index], current: true, position: index + 1 };
}

export function unrankedSettlement(rankings, label = '') {
  const player = { label, score: 0, rank: null, position: rankings.length + 1 };
  return { previous: player, current: player, score: 0, rankings };
}
