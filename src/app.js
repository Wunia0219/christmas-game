import { bindFullscreen } from './fullscreen.js';
import { openEntryIntro } from './intro.js';
import { leaderboard } from './leaderboard.js';
import { clearPlayerPhone, getPlayerPhone, openPhoneDialog, renderLeaderboard } from './lobby.js';
import { fadeBackgroundMusic, prepareEntryChime, setBackgroundMusic } from './music.js';
import { hideSettlement, showSettlement } from './settlement.js';

const root = document.documentElement;
const theme = document.querySelector('meta[name="theme-color"]');
const lobby = document.getElementById('lobby-view');
const gameView = document.getElementById('game-view');
const field = document.getElementById('field');
const enterGame = document.getElementById('enter-game');
const returnToLobby = document.getElementById('return-to-lobby');
const gameAnnouncement = document.getElementById('announcement');
const gamePath = new URL(enterGame.href).pathname;
const lobbyVolume = 0.28;
const gameMusic = './assets/music/8-ringing_of_bells.mp3';
const defaultPlayCount = 327;
const playCountKey = 'christmas-game:play-count';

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
let localPlays = 0;

// A reload starts a new document, even if the URL is a previous game entry.
if (history.state?.enteredGameFromLobby) history.replaceState(null, '');

function readLocalPlays() {
  try {
    const savedPlays = Number(localStorage.getItem(playCountKey));
    if (Number.isSafeInteger(savedPlays) && savedPlays >= 0) return Math.max(localPlays, savedPlays);
  } catch {
    // The page can still count plays when browser storage is unavailable.
  }
  return localPlays;
}

function recordPlay() {
  if (!activeRun || activeRun.preview) return;
  const increment = () => {
    localPlays = readLocalPlays() + 1;
    try {
      localStorage.setItem(playCountKey, String(localPlays));
    } catch {
      // Keep the count in memory for this visit.
    }
  };
  if (navigator.locks) void navigator.locks.request(playCountKey, increment).catch(increment);
  else increment();
}

async function settleRun({ phase, score }) {
  const run = activeRun;
  if (!run || run.settlement) return;
  run.settlement = new AbortController();
  const { signal } = run.settlement;
  const result = await leaderboard.settle(run.phone, score);
  renderLeaderboard(undefined, signal.aborted ? undefined : run.phone);
  if (signal.aborted) return;
  await showSettlement(result, phase, signal, () => fadeBackgroundMusic(0));
  if (!signal.aborted) {
    run.returnAfterSettlement = true;
    goToLobby();
  }
}

function loadGame() {
  gameLoading ??= import('./main.js')
    .then(({ initGame }) => initGame({ onRunStart: recordPlay, onRunEnd: settleRun }))
    .then((controller) => {
      gameController = controller;
      if (showingGame) gameController.setActive(true);
    })
    .catch((error) => {
      console.error(error);
      gameAnnouncement.textContent = '遊戲載入失敗';
      document.getElementById('message').textContent = '遊戲載入失敗';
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
  root.classList.toggle('lobby-page', !inGame);
  theme.content = inGame ? '#ecdec7' : '#0d2235';
  document.title = inGame ? 'Giraffe 打磚塊 | 東勢長頸鹿美語' : '聖誕打磚塊大廳 | 東勢長頸鹿美語';
  window.scrollTo(0, 0);

  if (inGame) {
    gameController?.setActive(true);
  } else {
    const fadeIn = activeRun?.returnAfterSettlement;
    activeRun?.settlement?.abort();
    activeRun = undefined;
    hideSettlement();
    gameController?.setActive(false);
    renderLeaderboard();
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
  if (entry || showingGame) return;
  const phone = getPlayerPhone();
  if (!phone) {
    openPhoneDialog(startGame);
    return;
  }

  const preview = new URLSearchParams(location.search).get('intro') === 'preview';
  activeRun = { phone, preview };
  const totalPlays = defaultPlayCount + (preview ? 0 : readLocalPlays()) + 1;
  const playChime = prepareEntryChime();
  lobby.inert = true;
  gameView.inert = true;
  const current = openEntryIntro({ totalPlays, onGiftOpen: playChime });
  entry = current;
  // Keep the same fullscreen element alive when changing routes.
  history.pushState({ enteredGameFromLobby: true }, '', enterGame.href);
  fadeBackgroundMusic(0.12);
  loadGame();
  await current.held;
  if (entry !== current) return;

  // Reveal the game's loading screen if assets are still arriving so Back stays available.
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
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 220;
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
      activeRun = undefined;
      clearPlayerPhone();
      fadeBackgroundMusic(lobbyVolume);
      enterGame.focus({ preventScroll: true });
    }
  }
  revealLobby();
});
showCurrentView();
