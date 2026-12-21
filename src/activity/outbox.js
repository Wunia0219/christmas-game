import { playerStanding, rankSortedPlayers } from '../ranking/leaderboard.js';

const prefix = 'ds-xmas:outbox:';
const keyFor = r => prefix + r.session + ':' + r.bindingId + ':' + r.id;

// 每場獨立儲存，避免分頁互相覆寫。
export function enqueue(record, storage = globalThis.localStorage) {
  storage.setItem(keyFor(record), JSON.stringify(record));
}
export function queued(session, bindingId, storage = globalThis.localStorage) {
  const items = [];
  const scope = prefix + session + ':' + bindingId + ':';
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(scope)) continue;
    try {
      const item = JSON.parse(storage.getItem(key));
      if (item && !item.blocked && key === keyFor(item)) items.push(item);
    } catch { /* Leave unreadable data untouched. */ }
  }
  return items.sort((a,b) => a.ended - b.ended || a.id.localeCompare(b.id));
}
export function acknowledge(record, storage = globalThis.localStorage) {
  storage.removeItem(keyFor(record));
}

export async function drain(records, send, accepted, rejected) {
  for (const record of records) {
    try {
      const result = await send(record);
      accepted(record, result);
    } catch (error) {
      if (!rejected || ![400, 410, 422].includes(error.status)) throw error;
      rejected(record, error);
    }
  }
}

// 同分時保留順序，新達分的玩家排在最後。
export function project(board, { name, score }) {
  const previous = playerStanding(board, name);
  if (score === 0) {
    const rankings = board.map(row => ({ ...row, current: row.label === name }));
    return { previous, current: previous, score, rankings, provisional: true };
  }
  const others = board.filter(row => row.label !== name).map(row => ({ ...row, current: false }));
  const next = { label: name, score: previous.score + score, current: true };
  const rankings = rankSortedPlayers([...others, next].sort((a, b) => b.score - a.score));
  return { previous, score, current: playerStanding(rankings, name), rankings, provisional: true };
}
