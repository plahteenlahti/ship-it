// Sound effects: recorded samples (dice, chips, cards, wood) from Kenney's CC0 packs.
import type { Sfx } from '../three/BoardScene';

type Name = Sfx | 'turn';

/** Each sound picks one of its takes at random so repeats do not sound identical. */
const BANK: Record<Name, { files: string[]; gain: number }> = {
  dice: { files: ['dice1', 'dice2', 'dice3'], gain: 0.9 },
  hop: { files: ['hop1', 'hop2', 'hop3'], gain: 0.5 },
  coin: { files: ['coin1', 'coin2', 'coin3'], gain: 0.7 },
  pay: { files: ['pay1', 'pay2'], gain: 0.7 },
  buy: { files: ['buy1', 'buy2'], gain: 0.85 },
  build: { files: ['build1', 'build2'], gain: 0.9 },
  card: { files: ['card1', 'card2'], gain: 0.8 },
  whoosh: { files: ['whoosh'], gain: 0.8 },
  snow: { files: ['snow'], gain: 0.6 },
  out: { files: ['out'], gain: 0.9 },
  win: { files: ['bell', 'win'], gain: 0.8 },
  turn: { files: ['grab'], gain: 0.6 },
};

let ctx: AudioContext | null = null;
let muted = false;
let loading = false;
const buffers = new Map<string, AudioBuffer>();

export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem('shipit:muted', value ? '1' : '0');
  } catch {}
}

export function loadMuted(): boolean {
  try {
    muted = localStorage.getItem('shipit:muted') === '1';
  } catch {}
  return muted;
}

async function loadAll(audio: AudioContext) {
  if (loading) return;
  loading = true;
  const files = [...new Set(Object.values(BANK).flatMap((b) => b.files))];
  await Promise.all(
    files.map(async (f) => {
      try {
        const res = await fetch(`/sfx/${f}.mp3`);
        buffers.set(f, await audio.decodeAudioData(await res.arrayBuffer()));
      } catch {
        // A missing sound is not worth interrupting the game for.
      }
    }),
  );
}

/** Browsers only allow audio after a tap or key press. */
export function unlockAudio() {
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx = new Ctor();
    void loadAll(ctx);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function play(file: string, gain: number, delay = 0, rate = 1) {
  const buffer = buffers.get(file);
  if (!ctx || !buffer) return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
  const g = ctx.createGain();
  g.gain.value = gain * (0.85 + Math.random() * 0.15);
  src.connect(g).connect(ctx.destination);
  src.start(ctx.currentTime + delay);
}

export function sfx(name: Name, n = 0) {
  if (muted || !ctx || ctx.state !== 'running') return;
  const bank = BANK[name];
  if (!bank) return;
  if (name === 'dice') {
    // The board calls this once per bounce: one full throw, then lighter taps.
    if (n === 0) play(bank.files[Math.floor(Math.random() * bank.files.length)], bank.gain);
    else play('hop1', 0.3 / n, 0, 1.5);
    return;
  }
  if (name === 'win') {
    play('bell', 0.55);
    [0.05, 0.3, 0.6, 0.95].forEach((t) => play('win', bank.gain, t));
    [0.2, 0.5, 0.8].forEach((t) => play('coin2', 0.6, t));
    return;
  }
  play(bank.files[Math.floor(Math.random() * bank.files.length)], bank.gain);
}
