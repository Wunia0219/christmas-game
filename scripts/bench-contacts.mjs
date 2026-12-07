import { Game } from '../src/game/game.js';
const game = new Game(()=>{});
game.reset(3);
// Keep the brick layout fixed so repeated samples do exactly the same work.
for (const brick of game.bricks) if (brick.kind === 'invisible') brick.kind = 'standard';
const projectiles = Array.from({length:1024}, (_,i)=>({
  x: (i*97)%game.width, y:(i*137)%game.height, vx: i%2 ? 280 : -280, vy:i%3 ? -330 : 330
}));
function measure() {
  let hits=0;
  const start=performance.now();
  for(let i=0;i<102400;i++) if(game.findAttackContact(projectiles[i%1024],7,1/120)) hits++;
  return [Math.round(performance.now()-start),hits];
}
measure(); const runs=Array.from({length:7},measure).sort((a,b)=>a[0]-b[0]);
console.log({medianMs:runs[3][0], contacts:runs[3][1],queries:102400,bricks:game.bricks.length});
