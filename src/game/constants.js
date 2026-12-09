export const WIDTH = 800;
export const HEIGHT = 480;
export const BRICK = { width: 48.4, height: 19 };
export const LIVES = 3;
export const ROUND_SECONDS = 120;
export const LAUNCH_COUNTDOWN_SECONDS = 3;
export const TIME_BONUS_RATE = 20;
export const BALL_RADIUS = 7;
export const PADDLE = { width: 112, height: 16, y: 447 };
export const DROP_RADIUS = 11;
export const HEART = {
  popSpeed: 135,
  popGravity: 285,
  fallSpeed: 92,
  reboundGravity: 180,
  reboundHeight: 168,
  lateralSpeed: 170,
  catchPoints: 250,
};
export const GUARD = { y: 470, width: 210, height: 8 };
export const BARRIER = { y: 230, width: WIDTH / 3, height: 9, duration: 6 };
export const CANNON = { inset: 9, muzzleY: PADDLE.y - 12, shotRadius: 3 };
export const TNT = { delay: 0.75, radius: 47 };
export const BUFF_DURATION = 12;
export const SHRINK_DURATION = 5;
export const BUFFS = ['wide', 'guards', 'cannons'];

export const END_MESSAGES = { lost: '遊戲結束', 'time-up': '時間到', won: '三關全破' };
