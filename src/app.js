import { activityRequest, session } from './activity/client.js';
import { saveFinished, findFinished, forgetFinished, waitToReconnect } from './activity/pending-score.js';
import { openRun, prepareFinish, canSend, post, accepted, flush, retryable, disconnected, hasPendingBoard, retainRejected } from './activity/device-play.js';
import { bindFullscreen } from './shared/fullscreen.js';
import { createHeaderDeer } from './game/header-deer.js';
import { openEntryIntro } from './intro/intro.js';
import { clearPlayer, getPlayer, openPlayerDialog, lobbyRankings } from './lobby/lobby.js';
import { fadeBackgroundMusic, prepareEntryChime, setBackgroundMusic } from './shared/music.js';
import { hideSettlement, showSettlement, transitionToLobby } from './ranking/settlement.js';

const root = document.documentElement;
const theme = document.querySelector('meta[name="theme-color"]');
const lobby = document.getElementById('lobby-view');
const gameView = document.getElementById('game-view');
const gamePlayer = document.getElementById('game-player');
const headerDeer = createHeaderDeer(document.getElementById('header-deer'));
const field = document.getElementById('field');
const enterGame = document.getElementById('enter-game');
const startLabel = enterGame.textContent;
const editPlayer = document.getElementById('edit-player');
const lobbyAnnouncement = document.getElementById('lobby-announcement');
const lobbyPath = new URL('./', enterGame.href).pathname;
const gameAnnouncement = document.getElementById('announcement');
const launchStatus = document.getElementById('launch-status');
const gamePath = new URL(enterGame.href).pathname;
const lobbyVolume = 0.28;
const gameMusic = './assets/music/8-ringing_of_bells.mp3';
const activityError = document.getElementById('activity-error');
const retry = document.getElementById('settlement-retry');
// 等候期間會自動重送，不需要玩家操作。
retry.addEventListener('cancel', (event) => event.preventDefault());

bindFullscreen(document.getElementById('lobby-fullscreen'), {
  announcement: lobbyAnnouncement,
});
bindFullscreen(document.getElementById('fullscreen-trigger'), {
  announcement: gameAnnouncement,
  mouseFocusTarget: field,
});

let showingGame;
let gameController;
let gameLoading;
let returningToLobby = false;
let entry;
let activeRun;
let starting = false;

if (history.state?.enteredGameFromLobby) history.replaceState(null, '');

function leaveRun() {
  if (!activeRun) return;
  if (retry.open) retry.close();
  clearInterval(activeRun.heartbeat);
  activeRun.settlement?.abort();
  activeRun.launch?.abort();
  launchStatus.hidden = true;
  if (!activeRun.offline && !activeRun.finished && !activeRun.result) {
    navigator.sendBeacon('/api/leave', JSON.stringify({ id: activeRun.id, session }));
  }
  activeRun = undefined;
}
window.addEventListener('pagehide', leaveRun);
window.addEventListener('pageshow', (event) => { if (event.persisted) location.replace('/'); });

export async function isClosingAfterSettlement() {
  const run = activeRun;
  const result = await run?.settlementRequest?.catch(() => undefined);
  return run === activeRun && result?.activityClosed === true;
}

export function hasRecoveringRun() { return Boolean(activeRun); }

function showPending(saved) {
  retry.querySelector('p').textContent = saved ? '成績已暫存，連上網路後會自動送出。' : '成績還沒存好，請保留這個畫面，等網路恢復。';
  if (!retry.open) retry.showModal();
}

export function syncFinished() {
  // 當局正在送分，避免定時同步同時重送這筆回執。
  if (activeRun?.settlement && !activeRun.result) return;
  return flush(() => { lobbyRankings.notify(); void lobbyRankings.refresh(); }, () => {
    activityError.textContent = '有一筆成績沒送出去，請找現場工作人員。';
  });
}

async function settleDeviceRun(run, phase, score, presentationReady, signal) {
  const { record, preview, saved, backlog } = prepareFinish(run, phase, score);
  let result = preview;
  let delay = 1500;
  while (!signal.aborted) {
    // 舊入口載入的 prepareFinish 沒有提供 backlog，交由補送流程依序處理。
    if (saved && (!canSend() || (backlog ?? hasPendingBoard()))) break;
    try {
      run.settlementRequest = post(record);
      result = await run.settlementRequest;
      accepted(record, result);
      break;
    } catch (error) {
      if (signal.aborted) return;
      if (!retryable(error)) {
        if (saved && [400, 410, 422].includes(error.status)) retainRejected(record);
        if (retry.open) retry.close();
        activityError.textContent = error.message;
        run.returnAfterSettlement = true;
        goToLobby();
        return;
      }
      disconnected();
      if (saved) break;
      await presentationReady;
      if (signal.aborted) return;
      showPending(false);
      await waitToReconnect(delay, signal);
      delay = Math.min(15000, delay * 2);
    }
  }
  if (signal.aborted) return;
  await presentSettlement(run, result, phase, presentationReady, signal);
}

