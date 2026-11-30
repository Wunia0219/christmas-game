import { formatScore } from './leaderboard.js';

const panel = document.getElementById('settlement');
const card = document.getElementById('settlement-card');
const reason = document.getElementById('settlement-reason');
const title = document.getElementById('settlement-title');
const scoreStage = document.getElementById('settlement-score');
const points = document.getElementById('settlement-points');
const total = document.getElementById('settlement-total');
const rankStage = document.getElementById('settlement-ranking');
const positions = document.getElementById('settlement-positions');
const announcement = document.getElementById('settlement-announcement');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reasons = { lost: '生命用完', 'time-up': '時間到', won: '全數通關' };

function wait(milliseconds, signal) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function animate(element, frames, duration, signal) {
  const animation = element.animate(frames, { duration, easing: 'ease-out' });
  const cancel = () => animation.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  void animation.finished.catch(() => {}).then(() => signal.removeEventListener('abort', cancel));
}

function countUp(from, to, signal) {
  const startedAt = performance.now();
  function frame(now) {
    if (signal.aborted || scoreStage.hidden) return;
    const progress = Math.min((now - startedAt) / 760, 1);
    total.textContent = formatScore(Math.round(from + (to - from) * (1 - (1 - progress) ** 3)));
    if (progress < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

export function hideSettlement() {
  panel.hidden = true;
  announcement.textContent = '';
}

export async function showSettlement({ previous, current, score }, phase, signal) {
  const reduced = reducedMotion.matches;
  reason.textContent = reasons[phase];
  title.textContent = '本局加分';
  points.textContent = '+' + formatScore(score);
  total.textContent = formatScore(reduced ? current.score : previous.score);
  scoreStage.hidden = false;
  rankStage.hidden = true;
  panel.hidden = false;
  panel.focus({ preventScroll: true });
  announcement.textContent = `本局加 ${formatScore(score)} 分，累計 ${formatScore(current.score)} 分。`;

  if (!reduced) {
    animate(card, [
      { opacity: 0, transform: 'translateY(12px) scale(.97)' },
      { opacity: 1, transform: 'none' },
    ], 320, signal);
    if (score > 0) countUp(previous.score, current.score, signal);
  }

  await wait(1850, signal);
  if (signal.aborted) return;

  const difference = previous.rank - current.rank;
  if (difference > 0) title.textContent = `排名上升 ${difference} 名`;
  else if (difference < 0) title.textContent = `排名下降 ${-difference} 名`;
  else title.textContent = '排名維持不變';
  positions.textContent = difference
    ? `第 ${previous.rank} 名 → 第 ${current.rank} 名`
    : `第 ${current.rank} 名`;
  scoreStage.hidden = true;
  rankStage.hidden = false;
  announcement.textContent = `${title.textContent}，目前第 ${current.rank} 名。即將返回大廳。`;
  if (!reduced) {
    animate(rankStage, [
      { opacity: 0, transform: `translateY(${difference < 0 ? -14 : 14}px)` },
      { opacity: 1, transform: 'none' },
    ], 420, signal);
  }
  await wait(2100, signal);
}
