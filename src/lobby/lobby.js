import { formatPhoneEdit, isPlayerPhone, phoneDigits, skipPhoneSeparator, incompletePhone } from '../shared/phone.js';
import { reducedMotion } from '../shared/motion.js';
import { formatScore } from '../ranking/leaderboard.js';
import { createLobbyRankings } from '../ranking/lobby-rankings.js';
import { registerPlayer, readBoard, hasPendingBoard, checkPlayerField, discardDraft } from '../activity/device-play.js';
import { awardRequired, cleanAwardName } from '../shared/award-name.js';
import { fieldCheck, showField } from '../shared/field-feedback.js';
import { nicknameTaken, checkPlayerName, limitPlayerNameEdit, playerNameLimit } from '../shared/player-name.js';

const phone = document.getElementById('player-phone');
const phoneDialog = document.getElementById('phone-dialog');
const playerPreview = document.getElementById('player-preview');
const phoneHint = document.getElementById('phone-hint');
const phoneStep = document.getElementById('phone-step');
const phoneTitle = document.getElementById('phone-step-title');
const nameTitle = document.getElementById('name-step-title');
const nameStep = document.getElementById('name-step');
const name = document.getElementById('player-name');
const award = document.getElementById('award-name');
const awardStep = document.getElementById('award-step');
const cancel = document.getElementById('cancel-phone');
const alternate = document.getElementById('alternate-login');
let mode = 'phone';
const nameCount = document.getElementById('player-name-count');
const submit = phone.form.querySelector('button[type="submit"]');
const phoneViewport = window.visualViewport;
const repeatClickWindow = 400;
const repeatClickDistance = 16;
const defaultPhoneHint = phoneHint.textContent;
const playerNameHint = '暱稱登記後就不能改了。';
let confirmedPlayer;
let onPhoneConfirmed;
let lastOpeningClick;
let pendingPhone = '';
let lookup;
let composingAward = false;
function watchName(input, field, hintId) {
  const hint = document.getElementById(hintId);
  const show = (message, error) => showField(input, hint, message, error);
  const watcher = fieldCheck({
    read(finished) {
      if (!phoneDialog.open || input.disabled || (field === 'nickname' ? composingName || mode === 'nick-new' : composingAward)) return;
      const value = input.value.trim();
      if (!value) return finished ? {message: field === 'nickname' ? '請輸入暱稱。' : awardRequired, error: true} : null;
      const invalid = field === 'realName' ? !cleanAwardName(value) && '請重新輸入姓名。'
        : mode !== 'lookup' && checkPlayerName(value).error;
      if (invalid) return {message: invalid, error: true};
      return {key: mode + '/' + value, value, entryMode: mode};
    },
    async check({value, entryMode}, signal) {
      const {matched, offline} = await checkPlayerField(field, value, signal);
      if (matched && field === 'realName') return {message: '有其他玩家和你同名。姓名沒打錯就可以繼續。', sameName: true};
      if (matched && entryMode === 'lookup') return {message: '找到這個暱稱了，可以繼續。'};
      if (matched) return {message: nicknameTaken, error: true};
      if (offline) return {message: '目前離線，只能核對這台電腦上的資料。'};
      return {};
    },
    show,
  });
  input.addEventListener('blur', event => {
    // 返回時不要顯示提示，以免按鈕在觸控中移位。
    if (!lookup && input.value.trim() && event.relatedTarget !== cancel && event.relatedTarget !== alternate) watcher.schedule(true);
  });
  return {...watcher, show};
}
const nicknameCheck = watchName(name, 'nickname', 'nickname-feedback');
const awardCheck = watchName(award, 'realName', 'award-feedback');

export function getPlayer() {
  return confirmedPlayer;
}

function renderPlayerPreview() {
  playerPreview.textContent = confirmedPlayer?.name ?? '輸入手機號碼';
  playerPreview.classList.toggle('player-placeholder', !confirmedPlayer);
}

function setPhoneHint(message, isError = false) {
  phoneHint.toggleAttribute('data-error', isError);
  if (phoneHint.textContent !== message) phoneHint.textContent = message;
}

