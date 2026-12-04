import { describe, expect, it } from 'vitest';
import PORT from '../src/data/waves/port.json';
import ENEMIES from '../src/data/enemies.json';
import GAME from '../src/data/game.json';
import { ENEMY_IDS, Game, H_THORN, H_TRAIL, H_WARN, PICKUP_KINDS, STEP } from '../src/game/Game';
import { type Spawner, type WaveEvent, WaveDirector, type Waves } from '../src/game/systems/WaveDirector';

const W: Waves = {
  segments: [
    { at: 0, enemies: ['a'], rate: 2, max: 10 },
    { at: 0.5, enemies: ['a', 'b'], rate: 6, max: 30 },
  ],
  events: [{ at: 0.25, type: 'swarm', enemy: 'a', count: 5 }],
  elites: { from: 0.5, every: 0.25, enemies: ['b'] },
  bosses: [{ at: 0.6, enemy: 'boss', hp: 2 }],
  props: { every: 0.1, max: 2, enemy: 'p' },
};

// Spawner factice : compte ce que le directeur demande.
function fake() {
  const log = { spawned: [] as string[], elites: [] as string[], events: [] as WaveEvent[], props: 0, bosses: [] as string[] };
  const s: Spawner = {
    get alive() {
      return log.spawned.length;
    },
    get props() {
      return log.props;
    },
    spawn(enemy, elite) {
      if (enemy === 'p') log.props++;
      else (elite ? log.elites : log.spawned).push(enemy);
    },
    boss: (enemy, hp) => log.bosses.push(`${enemy}×${hp}`),
    event: (ev) => log.events.push(ev),
  };
  return { s, log };
}

// 100 s de run, avance de t0 à t1 (s).
function run(d: WaveDirector, s: Spawner, t0: number, t1: number) {
  for (let t = t0; t < t1; t += STEP) d.step(t, STEP, s, () => 0.99);
}

describe('WaveDirector (spec §9)', () => {
  it('interpole rythme et plafond entre deux segments', () => {
    const d = new WaveDirector(W, 100);
    expect(d.current(0.25)).toEqual({ enemies: ['a'], rate: 4, max: 20 });
    expect(d.current(0.9)).toMatchObject({ enemies: ['a', 'b'], rate: 6, max: 30 });
  });
  it('apparitions au rythme du segment, jamais au-delà du plafond', () => {
    const d = new WaveDirector(W, 100);
    const { s, log } = fake();
    run(d, s, 0, 2);
    expect(log.spawned.length).toBeGreaterThanOrEqual(3);
    expect(log.spawned.length).toBeLessThanOrEqual(5);
    run(d, s, 2, 20);
    expect(log.spawned.length).toBeLessThanOrEqual(d.current(0.2).max);
  });
  it('événement une seule fois, à son heure ; élites à intervalle ; décors plafonnés', () => {
    const d = new WaveDirector(W, 100);
    const { s, log } = fake();
    run(d, s, 0, 24);
    expect(log.events).toHaveLength(0);
    run(d, s, 24, 100);
    expect(log.events).toHaveLength(1);
    expect(log.elites).toEqual(['b', 'b']); // à 50 et 75 %
    expect(log.props).toBe(2);
    expect(log.bosses).toEqual(['boss×2']);
  });
  it('les vagues du Port ne nomment que des ennemis qui existent', () => {
    const names = [...PORT.segments.flatMap((s) => s.enemies), ...PORT.events.map((e) => e.enemy), ...PORT.elites.enemies, ...PORT.bosses.map((b) => b.enemy), PORT.props.enemy];
    for (const n of names) expect(ENEMY_IDS).toContain(n);
  });
});

