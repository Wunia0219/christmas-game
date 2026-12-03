const toggle = document.querySelector('#toggle');
const dialog = document.querySelector('#confirm');
const error = document.querySelector('#error');
const generate = document.querySelector('#generate');
const release = document.querySelector('#release');
const releaseDialog = document.querySelector('#release-confirm');
const newPassword = document.querySelector('#new-password');
let state;
let busy = false;
let reading = false;
let revision = 0;
const cloudLogin = location.pathname.startsWith('/admin/') ? await import('/admin-login.js') : null;
async function adminHeaders() {
  return cloudLogin ? { Authorization: 'Bearer ' + await cloudLogin.token() } : {};
}
function display(next) {
  if (state?.session !== next.session && dialog.open) dialog.close();
  if (state?.bindingId !== next.bindingId && releaseDialog.open) releaseDialog.close();
  if (next.password || next.passwordVersion !== state?.passwordVersion) {
    newPassword.textContent = next.password || '';
    newPassword.hidden = !next.password;
  }
  state = next;
  document.querySelector('#state').textContent = next.closing ? '活動即將關閉' : next.session ? '活動已開放' : '活動已關閉';
  document.querySelector('#runs').textContent = '進行中的遊戲：' + next.active + ' 局';
  toggle.textContent = next.closing ? '取消預定關閉' : next.session ? '關閉活動' : '開放活動';
  toggle.disabled = busy || !next.passwordVersion;
  generate.disabled = busy;
  release.disabled = busy || !next.bindingId;
  generate.textContent = next.passwordVersion ? '更換活動密碼' : '產生活動密碼';
  document.querySelector('#device-state').textContent = next.bindingId ? '已綁定一台瀏覽器' : '目前尚無裝置綁定';
  document.querySelector('#password-state').textContent = next.passwordVersion
    ? (newPassword.hidden ? '密碼已設定' : '現場密碼')
    : '請先產生密碼';
}
async function refresh() {
  if (busy || reading) return;
  reading = true;
  const before = revision;
  try {
    const response = await fetch('/api/admin', { headers: await adminHeaders(), cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw Error();
    const next = await response.json();
    if (before === revision) display(next);
  } catch {
    if (before === revision) {
      document.querySelector('#state').textContent = cloudLogin && !cloudLogin.signedIn() ? '請用管理員 Google 帳號登入' : '無法讀取管理狀態';
      toggle.disabled = generate.disabled = release.disabled = true;
    }
  } finally { reading = false; }
}
async function change(action) {
  if (busy) return;
  busy = toggle.disabled = generate.disabled = release.disabled = true;
  revision++;
  error.textContent = '';
  let updatedState;
  try {
    const response = await fetch('/api/admin', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...await adminHeaders() },
      body: JSON.stringify({ action, session: state.session, bindingId: state.bindingId }), signal: AbortSignal.timeout(5000),
    });
    const next = await response.json();
    if (next.confirm) {
      if (!dialog.open) dialog.showModal();
    } else if (!response.ok) throw Error(next.error || '更新失敗');
    else dialog.close();
    updatedState = next;
  } catch (err) { error.textContent = err.message; }
  finally {
    busy = false;
    if (updatedState) display(updatedState);
    else await refresh();
  }
}
toggle.onclick = () => change(state.session && !state.closing ? 'close' : 'open');
generate.onclick = () => change('password');
release.onclick = () => releaseDialog.showModal();
document.querySelector('#release-cancel').onclick = () => releaseDialog.close();
document.querySelector('#release-ok').onclick = () => { releaseDialog.close(); void change('release'); };
for (const button of dialog.querySelectorAll('[data-action]')) button.onclick = () => change(button.dataset.action);
document.querySelector('#cancel').onclick = () => dialog.close();
await refresh();
setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
