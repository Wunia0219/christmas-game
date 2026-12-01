const toggle = document.querySelector('#toggle');
const dialog = document.querySelector('#confirm');
const error = document.querySelector('#error');
let state;
let busy = false;
let reading = false;
let revision = 0;
function display(next) {
  if (state?.session !== next.session && dialog.open) dialog.close();
  state = next;
  document.querySelector('#state').textContent = next.closing ? '活動即將關閉' : next.session ? '活動已開放' : '活動已關閉';
  document.querySelector('#runs').textContent = '進行中的遊戲：' + next.active + ' 局';
  toggle.textContent = next.closing ? '取消預定關閉' : next.session ? '關閉活動' : '開放活動';
  toggle.disabled = busy;
}
async function refresh() {
  if (busy || reading) return;
  reading = true;
  const before = revision;
  try {
    const response = await fetch('/api/admin', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw Error();
    const next = await response.json();
    if (before === revision) display(next);
  } catch {
    if (before === revision) {
      document.querySelector('#state').textContent = '管理服務連線中斷';
      toggle.disabled = true;
    }
  } finally { reading = false; }
}
async function change(action) {
  if (busy) return;
  busy = toggle.disabled = true;
  revision++;
  error.textContent = '';
  try {
    const response = await fetch('/api/admin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, session: state.session }), signal: AbortSignal.timeout(5000),
    });
    const next = await response.json();
    if (next.confirm) {
      if (!dialog.open) dialog.showModal();
    } else if (!response.ok) throw Error(next.error || '更新失敗');
    else dialog.close();
    display(next);
  } catch (err) { error.textContent = err.message; }
  finally { busy = false; await refresh(); }
}
toggle.onclick = () => change(state.session && !state.closing ? 'close' : 'open');
for (const button of dialog.querySelectorAll('[data-action]')) button.onclick = () => change(button.dataset.action);
document.querySelector('#cancel').onclick = () => dialog.close();
await refresh();
setInterval(refresh, 1000);