describe('bestiaire, élites, coffres et objets (spec §4, §8)', () => {
  const type = (id: string) => ENEMY_IDS.indexOf(id as (typeof ENEMY_IDS)[number]);
  const bare = () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    g.stress = 0;
    return g;
  };
  const steps = (g: Game, s: number) => {
    for (let i = 0; i < s / STEP; i++) g.update({ moveX: 0, moveY: 0 });
  };

  it('la Rose carnivore ne bouge pas et tire une épine qui blesse', () => {
    const g = bare();
    const i = g.spawnEnemy(type('rose'), 200, 0);
    g.enemies.f.t[i] = 10; // prête à tirer
    steps(g, 0.1);
    expect(g.enemies.f.x[i]).toBe(200);
    expect(g.hazards.f.kind[0]).toBe(H_THORN);
    steps(g, 1.5);
    expect(g.player.hp).toBeLessThan(g.player.maxHp);
  });
  it('la Méduse laisse une traînée qui ralentit le joueur', () => {
    const g = bare();
    const i = g.spawnEnemy(type('jelly'), 0, 0);
    g.enemies.f.t[i] = 10;
    g.player.iframes = 1e9;
    steps(g, STEP);
    expect(g.player.slow).toBeGreaterThan(0);
  });
  it('la Panthère bondit : bien plus rapide pendant le saut', () => {
    const g = bare();
    const i = g.spawnEnemy(type('panther'), 400, 0);
    const e = g.enemies.f;
    e.t[i] = 0;
    steps(g, 0.5);
    const slow = 400 - e.x[i];
    e.t[i] = 10; // fin de l'approche : saute au pas suivant
    const x = e.x[i];
    steps(g, 0.3);
    expect(x - e.x[i]).toBeGreaterThan(slow * 2);
  });
  it('un élite a 2× la taille, 10× les PV, et lâche un coffre', () => {
    const g = bare();
    const i = g.spawnEnemy(type('skull'), 300, 0, true);
    const e = g.enemies.f;
    expect(e.r[i]).toBe(28);
    expect(e.hp[i]).toBe(100);
    e.dead[i] = 1;
    steps(g, STEP);
    expect(PICKUP_KINDS[g.pickups.f.kind[0]]).toBe('chest');
  });
  it('un coffre donne 1, 3 ou 5 niveaux et fige le run jusqu’à ce qu’on les ait vus', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.usePickup('chest');
    expect(g.chestRewards).toHaveLength(1); // rng 0,5 : tirage « 1 » (poids 70 sur 100)
    expect(g.weapons[0].level).toBe(2);
    const t = g.time;
    g.update({ moveX: 0, moveY: 0 });
    expect(g.time).toBe(t);
  });
  it('un brasero cassé lâche un objet, pas une goutte ni un kill', () => {
    const g = bare();
    const i = g.spawnEnemy(type('brazier'), 300, 0);
    g.enemies.f.dead[i] = 1;
    steps(g, STEP);
    expect(g.pickups.count).toBe(1);
    expect(g.kills).toBe(0);
    expect(g.gems.count).toBe(0);
  });
  it('le Flash tue tout ce qui est à l’écran, pas au-delà', () => {
    const g = bare();
    g.setView(1280, 720);
    g.spawnEnemy(type('demon'), 200, 0);
    g.spawnEnemy(type('demon'), 1000, 0);
    g.usePickup('bomb');
    steps(g, STEP);
    expect(g.kills).toBe(1);
  });
});

