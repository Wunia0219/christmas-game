import assert from 'node:assert/strict';
import test from 'node:test';
import { Game } from '../src/game/game.js';
import { bindPaddlePointer } from '../src/game/paddle-pointer.js';

function court() {
  const game = new Game(() => {});
  game.loadLevel('serve');
  const handlers = {};
  const field = {
    addEventListener(type, fn) { handlers[type] = fn; },
    focus() {},
    setPointerCapture() {},
    getBoundingClientRect() { return { left: 10, width: game.width / 2 }; },
  };
  const pointer = bindPaddlePointer(field, game, () => true);
  function send(type, clientX, overrides = {}) {
    handlers[type]({
      pointerId: 1, pointerType: 'touch', button: 0, isPrimary: true,
      target: { closest: () => null }, clientX, ...overrides,
    });
  }
  function step(seconds = 1 / 60) {
    game.update(seconds, { pointerX: pointer.target, touch: pointer.touch });
    pointer.finishFrame();
  }
  return { game, pointer, send, step };
}

test('repeated touches and a short swipe between frames move the paddle without serving', () => {
  const { game, send, step } = court();
  const { paddleX, timeLeft } = game;
  for (const x of [15, 155, 340]) {
    send('pointerdown', x);
    send('pointerup', x);
    step();
  }
  assert.equal(game.paddleX, paddleX);
  send('pointerdown', 20);
  send('pointerup', 26);
  send('lostpointercapture', 26);
  step();
  assert.equal(game.paddleX, paddleX + 12);
  assert.equal(game.balls[0].x, game.paddleX);
  step();
  assert.equal(game.paddleX, paddleX + 12);
  assert.equal(game.phase, 'serve');
  assert.equal(game.timeLeft, timeLeft);
});

test('touch reverses immediately after reaching a wall and stops on release', () => {
  const { game, send, step } = court();
  game.action();
  game.movePaddle(0);
  const edge = game.paddleX;
  send('pointerdown', 150);
  send('pointermove', 30);
  step();
  assert.equal(game.paddleX, edge);
  send('pointermove', 35);
  step();
  assert.equal(game.paddleX, edge + 10);
  send('pointerup', 385);
  step();
  const released = game.paddleX;
  assert(released > edge + 10 && released < edge + 26);
  step(0.2);
  assert.equal(game.paddleX, released);
});

test('moving the mouse to serve preserves the selected position until play resumes', () => {
  const { game, send, step } = court();
  const mouse = { pointerType: 'mouse' };
  send('pointerdown', 75, mouse);
  send('pointerup', 75, mouse);
  step(0.5);
  assert.equal(game.paddleX, 130);
  send('pointermove', 210, mouse);
  step(0.5);
  assert.equal(game.paddleX, 130);
  assert.equal(game.balls[0].x, 130);
  game.action();
  send('pointermove', 220, mouse);
  step(0.1);
  assert(game.paddleX > 130);
});

test('button presses, secondary pointers and cancelled gestures cannot steer the paddle', () => {
  const { game, pointer, send, step } = court();
  const { paddleX } = game;
  send('pointerdown', 30, { target: { closest: () => ({}) } });
  assert.equal(pointer.target, undefined);
  send('pointerdown', 40);
  send('pointermove', 20, { pointerId: 2, isPrimary: false });
  step();
  assert.equal(game.paddleX, paddleX);
  send('pointermove', 75);
  send('pointercancel', 75);
  send('pointerup', 80);
  step();
  assert.equal(pointer.target, undefined);
  assert.equal(game.paddleX, paddleX);
  assert.equal(game.phase, 'serve');
});
