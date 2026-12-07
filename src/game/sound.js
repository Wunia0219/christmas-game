const tones = {
  launch: [440, 600, 0.09],
  wall: [190, 160, 0.045],
  paddle: [460, 350, 0.048],
  brick: [680, 930, 0.065],
  'brick-damage': [310, 180, 0.085],
  'brick-reveal': [520, 780, 0.085],
  'tnt-armed': [390, 620, 0.13],
  'tnt-explode': [118, 43, 0.32],
  'shield-break': [450, 275, 0.085],
  'barrier-raise': [235, 345, 0.15],
  'barrier-hit': [300, 200, 0.09],
  shrink: [420, 240, 0.15],
  'extra-ball': [580, 1030, 0.15],
  'heart-bounce': [490, 640, 0.09],
  'heart-catch': [660, 990, 0.16],
  buff: [750, 1250, 0.18],
  guard: [380, 690, 0.12],
  clear: [430, 1050, 0.28],
  miss: [270, 100, 0.23],
};

let audio;
let explosionNoise;
let lastExplosionAt = -Infinity;

export async function playLaunchSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    // 自動發球可能晚於使用者手勢。
    audio ??= new Audio();
    if (audio.state !== 'running') await audio.resume();
    playSound('launch');
  } catch { /* 無音訊時照常發球。 */ }
}

function playExplosionNoise(now) {
  const duration = 0.26;
  if (!explosionNoise) {
    explosionNoise = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const samples = explosionNoise.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = Math.random() * 2 - 1;
    }
  }
  const noise = audio.createBufferSource();
  noise.buffer = explosionNoise;
  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(540, now);
  filter.frequency.exponentialRampToValueAtTime(110, now + duration);
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.65, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  noise.connect(filter).connect(gain).connect(audio.destination);
  noise.start(now);
}

export function playSound(event) {
  const effect = tones[event];
  if (!effect || audio?.state !== 'running') return;
  const [start, end, duration] = effect;
  const now = audio.currentTime;
  const explosion = event === 'tnt-explode';
  const hardHit = event === 'brick-damage';
  // 抑制同時撞磚的音效，以免蓋過爆炸聲。
  if ((explosion || event === 'brick') && now - lastExplosionAt < 0.055) return;
  if (explosion) {
    lastExplosionAt = now;
    playExplosionNoise(now);
  }
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  tone.type = hardHit ? 'square' : 'triangle';
  tone.frequency.setValueAtTime(start, now);
  tone.frequency.exponentialRampToValueAtTime(end, now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(explosion ? 0.25 : hardHit ? 0.065 : 0.12, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  tone.connect(gain).connect(audio.destination);
  tone.start(now);
  tone.stop(now + duration);
}