function updatePlayerName() {
  const edit = limitPlayerNameEdit(name.value, name.selectionEnd ?? name.value.length);
  if (edit.value !== name.value) {
    name.value = edit.value;
    name.setSelectionRange(edit.caret, edit.caret);
  }
  nameCount.textContent = `${edit.length}/${playerNameLimit}`;
  const validation = mode === 'lookup' ? { name: name.value.trim() } : checkPlayerName(name.value);
  const error = name.value ? validation.error || '' : '';
  name.setCustomValidity(error);
  return validation;
}

function showPlayerNameHint() {
  updatePlayerName();
  setPhoneHint(mode === 'lookup' ? '玩過的話，輸入上次的暱稱。第一次玩，可以自己取一個。' : playerNameHint);
  nicknameCheck.schedule();
}

function clearPhoneDraft() {
  nicknameCheck.reset();
  awardCheck.reset();
  lastOpeningClick = undefined;
  composingAward = false;
  mode = 'phone';
  cancel.textContent = '取消';
  award.value = '';
  award.readOnly = false;
  award.disabled = awardStep.hidden = true;
  alternate.hidden = alternate.disabled = false;
  alternate.textContent = '忘了手機號碼？改用暱稱';
  nameTitle.textContent = '取個暱稱';
  composingName = false;
  lookup?.abort();
  lookup = undefined;
  onPhoneConfirmed = undefined;
  pendingPhone = '';
  phone.value = '';
  phone.removeAttribute('aria-invalid');
  phone.disabled = phoneStep.hidden = phoneTitle.hidden = false;
  name.value = '';
  updatePlayerName();
  name.disabled = nameStep.hidden = nameTitle.hidden = true;
  phone.required = false;
  phone.readOnly = name.readOnly = submit.disabled = false;
  submit.textContent = '繼續';
  setPhoneHint(defaultPhoneHint);
}

export function clearPlayerPhone() {
  discardDraft(confirmedPlayer);
  confirmedPlayer = undefined;
  clearPhoneDraft();
  renderPlayerPreview();
  if (phoneDialog.open) phoneDialog.close();
}

function placePhoneDialog() {
  if (!phoneDialog.open || !phoneViewport) return;
  phoneDialog.style.setProperty('--phone-view-top', `${phoneViewport.offsetTop}px`);
  phoneDialog.style.setProperty('--phone-view-height', `${phoneViewport.height}px`);
}

export function openPhoneDialog(onConfirmed, openingClick) {
  if (phoneDialog.open) return;
  discardDraft(confirmedPlayer);
  lastOpeningClick = openingClick?.detail > 0 ? openingClick : undefined;
  onPhoneConfirmed = onConfirmed;
  phone.required = Boolean(onConfirmed);
  setPhoneHint(defaultPhoneHint);
  phoneDialog.showModal();
  placePhoneDialog();
  // 在點擊事件內聚焦才能叫出手機鍵盤。
  phone.focus({ preventScroll: true });
}

