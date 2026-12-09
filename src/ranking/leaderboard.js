import { withStorageLock } from '../shared/storage-lock.js';

import { isPlayerPhone } from '../shared/phone.js';

const storageKey = 'christmas-game:players';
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

export function unrankedSettlement(rankings, label = '') {
  const player = { label, score: 0, rank: null, position: rankings.length + 1 };
  return { previous: player, current: player, score: 0, rankings };
}

export function createLeaderboardStore(
  storage = () => globalThis.localStorage,
  locks = () => globalThis.navigator?.locks,
) {
  let memoryPlayers = [];
  let memoryOnly = false;

  function readPlayers() {
    if (memoryOnly) return memoryPlayers;
    try {
      const saved = JSON.parse(storage().getItem(storageKey) ?? '[]');
      if (Array.isArray(saved)) {
        return saved.filter((player) => player && isPlayerPhone(player.phone)
          && Number.isSafeInteger(player.score) && player.score >= 0);
      }
    } catch {
      memoryOnly = true;
    }
    return memoryPlayers;
  }

  async function updatePlayers(update) {
    const commit = () => {
      const players = readPlayers();
      const result = update(players);
      memoryPlayers = players;
      if (!memoryOnly) {
        try {
          storage().setItem(storageKey, JSON.stringify(players));
        } catch {
          memoryOnly = true;
        }
      }
      return result;
    };
    return withStorageLock(storageKey, commit, locks);
  }

  function getOrAddPlayer(players, phone) {
    let player = players.find((row) => row.phone === phone);
    if (!player) {
      player = { phone, score: 0 };
      players.push(player);
    }
    return player;
  }

  return {
    rankings: () => rankPlayers(readPlayers()),
    register(phone) {
      return updatePlayers((players) => {
        getOrAddPlayer(players, phone);
        return rankPlayers(players);
      });
    },
    settle(phone, score) {
      return updatePlayers((players) => {
        const player = getOrAddPlayer(players, phone);
        const before = rankPlayers(players);
        const previousIndex = before.findIndex((row) => row.phone === phone);
        const previous = { ...before[previousIndex], position: previousIndex + 1 };
        addPlayerScore(player, score, players);
        const rankings = rankPlayers(players);
        const currentIndex = rankings.findIndex((row) => row.phone === phone);
        const current = { ...rankings[currentIndex], position: currentIndex + 1 };
        return { previous, current, score, rankings };
      });
    },
  };
}

export const leaderboard = createLeaderboardStore();
