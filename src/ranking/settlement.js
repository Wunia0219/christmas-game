import { END_MESSAGES } from '../game/constants.js';
import { reducedMotion } from '../shared/motion.js';
import { formatScore, rankSortedPlayers } from './leaderboard.js';
import { playScoreChime } from '../shared/music.js';

const panel = document.getElementById('settlement');
const canvas = document.getElementById('settlement-scene');
const announcement = document.getElementById('settlement-announcement');
const transferStarts = 750;
const transferDuration = 1600;
const scoreLands = transferStarts + transferDuration;
const slideStarts = scoreLands + 500;
const slideDuration = 750;
const multiSlideDuration = 940;
const settlementDuration = slideStarts + slideDuration + 1500;
const gold = '#ffdc96';
const cream = '#fff0d2';
const pixel = '"Cubic 11", "Microsoft JhengHei", sans-serif';

function progress(t, start, duration) {
  return Math.max(0, Math.min(1, (t - start) / duration));
}
function smooth(p) {
  return p * p * (3 - 2 * p);
}
function text(ctx, value, x, y, size, color, align = 'center', maxWidth) {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.font = size + 'px ' + pixel;
  ctx.fillText(value, x, y, maxWidth);
}

function star(ctx, x, y, radius, color) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const length = i % 2 ? radius * 0.24 : radius;
    const px = x + Math.cos(angle) * length;
    const py = y + Math.sin(angle) * length;
    if (!i) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function box(ctx, x, y, width, height, radius, fill, edge, weight = 1) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
}

function drawBoard(ctx) {
  const finish = ctx.createLinearGradient(16, 12, 432, 380);
  finish.addColorStop(0, '#29272a');
  finish.addColorStop(0.64, '#171e28');
  box(ctx, 14, 14, 532, 390, 8, '#0a1420c9');
  box(ctx, 14, 9, 532, 390, 8, '#101924');
  box(ctx, 17, 12, 526, 384, 6, finish, '#a47f55', 2);
  ctx.strokeStyle = '#f5ce8b33';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(19, 14, 522, 380, 5);
  ctx.stroke();

  ctx.fillStyle = '#ffe4a3';
  ctx.fillRect(48, 32, 16, 4);
  ctx.fillRect(43, 36, 26, 6);
  ctx.fillStyle = '#f4bd6a';
  ctx.fillRect(46, 42, 20, 3);
  ctx.fillRect(50, 45, 12, 3);
  ctx.fillStyle = '#c48d53';
  ctx.fillRect(54, 48, 4, 5);
  ctx.fillRect(50, 53, 12, 3);
}

function playerCard(ctx, y, player, rank, score, flash) {
  ctx.save();
  ctx.translate(0, y);
  const walnut = ctx.createLinearGradient(44, -25, 517, 25);
  walnut.addColorStop(0, '#513a30');
  walnut.addColorStop(0.55, '#352b29');
  walnut.addColorStop(1, '#282225');
  box(ctx, 40, -26, 480, 53, 3, '#10141c');
  box(ctx, 40, -28, 480, 52, 3, walnut, '#be986d');
  ctx.fillStyle = '#f6ce80';
  ctx.fillRect(41, -24, 3, 44);
  text(ctx, rank === null ? '—' : String(rank).padStart(2, '0'), 75, -1, 24, gold);
  text(ctx, player.label, 119, -1, 19, cream, 'left');
  text(ctx, formatScore(score), 493, -1, 32, gold, 'right', 155);
  star(ctx, 507, -1, 3.5 + flash * 6, flash > 0.1 ? '#fff6cb' : '#bb9463');
  ctx.restore();
}

function otherCard(ctx, y, row, rank) {
  if (rank === 2 || rank === 3) {
    ctx.fillStyle = rank === 2 ? '#2b3440' : '#382c29';
    ctx.fillRect(40, y - 24, 480, 48);
  }
  ctx.fillStyle = '#e9cda52b';
  ctx.fillRect(40, y + 24, 480, 1);
  text(ctx, String(rank).padStart(2, '0'), 75, y, 20, cream);
  text(ctx, row.label, 119, y, 19, cream, 'left');
  text(ctx, formatScore(row.score), 493, y, 23, cream, 'right');
}
function standingsForAnimation({ previous, current, rankings }) {
  const currentIndex = rankings.findIndex((row) => row.current);
  const others = rankings.filter((row) => !row.current);
  const from = Math.max(1, Math.min(others.length + 1, previous.position ?? previous.rank));
  const to = currentIndex < 0 ? current.position ?? current.rank : currentIndex + 1;
  const direction = Math.sign(from - to);
  const adjacentTie = rankings[to - 1 - direction]?.score === current.score;
  const before = [...others];
  before.splice(from - 1, 0, previous);
  const oldRanks = rankSortedPlayers(before);
  const rows = others.map((row, index) => {
    const oldPosition = index + (index < from - 1 ? 1 : 2);
    const position = index + (index < to - 1 ? 1 : 2);
    return { row, oldPosition, position, oldRank: oldRanks[oldPosition - 1].rank };
  });
  return { from, to, rows, direction, cardOffset: adjacentTie ? 0 : direction,
    tied: others.some((row) => row.rank === current.rank && row.score === current.score) };
}

