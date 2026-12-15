import { formatAdminPhone, phoneSuffix, phoneConflict, incompletePhone } from '../src/shared/phone.js';
import { bindAdminPhone } from '../src/shared/admin-phone-input.js';
import { fieldCheck, showField } from '../src/shared/field-feedback.js';
import { createNameSearch } from '../src/activity/admin-name-search.js';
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
const dataSearch = document.querySelector('#data-search');
const nameSearch = document.querySelector('#real-name-search');
const dataTable = document.querySelector('#data-table');
const dataRows = dataTable.querySelector('tbody');
const dataRegion = document.querySelector('#data-table-region');
if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('layout-grid')) {
  dataRegion.dataset.layoutGrid = '';
  document.querySelector('#layout-grid-legend').hidden = false;
}
const pagination = document.querySelector('#data-pagination');
const previousPage = document.querySelector('#data-previous');
const nextPage = document.querySelector('#data-next');
const pageStatus = document.querySelector('#data-page');
const number = new Intl.NumberFormat('zh-TW');
const $ = id => document.querySelector('#' + id);
const editor = $('player-editor');
const editorDialog = $('editor-home');
const overview = document.querySelector('.admin-overview');
const recentPanel = $('recent-play');
const recentStatus = $('recent-status');
const recentRows = $('recent-rows');
const recentTable = $('recent-table-region');
const recentRetry = $('recent-retry');
const recentTime = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const compact = globalThis.matchMedia?.('(max-height: 36rem), (max-width: 42rem)');
if (compact) {
  const adapt = () => { overview.open = !compact.matches; };
  adapt();
  compact.addEventListener('change', adapt);
}
let editing;
const editNumber = $('edit-number');
const showNumber = (message, error) => showField(editNumber, $('edit-number-feedback'), message, error);
const contactCheck = fieldCheck({
  read(finished) {
    if (editing?.field !== 'phone') return;
    const suffix = editNumber.value.replaceAll('-', '');
    if (!suffix && !editing.player.phone) return;
    if (!/^\d{8}$/.test(suffix)) return finished ? {message:incompletePhone, error:true} : null;
    const value = '09' + suffix, playerId = editing.player.playerId;
    if (value !== editing.player.phone) return {key:playerId + '/' + value, playerId, value};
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
let dataSummary = '';
let playerRows = [];
let visibleRows = [];
let pages = [];
let page = 0;
const cloudAdmin = location.protocol === 'https:';
const cloudLogin = cloudAdmin ? await import('/admin-login.js').catch(() => null) : null;
let recentConnection;

function stopRecent() {
  recentConnection?.abort();
  recentConnection = undefined;
}

function syncRecent() {
  if (!state || !recentPanel.open) { stopRecent(); return; }
  if (recentConnection) return;
  recentConnection = new AbortController();
  const { signal } = recentConnection;
  recentRows.replaceChildren();
  recentTable.hidden = recentRetry.hidden = true;
  recentStatus.textContent = '正在連線…';
  const update = (rows, cached = false) => {
    if (signal.aborted) return;
    recentStatus.textContent = cached ? '正在同步最新紀錄…' : rows.length ? '' : '目前還沒有完成的遊玩紀錄。';
    recentRows.replaceChildren(...rows.map(({ realName, name, completed, at }) => {
      const row = document.createElement('tr');
      row.insertCell().textContent = realName || '—';
      row.insertCell().textContent = name;
      const time = document.createElement('time');
      time.dateTime = new Date(at).toISOString();
      time.textContent = recentTime.format(at);
      row.insertCell().append(time);
      row.insertCell().textContent = number.format(completed) + ' 局';
      return row;
    }));
    recentTable.hidden = !rows.length;
  };
  const fail = () => {
    if (signal.aborted) return;
    stopRecent();
    recentRows.replaceChildren();
    recentTable.hidden = true;
    recentStatus.textContent = '無法接收最近遊玩紀錄。';
    recentRetry.hidden = false;
  };
  if (cloudLogin) {
    void cloudLogin.watchRecent(state.environment, update, fail, signal).catch(fail);
  } else {
    const events = new EventSource('/api/admin/recent');
    events.onmessage = event => update(JSON.parse(event.data));
    events.onerror = () => { if (!signal.aborted) recentStatus.textContent = '正在重新連線…'; };
    signal.addEventListener('abort', () => events.close(), { once: true });
  }
}

recentPanel.ontoggle = recentRetry.onclick = syncRecent;
globalThis.addEventListener?.('pagehide', stopRecent);
globalThis.addEventListener?.('pageshow', event => { if (event.persisted) syncRecent(); });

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
  recentPanel.hidden = false;
  syncRecent();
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
  readData.disabled = readingData || Boolean(editing);
  document.querySelector('#device-state').textContent = next.bindingId ? '已綁定一台瀏覽器' : '目前尚無裝置綁定';
  document.querySelector('#password-state').textContent = next.passwordVersion
    ? (newPassword.hidden ? '密碼已設定' : '現場密碼')
    : '請先產生密碼';
}
function showUnavailable(message, retry = false) {
  state = undefined;
  document.querySelector('.admin-overview').hidden = true;
  stopRecent();
  if (recentPanel.open) recentRows.replaceChildren();
  recentPanel.open = false;
  recentPanel.hidden = true;
  document.querySelector('.admin-data').hidden = true;
  $('login-gate').hidden = false;
  $('retry-login').hidden = !retry;
  $('login-state').textContent = message;
  newPassword.textContent = '';
  newPassword.hidden = true;
  if (editing) closeCell(false);
  dataAccessRevision++;
  dataTable.hidden = pagination.hidden = dataSearch.hidden = true;
  dataRows.replaceChildren();
  playerRows = [];
  visibleRows = [];
  pages = [];
  dataSummary = dataStatus.textContent = nameSearch.value = '';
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
  if (dataTable.hidden || editing) return;
  const firstVisible = pages[page]?.[0];
  dataRows.replaceChildren(...visibleRows);
  const available = dataRegion.clientHeight - dataTable.tHead.getBoundingClientRect().height - 1;
  let current = [];
  let height = 0;
  pages = [current];
  for (const row of visibleRows) {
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

function applyNameSearch() {
  const matchName = createNameSearch(nameSearch.value);
  visibleRows = [];
  for (const { row, nameCell, realName } of playerRows) {
    const parts = matchName?.(realName);
    if (matchName && !parts) continue;
    if (parts) {
      nameCell.replaceChildren(...parts.map(({ segment, matched }) => {
        if (!matched) return segment;
        const mark = document.createElement('mark');
        mark.textContent = segment;
        return mark;
      }));
    } else nameCell.textContent = realName || '未登記';
    visibleRows.push(row);
  }
  const count = visibleRows.length;
  dataStatus.textContent = matchName
    ? count ? `找到 ${number.format(count)} 位玩家。` : '找不到符合的真實姓名。'
    : dataSummary;
  pages = [];
  page = 0;
  dataTable.hidden = Boolean(matchName) && !count;
  pagination.hidden = !count;
  if (dataTable.hidden) dataRows.replaceChildren();
  else fitDataPages();
}

nameSearch.oninput = applyNameSearch;
nameSearch.oncompositionend = applyNameSearch;

readData.onclick = async () => {
  if (readingData || editing) return;
  const access = dataAccessRevision;
  readingData = readData.disabled = true;
  dataStatus.textContent = '讀取中…';
  dataTable.hidden = pagination.hidden = dataSearch.hidden = true;
  try {
    const response = await fetch('/api/admin/data', { headers: await adminHeaders(), cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.status === 403) { showUnavailable('這個帳號無法查閱玩家資料，請重新登入。'); return; }
    if (!response.ok) throw Error();
    const result = await response.json();
    const { players, totalPlays } = result;
    if (access !== dataAccessRevision) return;
    const assigned = players.reduce((sum, player) => sum + (player.playCount ?? 0), 0);
    const unattributedPlays = result.unattributedPlays ?? Math.max(0, totalPlays - assigned);
    dataSummary = `玩家 ${number.format(players.length)} 人，名單合計遊玩 ${number.format(assigned)} 次。`
      + (unattributedPlays ? `另有 ${number.format(unattributedPlays)} 次舊紀錄無法對應玩家，歷來共 ${number.format(totalPlays)} 次。` : '');
    playerRows = players.map(player => {
      const { rank, realName, name, score } = player;
      const row = document.createElement('tr');
      row.insertCell().textContent = rank;
      const nameCell = row.insertCell();
      row.insertCell().textContent = name;
      row.insertCell().textContent = player.playCount == null ? '—' : number.format(player.playCount);
      row.insertCell().textContent = number.format(score);
      addEditableCell(row, player, 'phone');
      addEditableCell(row, player, 'note');
      return { row, nameCell, realName: realName || '' };
    });
    dataSearch.hidden = false;
    applyNameSearch();
  } catch {
    dataStatus.textContent = '無法讀取玩家資料，請重試。';
  } finally {
    readingData = false;
    readData.disabled = !state;
  }
};
function cellText(player, field) {
  return (field === 'phone' ? formatAdminPhone(player.phone) : player.note) || '—';
}

function addEditableCell(row, player, field) {
  const cell = row.insertCell();
  const trigger = document.createElement('button');
  const label = player.name + '的' + (field === 'phone' ? '手機號碼' : '備註');
  trigger.type = 'button';
  trigger.className = 'cell-value';
  trigger.textContent = cellText(player, field);
  trigger.setAttribute('aria-label', '編輯' + label);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.title = trigger.textContent;
  trigger.onclick = () => {
    if (editing) return;
    const isPhone = field === 'phone';
    const input = isPhone ? editNumber : $('edit-note');
    editing = {player, field, input, trigger};
    $('edit-error').textContent = '';
    editNumber.setCustomValidity('');
    editNumber.disabled = $('phone-controls').hidden = !isPhone;
    $('edit-note').disabled = $('edit-note').hidden = isPhone;
    editNumber.required = isPhone && Boolean(player.phone);
    input.setAttribute('aria-label', label);
    input.value = isPhone ? phoneSuffix(player.phone || '') : player.note || '';
    $('edit-caption').textContent = label;
    editorDialog.showModal();
    positionEditor();
    readData.disabled = previousPage.disabled = nextPage.disabled = true;
    input.focus({preventScroll:true});
  };
  cell.append(trigger);
}

// The dialog is in the browser's top layer, so it never changes the table dimensions.
function positionEditor() {
  if (!editing || !editorDialog.open) return;
  const anchor = editing.trigger.getBoundingClientRect();
  const viewport = globalThis.visualViewport;
  const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  editorDialog.style.maxHeight = Math.max(1, height - 16) + 'px';
  editorDialog.style.maxWidth = Math.max(1, width - 16) + 'px';
  const box = editorDialog.getBoundingClientRect();
  const below = anchor.bottom + 4;
  const y = below + box.height <= top + height - 8 ? below : anchor.top - box.height - 4;
  editorDialog.style.left = Math.max(left + 8, Math.min(anchor.left, left + width - box.width - 8)) + 'px';
  editorDialog.style.top = Math.max(top + 8, Math.min(y, top + height - box.height - 8)) + 'px';
}
new ResizeObserver(positionEditor).observe(editorDialog);
globalThis.addEventListener?.('resize', positionEditor);
globalThis.visualViewport?.addEventListener('resize', positionEditor);
globalThis.visualViewport?.addEventListener('scroll', positionEditor);
editorDialog.oncancel = event => {
  event.preventDefault();
  if (!$('edit-cancel').disabled) closeCell();
};

function draftValue() {
  const {field,input} = editing;
  if (field === 'note') return input.value.trim();
  const suffix = input.value.replaceAll('-', '');
  return suffix ? '09' + suffix : '';
}

function closeCell(restoreFocus = true) {
  const { trigger, player, field } = editing;
  editorDialog.close();
  editing = undefined;
  contactCheck.reset();
  editNumber.value = $('edit-note').value = $('edit-error').textContent = '';
  $('edit-save').disabled = $('edit-cancel').disabled = false;
  editNumber.readOnly = $('edit-note').readOnly = false;
  trigger.textContent = cellText(player, field);
  trigger.title = trigger.textContent;
  readData.disabled = !state || readingData;
  previousPage.disabled = page === 0;
  nextPage.disabled = page + 1 >= pages.length;
  if (restoreFocus) { fitDataPages(); trigger.focus({preventScroll:true}); }
}

$('edit-cancel').onclick = () => closeCell();
editor.onkeydown = event => {
  if (!event.isComposing && event.key === 'Escape' && !$('edit-save').disabled) {
    event.preventDefault();
    closeCell();
  }
};
editor.onsubmit = async event => {
  event.preventDefault();
  if (!editing || $('edit-save').disabled) return;
  const draft = editing;
  const {player,field,input} = draft;
  const value = draftValue();
  if (value === (player[field] || '')) { closeCell(); return; }
  $('edit-error').textContent = '';
  $('edit-save').disabled = $('edit-cancel').disabled = input.readOnly = true;
  try {
    if (field === 'phone') {
      const result = await contactCheck.schedule(true);
      if (editing !== draft || result?.error) return;
    }
    const response = await fetch('/api/admin/player', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...await adminHeaders() },
      body: JSON.stringify({playerId:player.playerId, revision:player.revision, [field]:value}), signal: AbortSignal.timeout(8000) });
    if (response.status === 403) { showUnavailable('請重新登入後再編輯。'); return; }
    const result = await response.json();
    if (!response.ok) throw Error(result.error || '無法儲存，請再試一次。');
    if (editing !== draft) return;
    player[field] = value;
    player.revision++;
    closeCell();
  } catch (err) {
    if (editing === draft) {
      if (err.message === phoneConflict) { contactCheck.reset(); showNumber(err.message, true); }
      else $('edit-error').textContent = err.message;
    }
  } finally {
    if (editing === draft) $('edit-save').disabled = $('edit-cancel').disabled = input.readOnly = false;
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
