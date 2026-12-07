import { formatAdminPhone, phoneSuffix, phoneConflict, incompletePhone } from '../src/shared/phone.js';
import { bindAdminPhone } from '../src/shared/admin-phone-input.js';
import { fieldCheck, showField } from '../src/shared/field-feedback.js';
const toggle = document.querySelector('#toggle');
const dialog = document.querySelector('#confirm');
const error = document.querySelector('#error');
const generate = document.querySelector('#generate');
const release = document.querySelector('#release');
const releaseDialog = document.querySelector('#release-confirm');
const newPassword = document.querySelector('#new-password');
const openHint = document.querySelector('#open-hint');
const refreshStatus = document.querySelector('#refresh-status');
const readData = document.querySelector('#read-data');
const dataStatus = document.querySelector('#data-status');
const dataTable = document.querySelector('#data-table');
const dataRows = dataTable.querySelector('tbody');
const dataRegion = document.querySelector('#data-table-region');
const pagination = document.querySelector('#data-pagination');
const previousPage = document.querySelector('#data-previous');
const nextPage = document.querySelector('#data-next');
const pageStatus = document.querySelector('#data-page');
const number = new Intl.NumberFormat('zh-TW');
const $ = id => document.querySelector('#' + id);
const editor = $('player-details');
let editing;
const editNumber = $('edit-number');
const showNumber = (message, error) => showField(editNumber, $('edit-number-feedback'), message, error);
const contactCheck = fieldCheck({
  read(finished) {
    if (!editing || !editor.open) return;
    const suffix = editNumber.value.replaceAll('-', '');
    if (!suffix && !editing.phone) return;
    if (!/^\d{8}$/.test(suffix)) return finished ? {message:incompletePhone, error:true} : null;
    const value = '09' + suffix, playerId = editing.playerId;
    if (value !== editing.phone) return {key:playerId + '/' + value, playerId, value};
  },
  async check({playerId,value}, signal) {
    const response = await fetch('/api/admin/check-phone', { method:'POST', headers:{'Content-Type':'application/json', ...await adminHeaders()},
      body:JSON.stringify({playerId,value}), signal:AbortSignal.any([signal,AbortSignal.timeout(4000)]) });
    if (!response.ok) throw Error();
    return (await response.json()).matched ? {message:phoneConflict, error:true} : {};
  },
  show: showNumber,
});
bindAdminPhone(editNumber, {changed: () => contactCheck.schedule(), invalid: message => { contactCheck.reset(); showNumber(message, true); }});
editNumber.onblur = event => { if (event.relatedTarget !== $('edit-cancel')) contactCheck.schedule(true); };
let state;
let busy = false;
let pendingRefresh;
let readingData = false;
let dataAccessRevision = 0;
let revision = 0;
let playerRows = [];
let pages = [];
let page = 0;
const cloudAdmin = /^\/admin\/?$/.test(location.pathname) && location.protocol === 'https:';
const cloudLogin = cloudAdmin ? await import('/admin-login.js').catch(() => null) : null;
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
  $('login-gate').hidden = true;
  document.querySelector('.admin-data').hidden = false;
  document.querySelector('.admin-overview').hidden = next.role === 'staff';
  const hasPassword = Boolean(next.passwordVersion);
  cloudLogin?.showAccess(true, next.role);
  document.querySelector('#environment').textContent = next.environment === 'production' ? '正式環境' : '測試環境';
  document.querySelector('#state').textContent = next.closing ? '活動即將關閉' : next.session ? '活動已開放' : '活動已關閉';
  document.querySelector('#runs').textContent = '進行中的遊戲：' + next.active + ' 局';
  if (!hasPassword) toggle.textContent = '產生活動密碼';
  else toggle.textContent = next.closing ? '取消預定關閉' : next.session ? '關閉活動' : '開放活動';
  toggle.disabled = busy;
  openHint.hidden = hasPassword;
  generate.hidden = !hasPassword;
  generate.disabled = busy;
  release.disabled = busy || !next.bindingId;
  readData.disabled = readingData;
  document.querySelector('#device-state').textContent = next.bindingId ? '已綁定一台瀏覽器' : '目前尚無裝置綁定';
  document.querySelector('#password-state').textContent = next.passwordVersion
    ? (newPassword.hidden ? '密碼已設定' : '現場密碼')
    : '請先產生密碼';
}
function showUnavailable(message, retry = false) {
  state = undefined;
  document.querySelector('.admin-overview').hidden = true;
  document.querySelector('.admin-data').hidden = true;
  $('login-gate').hidden = false;
  $('retry-login').hidden = !retry;
  $('login-state').textContent = message;
  newPassword.textContent = '';
  newPassword.hidden = true;
  if (editor.open) editor.close();
  dataAccessRevision++;
  dataTable.hidden = pagination.hidden = true;
  dataRows.replaceChildren();
  playerRows = [];
  pages = [];
  dataStatus.textContent = '';
  document.querySelector('#state').textContent = message;
  toggle.disabled = generate.disabled = release.disabled = readData.disabled = true;
  openHint.hidden = true;
  cloudLogin?.showAccess(false);
}
async function readStatus() {
  if (cloudAdmin && !cloudLogin) {
    showUnavailable('無法載入 Google 登入，請重新整理再試一次。', true);
    return;
  }
  if (cloudLogin && !cloudLogin.signedIn()) {
    showUnavailable('請使用獲授權的 Google 帳號登入。');
    return;
  }
  refreshStatus.disabled = true;
  const before = revision;
  try {
    const response = await fetch('/api/admin', { headers: await adminHeaders(), cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.status === 403) {
      if (before === revision) showUnavailable('這個 Google 帳號沒有管理權限，請切換帳號。');
      return;
    }
    if (!response.ok) throw Error();
    const next = await response.json();
    if (before === revision) display(next);
  } catch {
    if (before === revision) showUnavailable('目前無法讀取活動資料，請再試一次。', true);
  } finally { refreshStatus.disabled = false; }
}
function refresh() {
  if (busy) return;
  pendingRefresh ??= readStatus().finally(() => { pendingRefresh = undefined; });
  return pendingRefresh;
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
  } catch (err) {
    if (err.name === 'TimeoutError') error.textContent = '連線逾時，請確認活動狀態後再試。';
    else if (err instanceof TypeError || err instanceof SyntaxError) error.textContent = '暫時無法更新活動，請再試一次。';
    else error.textContent = err.message;
  }
  finally {
    busy = false;
    if (updatedState) display(updatedState);
    else {
      await pendingRefresh;
      await refresh();
    }
  }
}
function renderDataPage() {
  const pageCount = pages.length;
  dataRows.replaceChildren(...pages[page]);
  pageStatus.textContent = `第 ${page + 1} / ${pageCount} 頁`;
  pagination.toggleAttribute('data-single-page', pageCount <= 1);
  previousPage.disabled = page === 0;
  nextPage.disabled = page + 1 >= pageCount;
  dataRegion.scrollTop = 0;
}

