import { activityRequest, session } from './client.js';
import { unrankedSettlement } from '../ranking/leaderboard.js';
import { acknowledge, drain, enqueue, project, queued } from './outbox.js';
import { sealPhone, unsealPhone } from './device-contact.js';
import { withStorageLock } from '../shared/storage-lock.js';

import { nicknameTaken, checkPlayerName, playerNameKey } from '../shared/player-name.js';
import { awardRequired, cleanAwardName } from '../shared/award-name.js';

let authorized = false, bindingId, accepting = false, reachable = true, running;
let playLimits = false, pendingStart;
let confirmed = [];
let boardRevision = 0;
const scopeOf = r => [r.session, r.bindingId, r.id].join(':');
const nicknames = new Map();
const boardPlayer = key => confirmed.find(row => playerNameKey(row.label) === key);
const knownNickname = key => nicknames.has(key) || Boolean(boardPlayer(key));
function cache(name, identity) {
  const profile = { name, identity };
  nicknames.set(playerNameKey(name), profile);
  return profile;
}

// 保留待補送回執，換人時只清除暫存身分。
export function discardDraft(player) {
  const identity = player?.identity;
  if (!identity?.profileId) return;
  const key = playerNameKey(player.name);
  if (nicknames.get(key)?.identity === identity) nicknames.delete(key);
}

