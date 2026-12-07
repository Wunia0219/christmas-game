import { reducedMotion } from './shared/motion.js';
import { activityRequest, session } from './activity/client.js';
import { bindFullscreen } from './shared/fullscreen.js';
import { createHeaderDeer } from './game/header-deer.js';
import { openEntryIntro } from './intro/intro.js';
import { clearPlayerPhone, getPlayerPhone, openPhoneDialog, lobbyRankings } from './lobby/lobby.js';
import { fadeBackgroundMusic, prepareEntryChime, setBackgroundMusic } from './shared/music.js';
import { hideSettlement, showSettlement } from './ranking/settlement.js';

const root = document.documentElement;
const theme = document.querySelector('meta[name="theme-color"]');
const lobby = document.getElementById('lobby-view');
const gameView = document.getElementById('game-view');
const headerDeer = createHeaderDeer(document.getElementById('header-deer'), gameView.querySelector('.organizations .organization-logo'));
const field = document.getElementById('field');
const enterGame = document.getElementById('enter-game');
const returnToLobby = document.getElementById('return-to-lobby');
const gameAnnouncement = document.getElementById('announcement');
const gamePath = new URL(enterGame.href).pathname;
const lobbyVolume = 0.28;
const gameMusic = './assets/music/8-ringing_of_bells.mp3';
const activityError = document.getElementById('activity-error');
const retry = document.getElementById('settlement-retry');
const retryButton = retry.querySelector('button');
// 送分尚未確認，Esc 不應移除本局唯一的重試入口。
retry.addEventListener('cancel', (event) => event.preventDefault());