document.getElementById('edit-phone').addEventListener('click', event => openPhoneDialog(undefined, event));
phoneDialog.addEventListener('click', event => {
  if (!lastOpeningClick || !event.detail || !event.target.closest('button')) return;
  const elapsed = event.timeStamp - lastOpeningClick.timeStamp;
  const distance = Math.hypot(event.clientX - lastOpeningClick.clientX, event.clientY - lastOpeningClick.clientY);
  if (elapsed > repeatClickWindow || distance > repeatClickDistance) return;
  // 連點原本的大廳按鈕時，下一下可能落在剛出現的操作按鈕上。
  lastOpeningClick = event;
  event.preventDefault();
  event.stopPropagation();
}, true);
phoneViewport?.addEventListener('resize', placePhoneDialog);
phoneViewport?.addEventListener('scroll', placePhoneDialog);
window.addEventListener('pagehide', clearPlayerPhone);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) clearPlayerPhone();
});
cancel.addEventListener('click', () => {
  if (mode !== 'nick-new' && mode !== 'phone-new') { phoneDialog.close(); return; }
  const wasNick = mode === 'nick-new', oldName = name.value, oldPhone = phone.value, callback = onPhoneConfirmed;
  clearPhoneDraft();
  onPhoneConfirmed = callback;
  phone.required = Boolean(callback);
  if (wasNick) { alternate.click(); name.value = oldName; showPlayerNameHint(); name.select(); }
  else { phone.value = oldPhone; phone.focus(); phone.select(); }
});
phoneDialog.addEventListener('close', () => {
  if (!phoneDialog.open) clearPhoneDraft();
});
let composingName = false;
alternate.onclick = () => {
  if (lookup) return;
  const callback = onPhoneConfirmed;
  const switchToName = mode === 'phone';
  clearPhoneDraft();
  onPhoneConfirmed = callback;
  phone.required = Boolean(callback);
  if (!switchToName) { phone.focus(); return; }
  mode = 'lookup';
  phone.disabled = phoneStep.hidden = phoneTitle.hidden = true;
  name.required = true;
  name.disabled = nameStep.hidden = nameTitle.hidden = false;
  nameTitle.textContent = '輸入暱稱';
  alternate.textContent = '改用手機號碼';
  showPlayerNameHint();
  name.focus();
};
name.addEventListener('compositionstart', () => { composingName = true; nicknameCheck.reset(); });
name.addEventListener('beforeinput', (event) => {
  if (composingName || event.isComposing || !event.cancelable || event.inputType !== 'insertText' || !event.data) return;
  const { value, selectionStart: start, selectionEnd: end } = name;
  const next = value.slice(0, start) + event.data + value.slice(end);
  if (start === end && limitPlayerNameEdit(next, start + event.data.length).value === value) event.preventDefault();
});
name.addEventListener('input', (event) => {
  if (!composingName && !event.isComposing) showPlayerNameHint();
});
name.addEventListener('compositionend', () => {
  composingName = false;
  showPlayerNameHint();
});
award.addEventListener('compositionstart', () => { composingAward = true; awardCheck.reset(); });
award.addEventListener('compositionend', () => { composingAward = false; awardCheck.schedule(); });
award.addEventListener('input', event => { if (!composingAward && !event.isComposing) awardCheck.schedule(); });
award.addEventListener('invalid', event => {
  event.preventDefault();
  awardCheck.show(awardRequired, true);
  award.focus({ preventScroll: true });
});
name.addEventListener('invalid', (event) => {
  event.preventDefault();
  nicknameCheck.show(updatePlayerName().error || '請輸入暱稱。', true);
  name.focus({ preventScroll: true });
});
phone.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (lookup || composingName || composingAward) return;
  const suffix = phoneDigits(phone.value);
  if (mode === 'phone' && !suffix) {
    confirmedPlayer = undefined;
    renderPlayerPreview();
    phoneDialog.close();
    return;
  }
  const playerPhone = pendingPhone || `09${suffix}`;
  const viaPhone = mode === 'phone' || mode === 'phone-new';
  if (viaPhone && !isPlayerPhone(playerPhone)) return;
  const creating = !award.disabled;
  const playerName = mode === 'phone' ? null : updatePlayerName();
  if (playerName?.error) { name.reportValidity(); return; }
  const data = viaPhone ? { phone: playerPhone } : { loginName: playerName.name };
  if (creating) {
    data.realName = award.value.trim();
    if (!cleanAwardName(data.realName)) { awardCheck.schedule(true); award.focus(); return; }
    if (viaPhone && name.getAttribute('aria-invalid') === 'true') { name.focus(); return; }
    if (viaPhone) data.name = playerName.name;
  }
  const request = new AbortController();
  lookup = request;
  phone.readOnly = name.readOnly = award.readOnly = alternate.disabled = submit.disabled = true;
  try {
    if (creating) {
      const hadNotice = !document.getElementById('award-feedback').hidden;
      const [nick, real] = await Promise.all([viaPhone && nicknameCheck.schedule(true), awardCheck.schedule(true)]);
      if (lookup !== request || !phoneDialog.open || nick?.error || (real?.sameName && !hadNotice)) return;
    }
    const result = await registerPlayer(data, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
    if (lookup !== request || !phoneDialog.open) return;
    if (result.needsName || result.needsRealName) {
      nicknameCheck.reset();
      awardCheck.reset();
      mode = viaPhone ? 'phone-new' : 'nick-new';
      pendingPhone = viaPhone ? playerPhone : '';
      phone.disabled = phoneStep.hidden = phoneTitle.hidden = true;
      nameStep.hidden = nameTitle.hidden = false;
      name.disabled = !viaPhone;
      name.readOnly = award.readOnly = false;
      name.required = true;
      award.disabled = awardStep.hidden = false;
      alternate.hidden = true;
      cancel.textContent = '上一步';
      nameTitle.textContent = viaPhone ? '取個暱稱' : '確認新暱稱';
      updatePlayerName();
      setPhoneHint(viaPhone ? playerNameHint : result.offline ? '這台電腦找不到這個暱稱。新暱稱登記後就不能改了。' : '找不到這個暱稱。新暱稱登記後就不能改了。');
      submit.textContent = onPhoneConfirmed ? '開始遊戲' : '完成';
      (viaPhone ? name : award).focus({ preventScroll: true });
      return;
    }
    confirmedPlayer = { name: result.name, identity: result.identity || { loginName: result.name }, offline: result.offline };
    renderPlayerPreview();
    lobbyRankings.show(result.rankings);
    const startGame = onPhoneConfirmed;
    phoneDialog.close();
    clearPhoneDraft();
    startGame?.();
  } catch (error) {
    if (lookup === request) {
      if (mode === 'phone-new' && error.message.includes('暱稱')) { nicknameCheck.reset(); nicknameCheck.show(error.message, true); }
      else if (creating && error.message.includes('姓名')) { awardCheck.reset(); awardCheck.show(error.message, true); }
      else setPhoneHint(error.message, true);
    }
  } finally {
    if (lookup === request) {
      lookup = undefined;
      phone.readOnly = name.readOnly = award.readOnly = alternate.disabled = submit.disabled = false;
    }
  }
});

