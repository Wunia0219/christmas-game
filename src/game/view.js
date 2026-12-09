import { reducedMotion } from '../shared/motion.js';
import { Application, Container, Graphics } from 'pixi.js';
import { BALL_RADIUS, BARRIER, CANNON, END_MESSAGES, GUARD, HEIGHT, PADDLE, TIME_BONUS_RATE, TNT, WIDTH } from './constants.js';
import { Game } from './game.js';
import { playLaunchSound, playSound } from './sound.js';
import { assist, bonusBallColor, brickColor, drawBall, drawBrick, drawDrop, drawGiftSparkles, drawHardCrack, drawPaddleImpact, drawRail, drawShot, drawSpark, heartClipPath, loadGameTextures, makeCannon, makePaddle } from './art.js';
import { drawScore } from './score-art.js';
import { makeScoreAwards, scoreAwardAt } from './score-awards.js';

const byId = (id) => document.getElementById(id);
const gameView = byId('game-view');
const field = byId('field');
const frame = field.closest('.game-frame');
const score = byId('score');
const scoreValue = byId('score-value');
const scorePixels = byId('score-pixels');
const scoreBonus = byId('score-bonus');
const clockValue = byId('time-value');
const clockPixels = byId('time-pixels');
const launchCountdown = byId('launch-countdown');
const countdownPixels = byId('countdown-pixels');
const serveHint = byId('serve-hint');
const scorePopups = byId('score-popups');
const lives = byId('lives');
const lifeLossFlash = byId('life-loss-flash');
const announcement = byId('announcement');
const hearts = [...lives.children];
lives.style.setProperty('--heart-clip', heartClipPath);

const blastDuration = 280;
const impactLead = 28;
const impactFlashDuration = 80;
const fieldShakeDuration = 140;
const brickSparkDuration = 0.18;
const shieldSparkDuration = 0.28;
const hardFlashDuration = 0.14;
const ballFlashDuration = 0.26;
const paddleImpactDuration = 0.11;
const heartPulseDuration = 340;
const heartSquashDuration = 0.065;
const heartSpinSpeed = 5;
const multiballScoreLift = 34;
const buffMessages = { wide: '球拍變長了！', guards: '底線有護盾了！', cannons: '兩邊的砲台啟動了！' };
const number = (value, digits) => String(value).padStart(digits, '0');

function pulseStrength(progress) {
  const cycles = progress * (1.2 + 1.8 * progress);
  return (1 - Math.cos(cycles * 2 * Math.PI)) / 2;
}

function expiryWarning(timeLeft) {
  if (timeLeft <= 0 || timeLeft >= 1) return 0;
  return reducedMotion.matches ? 0.65 : 0.75 * pulseStrength(1 - timeLeft);
}

const phaseMessages = { ready: '準備就緒', playing: '遊戲進行中', 'life-loss': '漏接' };

function showScorePopup(game, points, x, y) {
  const popup = document.createElement('canvas');
  popup.className = 'brick-score';
  popup.textContent = `+${points}`;
  drawScore(popup, popup.textContent, { color: '#fff2cf', outline: '#21190f' });
  popup.style.setProperty('--popup-half-width', `calc(var(--brick-score-height) * ${popup.width / popup.height / 2})`);
  placeFieldPopup(popup, game, x, y);
}

function placeFieldPopup(popup, { width, height }, x, y) {
  popup.style.setProperty('--popup-x', `${x / width * 100}%`);
  popup.style.top = `${y / height * 100}%`;
  popup.addEventListener('animationend', () => popup.remove(), { once: true });
  scorePopups.append(popup);
}

function burstShield(sparks, brick) {
  const centerX = brick.x + brick.width / 2;
  const centerY = brick.y + brick.height / 2;
  for (let index = 0; index < 9; index += 1) {
    const angle = (index + 0.3) * 2 * Math.PI / 9;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    sparks.push({
      x: centerX + dx * brick.width * 0.42,
      y: centerY + dy * brick.height * 0.46,
      vx: dx * (62 + index % 3 * 34),
      vy: dy * (55 + index % 3 * 34),
      life: shieldSparkDuration,
      color: index % 2 === 0 ? assist.ice : 0x5599d7,
      shardX: dx * (4 + index % 3),
      shardY: dy * (4 + index % 3),
    });
  }
}

