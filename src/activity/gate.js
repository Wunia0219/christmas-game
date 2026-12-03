import { joinSession, session } from './client.js';

const gate = document.getElementById('activity-gate');
const title = document.getElementById('gate-title');
const form = document.getElementById('device-unlock');
const input = document.getElementById('device-password');
const note = document.getElementById('gate-note');
document.getElementById('refresh-gate').addEventListener('click', () => location.reload());
let openSession;
let submitting = false;
function showGate(state) {
  const canUnlock = Boolean(state.session && !state.bound);
  if (state.session !== openSession || !canUnlock) {
    input.value = '';
    note.textContent = state.bound ? '請到現場裝置遊玩。' : '';
  }
  openSession = state.session;
  title.textContent = !state.session ? '活動尚未開放' : state.bound ? '已有現場裝置' : '現場裝置啟用';
  form.hidden = !canUnlock;
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitting || !openSession) return;
  submitting = true;
  form.querySelector('button').disabled = true;
  try {
    const response = await fetch('/api/unlock', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Activity-Session': openSession },
      body: JSON.stringify({ password: input.value }), signal: AbortSignal.timeout(5000),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    input.value = '';
    // An in-flight poll may still describe the unbound device.
    await checking;
    if (!session) await checkActivity();
  } catch (error) { note.textContent = error.message; }
  finally { submitting = false; form.querySelector('button').disabled = false; }
});
let checking;
function checkActivity() {
  checking ??= refreshActivity().finally(() => { checking = undefined; });
  return checking;
}
async function refreshActivity() {
  let state;
  try {
    const response = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw Error('offline');
    state = await response.json();
  } catch {
    if (!session) {
      showGate({ session: null, bound: false });
      note.textContent = '連線中斷，請重新整理。';
    }
    return;
  }
  if (session && (session !== state.session || !state.authorized)) {
    location.replace('/');
    return;
  }
  if (!state.authorized) showGate(state);
  if (session || !state.session || !state.authorized) return;

  joinSession(state.session);
  form.hidden = true;
  title.textContent = '正在載入大廳…';
  const template = document.getElementById('activity-game');
  template.replaceWith(template.content.cloneNode(true));
  try {
    // Keep the lobby hidden until its click handlers are attached.
    await import('../app.js');
    await import('../lobby/snow.js');
    gate.hidden = true;
    document.getElementById('activity-content').hidden = false;
  } catch {
    location.replace('/');
  }
}
await checkActivity();
setInterval(() => { if (session && !document.hidden) void checkActivity(); }, 4000);
window.addEventListener('pageshow', (event) => { if (event.persisted) void checkActivity(); });
document.addEventListener('visibilitychange', () => { if (session && !document.hidden) void checkActivity(); });
