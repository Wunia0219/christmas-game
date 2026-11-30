const storageKey = 'christmas-game:players';
const phonePattern = /^09\d{8}$/;
const samplePlayers = [
  ['0906-XXX-916', 18450], ['0912-XXX-280', 15280], ['0935-XXX-462', 12760],
  ['0928-XXX-035', 10320], ['0981-XXX-847', 9840], ['0972-XXX-593', 8960],
  ['0963-XXX-741', 8410], ['0958-XXX-106', 7750], ['0933-XXX-258', 7120],
  ['0918-XXX-684', 6380],
].map(([label, score]) => ({ label, score }));

const format = new Intl.NumberFormat('zh-TW');
export const formatScore = (score) => format.format(score);

function rankPlayers(players) {
  return [...samplePlayers, ...players.map(({ phone, score }) => ({
    phone, score, label: `${phone.slice(0, 4)}-XXX-${phone.slice(-3)}`,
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
        return saved.filter((player) => player && phonePattern.test(player.phone)
          && Number.isSafeInteger(player.score) && player.score >= 0);
      }
    } catch {
      // Use this visit's data if browser storage cannot be read.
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
    const lockManager = locks();
    return lockManager ? lockManager.request(storageKey, commit).catch(commit) : commit();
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
    settle(phone, score, { preview = false } = {}) {
      const addScore = (players) => {
        const player = getOrAddPlayer(players, phone);
        const previous = rankPlayers(players).find((row) => row.phone === phone);
        player.score += score;
        const rankings = rankPlayers(players);
        const current = rankings.find((row) => row.phone === phone);
        return { previous, current, score, rankings };
      };
      return preview ? Promise.resolve(addScore([])) : updatePlayers(addScore);
    },
  };
}

export const leaderboard = createLeaderboardStore();
