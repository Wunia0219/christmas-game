import { activityRequest, joinSession, session } from './client.js';
import { observeStatus, disconnected, hasQueue } from './device-play.js';
import { findFinished } from './pending-score.js';

const gate = document.getElementById('activity-gate');
const title = document.getElementById('gate-title');
const form = document.getElementById('device-unlock');
const input = document.getElementById('device-password');
const note = document.getElementById('gate-note');
const refreshButton = document.getElementById('refresh-gate');
let openSession;
let submitting = false;
let app;
let lobbyLoadFailed = false;
refreshButton.addEventListener('click', () => {
  if (lobbyLoadFailed) location.reload();
  else void checkActivity();
});
function showGate(state) {
  const canUnlock = Boolean(state.session && !state.bound);
  if (state.session !== openSession || !canUnlock) {
    input.value = '';
    note.textContent = '';
  }
  openSession = state.session;
  title.textContent = !state.session ? '活動還沒開放' : state.bound ? '請到活動現場玩' : '啟用現場遊戲';
  form.hidden = !canUnlock;
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitting || !openSession) return;
  submitting = true;
  form.querySelector('button').disabled = true;
  try {
    await activityRequest('unlock', { password: input.value }, {
      activitySession: openSession, redirectOnInvalidSession: false,
    });
    input.value = '';
    // An in-flight poll may still describe the unbound device.
    await checking;
    if (!session) await checkActivity();
  } catch (error) { note.textContent = error.message; }
  finally { submitting = false; form.querySelector('button').disabled = false; }
});
let checking;
let ticksToSkip = 0;
function checkActivity() {
  if (lobbyLoadFailed) return;
  if (!checking) {
    refreshButton.disabled = true;
    checking = refreshActivity().finally(() => {
      checking = undefined;
      refreshButton.disabled = false;
    });
  }
  return checking;
}
async function refreshActivity() {
  let state;
  try {
    const response = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw Error('offline');
    state = await response.json();
  } catch {
    ticksToSkip = 0;
    disconnected();
    if (!session) {
      showGate({ session: null, bound: false });
      title.textContent = '暫時連不上遊戲';
      note.textContent = '';
    }
    return;
  }
  const recovery = state.recoverySession;
  ticksToSkip = state.authorized && !state.closing ? 2 : 0;
  observeStatus(state);
  if (session && (state.session === session || recovery === session)) {
    await app?.syncFinished();
  }
  if (session && recovery === session && app?.hasRecoveringRun()) return;
  if (session && (session !== state.session || !state.authorized)) {
    if (!state.session && await app?.isClosingAfterSettlement()) return;
    location.replace('/');
    return;
  }
  const resume = !session && recovery && (findFinished(recovery) || hasQueue(recovery, state.bindingId));
  if (!state.authorized && !resume) showGate(state);
  if (session || (!resume && (!state.session || !state.authorized))) return;

  joinSession(state.session || recovery);
  form.hidden = true;
  title.textContent = '正在載入大廳…';
  const template = document.getElementById('activity-game');
  try {
    const content = template.content.cloneNode(true);
    const styles = Array.from(content.querySelectorAll('link[rel="stylesheet"]'), link =>
      new Promise((resolve, reject) => {
        link.addEventListener('load', resolve, { once: true });
        link.addEventListener('error', () => reject(Error('無法載入大廳樣式')), { once: true });
      }));
    template.replaceWith(content);
    // 大廳顯示時，版面和操作都要就緒。
    [app] = await Promise.all([import('../app.js'), import('../lobby/snow.js'), ...styles]);
    gate.hidden = true;
    document.getElementById('activity-content').hidden = false;
  } catch (error) {
    console.error('無法載入大廳。', error);
    lobbyLoadFailed = true;
    title.textContent = '暫時無法載入大廳';
    note.textContent = '';
  }
}
await checkActivity();
window.addEventListener('online', () => { void checkActivity(); });
window.addEventListener('offline', disconnected);
setInterval(() => {
  if (!session || document.hidden || navigator.onLine === false) return;
  if (ticksToSkip > 0) ticksToSkip--;
  else void checkActivity();
}, 4000);
window.addEventListener('pageshow', (event) => { if (event.persisted) void checkActivity(); });
document.addEventListener('visibilitychange', () => { if (session && !document.hidden) void checkActivity(); });