function drawSettlementBoard(ctx, result, standings, phase, elapsed, reduced) {
  const { previous, current, score } = result;
  const { from, to, rows, direction, cardOffset, tied } = standings;
  const positionChange = from - to;
  const rankChange = previous.rank === null || current.rank === null ? 0 : previous.rank - current.rank;
  drawBoard(ctx);
  const t = reduced ? settlementDuration : elapsed;
  const entrance = smooth(progress(t, 0, 310));
  const ranking = smooth(progress(t, scoreLands, slideStarts - scoreLands));
  const multiple = Math.abs(positionChange) > 1;
  const duration = multiple ? multiSlideDuration : slideDuration;
  const slide = progress(t, slideStarts, duration);
  const move = multiple ? (slide + smooth(slide)) / 2 : smooth(slide);
  const transferred = Math.floor(score * progress(t, transferStarts, transferDuration));
  const remaining = score - transferred;
  const flash = score && !reduced ? Math.sin(Math.PI * progress(t, scoreLands, 380)) : 0;
  ctx.globalAlpha = entrance;
  text(ctx, result.provisional ? '暫估排名' : '排行榜', 81, 44, 29, cream, 'left');
  text(ctx, END_MESSAGES[phase], 518, 44, 15, '#d1c7b6', 'right');

  const inset = ctx.createRadialGradient(280, 112, 6, 280, 112, 234);
  inset.addColorStop(0, '#35291f');
  inset.addColorStop(1, '#1c191b');
  box(ctx, 40, 70, 480, 84, 3, inset, '#76593f');
  const scorePosted = score > 0 && t >= scoreLands;
  let scoreLabel = '本局得分';
  if (result.provisional) scoreLabel = '這局成績已暫存';
  else if (scorePosted) scoreLabel = '已加進總分';
  else if (score && t >= transferStarts) scoreLabel = '正在加分…';
  text(ctx, scoreLabel, 280, 92, 15, '#f6ce80');
  const shownPoints = scorePosted ? score : remaining;
  const earned = shownPoints ? '+' + formatScore(shownPoints) : '0';
  ctx.globalAlpha = entrance * (scorePosted ? smooth(progress(t, scoreLands, 180)) : smooth(progress(t, 240, 210)));
  text(ctx, earned, 280, 126, 37, '#774422');
  text(ctx, earned, 280, 124, 37, gold);

  ctx.globalAlpha = entrance;
  ctx.fillStyle = '#22242b';
  ctx.fillRect(40, 169, 480, 27);
  ctx.fillStyle = '#927553';
  ctx.fillRect(40, 195, 480, 1);
  text(ctx, '名次', 75, 182, 15, '#d1c7b6');
  text(ctx, '玩家', 119, 182, 15, '#d1c7b6', 'left');
  text(ctx, '累計分數', 493, 182, 15, '#d1c7b6', 'right');
  // 視窗依實際列的位置捲動，同分玩家各自有一列。
  const step = 54, center = 280;
  const playerPosition = from - positionChange * move;
  const centerPosition = playerPosition + cardOffset * move;
  ctx.save();
  ctx.beginPath();
  ctx.rect(40, 197, 480, 163);
  ctx.clip();
  ctx.globalAlpha = ranking;
  const firstIndex = Math.max(0, Math.floor(centerPosition) - 4);
  const endIndex = Math.min(rows.length, Math.ceil(centerPosition) + 3);
  for (let index = firstIndex; index < endIndex; index++) {
    const { row, oldPosition, position, oldRank } = rows[index];
    const crossed = oldPosition !== position;
    const yielded = crossed ? progress((position - playerPosition) * direction, 0, 1) : slide;
    const rowPosition = oldPosition + (position - oldPosition) * yielded;
    const y = center + (rowPosition - centerPosition) * step;
    otherCard(ctx, y, row, yielded >= 0.5 ? row.rank : oldRank);
  }
  ctx.globalAlpha = entrance;
  const playerY = center - step * cardOffset * move + (1 - entrance) * 7;
  playerCard(ctx, playerY, current, slide === 1 ? current.rank : previous.rank,
    previous.score + transferred, flash);
  ctx.restore();

  const flight = smooth(progress(t, 630, 260));
  if (score > 0 && flight > 0 && flight < 1) {
    ctx.globalAlpha = Math.sin(Math.PI * flight);
    star(ctx, 304 + flight * 188, 130 + flight * 143, 5, gold);
  }
  const summaryStarts = positionChange || rankChange ? slideStarts + duration : slideStarts;
  ctx.globalAlpha = smooth(progress(t, summaryStarts, 290));
  const standing = `${tied ? '並列' : ''}第 ${current.rank} 名`;
  const summary = rankChange ? `從第 ${previous.rank} 名${rankChange > 0 ? '升到' : '降到'}${standing}`
    : current.rank === null ? '本局未上榜' : `目前${standing}`;
  text(ctx, summary, 280, 375, 18, gold);
}