async function presentSettlement(run, result, phase, presentationReady, signal) {
  run.result = result;
  if (retry.open) retry.close();
  lobbyRankings.notify();
  if (run.bindingId) void syncFinished();
  await presentationReady;
  if (signal.aborted) return;
  gameController?.pauseRendering();
  await showSettlement(result, phase, signal, () => fadeBackgroundMusic(0));
  if (signal.aborted) return;
  if (!run.bindingId) {
    forgetFinished(run.id);
    if (result.activityClosed) { location.replace('/'); return; }
  }
  run.returnAfterSettlement = true;
  goToLobby();
}

async function settleRun({ phase, score, presentationReady }) {
  const run = activeRun;
  if (!run || run.settlement) return;
  run.settlement = new AbortController();
  const { signal } = run.settlement;
  run.finished = true;
  clearInterval(run.heartbeat);
  if (run.bindingId) return settleDeviceRun(run, phase, score, presentationReady, signal);
  const saved = saveFinished({ id: run.id, session, phase, score });
  let result, delay = 1500;
  while (!signal.aborted) {
    try {
      run.settlementRequest = activityRequest('settle', { id: run.id, score }, { redirectOnInvalidSession: false });
      result = await run.settlementRequest;
      break;
    } catch (error) {
      await presentationReady;
      if (signal.aborted) return;
      if ([400, 403, 410].includes(error.status)) {
        forgetFinished(run.id);
        run.returnAfterSettlement = true;
        activityError.textContent = error.message;
        goToLobby();
        return;
      }
      showPending(saved);
      await waitToReconnect(delay, signal);
      delay = Math.min(15000, delay * 2);
    }
  }
  if (signal.aborted) return;
  await presentSettlement(run, result, phase, presentationReady, signal);
}

async function authorizeFirstLaunch() {
  const run = activeRun;
  if (!run?.requiresLaunch) return Boolean(run);
  const controller = new AbortController();
  run.launch = controller;
  const { signal } = controller;
  while (!signal.aborted) {
    try {
      await activityRequest('launch', { id: run.id }, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]), redirectOnInvalidSession: false,
      });
      if (signal.aborted) return false;
      launchStatus.hidden = true;
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      if (!retryable(error)) {
        activityError.textContent = error.message;
        goToLobby();
        return false;
      }
      launchStatus.hidden = false;
      await waitToReconnect(1500, signal);
    }
  }
  return false;
}

function loadGame() {
  gameLoading ??= import('./game/view.js')
    .then(({ initGame }) => initGame({ onRunEnd: settleRun, onFirstLaunch: authorizeFirstLaunch }))
    .then((controller) => {
      gameController = controller;
      if (showingGame && !activeRun?.finished) gameController.setActive(true);
    })
    .catch((error) => {
      console.error(error);
      gameAnnouncement.textContent = '遊戲暫時打不開。';
      document.getElementById('message').textContent = '遊戲暫時打不開。';
      document.getElementById('overlay').hidden = false;
      document.getElementById('action-label').textContent = '重新載入';
      const action = document.getElementById('action');
      action.disabled = false;
      action.addEventListener('click', () => location.reload());
    });
}

