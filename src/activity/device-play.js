import { activityRequest, session } from './client.js';
import { acknowledge, drain, enqueue, project, queued } from './outbox.js';
import { sealPhone, unsealPhone } from './device-contact.js';
import { withStorageLock } from '../shared/storage-lock.js';

import { nicknameTaken, checkPlayerName, playerNameKey } from '../shared/player-name.js';
import { awardRequired, cleanAwardName } from '../shared/award-name.js';

let authorized = false, bindingId, accepting = false, reachable = true, running;
let confirmed = [];
const scopeOf = r => [r.session, r.bindingId, r.id].join(':');
const phones = new Map();
const nicknames = new Map();
const boardPlayer = key => confirmed.find(row => playerNameKey(row.label) === key);
const knownNickname = key => nicknames.has(key) || Boolean(boardPlayer(key));
function cache(name, identity, phone) {
  const profile = { name, identity };
  const key = playerNameKey(name);
  if (phone) {
    for (const [oldNumber, old] of phones) {
      if (oldNumber !== phone && playerNameKey(old.name) === key) phones.delete(oldNumber);
    }
    phones.set(phone, profile);
  }
  nicknames.set(key, profile);
  return profile;
}
async function readIdentity(record) {
  const value = await unsealPhone(record.contact, scopeOf(record));
  return value.startsWith('{') ? JSON.parse(value) : { phone: value, name: record.name };
}
export function observeStatus(state) {
  if (state.bindingId !== bindingId) { phones.clear(); nicknames.clear(); confirmed = []; }
  reachable = true;
  authorized = state.authorized;
  bindingId = state.bindingId;
  accepting = Boolean(state.authorized && state.bindingId && !state.closing);
}
export function disconnected() { reachable = false; }
export function retryable(error) { return !error.status || error.status >= 500 || error.status === 429; }
const online = () => navigator.onLine !== false && reachable;
function records() { return queued(session, bindingId); }
function safeRecords() { try { return records(); } catch { return []; } }
export function hasQueue(id, binding) { try { return queued(id, binding).length > 0; } catch { return false; } }
export function pendingBoard() {
  return safeRecords().reduce((rows, record) => project(rows, record).rankings, confirmed);
}
export function acceptBoard(rows) { if (rows && !safeRecords().length) confirmed = rows; }
export async function readBoard() {
  if (!authorized || !online() || safeRecords().length) return pendingBoard();
  try {
    const { rankings } = await activityRequest('board');
    acceptBoard(rankings);
    return pendingBoard();
  } catch (error) {
    if (!retryable(error)) throw error;
    disconnected();
    return pendingBoard();
  }
}
export async function checkPlayerField(field, value, signal) {
  const key = playerNameKey(value);
  const matches = (identity, name) => field === 'nickname' ? playerNameKey(name) === key :
    Boolean(identity.realName && playerNameKey(identity.realName) === key);
  // 恢復連線時可能還有未補送的登記。
  for (const profile of nicknames.values()) {
    if (profile.identity.profileVersion && matches(profile.identity, profile.name)) return { matched: true };
  }
  for (const record of safeRecords()) {
    if (field === 'nickname' && playerNameKey(record.name) === key) return { matched: true };
    if (field === 'realName' && record.contact) {
      try { if (matches(await readIdentity(record),record.name)) return { matched: true }; } catch { /* damaged receipt */ }
    }
  }
  if (online()) {
    try { return await activityRequest('check-player',{field,value},{signal:AbortSignal.any([signal,AbortSignal.timeout(4000)]),redirectOnInvalidSession:false}); }
    catch (error) { if (signal.aborted || !retryable(error)) throw error; }
  }
  const matched = field === 'nickname' && knownNickname(key);
  return { matched, offline: true };
}
export async function registerPlayer(data, options) {
  if (data.realName !== undefined) data = { ...data, profileVersion: 2, profileId: 'guest-' + crypto.randomUUID() };
  const buffered = safeRecords();
  // 用待補送的場次辨認回來玩的玩家。
  for (const r of buffered) {
    if (!r.contact || nicknames.has(playerNameKey(r.name))) continue;
    try {
      const identity = await readIdentity(r);
      cache(r.name, identity, identity.phone);
    } catch { /* An unreadable receipt is handled by the sync queue. */ }
  }
  const known = data.phone ? phones.get(data.phone) : nicknames.get(playerNameKey(data.loginName));
  if (known?.identity.profileVersion && accepting) return { ...known, offline: true };
  if (online()) {
    try {
      const result = await activityRequest('register', data, options);
      if (result.name) cache(result.name, { loginName: result.name }, data.phone);
      if (!result.name && data.phone) phones.delete(data.phone);
      acceptBoard(result.rankings);
      return result;
    } catch (error) {
      if (!retryable(error) || options?.signal?.reason?.name === 'AbortError') throw error;
      disconnected();
    }
  }
  if (!accepting) throw Error('等網路恢復就能開始玩。');
  if (known) return { ...known, offline: true };
  if (!data.phone) {
    const existing = boardPlayer(playerNameKey(data.loginName));
    if (existing) return { ...cache(existing.label, {loginName: existing.label}), offline: true };
  }
  if (data.phone && !data.name) return { needsName: true };
  const checked = checkPlayerName(data.phone ? data.name : data.loginName);
  if (checked.error) throw Error(checked.error);
  if (!data.phone && data.realName === undefined) return { needsRealName: true, offline: true };
  if (!cleanAwardName(data.realName)) throw Error(awardRequired);
  if (knownNickname(playerNameKey(checked.name))) throw Error(nicknameTaken);
  return { ...cache(checked.name, data, data.phone), offline: true };
}
export async function openRun(player) {
  if (online() && !player.offline) {
    try {
      const opened = await activityRequest('start', { ...(player.identity || {phone: player.phone}), bindingId });
      return { ...opened, name: player.name, bindingId };
    } catch (error) {
      if (!retryable(error)) throw error;
      disconnected();
    }
  }
  if (!accepting) throw Error('等網路恢復就能開始玩。');
  // 開局前先確認這台裝置能保存離線成績。
  const id = 'offline-' + crypto.randomUUID();
  let contact;
  try { contact = await sealPhone(JSON.stringify(player.identity || {phone: player.phone, name: player.name}), scopeOf({ session, bindingId, id }));
    localStorage.setItem('ds-xmas:probe', '1'); localStorage.removeItem('ds-xmas:probe'); }
  catch { throw Error('這台裝置存不了成績，請等網路恢復再玩。'); }
  return { id, bindingId, contact, name: player.name, offline: true };
}
export function prepareFinish(run, phase, score) {
  const record = { session, bindingId: run.bindingId, id: run.id, phase, score, name: run.name, ended: Date.now() };
  if (run.offline) record.contact = run.contact;
  const preview = project(pendingBoard(), record);
  let saved = false;
  try { enqueue(record); saved = true; } catch { /* Hold the screen until a server acknowledgement. */ }
  return { record, preview, saved };
}
export async function post(record) {
  const { contact, ...data } = record;
  if (contact) {
    try { Object.assign(data, await readIdentity(record)); }
    catch { throw Object.assign(Error('找不到這筆成績的玩家資料，請找工作人員。'), { status: 422 }); }
  }
  const result = await activityRequest('settle-device', data, { activitySession: record.session, redirectOnInvalidSession: false });
  if (contact) {
    const old = nicknames.get(playerNameKey(record.name));
    if (old?.identity.profileId === data.profileId) nicknames.delete(playerNameKey(record.name));
    cache(result.current.label, {loginName: result.current.label}, data.phone);
  }
  return result;
}
export function accepted(record, result) {
  try { acknowledge(record); } catch { /* Already credited. Replaying this ID is harmless. */ }
  confirmed = result.rankings;
}
export function retainRejected(record) {
  enqueue({ ...record, blocked: true });
}
export function flush(onChange, onError) {
  if (!online() || running || !bindingId || !safeRecords().length) return running;
  running = withStorageLock('ds-xmas:sync:' + session, async () => {
    let changed = false;
    try {
      await drain(records(), post, (r, result) => { accepted(r, result); changed = true; }, r => {
        retainRejected(r);
        changed = true;
        onError?.();
      });
    } finally {
      // A partial batch also needs to reach the other lobby tabs.
      if (changed) onChange?.();
    }
  }).catch(error => { if (retryable(error)) disconnected(); })
    .finally(() => { running = undefined; });
  return running;
}
export const canSend = online;
export const hasPendingBoard = () => hasQueue(session, bindingId);