describe('boss et Faucheuse (spec §4, §8)', () => {
  const type = (id: string) => ENEMY_IDS.indexOf(id as (typeof ENEMY_IDS)[number]);
  const bare = () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    g.stress = 0;
    g.setView(1280, 720);
    return g;
  };
  const steps = (g: Game, s: number) => {
    for (let i = 0; i < s / STEP; i++) g.update({ moveX: 0, moveY: 0 });
  };
  const ready = (g: Game, id: string, x = 300) => {
    const i = g.spawnEnemy(type(id), x, 0);
    g.enemies.f.t[i] = 99; // attaque au pas suivant
    return i;
  };
  const count = (g: Game, kind: number) => Array.from(g.hazards.f.kind.subarray(0, g.hazards.count)).filter((k) => k === kind).length;

  it('le Kraken annonce sa frappe 1 s avant : rien pendant l’avertissement, des dégâts ensuite', () => {
    const g = bare();
    ready(g, 'kraken', 600);
    steps(g, STEP);
    expect(count(g, H_WARN)).toBe(3);
    expect(g.hazards.f.x[0]).toBe(0); // la première vise le joueur
    steps(g, 0.9);
    expect(g.player.hp).toBe(g.player.maxHp);
    steps(g, 0.2);
    expect(g.player.hp).toBeLessThan(g.player.maxHp);
  });
  it('le Tatoueur fou : éventail d’épines, puis invocation', () => {
    const g = bare();
    ready(g, 'madtattoo', 400);
    steps(g, 1.05);
    expect(count(g, H_THORN)).toBe(9);
    g.enemies.f.t[0] = 99;
    steps(g, 1.05);
    const daggers = Array.from(g.enemies.f.type.subarray(0, g.enemies.count)).filter((t) => t === type('dagger'));
    expect(daggers).toHaveLength(6); // les vagues continuent à côté : on ne compte que les invoqués
  });
  it('la Calavera se téléporte et laisse une tombe qui crache des crânes', () => {
    const g = bare();
    g.player.iframes = 1e9;
    ready(g, 'calavera', 600);
    steps(g, 1.05);
    expect(g.enemies.f.x[0]).not.toBe(600);
    const tomb = Array.from(g.enemies.f.type.subarray(0, g.enemies.count)).indexOf(type('tomb'));
    expect(tomb).toBeGreaterThan(0);
    g.enemies.f.t[tomb] = 99;
    steps(g, STEP);
    expect(Array.from(g.enemies.f.type.subarray(0, g.enemies.count))).toContain(type('skull'));
  });
  it('le Baron laisse des zones de malédiction qui ralentissent', () => {
    const g = bare();
    g.player.iframes = 1e9;
    ready(g, 'baron', 600);
    steps(g, 1.05);
    expect(count(g, H_TRAIL)).toBe(8);
    expect(g.player.slow).toBeGreaterThan(0);
  });
  it('un boss ne recule pas, survit au Flash et lâche un coffre', () => {
    const g = bare();
    const i = g.spawnEnemy(type('kraken'), 200, 0);
    g.hit(i, 0, 1, 0, 500);
    expect(g.enemies.f.kx[i]).toBe(0);
    g.usePickup('bomb');
    steps(g, STEP);
    expect(g.enemies.count).toBe(1);
    g.enemies.f.dead[0] = 1;
    steps(g, STEP);
    expect(g.pickups.count).toBe(1); // kind[0] vaut « coffre » même sur un pool vide : compter d'abord
    expect(PICKUP_KINDS[g.pickups.f.kind[0]]).toBe('chest');
  });
  it('le 2e passage du Kraken est renforcé (×2 PV)', () => {
    const g = bare();
    const i = g.spawnBoss(type('kraken'), 2);
    expect(g.enemies.f.hp[i]).toBe(ENEMIES.kraken.hp * 2);
    expect(g.bossIndex()).toBe(i);
  });
  it('fin du chrono : victoire, terrain vidé, la Faucheuse tue en un coup ; une nouvelle, plus forte, chaque minute', () => {
    const g = bare();
    g.spawnEnemy(type('skull'), 300, 0);
    g.time = g.duration - STEP / 2;
    steps(g, STEP);
    expect(g.victory).toBe(true);
    expect(g.enemies.count).toBe(1);
    expect(g.enemies.f.type[0]).toBe(type('reaper'));
    const hp = g.enemies.f.hp[0];
    g.enemies.f.x[0] = g.enemies.f.px[0] = 2; // au contact
    g.enemies.f.y[0] = 0;
    g.player.hp = 1e4;
    steps(g, STEP);
    expect(g.over).toBe(true);
    const h = bare();
    h.time = h.duration;
    h.player.iframes = 1e9;
    h.enemies.f.hp.fill(0);
    steps(h, GAME.reaper.every + 0.1);
    expect(h.enemies.count).toBe(2);
    expect(h.enemies.f.hpMax[1]).toBe(hp * (1 + GAME.reaper.hpGrowth));
  });
});
