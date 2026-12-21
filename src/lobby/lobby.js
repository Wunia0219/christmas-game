import { reducedMotion } from '../shared/motion.js';
import { formatScore } from '../ranking/leaderboard.js';
import { createLobbyRankings } from '../ranking/lobby-rankings.js';
import { registerPlayer, readBoard, hasPendingBoard, checkPlayerField, discardDraft } from '../activity/device-play.js';
import { awardRequired, cleanAwardName } from '../shared/award-name.js';
import { fieldCheck, showField } from '../shared/field-feedback.js';
import { playLimitReminder } from '../shared/play-limit.js';

const playerDialog = document.getElementById('player-dialog');
const playerPreview = document.getElementById('player-preview');
const activityError = document.getElementById('activity-error');
const loginHint = document.getElementById('login-hint');
const nameTitle = document.getElementById('name-step-title');
const name = document.getElementById('player-name');
const award = document.getElementById('award-name');
const awardStep = document.getElementById('award-step');
const cancel = document.getElementById('cancel-player');
const submit = name.form.querySelector('button[type="submit"]');
const viewport = window.visualViewport;
const repeatClickWindow = 400;
const repeatClickDistance = 16;
const defaultHint = loginHint.textContent;
let confirmedPlayer;
let onPlayerConfirmed;
let lastOpeningClick;
let lookup;
let creating = false;
let composingName = false;
let composingAward = false;

function watchField(input, field, hintId) {
  const hint = document.getElementById(hintId);
  const show = (message, error) => showField(input, hint, message, error);
  const watcher = fieldCheck({
    read(finished) {
      const isNickname = field === 'nickname';
      if (!playerDialog.open || (isNickname ? creating || composingName : !creating || composingAward)) return;
      const value = input.value.trim();
      if (!value) return finished ? { message: isNickname ? '請輸入暱稱。' : awardRequired, error: true } : null;
      if (!isNickname && !cleanAwardName(value)) return { message: '請重新輸入姓名。', error: true };
      return { key: value, value };
    },
    async check({ value }, signal) {
      const { matched, offline } = await checkPlayerField(field, value, signal);
      if (matched) return field === 'nickname'
        ? { message: '找到這個暱稱了！請確認是你自己的暱稱。' }
        : { message: '有人和你同名。確認姓名沒打錯，就可以繼續。', sameName: true };
      return offline ? { message: '目前離線，只能核對這台電腦上的資料。' } : {};
    },
    show,
  });
  input.addEventListener('blur', event => {
    if (!lookup && input.value.trim() && event.relatedTarget !== cancel) watcher.schedule(true);
  });
  return { ...watcher, show };
}
const nicknameCheck = watchField(name, 'nickname', 'nickname-feedback');
const awardCheck = watchField(award, 'realName', 'award-feedback');

export function getPlayer() {
  return confirmedPlayer;
}

function renderPlayerPreview() {
  playerPreview.textContent = confirmedPlayer?.name ?? '輸入暱稱';
  playerPreview.classList.toggle('player-placeholder', !confirmedPlayer);
}

function setLoginHint(message, isError = false) {
  loginHint.toggleAttribute('data-error', isError);
  if (loginHint.textContent !== message) loginHint.textContent = message;
}

function showNicknameStep() {
  nicknameCheck.reset();
  awardCheck.reset();
  creating = false;
  name.readOnly = false;
  nameTitle.textContent = '輸入暱稱';
  award.disabled = awardStep.hidden = true;
  award.value = '';
  cancel.textContent = '取消';
  submit.textContent = '繼續';
  setLoginHint(defaultHint);
}

function clearLoginDraft() {
  lookup?.abort();
  lookup = lastOpeningClick = onPlayerConfirmed = undefined;
  composingName = composingAward = false;
  name.value = '';
  award.readOnly = submit.disabled = false;
  showNicknameStep();
}

export function clearPlayer() {
  discardDraft(confirmedPlayer);
  confirmedPlayer = undefined;
  clearLoginDraft();
  renderPlayerPreview();
  if (playerDialog.open) playerDialog.close();
}

function placePlayerDialog() {
  if (!playerDialog.open || !viewport) return;
  playerDialog.style.setProperty('--login-view-top', viewport.offsetTop + 'px');
  playerDialog.style.setProperty('--login-view-height', viewport.height + 'px');
}

export function openPlayerDialog(onConfirmed, openingClick) {
  if (playerDialog.open) return;
  discardDraft(confirmedPlayer);
  lastOpeningClick = openingClick?.detail > 0 ? openingClick : undefined;
  onPlayerConfirmed = onConfirmed;
  playerDialog.showModal();
  placePlayerDialog();
  name.focus({ preventScroll: true });
}

