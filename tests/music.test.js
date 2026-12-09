import assert from 'node:assert/strict';
import test from 'node:test';

test('an early animation frame preserves the starting volume and the fade still completes', async t => {
  const music = { volume: 0 };
  let nextFrame;
  globalThis.document = { getElementById: () => music, addEventListener() {} };
  globalThis.window = { addEventListener() {} };
  globalThis.requestAnimationFrame = callback => { nextFrame = callback; return 1; };
  globalThis.cancelAnimationFrame = () => { nextFrame = undefined; };
  t.after(() => {
    for (const key of ['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame']) delete globalThis[key];
  });
  t.mock.method(performance, 'now', () => 100);
  const { fadeBackgroundMusic } = await import('../src/shared/music.js');
  function tick(time) {
    const callback = nextFrame;
    nextFrame = undefined;
    callback(time);
    return music.volume;
  }

  for (const [start, target] of [[0, 0.28], [1, 0]]) {
    music.volume = start;
    fadeBackgroundMusic(target);
    assert.equal(tick(94), start);
    assert.equal(tick(260), (start + target) / 2);
    assert.equal(tick(450), target);
    assert.equal(nextFrame, undefined);
  }
});
