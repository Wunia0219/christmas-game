import { BALL_RADIUS, BARRIER, BUFFS, BUFF_DURATION, CANNON, DROP_RADIUS, GUARD, HEART, HEIGHT, LAUNCH_COUNTDOWN_SECONDS, LIVES, PADDLE, ROUND_SECONDS, SHRINK_DURATION, TIME_BONUS_RATE, TNT, WIDTH } from './constants.js';
import { areBrickNeighbors, layouts, LEVELS, makeBricks } from './levels.js';

const INITIAL_SPEED = 365;
const MAX_SPEED = 585;
const MIN_PADDLE_SPEED = 700;
const PADDLE_CROSSING_SECONDS = 1.05;
const KEYBOARD_START_SPEED_RATIO = 0.25;
const KEYBOARD_ACCELERATION_SECONDS = 0.15;
const KEYBOARD_RELEASE_SECONDS = 0.10;
const KEYBOARD_TURN_BRAKE_SECONDS = 0.055;
const POINTER_SPEED_MULTIPLIER = 1.25;
const POINTER_ACCELERATION_SECONDS = 0.045;
const POINTER_BRAKE_SECONDS = 0.10;
const POINTER_RELEASE_SECONDS = 0.055;
const PADDLE_EDGE_INSET = 8;
const PADDLE_GRACE_TIME = 0.045;
const PADDLE_GRACE_DEPTH = 18;
const DROP_SPEED = 145;
const SHOT_SPEED = 760;
const MAX_STEP = 1 / 120;
const SEPARATION = 0.01;
const CLOCK_EPSILON = 1e-9;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function brickContact(projectile, brick, radius = BALL_RADIUS) {
  // 外擴碰撞框，將飛行物視為點。
  const left = brick.x - radius;
  const right = brick.x + brick.width + radius;
  const top = brick.y - radius;
  const bottom = brick.y + brick.height + radius;
  const { x, y, vx, vy } = projectile;
  if (vx === 0 && (x < left || x > right)) return null;
  if (vy === 0 && (y < top || y > bottom)) return null;

  const enterX = vx === 0 ? -Infinity : ((vx > 0 ? left : right) - x) / vx;
  const leaveX = vx === 0 ? Infinity : ((vx > 0 ? right : left) - x) / vx;
  const enterY = vy === 0 ? -Infinity : ((vy > 0 ? top : bottom) - y) / vy;
  const leaveY = vy === 0 ? Infinity : ((vy > 0 ? bottom : top) - y) / vy;
  const time = Math.max(enterX, enterY);

  if (time < 0 || time > Math.min(leaveX, leaveY)) return null;
  return { time, axis: enterX > enterY ? 'x' : 'y', brick, kind: 'brick' };
}

function paddleContactTime({ x, y, vx, vy }, paddleX, paddleY, paddleVelocity, paddleWidth, radius) {
  const crossing = (paddleY - radius - y) / vy;
  const start = Math.max(0, crossing);
  // 此區垂直等速，可由深度回推越線時間。
  const end = crossing + Math.min(PADDLE_GRACE_TIME, PADDLE_GRACE_DEPTH / vy);
  if (start > end) return null;

  const reach = paddleWidth / 2 + radius;
  const relativeVelocity = vx - paddleVelocity;
  const separation = x - paddleX + relativeVelocity * start;
  if (Math.abs(separation) <= reach) return start;
  if (separation * relativeVelocity >= 0) return null;

  const time = start + (Math.abs(separation) - reach) / Math.abs(relativeVelocity);
  return time <= end ? time : null;
}