export async function initGame({ onRunEnd }) {
  const app = new Application();
  await app.init({
    width: WIDTH,
    height: HEIGHT,
    backgroundAlpha: 0,
    antialias: false,
    autoStart: false,
    resolution: 1, // The visible field sets its actual pixel budget on resize.
    preference: ['webgl', 'canvas'],
  });
  byId('canvas-layer').appendChild(app.canvas);
  const textures = await loadGameTextures();

  const bricks = new Container();
  const trail = new Graphics();
  const particles = new Graphics();
  const dropSparkles = new Graphics();
  const { paddle, body: paddleBody } = makePaddle();
  const leftCannon = makeCannon();
  const rightCannon = leftCannon.clone();
  const balls = new Container();
  const ballGlints = balls.addChild(new Graphics());
  const ballViews = [];
  const powerUps = new Graphics();
  const paddleStars = new Graphics();
  app.stage.addChild(bricks, trail, particles, dropSparkles, powerUps, paddle, leftCannon, rightCannon, paddleStars, balls);

  let brickViews = new Map();
  let tntBricks = [];
  let sparks = [];
  let blasts = [];
  let durabilityFlashes = [];
  const ballFlashes = new Map();
  const giftDropStartedAt = new WeakMap();
  let fieldShake;
  let scoringBlast = false;
  let paddleImpacts = [];
  let lifeLoss;
  let heartPulse;
  let phaseStartedAt = -Infinity;
  let clearElapsed = 0;
  let clearAwards;
  let displayedAward;
  let finishPresentation;
  let reportedRunEnd = false;
  const game = new Game((event, payload, spawnedBalls) => {
    if (event === 'launch') {
      phaseStartedAt = performance.now();
      void playLaunchSound();
      return;
    }
    playSound(event);
    if (event === 'paddle') {
      paddleImpacts.push({ ...payload, age: 0 });
      return;
    }
    if (event === 'miss') {
      paddleImpacts.length = 0;
      startLifeLoss(payload.x);
      return;
    }
    if (event === 'heart-bounce') {
      announcement.textContent = `愛心彈了 ${payload.count} 下。`;
      return;
    }
    if (event === 'heart-catch') {
      startHeartCatch(payload);
      return;
    }
    if (event === 'buff') {
      announcement.textContent = buffMessages[payload];
      return;
    }
    if (event === 'shrink') announcement.textContent = '球拍變短了。';
    if (event === 'barrier-raise') announcement.textContent = '磚塊下方出現擋板。';
    if (event === 'tnt-explode') {
      scoringBlast = true;
      startBlast(payload);
      return;
    }
    if (event === 'tnt-score') {
      scoringBlast = false;
      showScorePopup(game, payload.points, payload.x, payload.y);
      return;
    }
    if (event === 'extra-ball') {
      announcement.textContent = `場上多了 ${spawnedBalls.length} 顆球。`;
      for (const ball of spawnedBalls) ballFlashes.set(ball, ballFlashDuration);
    }
    const brick = payload;
    if (brick) {
      const view = brickViews.get(brick);
      if (brick.active) {
        drawBrick(brick, textures, view);
        if (event === 'brick-damage') {
          durabilityFlashes.push({ brick, life: hardFlashDuration });
        }
        if (event === 'shield-break') burstShield(sparks, brick);
        return;
      }
      view.visible = false;
      if (!scoringBlast) {
        const lift = event === 'extra-ball' ? multiballScoreLift : 0;
        showScorePopup(game, brick.points, brick.x + brick.width / 2, brick.y + brick.height / 2 - lift);
      }
      if (!reducedMotion.matches) {
        for (let index = 0; index < 4; index += 1) {
          sparks.push({
            x: brick.x + brick.width * (index + 1) / 5,
            y: brick.y + brick.height / 2,
            vx: (Math.random() - 0.5) * 120,
            vy: (Math.random() - 0.5) * 100,
            life: brickSparkDuration,
            color: brickColor(brick),
          });
        }
      }
    }
  });

  let displayedBricks;
  let displayedPhase;
  let displayedScore;
  let displayedTime;
  let displayedLaunchNumber;
  let scorePulse;
  let displayedLives;
  let pointerX;
  let gesture;

  function startBlast({ brick, x, y }) {
    const startedAt = performance.now();
    let impact;
    if (!reducedMotion.matches) {
      impact = bricks.addChild(drawBrick(brick, textures));
      impact.pivot.set(brick.width / 2, brick.height / 2);
      impact.position.set(x, y);
    }
    blasts.push({ x, y, startedAt, impact });
    startFieldShake('blast', x < game.width / 2 ? 1 : -1, startedAt);
  }

  function clearBlasts() {
    for (const { impact } of blasts) impact?.destroy();
    blasts = [];
  }

  function startFieldShake(kind, direction, startedAt) {
    if (reducedMotion.matches) return;
    if (kind === 'blast' && fieldShake?.kind === 'blast'
      && startedAt - fieldShake.startedAt < impactLead + fieldShakeDuration) return;
    fieldShake = { kind, direction, startedAt };
    field.style.removeProperty('--field-shake-offset');
  }

  function clearFieldShake() {
    fieldShake = undefined;
    field.style.removeProperty('--field-shake-offset');
  }

  function renderFieldShake(now) {
    if (!fieldShake) return;
    const { kind, direction, startedAt } = fieldShake;
    const progress = (now - startedAt - impactLead) / fieldShakeDuration;
    if (progress >= 1 || reducedMotion.matches) {
      clearFieldShake();
      return;
    }
    if (progress < 0) return;

    const decay = (1 - progress) ** 2;
    const x = direction * 0.34 * Math.cos(progress * Math.PI * 4) * decay;
    const y = 0.54 * Math.cos(progress * Math.PI * (kind === 'blast' ? 3 : 2)) * decay;
    field.style.setProperty('--field-shake-offset',
      `calc(${x.toFixed(3)} * min(1cqw, 8px)) calc(${y.toFixed(3)} * min(1cqw, 8px))`);
  }

  function startLifeLoss(x) {
    const reduced = reducedMotion.matches;
    const duration = reduced ? 0.17 : 0.28;
    const startedAt = performance.now();
    const exitRatio = x / game.width;
    lifeLoss = { duration, remaining: duration, startedAt, exitRatio };
    lifeLossFlash.style.left = `${exitRatio * 100}%`;
    lifeLossFlash.style.opacity = '1';
    lifeLossFlash.hidden = false;
    startFieldShake('miss', 0, startedAt);

    heartPulse?.cancel();
    const frames = reduced
      ? [{ backgroundColor: 'var(--heart-hit)' }, { backgroundColor: 'var(--empty-heart)' }]
      : [
          { transform: 'scale(1)', backgroundColor: 'var(--heart-full)' },
          { transform: 'scale(.58)', backgroundColor: 'var(--heart-hit)', offset: 0.47 },
          { transform: 'scale(1)', backgroundColor: 'var(--empty-heart)' },
        ];
    heartPulse = hearts[game.lives].animate(frames, { duration: duration * 1000, easing: 'ease-out' });
  }

  function startHeartCatch({ x, y, restored, points }) {
    if (!restored) {
      showScorePopup(game, points, x, y);
      const popup = document.createElement('span');
      popup.className = 'brick-score heart-pickup';
      popup.textContent = '愛心已滿';
      placeFieldPopup(popup, game, game.paddleX, y - 34);
      announcement.textContent = `愛心已滿，獲得 ${points} 分。`;
      return;
    }

    announcement.textContent = `補回一條命，剩下 ${game.lives} 條命。`;
    heartPulse?.cancel();
    const frames = reducedMotion.matches
      ? [{ backgroundColor: '#ffd0be' }, { backgroundColor: 'var(--heart-full)' }]
      : [{ transform: 'scale(1)' }, { transform: 'scale(1.24)', backgroundColor: '#ffd0be', offset: 0.28 },
          { transform: 'scale(1)', backgroundColor: 'var(--heart-full)' }];
    heartPulse = hearts[game.lives - 1].animate(frames, { duration: heartPulseDuration, easing: 'ease-out' });
  }

  function updateLifeLoss(seconds) {
    if (!lifeLoss) return;
    lifeLoss.remaining -= seconds;
    if (lifeLoss.remaining <= 0) {
      hideLifeLoss();
      return;
    }
    lifeLossFlash.style.opacity = Math.min(1, lifeLoss.remaining / (lifeLoss.duration * 0.72));
  }

  function hideLifeLoss() {
    lifeLoss = undefined;
    lifeLossFlash.hidden = true;
    if (game.phase === 'lost') finishEndPresentation();
  }

  function finishEndPresentation() {
    finishPresentation?.();
    finishPresentation = undefined;
  }

  function pulseScore() {
    scorePulse?.cancel();
    scorePulse = score.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(1.08)', offset: 0.3 },
      { transform: 'scale(1)' },
    ], { duration: 240, easing: 'ease-out' });
  }

  function syncHud() {
    const wonFullRun = game.phase === 'won' && game.startLevel === 1;
    const secondsLeft = wonFullRun ? game.timeBonus / TIME_BONUS_RATE : Math.ceil(game.timeLeft);
    if (displayedTime !== secondsLeft) {
      displayedTime = secondsLeft;
      const display = `${Math.floor(secondsLeft / 60)}:${number(secondsLeft % 60, 2)}`;
      clockValue.textContent = display;
      drawScore(clockPixels, display, { color: secondsLeft <= 10 ? '#9b3146' : '#28574e' });
    }
    let levelChanged = false;
    if (displayedBricks !== game.bricks) {
      clearBlasts();
      for (const old of bricks.removeChildren()) old.destroy();
      brickViews = new Map(game.bricks.map((brick) => [brick, bricks.addChild(drawBrick(brick, textures))]));
      tntBricks = game.bricks.filter((brick) => brick.kind === 'tnt');
      sparks = [];
      durabilityFlashes = [];
      ballFlashes.clear();
      paddleImpacts.length = 0;
      hideLifeLoss();
      clearFieldShake();
      heartPulse?.cancel();
      scorePopups.replaceChildren();
      displayedBricks = game.bricks;
      clearElapsed = 0;
      clearAwards = undefined;
      levelChanged = true;
    }

    const clearing = game.phase === 'level-clear' || game.phase === 'won';
    const reduced = reducedMotion.matches;
    if (clearing) clearAwards ??= makeScoreAwards(game, reduced);
    const { score: shownScore, award, opacity } = clearAwards ? scoreAwardAt(clearAwards, clearElapsed) : game;
    if (displayedScore !== shownScore) {
      const display = number(shownScore, 5);
      scoreValue.textContent = display;
      drawScore(scorePixels, display);
      if (!clearing && shownScore > displayedScore && !reduced) pulseScore();
      displayedScore = shownScore;
    }
    if (award !== displayedAward) {
      displayedAward = award;
      scoreBonus.hidden = !award;
      scoreBonus.style.removeProperty('opacity');
      if (award) {
        const points = `+${award.points.toLocaleString('zh-TW')}`;
        const label = award.kind === 'time' ? '時間獎分' : '通關獎分';
        scoreBonus.textContent = `${label} ${points}`;
        announcement.textContent = `${label} ${points} 分。`;
      }
    }
    if (award && opacity < 1) scoreBonus.style.opacity = opacity;

    if (displayedLives !== game.lives) {
      lives.setAttribute('aria-label', `剩下 ${game.lives} 條命`);
      hearts.forEach((heart, index) => heart.classList.toggle('depleted', index >= game.lives));
      displayedLives = game.lives;
    }

    if (lifeLoss && game.phase === 'time-up') hideLifeLoss();
    const settling = Object.hasOwn(END_MESSAGES, game.phase);
    if (settling && !reportedRunEnd) {
      reportedRunEnd = true;
      const presentationReady = clearing || lifeLoss
        ? new Promise((resolve) => { finishPresentation = resolve; })
        : undefined;
      onRunEnd({ phase: game.phase, score: game.score, presentationReady });
    }
    const phase = lifeLoss ? 'life-loss' : game.phase;
    const launchNumber = phase === 'countdown' ? Math.ceil(game.launchIn) : 0;
    if (displayedLaunchNumber !== launchNumber) {
      displayedLaunchNumber = launchNumber;
      if (launchNumber) {
        drawScore(countdownPixels, String(launchNumber), { color: '#ffdf9a', outline: '#352223' });
        announcement.textContent = `${launchNumber} 秒後發球。`;
      }
    }
    if (displayedPhase === phase && !levelChanged) return;
    displayedPhase = phase;
    frame.dataset.phase = phase;
    if (phase === 'serve') announcement.textContent = `剩下 ${game.lives} 條命。輕點球場發球。`;
    else if (clearing) {
      announcement.textContent = END_MESSAGES[phase] ?? '過關了。';
      scorePulse?.cancel();
      scorePopups.replaceChildren();
      pointerX = undefined;
      gesture = undefined;
    } else if (settling) announcement.textContent = END_MESSAGES[game.phase];
    else if (phaseMessages[phase]) announcement.textContent = phaseMessages[phase];
    launchCountdown.hidden = phase !== 'countdown';
    serveHint.hidden = phase !== 'serve';
  }

  function primaryAction() {
    if (game.phase !== 'ready' && game.phase !== 'serve') return;
    hideLifeLoss();
    game.action();
    if (game.phase === 'countdown') phaseStartedAt = performance.now();
    syncHud();
    field.focus({ preventScroll: true });
  }

  const keys = new Set();
  const leftKeys = ['ArrowLeft', 'KeyA'];
  const rightKeys = ['ArrowRight', 'KeyD'];

  function renderPaddle() {
    const reduced = reducedMotion.matches;
    const latest = paddleImpacts.at(-1);
    const compression = latest && !reduced ? 0.16 * (1 - latest.age / paddleImpactDuration) ** 2 : 0;
    paddle.position.set(game.paddleX, game.paddleY);
    paddle.scale.y = 1 - compression;
    paddleBody.scale.x = game.paddleWidth / PADDLE.width;

    leftCannon.visible = rightCannon.visible = game.effectTimeLeft('cannons') > 0;
    if (leftCannon.visible) {
      const offset = game.paddleWidth / 2 - CANNON.inset;
      leftCannon.position.set(game.paddleX - offset, game.cannonY);
      rightCannon.position.set(game.paddleX + offset, game.cannonY);
    }

    paddleStars.clear();
    for (const { x, y, age } of paddleImpacts) {
      drawPaddleImpact(paddleStars, x, y, age / paddleImpactDuration, reduced);
    }
  }

  function renderPlayfield() {
    for (const brick of tntBricks) {
      if (!brick.active || brick.detonatesAt === undefined) continue;
      const progress = 1 - (brick.detonatesAt - game.playTime) / TNT.delay;
      brickViews.get(brick).alpha = reducedMotion.matches ? 0.72 : 1 - 0.45 * pulseStrength(progress);
    }

    renderPaddle();
    ballGlints.clear();
    let drawnBalls = 0;
    trail.clear();
    for (const ball of lifeLoss ? [] : game.balls) {
      const { x, y, vx, vy, bonus } = ball;
      const color = bonus ? bonusBallColor : 0xfff2cf;
      const flashLife = ballFlashes.get(ball);
      if (flashLife) {
        const fade = flashLife / ballFlashDuration;
        const alpha = Math.min(1, (1 - fade) * 6 + 0.55) * fade;
        const radius = BALL_RADIUS + (reducedMotion.matches ? 5 : 3 + (1 - fade) * 9);
        drawSpark(ballGlints, x, y, radius, 0xffd48a, alpha);
      }
      let view = ballViews[drawnBalls];
      if (!view) {
        view = { graphic: balls.addChild(new Graphics()), kind: null };
        ballViews.push(view);
      }
      if (view.kind !== Boolean(bonus)) {
        view.kind = Boolean(bonus);
        drawBall(view.graphic.clear(), 0, 0, bonus, textures);
      }
      view.graphic.visible = true;
      view.graphic.position.set(x, y);
      drawnBalls++;
      if (reducedMotion.matches || game.phase !== 'playing') continue;
      for (let index = 3; index >= 1; index -= 1) {
        const size = 5 - index;
        trail.rect(x - vx * index * 0.018 - size / 2, y - vy * index * 0.018 - size / 2, size, size)
          .fill({ color, alpha: 0.32 / index });
      }
    }

    for (let i = drawnBalls; i < ballViews.length; i++) ballViews[i].graphic.visible = false;

    dropSparkles.clear();
    powerUps.clear();
    for (const { x, y } of game.shots) drawShot(powerUps, x, y);
    const reduced = reducedMotion.matches;
    for (const drop of game.drops) {
      const { x, y, kind = 'buff' } = drop;
      if (kind === 'buff') {
        const startedAt = giftDropStartedAt.get(drop) ?? game.playTime;
        giftDropStartedAt.set(drop, startedAt);
        drawGiftSparkles(dropSparkles, x, y, game.playTime - startedAt, reduced);
      }
      const airborneTime = drop.bouncedAt !== undefined && !reduced ? game.playTime - drop.bouncedAt : null;
      const compression = airborneTime === null ? 0 : Math.max(0, 1 - airborneTime / heartSquashDuration);
      const rotation = airborneTime === null ? 0 : Math.max(0, airborneTime - heartSquashDuration) * heartSpinSpeed;
      drawDrop(powerUps, x, y, kind, compression, rotation);
    }
    const guardWarning = expiryWarning(game.effectTimeLeft('guards'));
    for (const { x } of game.guards) {
      drawRail(powerUps, x - GUARD.width / 2, game.guardY, GUARD.width, GUARD.height, 'guard', guardWarning);
    }
    const barrierWarning = expiryWarning(game.effectTimeLeft('barrier'));
    for (const { x } of game.barriers) {
      drawRail(powerUps, x + 2, game.barrierY, game.barrierWidth - 4, BARRIER.height, 'barrier', barrierWarning);
    }
  }

  function renderBlasts(now, reduced) {
    if (!blasts.length) return;
    blasts = blasts.filter((blast) => {
      const { x, y, impact, startedAt } = blast;
      const age = now - startedAt;
      const impactFade = 1 - age / impactFlashDuration;
      if (impact) {
        if (reduced || impactFade <= 0) {
          impact.destroy();
          blast.impact = undefined;
        } else {
          impact.scale.set(1 + 0.14 * impactFade, 1 - 0.3 * impactFade);
          impact.alpha = impactFade;
          drawSpark(particles, x, y, 10 + 5 * (1 - impactFade), 0xffebae, impactFade);
        }
      }

      if (age >= blastDuration) return false;
      const waveDelay = reduced ? 0 : impactLead;
      if (age < waveDelay) return true;
      const fade = (blastDuration - age) / (blastDuration - waveDelay);
      const radius = reduced ? TNT.radius : TNT.radius * (1 - 0.57 * fade ** 2);
      particles.circle(x, y, radius)
        .fill({ color: 0xff985a, alpha: 0.22 * fade })
        .stroke({ color: 0xffdf95, width: 3, alpha: fade });
      return true;
    });
  }

  function renderBrickEffects(seconds, now = performance.now()) {
    const reduced = reducedMotion.matches;
    particles.clear();
    renderBlasts(now, reduced);
    if (lifeLoss && !reduced) {
      const fade = 1 - (now - lifeLoss.startedAt) / impactFlashDuration;
      if (fade > 0) {
        const radius = 6 + 5 * (1 - fade);
        drawSpark(particles, lifeLoss.exitRatio * game.width, game.height - BALL_RADIUS, radius, 0xffb3a0, fade);
      }
    }

    for (const flash of durabilityFlashes) {
      flash.life -= seconds;
      const { brick, life } = flash;
      if (!brick.active || life <= 0) continue;
      drawHardCrack(particles, brick, brick.x, brick.y, life / hardFlashDuration * 0.65);
    }
    if (durabilityFlashes.length) durabilityFlashes = durabilityFlashes.filter(({ brick, life }) => brick.active && life > 0);

    for (const spark of sparks) {
      spark.life -= seconds;
      if (spark.life <= 0) continue;
      if (!reduced) {
        spark.x += spark.vx * seconds;
        spark.y += spark.vy * seconds;
      }
      const { x, y, color, shardX, shardY } = spark;
      const alpha = spark.life / (shardX === undefined ? brickSparkDuration : shieldSparkDuration);
      if (shardX !== undefined) {
        particles.poly([
          x + shardX, y + shardY,
          x - shardY * 0.45, y + shardX * 0.45,
          x - shardX, y - shardY,
          x + shardY * 0.45, y - shardX * 0.45,
        ]).fill({ color, alpha }).stroke({ color: 0xeaffff, width: 0.75, alpha });
      } else if (!reduced) {
        particles.rect(x, y, 3, 3).fill({ color, alpha });
      }
    }
    if (sparks.length) sparks = sparks.filter((spark) => spark.life > 0);
  }

  app.ticker.add((ticker) => {
    if (game.phase === 'ready' && !gameView.inert && !document.hidden) primaryAction();
    const elapsedSeconds = Math.min(ticker.elapsedMS, performance.now() - phaseStartedAt) / 1000;
    const seconds = Math.min(ticker.deltaMS / 1000, elapsedSeconds, 0.04);
    const direction = Number(rightKeys.some((key) => keys.has(key))) - Number(leftKeys.some((key) => keys.has(key)));
    updateLifeLoss(seconds);
    if (paddleImpacts.length > 0) {
      for (const impact of paddleImpacts) impact.age += seconds;
      paddleImpacts = paddleImpacts.filter(({ age }) => age < paddleImpactDuration);
    }
    for (const [ball, life] of ballFlashes) {
      if (life <= seconds) ballFlashes.delete(ball);
      else ballFlashes.set(ball, life - seconds);
    }
    const visibleSeconds = document.hidden ? 0 : Math.min(ticker.deltaMS / 1000, elapsedSeconds);
    if (clearAwards) {
      // 在每種獎分出現時先畫出起始分數。
      const nextAward = clearAwards.awards.find(({ startsAt }) => startsAt > clearElapsed);
      clearElapsed = Math.min(clearElapsed + visibleSeconds, nextAward?.startsAt ?? clearAwards.duration);
      if (clearElapsed >= clearAwards.duration) {
        if (game.phase === 'level-clear') {
          game.action();
          phaseStartedAt = performance.now();
        } else {
          finishEndPresentation();
        }
      }
    } else {
      game.update(seconds, { direction, pointerX, elapsedSeconds: game.phase === 'countdown' ? visibleSeconds : elapsedSeconds });
    }
    syncHud();
    renderPlayfield();
    const now = performance.now();
    renderBrickEffects(seconds, now);
    renderFieldShake(now);
  });

  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || gameView.hidden || gameView.inert || event.ctrlKey || event.metaKey || event.altKey) return;
    if (leftKeys.includes(event.code) || rightKeys.includes(event.code)) {
      event.preventDefault();
      pointerX = undefined;
      keys.add(event.code);
    }
    const serveKey = event.code === 'ArrowUp' && !event.target.closest?.('button, a');
    const activateField = event.target === field && game.phase === 'serve' && ['Space', 'Enter'].includes(event.code);
    if (serveKey || activateField) {
      event.preventDefault();
      if (!event.repeat) primaryAction();
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));

  function clearMovement() {
    keys.clear();
    pointerX = undefined;
    gesture = undefined;
    game.stopPaddle();
  }
  window.addEventListener('blur', clearMovement);
  document.addEventListener('fullscreenchange', clearMovement);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearMovement();
  });

  function moveToPointer(event) {
    const bounds = field.getBoundingClientRect();
    if (!bounds.width) return;
    const scale = game.width / bounds.width;
    pointerX = gesture?.paddleX === undefined
      ? (event.clientX - bounds.left) * scale
      : gesture.paddleX + (event.clientX - gesture.x) * scale;
  }

  field.addEventListener('pointerdown', (event) => {
    if (gesture || reportedRunEnd || game.phase === 'level-clear' || event.target.closest('button') || !event.isPrimary || event.button !== 0) return;
    field.focus({ preventScroll: true });
    const mouse = event.pointerType === 'mouse';
    gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY, paddleX: mouse ? undefined : game.paddleX,
      dragged: false, canServe: game.phase === 'serve',
    };
    if (mouse) moveToPointer(event);
    else pointerX = undefined;
    field.setPointerCapture(event.pointerId);
  });
  field.addEventListener('pointermove', (event) => {
    if (reportedRunEnd || game.phase === 'level-clear' || event.target.closest('button')) return;
    if (gesture?.id === event.pointerId) {
      gesture.dragged ||= Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 9;
      moveToPointer(event);
    } else if (!gesture && event.pointerType === 'mouse') {
      moveToPointer(event);
    }
  });
  field.addEventListener('pointerup', (event) => {
    if (gesture?.id !== event.pointerId) return;
    gesture.dragged ||= Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 9;
    if (gesture.paddleX !== undefined) pointerX = undefined;
    else if (gesture.dragged) moveToPointer(event);
    const tapToServe = !gesture.dragged && gesture.canServe && game.phase === 'serve';
    gesture = undefined;
    if (tapToServe) primaryAction();
  });
  function cancelGesture(event) {
    if (gesture?.id !== event.pointerId) return;
    gesture = undefined;
    pointerX = undefined;
    game.stopPaddle();
  }
  field.addEventListener('pointercancel', cancelGesture);
  field.addEventListener('lostpointercapture', cancelGesture);

  byId('overlay').hidden = true;
  syncHud();

  new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    // 等比縮放，多餘空間延伸為球場。
    const scale = Math.min(width / WIDTH, height / HEIGHT);
    const courtWidth = Math.round(width / scale);
    const courtHeight = Math.round(height / scale);
    const bricksChangedWidth = courtWidth !== game.width;
    if (game.resize(courtWidth, courtHeight)) {
      if (bricksChangedWidth) {
        for (const [brick, view] of brickViews) drawBrick(brick, textures, view);
      }
      sparks = [];
      clearBlasts();
      clearFieldShake();
      paddleImpacts.length = 0;
      scorePopups.replaceChildren();
      pointerX = undefined;
      gesture = undefined;
    }
    // Pixels only: physics, touch coordinates and the HUD keep their original dimensions.
    const density = Math.min(devicePixelRatio, 2, Math.sqrt(2073600 / (width * height)));
    app.renderer.resize(courtWidth, courtHeight, density * scale);
    renderPlayfield();
    renderBrickEffects(0);
    app.render();
  }).observe(field);

  return {
    pauseRendering() { app.stop(); },
    setActive(active) {
      clearMovement();
      finishEndPresentation();
      if (!active) {
        clearBlasts();
        clearFieldShake();
        app.stop();
        return;
      }
      game.reset();
      reportedRunEnd = false;
      phaseStartedAt = -Infinity;
      scoringBlast = false;
      syncHud();
      app.start();
    },
  };
}
