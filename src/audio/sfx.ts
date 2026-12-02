import SOUNDS from '../data/sfx.json';
import { SFX } from '../game/Game';
import { settings } from '../settings';

// Sons synthétisés (Web Audio, façon jsfxr) : une note qui glisse de f0 à f1, ou un souffle de bruit filtré.
// Réglages dans data/sfx.json. gap : écart minimum entre deux mêmes sons (pas de mitraille de 200 kills d'un coup).
type Sound = { wave: OscillatorType | 'noise'; f0: number; f1: number; dur: number; vol: number; gap: number };
const DEFS = SFX.map((id) => SOUNDS[id] as Sound);
const last = new Float64Array(SFX.length);
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

// Le navigateur n'autorise le son qu'après un geste du joueur : appelé au premier clic, touche ou bouton.
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch {
    ctx = null; // pas de Web Audio : jeu muet
  }
}

// Contexte audio partagé avec la musique (null tant que le joueur n'a rien touché).
export const audio = () => ctx;

// 1 s de bruit blanc, partagée par les sons et la batterie de la musique.
export function noiseBuffer(c: BaseAudioContext) {
  if (noise?.sampleRate === c.sampleRate) return noise;
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
  return noise;
}

function play(i: number) {
  const s = DEFS[i];
  const c = ctx!;
  const t = c.currentTime;
  if (t - last[i] < s.gap) return;
  last[i] = t;
  const gain = c.createGain();
  gain.gain.setValueAtTime(s.vol * settings.sfxVolume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + s.dur);
  gain.connect(c.destination);
  let src: AudioScheduledSourceNode;
  if (s.wave === 'noise') {
    const b = c.createBufferSource();
    b.buffer = noiseBuffer(c);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(s.f0, t);
    f.frequency.exponentialRampToValueAtTime(s.f1, t + s.dur);
    b.connect(f).connect(gain);
    src = b;
  } else {
    const o = c.createOscillator();
    o.type = s.wave;
    o.frequency.setValueAtTime(s.f0, t);
    o.frequency.exponentialRampToValueAtTime(s.f1, t + s.dur);
    o.connect(gain);
    src = o;
  }
  src.start(t);
  src.stop(t + s.dur);
}

// Joue les sons demandés par le jeu pendant la frame, puis remet les compteurs à zéro.
export function playSounds(counts: Uint8Array) {
  if (ctx && ctx.state === 'running' && settings.sfxVolume > 0) for (let i = 0; i < counts.length; i++) if (counts[i]) play(i);
  counts.fill(0);
}