document.getElementById('edit-player').addEventListener('click', event => openPlayerDialog(undefined, event));
playerDialog.addEventListener('click', event => {
  if (!lastOpeningClick || !event.detail || !event.target.closest('button')) return;
  const elapsed = event.timeStamp - lastOpeningClick.timeStamp;
  const distance = Math.hypot(event.clientX - lastOpeningClick.clientX, event.clientY - lastOpeningClick.clientY);
  if (elapsed > repeatClickWindow || distance > repeatClickDistance) return;
  // 連點原本的大廳按鈕時，下一下可能落在剛出現的操作按鈕上。
  lastOpeningClick = event;
  event.preventDefault();
  event.stopPropagation();
}, true);
viewport?.addEventListener('resize', placePlayerDialog);
viewport?.addEventListener('scroll', placePlayerDialog);
window.addEventListener('pagehide', clearPlayer);
window.addEventListener('pageshow', event => { if (event.persisted) clearPlayer(); });

cancel.addEventListener('click', () => {
  if (!creating) { playerDialog.close(); return; }
  lookup?.abort();
  lookup = undefined;
  award.readOnly = submit.disabled = false;
  showNicknameStep();
  name.select();
  name.focus({ preventScroll: true });
});
playerDialog.addEventListener('close', () => {
  if (!playerDialog.open) clearLoginDraft();
});
function updateNickname() {
  setLoginHint(defaultHint);
  nicknameCheck.schedule();
}
name.addEventListener('compositionstart', () => { composingName = true; nicknameCheck.reset(); });
name.addEventListener('input', event => {
  if (!composingName && !event.isComposing) updateNickname();
});
name.addEventListener('compositionend', () => {
  composingName = false;
  updateNickname();
});
award.addEventListener('compositionstart', () => { composingAward = true; awardCheck.reset(); });
award.addEventListener('compositionend', () => { composingAward = false; awardCheck.schedule(); });
award.addEventListener('input', event => { if (!composingAward && !event.isComposing) awardCheck.schedule(); });
for (const [input, watcher, message] of [[name, nicknameCheck, '請輸入暱稱。'], [award, awardCheck, awardRequired]]) {
  input.addEventListener('invalid', event => {
    event.preventDefault();
    watcher.show(message, true);
    input.focus({ preventScroll: true });
  });
}

name.form.addEventListener('submit', async event => {
  event.preventDefault();
  if (lookup || composingName || composingAward) return;
  const data = { loginName: name.value.trim() };
  if (!data.loginName) { nicknameCheck.show('請輸入暱稱。', true); name.focus(); return; }
  if (creating) {
    data.realName = award.value.trim();
    if (!cleanAwardName(data.realName)) { awardCheck.schedule(true); award.focus(); return; }
  }
  const request = new AbortController();
  lookup = request;
  name.readOnly = award.readOnly = submit.disabled = true;
  try {
    if (creating) {
      const hadNotice = !document.getElementById('award-feedback').hidden;
      const real = await awardCheck.schedule(true);
      if (lookup !== request || !playerDialog.open || real?.error || (real?.sameName && !hadNotice)) return;
    }
    const result = await registerPlayer(data, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    });
    if (lookup !== request || !playerDialog.open) return;
    if (result.needsRealName) {
      nicknameCheck.reset();
      awardCheck.reset();
      creating = true;
      award.disabled = awardStep.hidden = false;
      award.readOnly = false;
      cancel.textContent = '上一步';
      nameTitle.textContent = '確認新暱稱';
      setLoginHint((result.offline ? '這台電腦找不到這個暱稱。' : '這是新暱稱。') + '登記後就不能改了，請再看一次有沒有打錯。');
      submit.textContent = Object.hasOwn(result, 'playLimit') ? '完成登記' : onPlayerConfirmed ? '開始遊戲' : '完成';
      award.focus({ preventScroll: true });
      return;
    }
    confirmedPlayer = { name: result.name, identity: result.identity || { loginName: result.name }, offline: result.offline };
    renderPlayerPreview();
    lobbyRankings.show(result.rankings);
    const startGame = onPlayerConfirmed;
    const needsTopUp = result.playLimit !== undefined && result.usedPlays >= result.playLimit;
    playerDialog.close();
    clearLoginDraft();
    activityError.textContent = needsTopUp ? playLimitReminder : '';
    if (!needsTopUp) startGame?.();
  } catch (error) {
    if (lookup === request && playerDialog.open) {
      if (creating && error.message.includes('姓名')) { awardCheck.reset(); awardCheck.show(error.message, true); }
      else setLoginHint(error.message, true);
    }
  } finally {
    if (lookup === request) {
      lookup = undefined;
      name.readOnly = creating;
      award.readOnly = submit.disabled = false;
    }
  }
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
