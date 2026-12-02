import MUSIC from '../data/music.json';
import { settings } from '../settings';
import { audio, noiseBuffer } from './sfx';

// Musique générée (Web Audio), comme les sons : un séquenceur joue les partitions de data/music.json.
// Style psychobilly / surf : contrebasse slappée, guitare twang avec écho court, accords en contretemps, batterie.
// Partition : 16 doubles croches par mesure ; nombre = demi-tons au-dessus de l'accord de la mesure,
// « - » = la note précédente tient, « . » = silence, « x » = coup (batterie, accords).
type Step = [semi: number, len: number] | null;
type Track = { bpm: number; swing: number; key: number; prog: string[]; bass: string[]; lead: string[]; chords: string[]; kick: string[]; snare: string[]; hat: string[] };
type Parsed = { bpm: number; swing: number; key: number; roots: number[]; minor: boolean[]; parts: Record<'bass' | 'lead' | 'chords' | 'kick' | 'snare' | 'hat', Step[][]> };
const MIX = MUSIC.mix;

export function parseBar(bar: string): Step[] {
  const tok = bar.trim().split(/\s+/);
  if (tok.length !== 16) throw new Error(`mesure de ${tok.length} pas : « ${bar} »`);
  return tok.map((s, i) => {
    if (s === '.' || s === '-') return null;
    let len = 1;
    while (tok[i + len] === '-') len++;
    if (s === 'x') return [0, len];
    const n = Number(s);
    if (!Number.isInteger(n)) throw new Error(`note inconnue « ${s} »`);
    return [n, len];
  });
}

export function parseTrack(t: Track): Parsed {
  const bars = (a: string[]) => a.map(parseBar);
  return {
    bpm: t.bpm,
    swing: t.swing,
    key: t.key,
    roots: t.prog.map((c) => parseInt(c, 10)),
    minor: t.prog.map((c) => c.endsWith('m')),
    parts: { bass: bars(t.bass), lead: bars(t.lead), chords: bars(t.chords), kick: bars(t.kick), snare: bars(t.snare), hat: bars(t.hat) },
  };
}

export const TRACK_IDS = Object.keys(MUSIC.tracks);
const TRACKS: Record<string, Parsed> = Object.fromEntries(Object.entries(MUSIC.tracks).map(([id, t]) => [id, parseTrack(t)]));

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// Sortie : volume général + écho court (slapback rockabilly) pour la guitare.
export type Bus = { out: GainNode; echo: GainNode };
export function makeBus(c: BaseAudioContext, dest: AudioNode): Bus {
  const out = c.createGain();
  out.connect(dest);
  const echo = c.createGain();
  const delay = c.createDelay(1);
  delay.delayTime.value = MIX.echo.time;
  const fb = c.createGain();
  fb.gain.value = MIX.echo.feedback;
  const wet = c.createGain();
  wet.gain.value = MIX.echo.wet;
  echo.connect(delay).connect(fb).connect(delay);
  delay.connect(wet).connect(out);
  echo.connect(out);
  return { out, echo };
}

function env(c: BaseAudioContext, dest: AudioNode, vol: number, t: number, dur: number) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(dest);
  return g;
}

function tone(c: BaseAudioContext, dest: AudioNode, wave: OscillatorType, f: number, t: number, dur: number) {
  const o = c.createOscillator();
  o.type = wave;
  o.frequency.value = f;
  o.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(c: BaseAudioContext, dest: AudioNode, type: BiquadFilterType, f: number, t: number, dur: number) {
  const b = c.createBufferSource();
  b.buffer = noiseBuffer(c);
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.frequency.value = f;
  b.connect(fl).connect(dest);
  b.start(t, Math.random() * 0.5);
  b.stop(t + dur + 0.02);
}

// Une double croche de la piste : batterie, basse, accords, guitare.
export function playStep(c: BaseAudioContext, bus: Bus, tr: Parsed, step: number, t: number) {
  const sd = 60 / tr.bpm / 4;
  const bar = Math.floor(step / 16) % tr.roots.length;
  const s = step % 16;
  const base = tr.key + tr.roots[bar];
  const at = (part: Step[][]) => part[bar % part.length][s];
  const o = bus.out;
  if (at(tr.parts.kick)) {
    const g = env(c, o, MIX.kick, t, 0.18);
    const k = c.createOscillator();
    k.frequency.setValueAtTime(150, t);
    k.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    k.connect(g);
    k.start(t);
    k.stop(t + 0.2);
  }
  if (at(tr.parts.snare)) {
    noise(c, env(c, o, MIX.snare, t, 0.13), 'bandpass', 1800, t, 0.13);
    tone(c, env(c, o, MIX.snare * 0.6, t, 0.06), 'triangle', 185, t, 0.06);
  }
  if (at(tr.parts.hat)) noise(c, env(c, o, MIX.hat, t, 0.035), 'highpass', 7000, t, 0.035);
  const b = at(tr.parts.bass);
  if (b) {
    const dur = Math.max(0.12, b[1] * sd * 0.9);
    tone(c, env(c, o, MIX.bass, t, dur), 'triangle', hz(base + b[0]), t, dur);
    noise(c, env(c, o, MIX.slap, t, 0.02), 'highpass', 2500, t, 0.02); // claquement de la corde
  }
  if (at(tr.parts.chords)) {
    const third = tr.minor[bar] ? 3 : 4;
    for (const n of [0, third, 7]) {
      const f = c.createBiquadFilter();
      f.frequency.value = 1600;
      f.connect(env(c, o, MIX.chords, t, sd * 0.8));
      tone(c, f, 'square', hz(base + 12 + n), t, sd * 0.8);
    }
  }
  const l = at(tr.parts.lead);
  if (l) {
    const dur = l[1] * sd + 0.06;
    const f = c.createBiquadFilter();
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(900, t + dur); // attaque claquante qui s'assourdit : twang
    f.connect(env(c, bus.echo, MIX.lead, t, dur));
    tone(c, f, 'sawtooth', hz(base + 24 + l[0]), t, dur);
  }
}

let bus: Bus | null = null;
let cur: string | null = null;
let step = 0;
let next = 0;

// Appelé à chaque frame : id = piste voulue (null = silence), running = false en pause (la piste reprend où elle en était).
export function updateMusic(id: string | null, running: boolean) {
  const c = audio();
  if (!c || c.state !== 'running') return;
  bus ??= makeBus(c, c.destination);
  const tr = id ? TRACKS[id] : undefined;
  const on = !!tr && running && settings.musicVolume > 0;
  bus.out.gain.setTargetAtTime(on ? settings.musicVolume * MIX.master : 0, c.currentTime, 0.05);
  if (!on) {
    next = 0;
    return;
  }
  if (id !== cur) [cur, step, next] = [id, 0, 0];
  const sd = 60 / tr.bpm / 4;
  if (next < c.currentTime) next = c.currentTime + 0.05;
  // On programme 150 ms d'avance : la musique ne dépend pas de la régularité des frames.
  while (next < c.currentTime + 0.15) {
    playStep(c, bus, tr, step, next + (step % 2 ? tr.swing * sd : 0));
    step = (step + 1) % (tr.roots.length * 16);
    next += sd;
  }
}
