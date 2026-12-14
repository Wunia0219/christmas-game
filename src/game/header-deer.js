import { deerSprites } from '../../assets/sprites/deer/animations.js';
import { reducedMotion } from '../shared/motion.js';

const { anchor, frameSize, animations, snowflake } = deerSprites;
const spriteDirectory = new URL('../../assets/sprites/deer/', import.meta.url);
const standingHeight = anchor.y - 29 / 256;
const ambientFlakes = [
  { x: .02, phase: .23, period: 5500, size: 13 },
  { x: .13, phase: .68, period: 4700, size: 15 },
  { x: .23, phase: .49, period: 6800, size: 10 },
  { x: .35, phase: .06, period: 4900, size: 17 },
  { x: .48, phase: .81, period: 6100, size: 12 },
  { x: .61, phase: .38, period: 5700, size: 16 },
  { x: .74, phase: .56, period: 7100, size: 11 },
  { x: .87, phase: .11, period: 5400, size: 14 },
  { x: .98, phase: .73, period: 6400, size: 12 },
];

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = new URL(file, spriteDirectory).href;
  });
}

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

export function createHeaderDeer(canvas) {
  const context = canvas.getContext('2d');
  if (!context) return { setActive() {} };

  const atlases = new Map();
  let snowImage;
  let loading = false;
  let active = false;
  let width = 0;
  let height = 0;
  let ground = 0;
  let spriteSize = 0;
  let frameRequest = 0;
  let lastTime;
  let sceneTime = 0;
  let stillUntil = 450;
  let action;
  let actionStart = 0;
  let previousAction;
  let queue = [];
  let position = .78;
  let walkEnd = position;
  let direction = 1;

  function drawSnow(time) {
    if (!snowImage) return;
    const turn = 2 * Math.PI;
    const sway = Math.min(width * .12, 22);
    const breeze = Math.sin(time / 7600 * turn);
    for (const flake of ambientFlakes) {
      const phase = (time / flake.period + flake.phase) % 1;
      const size = Math.min(flake.size, width * .22, ground * .27);
      const drift = .76 * Math.sin((phase + flake.x) * turn) + .24 * breeze;
      const x = (width - size - 2 * sway) * flake.x + sway * (1 + drift);
      const y = (ground + size) * phase - size;
      context.globalAlpha = .9 * Math.min(1, phase * 6, (1 - phase) * 6);
      context.drawImage(snowImage, x, y, size, size);
    }
    context.globalAlpha = 1;
  }

  function startAction(trail, spriteSize) {
    if (!queue.length) {
      queue = [...atlases.keys()];
      for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [queue[i], queue[j]] = [queue[j], queue[i]];
      }
      if (queue.length > 1 && queue[0] === previousAction) {
        [queue[0], queue[1]] = [queue[1], queue[0]];
      }
    }
    action = queue.shift();
    actionStart = sceneTime;
    if (action === 'walk' && trail > 0) {
      const stride = Math.min(1, spriteSize * .43 / trail);
      const available = direction === 1 ? 1 - position : position;
      if (available < stride * .66) direction *= -1;
      walkEnd = clamp(position + direction * stride, 0, 1);
    }
  }

  function draw() {
    context.clearRect(0, 0, width, height);
    const inset = spriteSize * .4;
    const trail = width - inset * 2;
    const moving = !reducedMotion.matches;
    if (moving && !action && atlases.size && sceneTime >= stillUntil) {
      startAction(trail, spriteSize);
    }

    const elapsed = sceneTime - actionStart;
    if (action && elapsed >= animations[action].durationMs) {
      if (action === 'walk') position = walkEnd;
      previousAction = action;
      action = undefined;
      stillUntil = sceneTime + 400 + Math.random() * 450;
    }
    const step = action === 'walk' ? clamp((elapsed - 210) / 3290, 0, 1) : 0;
    const travel = step * step * (3 - 2 * step);
    const deerX = inset + trail * (position + (walkEnd - position) * travel);
    drawSnow(moving ? sceneTime : 0);

    const clip = moving && action ? action : 'watchSnow';
    const atlas = atlases.get(clip) ?? atlases.values().next().value;
    if (atlas && !context.isContextLost?.()) {
      const { columns, durationMs, frameCount } = animations[clip];
      const frame = moving && action ? Math.floor(elapsed * frameCount / durationMs) : 0;
      const sx = (frame % columns) * frameSize.width;
      const sy = Math.floor(frame / columns) * frameSize.height;
      context.save();
      context.translate(deerX, ground);
      context.scale(direction, 1);
      context.drawImage(atlas, sx, sy, frameSize.width, frameSize.height,
        -anchor.x * spriteSize, -anchor.y * spriteSize, spriteSize, spriteSize);
      context.restore();
      if (!canvas.hasAttribute('data-painted')) canvas.setAttribute('data-painted', '');
    }
  }

  function tick(now) {
    if (lastTime === undefined || now - lastTime >= 1000 / 30 - 1) {
      sceneTime += lastTime === undefined ? 0 : Math.min(100, now - lastTime);
      lastTime = now;
      draw();
    }
    frameRequest = requestAnimationFrame(tick);
  }

  function refresh() {
    cancelAnimationFrame(frameRequest);
    lastTime = undefined;
    if (!active || document.hidden || width < 8 || height < 8) return;
    draw();
    if (!reducedMotion.matches) frameRequest = requestAnimationFrame(tick);
  }

  function measure() {
    const bounds = canvas.getBoundingClientRect();
    ({ width, height } = bounds);
    if (width < 8 || height < 8) return;
    const rimOverlap = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--deer-rim-overlap')) || 0;
    ground = height - rimOverlap;
    spriteSize = Math.min((ground - 5) / standingHeight, width / .9);
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    refresh();
  }
  new ResizeObserver(measure).observe(canvas);
  canvas.addEventListener('contextlost', () => canvas.removeAttribute('data-painted'));
  canvas.addEventListener('contextrestored', measure);
  document.addEventListener('visibilitychange', refresh);
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      action = undefined;
      walkEnd = position;
      stillUntil = sceneTime + 450;
    }
    refresh();
  });

  // 在大廳預載，進場或連線恢復時重試。
  async function preload() {
    if (loading) return;
    loading = true;
    try {
      for (const name of ['watchSnow', 'walk', 'warmHands']) {
        if (atlases.has(name)) continue;
        try { atlases.set(name, await loadImage(animations[name].image)); }
        catch { continue; }
        refresh();
      }
    } finally {
      loading = false;
    }
  }
  void loadImage(snowflake.image).then((image) => { snowImage = image; refresh(); }).catch(() => {});
  void preload();
  window.addEventListener('online', preload);

  return {
    setActive(value) {
      active = value;
      if (active) {
        void preload();
        measure();
        return;
      }
      refresh();
    },
  };
}