bindFullscreen(document.getElementById('lobby-fullscreen'), {
  announcement: document.getElementById('lobby-announcement'),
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

// 重新整理遊戲網址時回大廳。
if (history.state?.enteredGameFromLobby) history.replaceState(null, '');

function recordPlay() {
  if (!activeRun || activeRun.preview) return;
  void activityRequest('launch', { id: activeRun.id }).catch((error) => { gameAnnouncement.textContent = error.message; });
}

function leaveRun() {
  if (!activeRun) return;
  if (retry.open) retry.close();
  retryButton.onclick = null;
  clearInterval(activeRun.heartbeat);
  activeRun.settlement?.abort();
  if (!activeRun.result) {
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

async function settleRun({ phase, score, presentationReady }) {
  const run = activeRun;
  if (!run || run.settlement) return;
  run.settlement = new AbortController();
  const { signal } = run.settlement;
  let result;
  try {
    run.settlementRequest = activityRequest('settle', { id: run.id, score });
    result = await run.settlementRequest;
  } catch (error) {
    await presentationReady;
    if (signal.aborted) return;
    run.settlement = undefined;
    retry.querySelector('p').textContent = '還沒確認這局的成績。' + error.message;
    retryButton.onclick = () => {
      retryButton.onclick = null;
      retry.close();
      if (activeRun === run) void settleRun({ phase, score });
    };
    retry.showModal();
    return;
  }
  lobbyRankings.notify();
  if (signal.aborted) return;
  run.result = result;
  clearInterval(run.heartbeat);
  await presentationReady;
  if (signal.aborted) return;
  await showSettlement(result, phase, signal, () => fadeBackgroundMusic(0));
  if (signal.aborted) return;
  if (result.activityClosed) {
    location.replace('/');
  } else {
    run.returnAfterSettlement = true;
    goToLobby();
  }
}

function loadGame() {
  gameLoading ??= import('./game/view.js')
    .then(({ initGame }) => initGame({ onRunStart: recordPlay, onRunEnd: settleRun }))
    .then((controller) => {
      gameController = controller;
      if (showingGame) gameController.setActive(true);
    })
    .catch((error) => {
      console.error(error);
      gameAnnouncement.textContent = '遊戲載入失敗，請重新載入。';
      document.getElementById('message').textContent = '遊戲載入失敗，請重新載入。';
      document.getElementById('overlay').hidden = false;
      document.getElementById('action-label').textContent = '重新載入';
      const action = document.getElementById('action');
      action.disabled = false;
      action.addEventListener('click', () => location.reload());
    });
}

function showCurrentView({ startingGame = false } = {}) {
  if (location.pathname === gamePath && !showingGame && !startingGame) {
    history.replaceState(null, '', returnToLobby.href);
  }
  const inGame = location.pathname === gamePath;
  if (inGame === showingGame) return;
  const switching = showingGame !== undefined;
  showingGame = inGame;

  if (switching) clearPlayerPhone();
  lobby.hidden = inGame;
  gameView.hidden = !inGame;
  headerDeer.setActive(inGame);
  root.classList.toggle('lobby-page', !inGame);
  theme.content = inGame ? '#ecdec7' : '#0d2235';
  document.title = inGame ? '聖誕打磚塊 | 東勢長頸鹿美語' : '聖誕打磚塊大廳 | 東勢長頸鹿美語';
  window.scrollTo(0, 0);

  if (inGame) {
    gameController?.setActive(true);
  } else {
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
}

async function startGame() {
  if (starting || entry || showingGame) return;
  const phone = getPlayerPhone();
  if (!phone) {
    openPhoneDialog(startGame);
    return;
  }

  const preview = new URLSearchParams(location.search).get('intro') === 'preview';
  const playChime = prepareEntryChime();
  activityError.textContent = '';
  starting = true;
  let opened;
  try {
    opened = await activityRequest('start', { phone });
  } catch (error) {
    activityError.textContent = error.message;
    return;
  } finally { starting = false; }
  const { id, totalPlays } = opened;
  activeRun = { id, phone, preview, heartbeat: setInterval(() => {
    void activityRequest('heartbeat', { id }, { redirectOnInvalidSession: false })
      .catch((error) => { gameAnnouncement.textContent = error.message; });
  }, 15000) };
  lobby.inert = true;
  gameView.inert = true;
  const current = openEntryIntro({ totalPlays, onGiftOpen: playChime });
  entry = current;
  // 用同一份文件切換畫面，以維持全螢幕。
  history.pushState({ enteredGameFromLobby: true }, '', enterGame.href);
  fadeBackgroundMusic(0.12);
  loadGame();
  await current.held;
  if (entry !== current) return;

  // 素材載入期間也能返回大廳。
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
  history.pushState(null, '', returnToLobby.href);
  revealLobby();
}

async function revealLobby() {
  if (!activeRun?.returnAfterSettlement || location.pathname === gamePath) {
    showCurrentView();
    return;
  }
  if (document.startViewTransition) {
    root.classList.add('returning-from-settlement');
    try {
      await document.startViewTransition(() => showCurrentView()).finished;
    } finally {
      root.classList.remove('returning-from-settlement');
    }
    return;
  }
  const winter = document.createElement('div');
  winter.className = 'return-winter';
  winter.setAttribute('aria-hidden', 'true');
  document.body.append(winter);
  const duration = reducedMotion.matches ? 80 : 220;
  try {
    await winter.animate([{ opacity: 0 }, { opacity: 1 }], duration).finished;
    showCurrentView();
    await winter.animate([{ opacity: 1 }, { opacity: 0 }], duration).finished;
  } finally {
    winter.remove();
  }
}

function navigate(event) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (event.currentTarget === enterGame) startGame();
  else goToLobby();
}

enterGame.addEventListener('click', navigate);
returnToLobby.addEventListener('click', navigate);
window.addEventListener('popstate', () => {
  returningToLobby = false;
  if (entry) {
    closeEntryIntro();
    if (!showingGame) {
      leaveRun();
      clearPlayerPhone();
      fadeBackgroundMusic(lobbyVolume);
      enterGame.focus({ preventScroll: true });
    }
  }
  revealLobby();
});
showCurrentView();
