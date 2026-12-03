import { withStorageLock } from '../shared/storage-lock.js';

const storageKey = 'christmas-game:players';
export const isPlayerPhone = (value) => typeof value === 'string' && /^09\d{8}$/.test(value);
const samplePlayers = [
  ['小麋鹿', 18450], ['雪花隊長', 15280], ['叮噹', 12760],
  ['星星', 10320], ['暖暖', 9840], ['小雪球', 8960],
  ['薑餅人', 8410], ['紅圍巾', 7750], ['冬日松果', 7120],
  ['月亮糖', 6380],
].map(([label, score]) => ({ label, score }));

const format = new Intl.NumberFormat('zh-TW');
export const formatScore = (score) => format.format(score);

export function rankPlayers(players, includeSamples = true) {
  return [...(includeSamples ? samplePlayers : []), ...players.map(({ phone, score, name }) => ({
    phone, score, label: name || '未命名玩家',
  }))]
    .sort((a, b) => b.score - a.score)
    .map((player, index) => ({ ...player, rank: index + 1 }));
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
        const previous = rankPlayers(players).find((row) => row.phone === phone);
        player.score += score;
        const rankings = rankPlayers(players);
        const current = rankings.find((row) => row.phone === phone);
        return { previous, current, score, rankings };
      });
    },
  };
}

export const leaderboard = createLeaderboardStore();
