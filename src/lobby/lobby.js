import { reducedMotion } from '../shared/motion.js';
import { formatScore, isPlayerPhone } from '../ranking/leaderboard.js';
import { createLobbyRankings } from '../ranking/lobby-rankings.js';
import { registerPlayer, readBoard, hasPendingBoard } from '../activity/device-play.js';
import { checkPlayerName, limitPlayerNameEdit, playerNameLimit } from '../shared/player-name.js';

const phone = document.getElementById('player-phone');
const phoneDialog = document.getElementById('phone-dialog');
const playerPreview = document.getElementById('player-preview');
const phoneHint = document.getElementById('phone-hint');
const phoneStep = document.getElementById('phone-step');
const phoneTitle = document.getElementById('phone-step-title');
const nameTitle = document.getElementById('name-step-title');
const nameStep = document.getElementById('name-step');
const name = document.getElementById('player-name');
const nameCount = document.getElementById('player-name-count');
const submit = phone.form.querySelector('button[type="submit"]');
const phoneViewport = window.visualViewport;
const defaultPhoneHint = phoneHint.textContent;
const playerNameHint = '排行榜上會顯示這個暱稱。';
const phoneDigits = (value) => value.normalize('NFKC').replace(/\D/g, '');
const formatPhoneDigits = (digits) => [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 8)].filter(Boolean).join('-');
let confirmedPlayer;
let onPhoneConfirmed;
let pendingPhone = '';
let lookup;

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
  const validation = checkPlayerName(name.value);
  const error = name.value ? validation.error : '';
  nameCount.textContent = `${edit.length} / ${playerNameLimit}`;
  name.setCustomValidity(error);
  if (error) name.setAttribute('aria-invalid', 'true');
  else name.removeAttribute('aria-invalid');
  return validation;
}

function showPlayerNameHint() {
  const { error } = updatePlayerName();
  if (name.value && error) setPhoneHint(error, true);
  else setPhoneHint(playerNameHint);
}

function clearPhoneDraft() {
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

export function openPhoneDialog(onConfirmed) {
  if (phoneDialog.open) return;
  onPhoneConfirmed = onConfirmed;
  phone.required = Boolean(onConfirmed);
  setPhoneHint(defaultPhoneHint);
  phoneDialog.showModal();
  placePhoneDialog();
  // 在點擊事件內聚焦才能叫出手機鍵盤。
  phone.focus({ preventScroll: true });
}

document.getElementById('edit-phone').addEventListener('click', () => openPhoneDialog());
phoneViewport?.addEventListener('resize', placePhoneDialog);
phoneViewport?.addEventListener('scroll', placePhoneDialog);
window.addEventListener('pagehide', clearPlayerPhone);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) clearPlayerPhone();
});
document.getElementById('cancel-phone').addEventListener('click', () => phoneDialog.close());
phoneDialog.addEventListener('close', () => {
  if (!phoneDialog.open) clearPhoneDraft();
});
let composingName = false;
name.addEventListener('compositionstart', () => { composingName = true; });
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
name.addEventListener('invalid', (event) => {
  event.preventDefault();
  setPhoneHint(updatePlayerName().error, true);
  name.setAttribute('aria-invalid', 'true');
  name.focus({ preventScroll: true });
});
phone.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (lookup || composingName) return;
  const suffix = phoneDigits(phone.value);
  if (!pendingPhone && !suffix) {
    confirmedPlayer = undefined;
    renderPlayerPreview();
    phoneDialog.close();
    return;
  }
  const playerPhone = pendingPhone || `09${suffix}`;
  if (!isPlayerPhone(playerPhone)) return;
  const playerName = pendingPhone ? updatePlayerName() : null;
  if (playerName?.error) {
    name.reportValidity();
    return;
  }
  const request = new AbortController();
  lookup = request;
  phone.readOnly = name.readOnly = submit.disabled = true;
  try {
    const data = playerName ? { phone: playerPhone, name: playerName.name } : { phone: playerPhone };
    const result = await registerPlayer(data, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
    if (lookup !== request || !phoneDialog.open) return;
    if (result.needsName) {
      pendingPhone = playerPhone;
      phone.disabled = phoneStep.hidden = phoneTitle.hidden = true;
      name.disabled = nameStep.hidden = nameTitle.hidden = false;
      name.required = true;
      showPlayerNameHint();
      submit.textContent = onPhoneConfirmed ? '開始遊戲' : '完成';
      name.focus({ preventScroll: true });
      return;
    }
    confirmedPlayer = { phone: playerPhone, name: result.name, offline: result.offline };
    renderPlayerPreview();
    lobbyRankings.show(result.rankings);
    if (playerName) lobbyRankings.notify();
    const startGame = onPhoneConfirmed;
    phoneDialog.close();
    clearPhoneDraft();
    startGame?.();
  } catch (error) {
    if (lookup === request) setPhoneHint(error.message, true);
  } finally {
    if (lookup === request) {
      lookup = undefined;
      phone.readOnly = name.readOnly = submit.disabled = false;
    }
  }
});

function formatPhoneSuffix() {
  const { value, selectionStart } = phone;
  const enteredDigits = phoneDigits(value);
  const prefixLength = isPlayerPhone(enteredDigits) ? 2 : 0;
  // 保留開頭 09，等十碼輸完再移除。
  const digits = enteredDigits.slice(prefixLength, enteredDigits.startsWith('09') ? 10 : 8);
  const formatted = formatPhoneDigits(digits) + digits.slice(8);
  if (value === formatted) return;

  const enteredBeforeCaret = phoneDigits(value.slice(0, selectionStart)).length - prefixLength;
  const digitsBeforeCaret = Math.max(0, Math.min(enteredBeforeCaret, digits.length));
  const caret = digitsBeforeCaret + Number(digitsBeforeCaret > 2) + Number(digitsBeforeCaret > 5);
  phone.value = formatted;
  phone.setSelectionRange(caret, caret);
}

phone.addEventListener('invalid', (event) => {
  event.preventDefault();
  phone.setAttribute('aria-invalid', 'true');
  setPhoneHint(phone.value ? '請輸入手機號碼的後 8 碼。' : '請輸入手機號碼。', true);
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

phone.addEventListener('beforeinput', (event) => {
  const { value, selectionStart, selectionEnd } = phone;
  if (!event.cancelable || event.isComposing || selectionStart !== selectionEnd) return;

  // 刪除時跳過自動插入的連字號。
  if (event.inputType === 'deleteContentBackward' && value[selectionStart - 1] === '-') {
    phone.setSelectionRange(selectionStart - 2, selectionStart);
  } else if (event.inputType === 'deleteContentForward' && value[selectionStart] === '-') {
    phone.setSelectionRange(selectionStart, selectionStart + 2);
  }
});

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
