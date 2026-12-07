// Local-only benchmark. No authorization, phone numbers, API calls or scores are used.
const template = document.getElementById('activity-game');
template.replaceWith(template.content);
document.getElementById('activity-gate').hidden = true;
document.getElementById('activity-content').hidden = false;
document.getElementById('lobby-view').hidden = true;
document.getElementById('game-view').hidden = false;
document.documentElement.classList.remove('lobby-page');
let seed = 117;
Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
const start = performance.now();
const { initGame } = await import('/src/game/view.js');
const { createHeaderDeer } = await import('/src/game/header-deer.js');
const controller = await initGame({ onRunEnd() {} });
const deer = createHeaderDeer(document.querySelector('#header-deer'), document.querySelector('#game-view .organization-logo'));
const frame = document.querySelector('.game-frame');
const field = document.getElementById('field');
const output = document.createElement('output');
output.style.cssText = 'position:fixed;bottom:0;left:0;z-index:99;color:white;background:#123;font:14px monospace';
output.textContent = '採樣中';
document.body.append(output);
const times = [];
let previous, first;
const ready = Math.round(performance.now()-start);
controller.setActive(true);
deer.setActive(true);
function sample(now) {
  first ??= now;
  if (previous !== undefined) times.push(now-previous);
  previous = now;
  if (frame.dataset.phase === 'serve') field.dispatchEvent(new KeyboardEvent('keydown',{code:'ArrowUp',bubbles:true}));
  if (now-first < 12000) return requestAnimationFrame(sample);
  controller.setActive(false); deer.setActive(false);
  times.sort((a,b)=>a-b);
  const q = v => Number(times[Math.floor(times.length*v)].toFixed(1));
  output.textContent=JSON.stringify({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,readyMs:ready,
    frames:times.length,p50ms:q(.50),p95ms:q(.95),over33ms:times.filter(t=>t>33.5).length,hidden:document.hidden});
}
requestAnimationFrame(sample);