export async function transitionToLobby(showLobby) {
  const root = document.documentElement;
  // 雙欄大廳可直接銜接兩張排行榜。
  const sideBySide = matchMedia('(min-width: 781px), (orientation: landscape) and (min-width: 560px)');
  if (!reducedMotion.matches && document.startViewTransition && sideBySide.matches) {
    root.classList.add('returning-from-settlement');
    try {
      const transition = document.startViewTransition(showLobby);
      // 瀏覽器略過動畫時仍會切換畫面。
      transition.ready.catch(() => {});
      await transition.finished;
      return;
    } finally {
      root.classList.remove('returning-from-settlement');
    }
  }

  const winter = document.createElement('div');
  winter.className = 'return-winter';
  winter.setAttribute('aria-hidden', 'true');
  document.body.append(winter);
  const duration = reducedMotion.matches ? 80 : 320;
  try {
    await winter.animate([{ opacity: 0 }, { opacity: 1 }], duration).finished.catch(() => {});
    showLobby();
    await winter.animate([{ opacity: 1 }, { opacity: 0 }], duration).finished.catch(() => {});
  } finally {
    winter.remove();
  }
}

export function hideSettlement() {
  panel.hidden = true;
  announcement.textContent = '';
}

export async function showSettlement(result, phase, signal, onReturnSoon) {
  if (signal.aborted) return;
  const reduced = reducedMotion.matches;
  const standings = standingsForAnimation(result);
  panel.hidden = false;
  panel.focus({ preventScroll: true });
  const standing = result.current.rank === null ? '本局未上榜。' :
    `累計 ${formatScore(result.current.score)} 分，目前${standings.tied ? '並列' : ''}第 ${result.current.rank} 名。`;
  announcement.textContent = (result.provisional ? '成績已暫存，連線後會更新排名。' : '') + END_MESSAGES[phase] +
    `。這局拿到 ${formatScore(result.score)} 分。${standing}`;
  const ctx = canvas.getContext('2d');
  const start = performance.now();
  let chimed = false;
  let fadingMusic = false;
  let painted = false;
  await new Promise((resolve) => {
    let frame;
    function finish() {
      cancelAnimationFrame(frame);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    function render(now) {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      const resized = canvas.width !== width || canvas.height !== height;
      if (resized) {
        canvas.width = width; canvas.height = height;
      }
      const elapsed = now - start;
      // 從 560 × 416 畫布裁出含陰影的外框。
      if (!reduced || !painted || resized) {
        ctx.setTransform(width / 536, 0, 0, height / 398, -12 * width / 536, -7 * height / 398);
        ctx.clearRect(12, 7, 536, 398);
        ctx.save();
        drawSettlementBoard(ctx, result, standings, phase, elapsed, reduced);
        ctx.restore();
        painted = true;
      }
      if (!chimed && result.score && elapsed >= scoreLands && !reduced) {
        chimed = true;
        playScoreChime();
      }
      if (!fadingMusic && elapsed >= settlementDuration - 400) {
        fadingMusic = true;
        onReturnSoon?.();
      }
      if (elapsed >= settlementDuration) finish();
      else frame = requestAnimationFrame(render);
    }
    signal.addEventListener('abort', finish, { once: true });
    render(start);
  });
}