async function readIdentity(record) {
  const value = await unsealPhone(record.contact, scopeOf(record));
  return value.startsWith('{') ? JSON.parse(value) : { phone: value, name: record.name };
}
export function observeStatus(state) {
  if (state.bindingId !== bindingId) {
    nicknames.clear();
    setConfirmed([]);
    pendingStart = undefined;
  }
  reachable = true;
  authorized = state.authorized;
  bindingId = state.bindingId;
  playLimits = state.playLimits === true;
  accepting = Boolean(state.authorized && state.bindingId && !state.closing);
}
export function disconnected() { reachable = false; }
export function retryable(error) { return !error.status || error.status >= 500 || error.status === 429; }
const online = () => navigator.onLine !== false && reachable;
function safeRecords(id = session, binding = bindingId) {
  try { return queued(id, binding); } catch { return []; }
}
export function hasQueue(id, binding) { return safeRecords(id, binding).length > 0; }
export function pendingBoard(pending = safeRecords()) {
  return pending.reduce((rows, record) => project(rows, record).rankings, confirmed);
}
function setConfirmed(rows) {
  boardRevision++;
  confirmed = rows;
}
export function acceptBoard(rows) {
  if (rows && !hasQueue()) setConfirmed(rows);
}
export async function readBoard() {
  const pending = safeRecords();
  if (!authorized || !online() || pending.length) return pendingBoard(pending);
  const revision = ++boardRevision;
  try {
    const { rankings } = await activityRequest('board');
    // 較早的回應不可覆蓋剛結算或補送成功的分數。
    if (revision === boardRevision) acceptBoard(rankings);
  } catch (error) {
    if (!retryable(error)) throw error;
    if (revision === boardRevision) disconnected();
  }
  return pendingBoard();
}
export async function checkPlayerField(field, value, signal) {
  const key = playerNameKey(value);
  const matches = (identity, name) => field === 'nickname' ? playerNameKey(name) === key :
    Boolean(identity.realName && playerNameKey(identity.realName) === key);
  // 暫存的玩家可能還沒有出現在排行榜上。
  for (const profile of nicknames.values()) {
    if (profile.identity.profileVersion && matches(profile.identity, profile.name)) return { matched: true };
  }
  for (const record of safeRecords()) {
    if (record.score === 0) continue;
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
  if (playLimits) {
    if (!online()) throw Error('現在連不上網路，請連線後再輸入暱稱。');
    const result = await activityRequest('register', data, options);
    acceptBoard(result.rankings);
    return result;
  }
  const buffered = safeRecords();
  // 用待補送的場次辨認回來玩的玩家。
  for (const r of buffered) {
    if (r.score === 0 || !r.contact || nicknames.has(playerNameKey(r.name))) continue;
    try {
      const identity = await readIdentity(r);
      cache(r.name, identity.phone ? { loginName: r.name } : identity);
    } catch { /* An unreadable receipt is handled by the sync queue. */ }
  }
  const key = playerNameKey(data.loginName);
  const known = nicknames.get(key);
  if (known?.identity.profileVersion && accepting) return { ...known, offline: !online() };
  if (online()) {
    try {
      const result = await activityRequest('register', { ...data, defer: true }, options);
      options?.signal?.throwIfAborted();
      if (result.pending) return cache(result.name, data);
      if (result.name) cache(result.name, { loginName: result.name });
      acceptBoard(result.rankings);
      return result;
    } catch (error) {
      if (!retryable(error) || options?.signal?.reason?.name === 'AbortError') throw error;
      disconnected();
    }
  }
  if (options?.signal?.reason?.name === 'AbortError') throw options.signal.reason;
  if (!accepting) throw Error('等網路恢復就能開始玩。');
  if (known) return { ...known, offline: true };
  const existing = boardPlayer(key);
  if (existing) return { ...cache(existing.label, { loginName: existing.label }), offline: true };
  const checked = checkPlayerName(data.loginName);
  if (checked.error) throw Error(checked.error);
  if (data.realName === undefined) return { needsRealName: true, offline: true };
  if (!cleanAwardName(data.realName)) throw Error(awardRequired);
  if (knownNickname(playerNameKey(checked.name))) throw Error(nicknameTaken);
  return { ...cache(checked.name, data), offline: true };
}
export async function openRun(player) {
  if (playLimits) {
    if (!online()) throw Error('現在連不上網路，請連線後再按「開始遊戲」。');
    if (!pendingStart || pendingStart.session !== session || pendingStart.name !== player.name)
      pendingStart = { session, name: player.name, id: crypto.randomUUID() };
    try {
      const result = await activityRequest('start', { loginName: player.name, bindingId, startId: pendingStart.id });
      pendingStart = undefined;
      return { ...result, name: player.name, bindingId };
    } catch (error) {
      if (retryable(error)) disconnected();
      else pendingStart = undefined;
      throw error;
    }
  }
  const identity = player.identity || { loginName: player.name };
  const run = { name: player.name, bindingId };
  if (online() && !player.offline) {
    try {
      const login = identity.profileId ? { profileId: identity.profileId } : identity;
      Object.assign(run, await activityRequest('start', { ...login, bindingId }));
    } catch (error) {
      if (!retryable(error)) throw error;
      disconnected();
    }
  }
  if (!run.id) {
    if (!accepting) throw Error('等網路恢復就能開始玩。');
    run.id = 'offline-' + crypto.randomUUID();
    run.offline = true;
  }
  if (!run.offline && !identity.profileId) return run;
  // 開局前先確認這台裝置能保存離線成績。
  try {
    run.contact = await sealPhone(JSON.stringify(identity), scopeOf({ session, ...run }));
    localStorage.setItem('ds-xmas:probe', '1');
    localStorage.removeItem('ds-xmas:probe');
  } catch {
    if (!run.offline) void activityRequest('leave', { id: run.id }, { redirectOnInvalidSession: false }).catch(() => {});
    throw Error('這台裝置存不了成績，請找現場工作人員。');
  }
  return run;
}
export function prepareFinish(run, phase, score) {
  const record = { session, bindingId: run.bindingId, id: run.id, phase, score, name: run.name, ended: Date.now() };
  if (run.contact) record.contact = run.contact;
  const pending = safeRecords(session, run.bindingId);
  const preview = project(pendingBoard(pending), record);
  let saved = false;
  try { enqueue(record); saved = true; } catch { /* 未暫存時須等伺服器確認。 */ }
  return { record, preview, saved, backlog: pending.length > 0 };
}
export async function post(record) {
  const { contact, ...data } = record;
  if (contact) {
    try { Object.assign(data, await readIdentity(record)); }
    catch { throw Object.assign(Error('找不到這筆成績的玩家資料，請找工作人員。'), { status: 422 }); }
  }
  const result = await activityRequest('settle-device', data, { activitySession: record.session, redirectOnInvalidSession: false });
  if (result.current.rank === null) return { ...result, ...unrankedSettlement(result.rankings, record.name) };
  if (contact) {
    const old = nicknames.get(playerNameKey(record.name));
    if (old?.identity.profileId === data.profileId) nicknames.delete(playerNameKey(record.name));
    cache(result.current.label, { loginName: result.current.label });
  }
  return result;
}
export function accepted(record, result) {
  try { acknowledge(record); } catch { /* 重送同一場不重複計分。 */ }
  setConfirmed(result.rankings);
}
export function retainRejected(record) {
  enqueue({ ...record, blocked: true });
}
export function flush(onChange, onError) {
  if (!online() || running || !bindingId || !hasQueue()) return running;
  running = withStorageLock('ds-xmas:sync:' + session, async () => {
    let changed = false;
    try {
      await drain(queued(session, bindingId), post, (r, result) => { accepted(r, result); changed = true; }, r => {
        retainRejected(r);
        changed = true;
        onError?.();
      });
    } finally {
      // 部分補送成功也要更新其他分頁。
      if (changed) onChange?.();
    }
  }).catch(error => { if (retryable(error)) disconnected(); })
    .finally(() => { running = undefined; });
  return running;
}
export const canSend = online;
export const hasPendingBoard = () => hasQueue();
