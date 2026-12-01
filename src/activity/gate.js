import { joinSession, session } from './client.js';

const gate = document.getElementById('activity-gate');
let checking = false;
async function checkActivity() {
  if (checking) return;
  checking = true;
  try {
    const response = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw Error('offline');
    const state = await response.json();
    if (session && session !== state.session) {
      location.replace('/');
      return;
    }
    if (!session && state.session) {
      joinSession(state.session);
      const template = document.getElementById('activity-game');
      template.replaceWith(template.content.cloneNode(true));
      await import('../app.js');
      await import('../lobby/snow.js');
      gate.hidden = true;
    }
  } catch {
    if (session) location.replace('/');
  } finally {
    checking = false;
  }
}
await checkActivity();
setInterval(checkActivity, 1000);
window.addEventListener('pageshow', checkActivity);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void checkActivity(); });