function showCurrentView({ startingGame = false } = {}) {
  if (location.pathname === gamePath && !showingGame && !startingGame) {
    history.replaceState(null, '', lobbyPath);
  }
  const inGame = location.pathname === gamePath;
  if (inGame === showingGame) return;
  const switching = showingGame !== undefined;
  showingGame = inGame;

  if (switching) clearPlayer();
  lobby.hidden = inGame;
  gameView.hidden = !inGame;
  gamePlayer.textContent = inGame ? activeRun?.name ?? '' : '';
  gamePlayer.hidden = !gamePlayer.textContent;
  headerDeer.setActive(inGame);
  root.classList.toggle('lobby-page', !inGame);
  theme.content = inGame ? '#ecdec7' : '#0d2235';
  document.title = inGame ? '聖誕打磚塊 | 東勢長頸鹿美語' : '聖誕打磚塊大廳 | 東勢長頸鹿美語';
  window.scrollTo(0, 0);

  if (inGame) {
    if (!activeRun?.finished) gameController?.setActive(true);
  } else {
    delete gameView.dataset.restoring;
    const fadeIn = activeRun?.returnAfterSettlement;
    const settledRows = fadeIn && activeRun.result?.rankings;
    leaveRun();
    hideSettlement();
    gameController?.setActive(false);
    lobbyRankings.show(settledRows || undefined);
    void lobbyRankings.refresh((error) => { activityError.textContent = error.message; });
    setBackgroundMusic('./assets/music/10-winter_tale.mp3', fadeIn ? 0 : lobbyVolume);
    if (fadeIn) fadeBackgroundMusic(lobbyVolume);
    if (switching) enterGame.focus({ preventScroll: true });
  }
}

function closeEntryIntro() {
  entry.close();
  entry = undefined;
  lobby.inert = false;
  gameView.inert = false;
  setStartLoading(false);
}

function setStartLoading(loading) {
  enterGame.textContent = loading ? '確認場次中…' : startLabel;
  enterGame.setAttribute('aria-busy', String(loading));
  enterGame.setAttribute('aria-disabled', String(loading));
  editPlayer.disabled = loading;
  lobbyAnnouncement.textContent = loading ? '正在確認遊玩場次。' : '';
}

async function startGame(openingClick) {
  if (starting || entry || showingGame) return;
  const player = getPlayer();
  if (!player) {
    openPlayerDialog(startGame, openingClick);
    return;
  }

  const playChime = prepareEntryChime();
  const previousError = activityError.textContent;
  starting = true;
  setStartLoading(true);
  let opened;
  try {
    opened = await openRun(player);
    // 等待期間保留提示，成功後也不要清掉剛收到的送分警告。
    if (activityError.textContent === previousError) activityError.textContent = '';
  } catch (error) {
    setStartLoading(false);
    activityError.textContent = error.message;
    return;
  } finally { starting = false; }
  const { id } = opened;
  activeRun = { ...opened, heartbeat: opened.offline ? undefined : setInterval(() => {
    void activityRequest('heartbeat', { id }, { redirectOnInvalidSession: false })
      .catch(() => {}); // 裝置與活動狀態由入口檢查，遊戲中不顯示連線訊息。
  }, 30000) };
  lobby.inert = true;
  gameView.inert = true;
  const current = openEntryIntro({ onGiftOpen: playChime });
  entry = current;
  // 用同一份文件切換畫面，以維持全螢幕。
  history.pushState({ enteredGameFromLobby: true }, '', enterGame.href);
  fadeBackgroundMusic(0.12);
  loadGame();
  await current.held;
  if (entry !== current) return;

  showCurrentView({ startingGame: true });
  await current.reveal();
  if (entry !== current) return;

  closeEntryIntro();
  setBackgroundMusic(gameMusic, 0.16);
  field.focus({ preventScroll: true });
}

function goToLobby() {
  if (history.state?.enteredGameFromLobby) {
    if (!returningToLobby) {
      returningToLobby = true;
      history.back();
    }
    return;
  }
  history.replaceState(null, '', lobbyPath);
  revealLobby();
}

function revealLobby() {
  if (activeRun?.returnAfterSettlement && location.pathname !== gamePath) {
    void transitionToLobby(showCurrentView);
  } else {
    showCurrentView();
  }
}

function navigate(event) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  void startGame(event);
}

enterGame.addEventListener('click', navigate);
window.addEventListener('popstate', () => {
  returningToLobby = false;
  if (activeRun?.finished && !activeRun.returnAfterSettlement && location.pathname !== gamePath) {
    history.pushState({ enteredGameFromLobby: true }, '', gamePath);
    return;
  }
  if (entry) {
    closeEntryIntro();
    if (!showingGame) {
      leaveRun();
      clearPlayer();
      fadeBackgroundMusic(lobbyVolume);
      enterGame.focus({ preventScroll: true });
    }
  }
  revealLobby();
});
const pending = findFinished(session);
if (pending) {
  activeRun = { id: pending.id, finished: true };
  gameView.dataset.restoring = '';
  history.replaceState(null, '', gamePath);
  showCurrentView({ startingGame: true });
  document.getElementById('overlay').hidden = true;
  showPending(true);
  void settleRun(pending);
} else showCurrentView();
loadGame();
void syncFinished();
