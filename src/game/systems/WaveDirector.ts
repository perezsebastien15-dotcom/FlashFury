// Vagues d'une map, lues dans data/waves/<map>.json (spec §9). Tous les instants sont en fraction de la durée du run.
export interface WaveSegment {
  at: number;
  enemies: string[]; // tirés au hasard, à parts égales
  rate: number; // apparitions par seconde, interpolées jusqu'au segment suivant
  max: number; // ennemis simultanés au plus, interpolé de même
}
export type WaveEventType = 'encircle' | 'rush' | 'swarm';
export interface WaveEvent {
  at: number;
  type: WaveEventType;
  enemy: string;
  count: number;
}
export interface Waves {
  segments: WaveSegment[];
  events: WaveEvent[];
  elites: { from: number; every: number; enemies: string[] };
  bosses: { at: number; enemy: string; hp: number }[]; // hp : multiplicateur (le 2e passage est renforcé)
  props: { every: number; max: number; enemy: string };
}

// Ce que le directeur demande au jeu.
export interface Spawner {
  alive: number; // ennemis vivants (hors décor)
  props: number; // décors cassables présents
  spawn(enemy: string, elite: boolean): void;
  boss(enemy: string, hp: number): void;
  event(ev: WaveEvent): void;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

// Pur : avance avec le temps de jeu, sans connaître le rendu ni le pool. Testé.
export class WaveDirector {
  private acc = 0;
  private nextEvent = 0;
  private nextBoss = 0;
  private elites = 0; // élites déjà lâchées
  private props = 0; // créneaux de décor déjà passés

  constructor(private readonly w: Waves, private readonly duration: number) {}

  // Segment en cours et valeurs interpolées vers le suivant, à la fraction t du run.
  current(t: number) {
    const s = this.w.segments;
    let i = 0;
    while (i + 1 < s.length && s[i + 1].at <= t) i++;
    const a = s[i];
    const b = s[i + 1] ?? a;
    const k = b === a ? 0 : (t - a.at) / (b.at - a.at);
    return { enemies: a.enemies, rate: lerp(a.rate, b.rate, k), max: Math.round(lerp(a.max, b.max, k)) };
  }

  step(time: number, dt: number, g: Spawner, rng: () => number) {
    const t = time / this.duration;
    const seg = this.current(t);
    this.acc = Math.min(this.acc + seg.rate * dt, 1 + seg.rate * dt);
    while (this.acc >= 1 && g.alive < seg.max) {
      this.acc--;
      g.spawn(seg.enemies[Math.floor(rng() * seg.enemies.length)], false);
    }
    this.acc = Math.min(this.acc, 1);
    const ev = this.w.events;
    while (this.nextEvent < ev.length && ev[this.nextEvent].at <= t) g.event(ev[this.nextEvent++]);
    const bo = this.w.bosses;
    while (this.nextBoss < bo.length && bo[this.nextBoss].at <= t) {
      const b = bo[this.nextBoss++];
      g.boss(b.enemy, b.hp);
    }
    const el = this.w.elites;
    if (t >= el.from + this.elites * el.every) {
      this.elites++;
      g.spawn(el.enemies[Math.floor(rng() * el.enemies.length)], true);
    }
    const p = this.w.props;
    if (t >= (this.props + 1) * p.every) {
      this.props++;
      if (g.props < p.max) g.spawn(p.enemy, false);
    }
  }
}