function fitDataPages() {
  if (dataTable.hidden) return;
  const firstVisible = pages[page]?.[0];
  dataRows.replaceChildren(...playerRows);
  const available = dataRegion.clientHeight - dataTable.tHead.getBoundingClientRect().height - 1;
  let current = [];
  let height = 0;
  pages = [current];
  for (const row of playerRows) {
    const rowHeight = row.getBoundingClientRect().height;
    if (current.length && height + rowHeight > available) {
      current = [];
      pages.push(current);
      height = 0;
    }
    current.push(row);
    height += rowHeight;
  }
  page = Math.max(0, pages.findIndex((rows) => rows.includes(firstVisible)));
  renderDataPage();
}

new ResizeObserver(fitDataPages).observe(dataRegion);

previousPage.onclick = () => {
  page--;
  renderDataPage();
};
nextPage.onclick = () => {
  page++;
  renderDataPage();
};

readData.onclick = async () => {
  if (readingData) return;
  const access = dataAccessRevision;
  readingData = readData.disabled = true;
  dataStatus.textContent = '讀取中…';
  dataTable.hidden = true;
  pagination.hidden = true;
  try {
    const response = await fetch('/api/admin/data', { headers: await adminHeaders(), cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.status === 403) { showUnavailable('這個帳號無法查閱玩家資料，請重新登入。'); return; }
    if (!response.ok) throw Error();
    let result = await response.json();
    if (!cloudAdmin && !response.headers.has('X-Activity-Data')) {
      const { actualLocalActivityData } = await import('/src/activity/legacy-local-data.js');
      result = actualLocalActivityData('admin/data', result);
    }
    const { players, totalPlays } = result;
    if (access !== dataAccessRevision) return;
    const assigned = players.reduce((sum, player) => sum + (player.playCount ?? 0), 0);
    const unattributedPlays = result.unattributedPlays ?? Math.max(0, totalPlays - assigned);
    dataStatus.textContent = `玩家 ${number.format(players.length)} 人，名單合計遊玩 ${number.format(assigned)} 次。`
      + (unattributedPlays ? `另有 ${number.format(unattributedPlays)} 次舊紀錄無法對應玩家，歷來共 ${number.format(totalPlays)} 次。` : '');
    if (players.length) {
      playerRows = players.map(player => {
        const { rank, name, phone, score } = player;
        const row = document.createElement('tr');
        for (const value of [rank, name, player.realName || '未登記', formatAdminPhone(phone) || '—', player.playCount == null ? '—' : number.format(player.playCount), number.format(score)]) row.insertCell().textContent = value;
        const edit = document.createElement('button');
        edit.textContent = '編輯';
        edit.setAttribute('aria-label', '編輯' + name + '的玩家資料');
        edit.onclick = () => {
          contactCheck.reset();
          editing = player;
          $('edit-title').textContent = name;
          $('edit-real').textContent = '真實姓名：' + (player.realName || '尚未登記');
          $('edit-number').setCustomValidity('');
          $('edit-number').value = phoneSuffix(player.phone || '');
          $('edit-number').required = Boolean(player.phone);
          $('edit-note').value = player.note || '';
          $('edit-error').textContent = '';
          editor.showModal();
        };
        row.insertCell().append(edit);
        return row;
      });
      pages = [];
      page = 0;
      dataTable.hidden = pagination.hidden = false;
      fitDataPages();
    }
  } catch {
    dataStatus.textContent = '無法讀取玩家資料，請重試。';
  } finally {
    readingData = false;
    readData.disabled = !state;
  }
};
editor.onclose = () => {
  contactCheck.reset();
  editing = undefined;
  $('edit-real').textContent = $('edit-number').value = $('edit-note').value = '';
};
$('edit-cancel').onclick = () => editor.close();
$('player-editor').onsubmit = async event => {
  event.preventDefault();
  if (!editing || $('edit-save').disabled) return;
  const player = editing;
  const patch = { playerId: player.playerId, revision: player.revision };
  const suffix = $('edit-number').value.replaceAll('-', '');
  const phone = suffix ? '09' + suffix : '', note = $('edit-note').value.trim();
  if (phone !== (player.phone || '')) patch.phone = phone;
  if (note !== (player.note || '')) patch.note = note;
  if (Object.keys(patch).length === 2) { editor.close(); return; }
  $('edit-save').disabled = true;
  editNumber.readOnly = $('edit-note').readOnly = true;
  try {
    if ('phone' in patch) {
      const result = await contactCheck.schedule(true);
      if (editing !== player || !editor.open || result?.error || editNumber.value.replaceAll('-', '') !== suffix) return;
    }
    const response = await fetch('/api/admin/player', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await adminHeaders() },
      body: JSON.stringify(patch), signal: AbortSignal.timeout(8000) });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '無法儲存，請再試一次。');
    if (editing === player && editor.open) editor.close();
    if (state) await readData.onclick();
  } catch (err) {
    if (editing === player) {
      if (err.message === phoneConflict) { contactCheck.reset(); showNumber(err.message, true); }
      else $('edit-error').textContent = err.message;
    }
  } finally {
    $('edit-save').disabled = false;
    editNumber.readOnly = $('edit-note').readOnly = false;
  }
};
$('retry-login').onclick = () => cloudAdmin && !cloudLogin ? location.reload() : refresh();
refreshStatus.onclick = cloudAdmin && !cloudLogin ? () => location.reload() : refresh;
toggle.onclick = () => change(!state.passwordVersion ? 'password' : state.session && !state.closing ? 'close' : 'open');
generate.onclick = () => change('password');
release.onclick = () => releaseDialog.showModal();
document.querySelector('#release-cancel').onclick = () => releaseDialog.close();
document.querySelector('#release-ok').onclick = () => { releaseDialog.close(); void change('release'); };
for (const button of dialog.querySelectorAll('[data-action]')) button.onclick = () => change(button.dataset.action);
document.querySelector('#cancel').onclick = () => dialog.close();
await refresh();
