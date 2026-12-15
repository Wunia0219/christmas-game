// Local practice only. Scores live in this tab until reload.
const byId = id => document.getElementById(id);
const template = byId('activity-game');
template.replaceWith(template.content);
const lobby = byId('lobby-view');
const game = byId('game-view');
const start = byId('enter-game');
document.title = '本機試玩｜聖誕打磚塊';
byId('player-label').textContent = '本機試玩 · 分數只在本頁累計，重新整理即可清除';
byId('edit-player').hidden = true;
byId('leaderboard-caption').textContent = '試玩排行榜';
byId('leaderboard-first-score').textContent = '0';
byId('leaderboard-first-player').textContent = '試玩玩家';
start.href = '/__play';
byId('gate-title').textContent = '正在載入試玩版…';

const [{ initGame }, { createHeaderDeer }, { showSettlement, hideSettlement, transitionToLobby },
  { bindFullscreen }, { setBackgroundMusic, fadeBackgroundMusic }, { formatScore }] = await Promise.all([
  import('/src/game/view.js'), import('/src/game/header-deer.js'), import('/src/ranking/settlement.js'),
  import('/src/shared/fullscreen.js'), import('/src/shared/music.js'), import('/src/ranking/leaderboard.js'),
  import('/src/lobby/snow.js'),
]);
bindFullscreen(byId('lobby-fullscreen'), { announcement: byId('lobby-announcement') });
bindFullscreen(byId('fullscreen-trigger'), { announcement: byId('announcement'), mouseFocusTarget: byId('field') });
const deer = createHeaderDeer(byId('header-deer'));
let player = { label: '試玩玩家', score: 0, rank: 1, current: true };
const controller = await initGame({ onRunEnd: finish });
byId('activity-gate').hidden = true;
byId('activity-content').hidden = false;

function showGame(active) {
  lobby.hidden = active;
  game.hidden = !active;
  document.documentElement.classList.toggle('lobby-page', !active);
  window.scrollTo(0, 0);
  deer.setActive(active);
  controller.setActive(active);
  (active ? byId('field') : start).focus({ preventScroll: true });
}

start.addEventListener('click', event => {
  event.preventDefault();
  if (lobby.hidden) return;
  showGame(true);
  setBackgroundMusic('./assets/music/8-ringing_of_bells.mp3', 0.16);
});

async function finish({ phase, score, presentationReady }) {
  await presentationReady;
  controller.pauseRendering();
  const previous = player;
  player = { ...previous, score: previous.score + score };
  const result = { previous, current: player, rankings: [player], score };
  await showSettlement(result, phase, new AbortController().signal, () => fadeBackgroundMusic(0));
  await transitionToLobby(() => {
    byId('leaderboard-first-score').textContent = formatScore(player.score);
    hideSettlement();
    showGame(false);
    setBackgroundMusic('./assets/music/10-winter_tale.mp3', 0.28);
  });
}