function formatPhoneSuffix() {
  const edit = formatPhoneEdit(phone.value, phone.selectionStart, true);
  if (phone.value !== edit.value) {
    phone.value = edit.value;
    phone.setSelectionRange(edit.caret, edit.caret);
  }
}

phone.addEventListener('invalid', (event) => {
  event.preventDefault();
  phone.setAttribute('aria-invalid', 'true');
  setPhoneHint(phone.value ? incompletePhone : '請輸入手機號碼。', true);
  phone.focus({ preventScroll: true });
});
function clearPhoneError() {
  phone.removeAttribute('aria-invalid');
  if (phoneHint.hasAttribute('data-error')) setPhoneHint(defaultPhoneHint);
}

phone.addEventListener('input', (event) => {
  clearPhoneError();
  if (!event.isComposing) formatPhoneSuffix();
});
phone.addEventListener('compositionend', formatPhoneSuffix);

phone.addEventListener('beforeinput', event => skipPhoneSeparator(phone, event));

phone.addEventListener('paste', (event) => {
  if (!event.clipboardData) return;
  event.preventDefault();
  const digits = phoneDigits(event.clipboardData.getData('text/plain'));
  if (isPlayerPhone(digits)) {
    phone.setRangeText(digits.slice(2), 0, phone.value.length, 'end');
  } else if (digits) {
    phone.setRangeText(digits, phone.selectionStart, phone.selectionEnd, 'end');
  }
  if (digits) clearPhoneError();
  formatPhoneSuffix();
});

const scrollWindow = document.getElementById('leaderboard-scroll');
const table = scrollWindow.firstElementChild;
const rows = table.tBodies[0];
const firstScore = document.getElementById('leaderboard-first-score');
const firstPlayer = document.getElementById('leaderboard-first-player');
const firstLabel = document.getElementById('leaderboard-first-label');
const scrollPixelsPerSecond = 22;
const topPauseMs = 500;
const bottomPauseMs = 2000;

