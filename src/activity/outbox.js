import { rankSortedPlayers } from '../ranking/leaderboard.js';
import { playerNameKey } from '../shared/player-name.js';

const prefix = 'ds-xmas:outbox:';
const keyFor = r => prefix + r.session + ':' + r.bindingId + ':' + r.id;

// One key per finished game so simultaneous tabs cannot overwrite another game.
export function enqueue(record, storage = globalThis.localStorage) {
  storage.setItem(keyFor(record), JSON.stringify(record));
}
export function queued(session, bindingId, storage = globalThis.localStorage) {
  const items = [];
  const scope = prefix + session + ':' + bindingId + ':';
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(scope)) continue;
    // A damaged record stays on the device and cannot stop the other games.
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

// Preserve the last confirmed order for ties. A player arriving at a tied score comes last.
export function project(board, { name, score }) {
  const others = board.filter(row => row.label !== name).map(row => ({ ...row, current: false }));
  const existing = board.find(row => row.label === name);
  const before = existing ? board : rankSortedPlayers([...others, { label: name, score: 0 }]);
  const pos = before.findIndex(row => row.label === name);
  const previous = { ...before[pos], current: true, position: pos + 1 };
  const next = { label: name, score: previous.score + score, current: true };
  const rankings = score ? rankSortedPlayers([...others, next].sort((a,b) => b.score - a.score)) :
    before.map(row => ({ ...row, current: row.label === name }));
  const index = rankings.findIndex(row => row.current);
  return { previous, score, current: { ...rankings[index], position: index + 1 }, rankings, provisional: true };
}

export function offlineProfile(phone, name, profiles, records, board) {
  const known = profiles.get(phone) || records.find(r => r.phone === phone)?.name;
  if (known) return { name: known };
  if (!name) return { needsName: true };
  if ([...board.map(r => r.label), ...profiles.values(), ...records.map(r => r.name)]
    .some(n => n && playerNameKey(n) === playerNameKey(name))) {
    throw Error('這個名字已有人使用，請換一個。');
  }
  return { name };
}