export class Game {
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.width = WIDTH;
    this.height = HEIGHT;
    this.reset();
  }

  resize(width, height) {
    if (width === this.width && height === this.height) return false;
    const widthRatio = width / this.width;
    const shiftY = height - this.height;

    const upper = this.barrierY + BARRIER.height + BALL_RADIUS;
    const lower = this.paddleY - BALL_RADIUS;
    const moveY = (y) => y + shiftY * clamp((y - upper) / (lower - upper), 0, 1);
    for (const brick of this.bricks) {
      brick.x *= widthRatio;
      brick.width *= widthRatio;
    }
    for (const ball of this.balls) {
      ball.x = clamp(ball.x * widthRatio, BALL_RADIUS, width - BALL_RADIUS);
      ball.y = moveY(ball.y);
    }
    for (const drop of this.drops) {
      drop.x *= widthRatio;
      if (drop.kind === 'heart') drop.x = clamp(drop.x, DROP_RADIUS, width - DROP_RADIUS);
      drop.y = moveY(drop.y);
    }
    for (const shot of this.shots) {
      shot.x = clamp(shot.x * widthRatio, CANNON.shotRadius, width - CANNON.shotRadius);
      shot.y = moveY(shot.y);
    }
    for (const guard of this.guards) guard.x *= widthRatio;
    for (const barrier of this.barriers) barrier.x *= widthRatio;

    this.width = width;
    this.height = height;
    this.paddleX = this.clampPaddleX(this.paddleX * widthRatio);
    this.stopPaddle();
    if (this.phase === 'ready' || this.phase === 'countdown' || this.phase === 'serve') this.stageBall();
    return true;
  }

  reset(level = 1) {
    if (!Number.isInteger(level) || level < 1 || level > LEVELS) throw new RangeError('Unknown level');
    this.startLevel = level;
    this.level = level;
    this.lives = LIVES;
    this.score = 0;
    this.timeLeft = ROUND_SECONDS;
    this.timeBonus = 0;
    this.hasLaunchedRun = false;
    this.loadLevel('ready');
  }

  loadLevel(phase) {
    this.bricks = makeBricks(this.level, this.width / WIDTH);
    this.layoutBottom = Math.max(...this.bricks.map(({ y, height }) => y + height));
    this.barrierY = Math.max(BARRIER.y, this.layoutBottom + 10);
    this.remaining = this.bricks.length;
    this.levelBonus = 0;
    this.playTime = 0;
    this.clearPowerUps();
    this.paddleX = this.width / 2;
    this.stopPaddle();
    this.stageBall();
    this.launchIn = 0;
    this.phase = phase;
  }

  clearPowerUps() {
    this.effects = {};
    this.drops = [];
    this.guards = [];
    this.barriers = [];
    this.shots = [];
  }

  stageBall() {
    this.balls = [{ x: this.paddleX, y: this.paddleY - BALL_RADIUS, vx: 0, vy: 0 }];
  }

  effectTimeLeft(kind) {
    return Math.max(0, (this.effects[kind] ?? 0) - this.playTime);
  }

  get paddleY() { return this.height - (HEIGHT - PADDLE.y); }

  get cannonY() { return this.paddleY - (PADDLE.y - CANNON.muzzleY); }

  get guardY() { return this.height - (HEIGHT - GUARD.y); }

  get barrierWidth() { return this.width / 3; }

  get paddleWidth() {
    const width = PADDLE.width + (this.effectTimeLeft('wide') > 0 ? 64 : 0);
    return this.effectTimeLeft('shrink') > 0 ? width * 0.75 : width;
  }

  get paddleSpeed() {
    const travel = this.width - PADDLE.width - PADDLE_EDGE_INSET * 2;
    return Math.max(MIN_PADDLE_SPEED, travel / PADDLE_CROSSING_SECONDS);
  }

  get countdownRunning() {
    return this.phase === 'playing';
  }

  clampPaddleX(x) {
    const edge = this.paddleWidth / 2 + PADDLE_EDGE_INSET;
    return clamp(x, edge, this.width - edge);
  }

  movePaddle(x) {
    if (this.phase !== 'ready' && this.phase !== 'countdown' && this.phase !== 'serve' && this.phase !== 'playing') return;
    this.paddleX = this.clampPaddleX(x);
    if (this.phase !== 'playing') this.balls[0].x = this.paddleX;
  }

  stopPaddle() {
    this.paddleVelocity = 0;
    this.pointerSteering = false;
  }

  rampPaddleVelocity(seconds, goal, acceleration, startVelocity = this.paddleVelocity) {
    const maxChange = acceleration * seconds;
    const change = clamp(goal - startVelocity, -maxChange, maxChange);
    const rampTime = Math.abs(change) / acceleration;
    this.paddleVelocity = startVelocity + change;
    return this.paddleVelocity * seconds - change * rampTime / 2;
  }

  updatePaddle(seconds, direction, pointerX) {
    const speed = this.paddleSpeed;
    const topSpeed = speed * POINTER_SPEED_MULTIPLIER;
    let offset;
    if (!direction && pointerX !== undefined) {
      this.pointerSteering = true;
      const target = this.clampPaddleX(pointerX);
      const distance = target - this.paddleX;
      const braking = topSpeed / POINTER_BRAKE_SECONDS;
      // 預留一步的煞車距離，讓接近目標時的速度逐步降到零。
      const brakingStep = braking * seconds;
      const speedLimit = Math.sqrt(2 * braking * Math.abs(distance) + brakingStep ** 2) - brakingStep;
      const goal = Math.sign(distance) * Math.min(topSpeed, speedLimit);
      const slowing = goal * this.paddleVelocity < 0 || Math.abs(goal) < Math.abs(this.paddleVelocity);
      offset = this.rampPaddleVelocity(seconds, goal, slowing ? braking : topSpeed / POINTER_ACCELERATION_SECONDS);
      const nearRest = Math.abs(distance) < 0.5 && Math.abs(this.paddleVelocity) < brakingStep;
      if (distance === 0 || offset / distance >= 1 || nearRest) {
        this.movePaddle(target);
        this.stopPaddle();
        return;
      }
    } else if (!direction && this.pointerSteering) {
      offset = this.rampPaddleVelocity(seconds, 0, topSpeed / POINTER_RELEASE_SECONDS);
    } else {
      this.pointerSteering = false;
      const targetVelocity = direction * speed;
      const startVelocity = clamp(this.paddleVelocity, -speed, speed) || targetVelocity * KEYBOARD_START_SPEED_RATIO;
      let goal = targetVelocity;
      let acceleration = speed * (1 - KEYBOARD_START_SPEED_RATIO) / KEYBOARD_ACCELERATION_SECONDS;
      if (!direction) {
        acceleration = speed / KEYBOARD_RELEASE_SECONDS;
      } else if (direction * startVelocity < 0) {
        goal = 0;
        acceleration = speed / KEYBOARD_TURN_BRAKE_SECONDS;
      }
      offset = this.rampPaddleVelocity(seconds, goal, acceleration, startVelocity);
    }

    const nextX = this.paddleX + offset;
    this.movePaddle(nextX);
    if (this.paddleX !== nextX || this.paddleVelocity === 0) this.stopPaddle();
  }

  action() {
    if (this.phase === 'playing' || this.phase === 'countdown') return;
    if (this.phase === 'serve') {
      this.launchBall();
      return;
    }
    if (this.phase === 'lost' || this.phase === 'time-up' || this.phase === 'won') this.reset(this.startLevel);
    if (this.phase === 'level-clear') {
      this.level += 1;
      this.loadLevel('ready');
    }

    this.launchIn = LAUNCH_COUNTDOWN_SECONDS;
    this.phase = 'countdown';
  }

  launchBall() {
    const speed = INITIAL_SPEED + (this.level - 1) * 32;
    const direction = this.paddleX > this.width / 2 ? -1 : 1;
    const [ball] = this.balls;
    ball.vx = speed * 0.36 * direction;
    ball.vy = -Math.sqrt(speed ** 2 - ball.vx ** 2);
    this.phase = 'playing';
    const firstLaunch = !this.hasLaunchedRun;
    this.hasLaunchedRun = true;
    this.onEvent('launch', { firstLaunch });
  }

  advanceClock(seconds) {
    if (!this.countdownRunning) return;
    this.timeLeft = Math.max(0, this.timeLeft - seconds);
    if (this.timeLeft > CLOCK_EPSILON) return;
    this.timeLeft = 0;
    this.phase = 'time-up';
    this.balls = [];
    this.clearPowerUps();
  }

  findContact(ball, duration, paddleX, paddleVelocity) {
    let closest = null;
    const consider = (contact) => {
      if (contact && contact.time >= 0 && contact.time <= duration && (!closest || contact.time < closest.time)) {
        closest = contact;
      }
    };

    if (ball.vx !== 0) {
      const wall = ball.vx < 0 ? BALL_RADIUS : this.width - BALL_RADIUS;
      consider({ time: (wall - ball.x) / ball.vx, axis: 'x', kind: 'wall' });
    }
    if (ball.vy < 0) {
      consider({ time: (BALL_RADIUS - ball.y) / ball.vy, axis: 'y', kind: 'wall' });
    }
    if (ball.vy > 0) {
      const time = paddleContactTime(ball, paddleX, this.paddleY, paddleVelocity, this.paddleWidth, BALL_RADIUS);
      if (time !== null) {
        consider({ time, axis: 'y', kind: 'paddle' });
      }
      const guardTime = (this.guardY - BALL_RADIUS - ball.y) / ball.vy;
      const guardX = ball.x + ball.vx * guardTime;
      for (const guard of this.guards) {
        if (Math.abs(guardX - guard.x) <= GUARD.width / 2 + BALL_RADIUS) {
          consider({ time: guardTime, axis: 'y', kind: 'guard', guard });
        }
      }
      consider({ time: (this.height + BALL_RADIUS - ball.y) / ball.vy, kind: 'miss' });
    }
    consider(this.findAttackContact(ball, BALL_RADIUS, closest?.time ?? duration));
    return closest;
  }

  findAttackContact(projectile, radius, duration) {
    let closest = null;
    if (projectile.vy < 0 && this.barriers.length > 0) {
      const time = (this.barrierY + BARRIER.height + radius - projectile.y) / projectile.vy;
      if (time >= 0 && time <= duration) {
        const x = projectile.x + projectile.vx * time;
        const barrier = this.barriers.find((segment) => x >= segment.x && x < segment.x + this.barrierWidth);
        if (barrier) closest = { time, axis: 'y', kind: 'barrier-hit', barrier };
      }
    }
    // Test the swept bounds before the exact collision. Keep the original scan order for ties.
    const endX = projectile.x + projectile.vx * duration, endY = projectile.y + projectile.vy * duration;
    const margin = radius + 1e-7;
    const left = Math.min(projectile.x, endX) - margin, right = Math.max(projectile.x, endX) + margin;
    const top = Math.min(projectile.y, endY) - margin, bottom = Math.max(projectile.y, endY) + margin;
    let concealed;
    for (const brick of this.bricks) {
      if (!brick.active || brick.y > bottom || brick.y + brick.height < top || brick.x > right || brick.x + brick.width < left) continue;
      const contact = brickContact(projectile, brick, radius);
      if (!contact || contact.time > duration) continue;
      if (brick.kind === 'invisible') (concealed ??= []).push(contact);
      else if (!closest || contact.time < closest.time) closest = contact;
    }

    // 只揭露首次實體碰撞前穿過的隱形磚。
    const travelTime = closest?.time ?? duration;
    if (concealed) for (const { brick, time } of concealed) {
      if (time < travelTime) this.hitBrick(brick);
    }
    return closest;
  }

  update(seconds, { direction = 0, pointerX, elapsedSeconds = seconds } = {}) {
    if (this.phase !== 'playing') {
      if (this.phase === 'ready' || this.phase === 'countdown' || this.phase === 'serve') {
        while (seconds > 0 && (direction || pointerX !== undefined || this.paddleVelocity)) {
          const step = Math.min(seconds, MAX_STEP);
          this.updatePaddle(step, direction, pointerX);
          seconds -= step;
        }
      }
      if (this.phase === 'countdown') {
        this.launchIn = Math.max(0, this.launchIn - elapsedSeconds);
        if (this.launchIn <= CLOCK_EPSILON) {
          this.launchIn = 0;
          this.launchBall();
        }
      }
      return;
    }

    // 遊戲時鐘仍須計入物理步長上限略過的時間。
    this.advanceClock(Math.max(0, elapsedSeconds - seconds));
    while (seconds > 0 && this.phase === 'playing' && this.timeLeft > CLOCK_EPSILON) {
      const step = Math.min(seconds, MAX_STEP, this.timeLeft);
      this.timeLeft -= step;
      this.updatePlay(step, direction, pointerX);
      seconds -= step;
    }
    this.advanceClock(seconds);
  }

  updatePlay(seconds, direction, pointerX) {
    this.playTime += seconds;
    if (this.effectTimeLeft('guards') === 0) this.guards.length = 0;
    if (this.effectTimeLeft('barrier') === 0) this.barriers.length = 0;

    const paddleStartX = this.paddleX;
    this.updatePaddle(seconds, direction, pointerX);
    const paddleVelocity = (this.paddleX - paddleStartX) / seconds;

    // 新生的球與砲彈從下一步開始移動。
    const shotCount = this.shots.length;
    let lastExitTime = -Infinity;
    let lastExitX;
    for (let index = this.balls.length - 1; index >= 0; index -= 1) {
      const ball = this.balls[index];
      const exitTime = this.updateBall(ball, seconds, paddleStartX, paddleVelocity);
      if (exitTime !== undefined) {
        this.balls.splice(index, 1);
        // 依越線時間決定最後落點。
        if (exitTime > lastExitTime) {
          lastExitTime = exitTime;
          lastExitX = ball.x;
        }
      }
      if (this.phase !== 'playing') return;
    }

    if (this.balls.length === 0) {
      this.lives -= 1;
      this.phase = this.lives > 0 ? 'serve' : 'lost';
      this.clearPowerUps();
      this.stopPaddle();
      if (this.lives > 0) {
        this.stageBall();
        this.movePaddle(this.paddleX);
      }
      this.onEvent('miss', { x: lastExitX });
      return;
    }

    this.updateShots(seconds, shotCount);
    if (this.phase !== 'playing') return;
    this.updateTnt();
    if (this.phase === 'playing') this.updateDrops(seconds, paddleStartX, paddleVelocity);
  }

  updateShots(seconds, shotCount) {
    for (let index = shotCount - 1; index >= 0; index -= 1) {
      const shot = this.shots[index];
      const contact = this.findAttackContact(shot, CANNON.shotRadius, seconds);
      if (contact) {
        this.shots.splice(index, 1);
        if (contact.kind === 'barrier-hit') this.breakBarrier(contact.barrier);
        else this.hitBrick(contact.brick);
        if (this.phase !== 'playing') return;
      } else {
        shot.y += shot.vy * seconds;
        if (shot.y < -CANNON.shotRadius) this.shots.splice(index, 1);
      }
    }
  }

  updateTnt() {
    for (const brick of this.bricks) {
      if (!brick.active || brick.detonatesAt === undefined || brick.detonatesAt > this.playTime) continue;
      const x = brick.x + brick.width / 2;
      const y = brick.y + brick.height / 2;
      const scoreBeforeBlast = this.score;
      this.onEvent('tnt-explode', { brick, x, y });
      this.destroyBrick(brick);

      for (const target of this.bricks) {
        if (this.phase !== 'playing') break;
        if (!target.active) continue;
        const dx = x - clamp(x, target.x, target.x + target.width);
        const dy = y - clamp(y, target.y, target.y + target.height);
        if (dx * dx + dy * dy > TNT.radius ** 2) continue;
        this.hitBrick(target);
      }
      const points = this.score - scoreBeforeBlast - this.levelBonus - this.timeBonus;
      this.onEvent('tnt-score', { x, y, points });
      if (this.phase !== 'playing') return;
    }
  }

  updateDrops(seconds, paddleStartX, paddleVelocity) {
    for (let index = this.drops.length - 1; index >= 0; index -= 1) {
      const drop = this.drops[index];
      if (drop.kind === 'heart') {
        if (this.updateHeartDrop(drop, seconds, paddleStartX, paddleVelocity)) this.drops.splice(index, 1);
        continue;
      }
      const falling = { x: drop.x, y: drop.y, vx: 0, vy: DROP_SPEED };
      const time = paddleContactTime(falling, paddleStartX, this.paddleY, paddleVelocity, this.paddleWidth, DROP_RADIUS);
      drop.y += DROP_SPEED * seconds;
      if (time !== null && time <= seconds) {
        this.drops.splice(index, 1);
        if (drop.kind === 'shrink') {
          this.effects.shrink = this.playTime + SHRINK_DURATION;
          this.onEvent('shrink');
        } else {
          this.activateBuff(BUFFS[Math.floor(Math.random() * BUFFS.length)]);
        }
      } else if (drop.y > this.height + DROP_RADIUS) {
        this.drops.splice(index, 1);
      }
    }
  }

  updateHeartDrop(drop, seconds, paddleStartX, paddleVelocity) {
    let remaining = seconds;
    let paddleX = paddleStartX;
    while (remaining > 0) {
      const { x, y, vx, vy, bounces } = drop;
      const wallX = vx < 0 ? DROP_RADIUS : this.width - DROP_RADIUS;
      const wallTime = vx === 0 ? Infinity : Math.max(0, (wallX - x) / vx);
      const step = Math.min(remaining, wallTime);
      const nextVy = bounces === 0
        ? Math.min(HEART.fallSpeed, vy + HEART.popGravity * step)
        : vy + HEART.reboundGravity * step;
      const verticalSpeed = (vy + nextVy) / 2;
      const contact = step > 0 && verticalSpeed > 0
        ? paddleContactTime({ x, y, vx, vy: verticalSpeed }, paddleX, this.paddleY, paddleVelocity, this.paddleWidth, DROP_RADIUS)
        : null;

      if (contact !== null && contact <= step) {
        const contactX = x + vx * contact;
        const contactY = this.paddleY - DROP_RADIUS;
        if (bounces > 0) {
          const restored = this.lives < LIVES;
          const points = restored ? 0 : HEART.catchPoints;
          if (restored) this.lives += 1;
          this.score += points;
          this.onEvent('heart-catch', { x: contactX, y: contactY, restored, points });
          return true;
        }

        remaining -= contact;
        paddleX += paddleVelocity * contact;
        const intoCourt = contactX < this.width / 2 ? 1 : -1;
        const direction = Math.sign(vx) || Math.sign(contactX - paddleX) || intoCourt;
        Object.assign(drop, {
          x: contactX,
          y: contactY,
          vx: direction * HEART.lateralSpeed,
          vy: -Math.sqrt(2 * HEART.reboundGravity * HEART.reboundHeight),
          bounces: bounces + 1,
          bouncedAt: this.playTime - remaining,
        });
        this.onEvent('heart-bounce', { count: drop.bounces });
        continue;
      }

      if (wallTime <= remaining) {
        drop.x = wallX;
        drop.vx = -vx;
      } else {
        drop.x = x + vx * step;
      }
      drop.y = y + verticalSpeed * step;
      drop.vy = nextVy;
      remaining -= step;
      paddleX += paddleVelocity * step;
    }

    return drop.y > this.height + DROP_RADIUS;
  }

  activateBuff(kind) {
    this.effects[kind] = this.playTime + BUFF_DURATION;
    if (kind === 'wide') this.movePaddle(this.paddleX);
    if (kind === 'guards') {
      this.guards = [137, WIDTH / 2, WIDTH - 137].map((x) => ({ x: x * (this.width / WIDTH) }));
    }
    this.onEvent('buff', kind);
  }

  updateBall(ball, seconds, paddleX, paddleVelocity) {
    let timeLeft = seconds;
    for (let bounce = 0; bounce < 8 && timeLeft > 0 && this.phase === 'playing'; bounce += 1) {
      const contact = this.findContact(ball, timeLeft, paddleX, paddleVelocity);
      const elapsed = contact?.time ?? timeLeft;
      ball.x += ball.vx * elapsed;
      ball.y += ball.vy * elapsed;
      paddleX += paddleVelocity * elapsed;
      timeLeft -= elapsed;
      if (contact?.kind === 'miss') return seconds - timeLeft;
      if (contact) this.handleContact(ball, contact, paddleX);
    }
  }

  handleContact(ball, contact, paddleX) {
    if (contact.kind === 'paddle') {
      const aim = clamp((ball.x - paddleX) / (this.paddleWidth / 2), -1, 1);
      const direction = Math.sign(aim || ball.vx || 1);
      const angle = Math.max(0.13, Math.abs(aim) * 1.06) * direction;
      const speed = Math.min(MAX_SPEED, Math.hypot(ball.vx, ball.vy) + 4);
      ball.vx = Math.sin(angle) * speed;
      ball.vy = -Math.cos(angle) * speed;
      ball.y = this.paddleY - BALL_RADIUS;
      if (this.effectTimeLeft('cannons') > 0) {
        const offset = this.paddleWidth / 2 - CANNON.inset;
        for (const x of [paddleX - offset, paddleX + offset]) {
          this.shots.push({ x, y: this.cannonY - CANNON.shotRadius, vx: 0, vy: -SHOT_SPEED });
        }
      }
    } else if (contact.axis === 'x') {
      ball.vx *= -1;
    } else {
      ball.vy *= -1;
    }

    // 微移出接觸面，避免重複碰撞。
    if (contact.axis === 'x') ball.x += Math.sign(ball.vx) * SEPARATION;
    else ball.y += Math.sign(ball.vy) * SEPARATION;

    if (contact.kind === 'brick') {
      this.hitBrick(contact.brick);
      return;
    }
    if (contact.kind === 'barrier-hit') {
      this.breakBarrier(contact.barrier);
      return;
    }
    if (contact.kind === 'paddle') {
      const halfWidth = this.paddleWidth / 2;
      const x = clamp(ball.x, paddleX - halfWidth, paddleX + halfWidth);
      this.onEvent('paddle', { x, y: this.paddleY });
      return;
    }
    if (contact.kind === 'guard') {
      this.guards.splice(this.guards.indexOf(contact.guard), 1);
      if (this.guards.length === 0) delete this.effects.guards;
    }
    this.onEvent(contact.kind);
  }

  hitBrick(brick) {
    if (!brick.active) return;
    if (brick.kind === 'invisible') {
      brick.kind = 'standard';
      this.onEvent('brick-reveal', brick);
      return;
    }
    if (brick.shielded) {
      brick.shielded = false;
      this.onEvent('shield-break', brick);
      return;
    }
    if (brick.kind === 'tnt') {
      if (brick.detonatesAt === undefined) {
        brick.detonatesAt = this.playTime + TNT.delay;
        this.onEvent('tnt-armed', brick);
      }
      return;
    }
    if (brick.kind === 'hard') {
      brick.hitsLeft -= 1;
      if (brick.hitsLeft > 0) {
        this.onEvent('brick-damage', brick);
        return;
      }
    }
    this.destroyBrick(brick);
  }

  destroyBrick(brick) {
    brick.active = false;
    this.score += brick.points;
    this.remaining -= 1;
    if (this.remaining === 0) {
      this.phase = this.level < LEVELS ? 'level-clear' : 'won';
      this.levelBonus = layouts[this.level - 1].clearBonus;
      this.score += this.levelBonus;
      if (this.phase === 'won' && this.startLevel === 1) {
        this.timeBonus = Math.floor(this.timeLeft + CLOCK_EPSILON) * TIME_BONUS_RATE;
        this.score += this.timeBonus;
      }
      this.balls = [];
      this.clearPowerUps();
      this.onEvent('clear', brick);
      return;
    }

    if (brick.kind === 'extra-ball') {
      // 從角落內側出球，以便命中緊鄰的磚塊。
      const insetX = Math.min(BALL_RADIUS, brick.width / 2);
      const left = brick.x + insetX;
      const right = brick.x + brick.width - insetX;
      const top = brick.y + BALL_RADIUS;
      const bottom = brick.y + brick.height - BALL_RADIUS;
      const horizontalSpeed = 190;
      const verticalSpeed = 310;
      const spawnedBalls = [
        { x: left, y: top, vx: -horizontalSpeed, vy: -verticalSpeed, bonus: true },
        { x: right, y: top, vx: horizontalSpeed, vy: -verticalSpeed, bonus: true },
        { x: left, y: bottom, vx: -horizontalSpeed, vy: verticalSpeed, bonus: true },
        { x: right, y: bottom, vx: horizontalSpeed, vy: verticalSpeed, bonus: true },
      ];
      this.balls.push(...spawnedBalls);
      this.onEvent('extra-ball', brick, spawnedBalls);
      return;
    }
    if (brick.kind === 'buff' || brick.kind === 'shrink' || brick.kind === 'heart') {
      const drop = { x: brick.x + brick.width / 2, y: brick.y + brick.height / 2, kind: brick.kind };
      if (brick.kind === 'heart') Object.assign(drop, { vx: 0, vy: -HEART.popSpeed, bounces: 0 });
      this.drops.push(drop);
    }
    if (brick.kind === 'shield') this.shieldAdjacentBricks(brick);
    if (brick.kind === 'barrier') {
      this.effects.barrier = this.playTime + BARRIER.duration;
      this.barriers = [0, 1, 2].map((index) => ({ x: index * this.barrierWidth }));
      this.onEvent('barrier-raise');
    }
    this.onEvent('brick', brick);
  }

  shieldAdjacentBricks(source) {
    const x = source.x + source.width / 2;
    const y = source.y + source.height / 2;
    const distance = (target) => Math.hypot(target.x + target.width / 2 - x, target.y + target.height / 2 - y);
    const neighbors = this.bricks.filter((target) => target.active && !target.shielded && target.detonatesAt === undefined
      && areBrickNeighbors(source, target, this.width / WIDTH));
    neighbors.sort((a, b) => distance(a) - distance(b));
    for (const target of neighbors.slice(0, 2)) {
      target.shielded = true;
      this.onEvent('shield-raise', target);
    }
  }

  breakBarrier(barrier) {
    this.barriers.splice(this.barriers.indexOf(barrier), 1);
    if (this.barriers.length === 0) delete this.effects.barrier;
    this.onEvent('barrier-hit');
  }
}
