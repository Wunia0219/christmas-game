import { activityRequest, session } from './client.js';
import { acknowledge, drain, enqueue, offlineProfile, project, queued } from './outbox.js';
import { sealPhone, unsealPhone } from './device-contact.js';
import { withStorageLock } from '../shared/storage-lock.js';

let authorized = false, bindingId, accepting = false, reachable = true, running;
let confirmed = [], lastTotal;
const scopeOf = r => [r.session, r.bindingId, r.id].join(':');
const profiles = new Map();
export function observeStatus(state) {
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
    const { rankings, totalPlays } = await activityRequest('board');
    if (!safeRecords().length) lastTotal = totalPlays;
    acceptBoard(rankings);
    return pendingBoard();
  } catch (error) {
    if (!retryable(error)) throw error;
    disconnected();
    return pendingBoard();
  }
}
export async function registerPlayer(data, options) {
  if (online()) {
    try {
      const result = await activityRequest('register', data, options);
      if (result.name) profiles.set(data.phone, result.name);
      acceptBoard(result.rankings);
      return result;
    } catch (error) {
      if (!retryable(error) || options.signal.aborted && options.signal.reason?.name === 'AbortError') throw error;
      disconnected();
    }
  }
  if (!accepting) throw Error('等網路恢復就能開始玩。');
  const buffered = safeRecords();
  if (!profiles.has(data.phone)) {
    for (const r of buffered) {
      if (r.contact) profiles.set(await unsealPhone(r.contact, scopeOf(r)), r.name);
    }
  }
  const result = offlineProfile(data.phone, data.name, profiles, buffered, confirmed);
  if (result.name) profiles.set(data.phone, result.name);
  return { ...result, offline: true };
}
export async function openRun(player) {
  if (online() && !player.offline) {
    try {
      const opened = await activityRequest('start', { phone: player.phone, bindingId });
      lastTotal = opened.totalPlays;
      return { ...opened, name: player.name, bindingId };
    } catch (error) {
      if (!retryable(error)) throw error;
      disconnected();
    }
  }
  if (!accepting) throw Error('等網路恢復就能開始玩。');
  // Do not accept an offline player if the device cannot retain the finished game.
  const id = 'offline-' + crypto.randomUUID();
  let contact;
  try { contact = await sealPhone(player.phone, scopeOf({ session, bindingId, id }));
    localStorage.setItem('ds-xmas:probe', '1'); localStorage.removeItem('ds-xmas:probe'); }
  catch { throw Error('這台裝置存不了成績，請等網路恢復再玩。'); }
  return { id, bindingId, contact, name: player.name,
    totalPlays: lastTotal == null ? 0 : lastTotal + safeRecords().filter(r => r.score > 0).length, offline: true };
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
    try { data.phone = await unsealPhone(contact, scopeOf(record)); }
    catch { throw Object.assign(Error('找不到這筆成績的玩家資料，請找工作人員。'), { status: 422 }); }
  }
  const result = await activityRequest('settle-device', data, { activitySession: record.session, redirectOnInvalidSession: false });
  if (contact) profiles.set(data.phone, result.current.label);
  return result;
}
export function accepted(record, result) {
  try { acknowledge(record); } catch { /* Already credited. Replaying this ID is harmless. */ }
  confirmed = result.rankings;
  lastTotal = result.totalPlays;
}
export function retainRejected(record) {
  enqueue({ ...record, blocked: true });
}
export function flush(onChange, onError) {
  if (!online() || running || !bindingId || !safeRecords().length) return running;
  running = withStorageLock('ds-xmas:sync:' + session, async () => {
    await drain(records(), post, (r, result) => { accepted(r, result); onChange?.(); }, r => {
      retainRejected(r);
      onError?.();
    });
  }).catch(error => { if (retryable(error)) disconnected(); })
    .finally(() => { running = undefined; });
  return running;
}
export const canSend = online;
export const hasPendingBoard = () => hasQueue(session, bindingId);
