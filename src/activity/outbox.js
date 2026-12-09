import { rankSortedPlayers, unrankedSettlement } from '../ranking/leaderboard.js';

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
  const others = board.filter(row => row.label !== name).map(row => ({ ...row, current: false }));
  const existing = board.find(row => row.label === name);
  if (!existing && score === 0) return { ...unrankedSettlement(others, name), provisional: true };
  const before = existing ? board : rankSortedPlayers([...others, { label: name, score: 0 }]);
  const pos = before.findIndex(row => row.label === name);
  const previous = { ...before[pos], current: true, position: pos + 1 };
  const next = { label: name, score: previous.score + score, current: true };
  const rankings = score ? rankSortedPlayers([...others, next].sort((a,b) => b.score - a.score)) :
    before.map(row => ({ ...row, current: row.label === name }));
  const index = rankings.findIndex(row => row.current);
  return { previous, score, current: { ...rankings[index], position: index + 1 }, rankings, provisional: true };
}
