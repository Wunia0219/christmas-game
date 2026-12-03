import { reducedMotion } from '../shared/motion.js';
import { formatScore, isPlayerPhone } from '../ranking/leaderboard.js';
import { activityRequest } from '../activity/client.js';

const phone = document.getElementById('player-phone');
const phoneDialog = document.getElementById('phone-dialog');
const phonePreview = document.getElementById('phone-preview');
const phoneHint = document.getElementById('phone-hint');
const phoneStep = document.getElementById('phone-step');
const phoneTitle = document.getElementById('phone-step-title');
const nameTitle = document.getElementById('name-step-title');
const name = document.getElementById('player-name');
const submit = phone.form.querySelector('button[type="submit"]');
const phoneViewport = window.visualViewport;
const defaultPhoneHint = phoneHint.textContent;
const phoneDigits = (value) => value.normalize('NFKC').replace(/\D/g, '');
const formatPhoneDigits = (digits) => [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 8)].filter(Boolean).join('-');
let confirmedPhone = '';
let onPhoneConfirmed;
let pendingPhone = '';
let lookup;

export function getPlayerPhone() {
  return confirmedPhone;
}

function renderPhonePreview() {
  phonePreview.textContent = confirmedPhone ? formatPhoneDigits(confirmedPhone.slice(2)) : phone.placeholder;
  phonePreview.classList.toggle('phone-placeholder', !confirmedPhone);
}

function clearPhoneDraft() {
  lookup?.abort();
  lookup = undefined;
  onPhoneConfirmed = undefined;
  pendingPhone = '';
  phone.value = '';
  phone.disabled = phoneStep.hidden = phoneTitle.hidden = false;
  name.value = '';
  name.disabled = name.hidden = nameTitle.hidden = true;
  phone.required = false;
  phone.readOnly = name.readOnly = submit.disabled = false;
  phoneHint.textContent = defaultPhoneHint;
}

export function clearPlayerPhone() {
  confirmedPhone = '';
  clearPhoneDraft();
  renderPhonePreview();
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
  phone.value = formatPhoneDigits(confirmedPhone.slice(2));
  phone.required = Boolean(onConfirmed);
  phoneHint.textContent = onConfirmed ? '請先填寫手機號碼，再開始遊戲。' : defaultPhoneHint;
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
phone.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (lookup) return;
  const suffix = phoneDigits(phone.value);
  if (!pendingPhone && !suffix) {
    confirmedPhone = '';
    renderPhonePreview();
    phoneDialog.close();
    return;
  }
  const playerPhone = pendingPhone || `09${suffix}`;
  if (!isPlayerPhone(playerPhone)) return;
  const request = new AbortController();
  lookup = request;
  phone.readOnly = name.readOnly = submit.disabled = true;
  try {
    const data = pendingPhone ? { phone: playerPhone, name: name.value } : { phone: playerPhone };
    const result = await activityRequest('register', data, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
    if (lookup !== request || !phoneDialog.open) return;
    if (result.needsName) {
      pendingPhone = playerPhone;
      phone.disabled = phoneStep.hidden = phoneTitle.hidden = true;
      name.disabled = name.hidden = nameTitle.hidden = false;
      name.required = true;
      phoneHint.textContent = '名稱會顯示在排行榜。';
      name.focus({ preventScroll: true });
      return;
    }
    confirmedPhone = playerPhone;
    renderPhonePreview();
    renderLeaderboard(result.rankings);
    const startGame = onPhoneConfirmed;
    phoneDialog.close();
    clearPhoneDraft();
    startGame?.();
  } catch (error) {
    if (lookup === request) phoneHint.textContent = error.name === 'TimeoutError' ? '連線逾時，請重試。' : error.message;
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

phone.addEventListener('input', (event) => {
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
  formatPhoneSuffix();
});

const scrollWindow = document.getElementById('leaderboard-scroll');
const table = scrollWindow.firstElementChild;
const rows = table.tBodies[0];
const firstScore = document.getElementById('leaderboard-first-score');
const firstPlayer = document.getElementById('leaderboard-first-player');
const scrollPixelsPerSecond = 22;
const topPauseMs = 500;
const bottomPauseMs = 2000;

let animation;
let animatedDistance;
export function renderLeaderboard(rankings) {
  const [first, ...others] = rankings;
  firstScore.textContent = first ? formatScore(first.score) : '';
  firstPlayer.textContent = first?.label ?? '尚無玩家';
  firstPlayer.parentElement.classList.toggle('leaderboard-current', Boolean(first?.current));
  rows.replaceChildren(...others.map(({ rank, label, score, current }) => {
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
  }));
}

function syncLeaderboardScroll() {
  const viewport = scrollWindow.clientHeight;
  const distance = table.tHead.offsetHeight + rows.offsetHeight - viewport;

  if (!viewport || distance <= 0 || reducedMotion.matches) {
    animation?.cancel();
    animation = undefined;
    animatedDistance = undefined;
    return;
  }

  if (distance !== animatedDistance) {
    animation?.cancel();
    animatedDistance = distance;
    const travelMs = distance * 1000 / scrollPixelsPerSecond;
    const bottomStart = topPauseMs + travelMs;
    const duration = bottomStart + bottomPauseMs;
    const top = 'translateY(0px)';
    const bottom = `translateY(${-distance}px)`;
    animation = rows.animate([
      { transform: top, offset: 0 },
      { transform: top, offset: topPauseMs / duration },
      { transform: bottom, offset: bottomStart / duration },
      { transform: bottom, offset: 1 },
    ], { duration, iterations: Infinity });
  }

  if (document.hidden) {
    animation.pause();
  } else if (animation.playState === 'paused') {
    animation.play();
  }
}

document.addEventListener('visibilitychange', syncLeaderboardScroll);
reducedMotion.addEventListener('change', syncLeaderboardScroll);

const leaderboardResize = new ResizeObserver(syncLeaderboardScroll);
leaderboardResize.observe(scrollWindow);
leaderboardResize.observe(table.tHead);
leaderboardResize.observe(rows);
syncLeaderboardScroll();