let rankingRows = [];
let continuationRows = [];
let animation;
let scrollGeometry;
let lastRankingRows;
function renderLeaderboard(rankings) {
  document.getElementById('leaderboard-caption').textContent = hasPendingBoard() ? '暫估排名' : '排行榜';
  if (lastRankingRows?.length === rankings.length && rankings.every((row, i) => {
    const old = lastRankingRows[i];
    return old.rank === row.rank && old.score === row.score && old.label === row.label && Boolean(old.current) === Boolean(row.current);
  })) return;
  lastRankingRows = rankings.map(({ rank, score, label, current }) => ({ rank, score, label, current }));
  const [first, ...others] = rankings;
  firstLabel.textContent = others[0]?.rank === 1 ? '並列第 1 名' : '榜首';
  firstScore.textContent = first ? formatScore(first.score) : '';
  firstPlayer.textContent = first?.label ?? '還沒有人上榜';
  firstPlayer.parentElement.classList.toggle('leaderboard-current', Boolean(first?.current));
  rankingRows = others.map(({ rank, label, score, current }) => {
    const row = document.createElement('tr');
    if (rank === 2) row.classList.add('leaderboard-silver');
    if (rank === 3) row.classList.add('leaderboard-bronze');
    if (current) row.classList.add('leaderboard-current');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = label;
    row.insertCell().textContent = String(rank).padStart(2, '0');
    row.append(name);
    row.insertCell().textContent = formatScore(score);
    return row;
  });
  continuationRows = [];
  rows.replaceChildren(...rankingRows);
  syncLeaderboardScroll();
}

function showLeaderboardContinuation(count) {
  if (continuationRows.length === count) return;
  for (const row of continuationRows) row.remove();
  continuationRows = rankingRows.slice(0, count).map((row) => {
    const copy = row.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    return copy;
  });
  continuationRows[0]?.setAttribute('data-loop-start', '');
  rows.append(...continuationRows);
}

function syncLeaderboardScroll() {
  const viewport = scrollWindow.getBoundingClientRect().height - table.tHead.getBoundingClientRect().height;
  const start = rankingRows[0]?.getBoundingClientRect().top ?? 0;
  const distance = (rankingRows.at(-1)?.getBoundingClientRect().bottom ?? 0) - start;

  if (viewport <= 0 || distance <= viewport + 1 || reducedMotion.matches) {
    animation?.cancel();
    animation = undefined;
    scrollGeometry = undefined;
    showLeaderboardContinuation(0);
    return;
  }

  // 只接上足以填滿可見區的前幾列，循環重置時會落在同一個畫面。
  const firstFullView = rankingRows.findIndex((row) => row.getBoundingClientRect().bottom - start >= viewport);
  showLeaderboardContinuation(firstFullView + 1);

  const bottomDistance = distance - viewport;
  if (!scrollGeometry || Math.abs(distance - scrollGeometry.distance) > 0.01 ||
    Math.abs(viewport - scrollGeometry.viewport) > 0.01) {
    animation?.cancel();
    scrollGeometry = { distance, viewport };
    const bottomStart = topPauseMs + bottomDistance * 1000 / scrollPixelsPerSecond;
    const duration = topPauseMs + distance * 1000 / scrollPixelsPerSecond + bottomPauseMs;
    const top = 'translateY(0px)';
    const bottom = `translateY(${-bottomDistance}px)`;
    animation = rows.animate([
      { transform: top, offset: 0 },
      { transform: top, offset: topPauseMs / duration },
      { transform: bottom, offset: bottomStart / duration },
      { transform: bottom, offset: (bottomStart + bottomPauseMs) / duration },
      { transform: `translateY(${-distance}px)`, offset: 1 },
    ], { duration, iterations: Infinity });
  }

  if (document.hidden) {
    animation.pause();
  } else if (animation.playState === 'paused') {
    animation.play();
  }
}

document.addEventListener('visibilitychange', syncLeaderboardScroll);
const lobbyView = document.getElementById('lobby-view');
export const lobbyRankings = createLobbyRankings({
  read: readBoard,
  render: renderLeaderboard,
  visible: () => !document.hidden && !lobbyView.hidden,
  channel: typeof BroadcastChannel === 'function' ? new BroadcastChannel('ds-xmas-rankings') : null,
});
document.addEventListener('visibilitychange', () => { void lobbyRankings.refresh(); });
reducedMotion.addEventListener('change', syncLeaderboardScroll);

const leaderboardResize = new ResizeObserver(syncLeaderboardScroll);
leaderboardResize.observe(scrollWindow);
leaderboardResize.observe(table.tHead);
leaderboardResize.observe(rows);
syncLeaderboardScroll();
