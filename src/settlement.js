import { formatScore } from './leaderboard.js';
import { playScoreChime } from './music.js';

const panel = document.getElementById('settlement');
const canvas = document.getElementById('settlement-scene');
const announcement = document.getElementById('settlement-announcement');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reasons = { lost: '生命用完', 'time-up': '時間到', won: '全數通關' };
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

  // Stepped silhouette and three bands of gold mirror the lobby trophy.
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
  text(ctx, String(rank).padStart(2, '0'), 75, -1, 24, gold);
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
function rankMessage(change, current) {
  if (!change) return '目前第 ' + current.rank + ' 名';
  return (change > 0 ? '上升 ' : '下降 ') + Math.abs(change) + ' 名';
}

function drawSettlementBoard(ctx, result, phase, elapsed, reduced) {
  const { previous, current, score, rankings } = result;
  const change = previous.rank - current.rank;
  drawBoard(ctx);
  const t = reduced ? settlementDuration : elapsed;
  const entrance = smooth(progress(t, 0, 310));
  const ranking = smooth(progress(t, scoreLands, slideStarts - scoreLands));
  const multiple = Math.abs(change) > 1;
  const duration = multiple ? multiSlideDuration : slideDuration;
  const slide = progress(t, slideStarts, duration);
  const move = multiple ? (slide + smooth(slide)) / 2 : smooth(slide);
  const transferred = Math.floor(score * progress(t, transferStarts, transferDuration));
  const remaining = score - transferred;
  const flash = score && !reduced ? Math.sin(Math.PI * progress(t, scoreLands, 380)) : 0;
  ctx.globalAlpha = entrance;
  text(ctx, '排行榜', 81, 44, 29, cream, 'left');
  text(ctx, reasons[phase], 518, 44, 15, '#d1c7b6', 'right');

  const inset = ctx.createRadialGradient(280, 107, 6, 280, 107, 234);
  inset.addColorStop(0, '#35291f');
  inset.addColorStop(1, '#1c191b');
  box(ctx, 40, 70, 480, 86, 3, inset, '#76593f');
  let scoreLabel = '本局得分';
  if (score && t >= scoreLands) scoreLabel = '本局 ' + formatScore(score) + ' 分已轉入';
  else if (score && t >= transferStarts) scoreLabel = '本局待轉入';
  text(ctx, scoreLabel, 280, 90, 15, '#f6ce80');
  const earned = remaining ? '+' + formatScore(remaining) : '0';
  ctx.globalAlpha = entrance * smooth(progress(t, 240, 210));
  text(ctx, earned, 280, 126, 37, '#774422');
  text(ctx, earned, 280, 124, 37, gold);

  ctx.globalAlpha = entrance;
  ctx.fillStyle = '#22242b';
  ctx.fillRect(40, 169, 480, 27);
  ctx.fillStyle = '#927553';
  ctx.fillRect(40, 195, 480, 1);
  text(ctx, '名次', 75, 182, 15, '#d1c7b6');
  text(ctx, '玩家', 119, 182, 15, '#d1c7b6', 'left');
  text(ctx, '累積分數', 493, 182, 15, '#d1c7b6', 'right');
  // The viewport follows the player across the real standings, leaving one row
  // of screen travel for the highlighted card regardless of the distance climbed.
  const step = 54, center = 280;
  const direction = Math.sign(change);
  const playerPosition = previous.rank - change * move;
  const centerRank = playerPosition + direction * move;
  ctx.save();
  ctx.beginPath();
  ctx.rect(40, 197, 480, 163);
  ctx.clip();
  ctx.globalAlpha = ranking;
  const firstIndex = Math.max(0, Math.floor(centerRank) - 4);
  const endIndex = Math.min(rankings.length, Math.ceil(centerRank) + 3);
  for (let index = firstIndex; index < endIndex; index++) {
    const row = rankings[index];
    if (row.rank === current.rank) continue;
    const crossed = row.rank >= Math.min(previous.rank, current.rank)
      && row.rank <= Math.max(previous.rank, current.rank);
    const oldRank = crossed ? row.rank - direction : row.rank;
    const yielded = crossed ? progress((row.rank - playerPosition) * direction, 0, 1) : 0;
    const rowPosition = oldRank + direction * yielded;
    const y = center + (rowPosition - centerRank) * step;
    otherCard(ctx, y, row, Math.round(rowPosition));
  }
  ctx.globalAlpha = entrance;
  const playerY = center - step * direction * move + (1 - entrance) * 7;
  playerCard(ctx, playerY, current, Math.round(playerPosition),
    previous.score + transferred, flash);
  ctx.restore();

  const flight = smooth(progress(t, 630, 260));
  if (score > 0 && flight > 0 && flight < 1) {
    ctx.globalAlpha = Math.sin(Math.PI * flight);
    star(ctx, 304 + flight * 188, 130 + flight * 143, 5, gold);
  }
  const summaryStarts = change ? slideStarts + duration : slideStarts;
  ctx.globalAlpha = smooth(progress(t, summaryStarts, 290));
  const summary = change ? '第 ' + previous.rank + ' 名 → 第 ' + current.rank + ' 名　·　' + rankMessage(change, current)
    : rankMessage(change, current);
  text(ctx, summary, 280, 375, 18, gold);
}

export function hideSettlement() {
  panel.hidden = true;
  announcement.textContent = '';
}

export async function showSettlement(result, phase, signal, onReturnSoon) {
  if (signal.aborted) return;
  const reduced = reducedMotion.matches;
  panel.hidden = false;
  panel.focus({ preventScroll: true });
  announcement.textContent = reasons[phase] + '。本局加 ' + formatScore(result.score) +
    ' 分，累計 ' + formatScore(result.current.score) + ' 分，目前第 ' + result.current.rank + ' 名。';
  const ctx = canvas.getContext('2d');
  const start = performance.now();
  let chimed = false;
  let fadingMusic = false;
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
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width; canvas.height = height;
      }
      const elapsed = now - start;
      // Frame bounds within the 560 × 416 composition, including its shadow.
      ctx.setTransform(width / 536, 0, 0, height / 398, -12 * width / 536, -7 * height / 398);
      ctx.clearRect(12, 7, 536, 398);
      ctx.save();
      drawSettlementBoard(ctx, result, phase, elapsed, reduced);
      ctx.restore();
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
