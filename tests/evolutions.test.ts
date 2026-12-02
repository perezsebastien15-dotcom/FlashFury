import { describe, expect, it } from 'vitest';
import { ENEMY_IDS, Game, K_ZONE, STEP } from '../src/game/Game';
import { completesEvolution, readyEvolutions } from '../src/game/evolutions';
import { effective, EVOLUTION_IDS, EVOLUTIONS, type EvolutionId, maxLevel, playerStats, weaponKind } from '../src/game/stats';

const still = { moveX: 0, moveY: 0 };
const SKULL = ENEMY_IDS.indexOf('skull');

// Partie avec une seule arme, déjà évoluée (rng = 0,5 : apparitions à gauche, flaques à gauche aussi).
function evolved(id: EvolutionId) {
  const g = new Game('port', 'tatoueur', () => 0.5);
  g.weapons.length = 0;
  const e = EVOLUTIONS[id];
  g.choose({ kind: 'weapon', id: e.weapon, level: maxLevel(e.weapon) });
  g.choose({ kind: 'passive', id: e.passive, level: 1 });
  g.evolve(id);
  g.player.iframes = 1e9;
  return g;
}

describe('évolutions prêtes (spec §6)', () => {
  it('arme au max + passif requis, à n’importe quel niveau', () => {
    expect(readyEvolutions([{ id: 'dague', level: 8 }, { id: 'fer', level: 1 }])).toEqual(['destin']);
    expect(readyEvolutions([{ id: 'dague', level: 7 }, { id: 'fer', level: 5 }])).toEqual([]);
    expect(readyEvolutions([{ id: 'dague', level: 8 }])).toEqual([]);
  });
  it('Encre pure sert à deux évolutions', () => {
    expect(readyEvolutions([{ id: 'dermographe', level: 8 }, { id: 'flaque', level: 8 }, { id: 'encre_pure', level: 2 }]).sort()).toEqual(['machine', 'maree']);
  });
  it('indicateur du level up : seulement le choix qui complète une évolution', () => {
    const owned = [{ id: 'dague', level: 7 }, { id: 'fer', level: 1 }];
    expect(completesEvolution({ kind: 'weapon', id: 'dague', level: 8 }, owned)).toBe(true);
    expect(completesEvolution({ kind: 'passive', id: 'fer', level: 2 }, owned)).toBe(false);
    expect(completesEvolution({ kind: 'passive', id: 'fer', level: 1 }, [{ id: 'dague', level: 8 }])).toBe(true);
    expect(completesEvolution({ kind: 'heal' }, owned)).toBe(false);
  });
  it('chaque évolution a une arme et un passif qui existent, et des stats', () => {
    expect(EVOLUTION_IDS).toHaveLength(12);
    for (const id of EVOLUTION_IDS) expect(effective(id, 1, playerStats([])).damage).toBeGreaterThan(0);
  });
});

describe('coffre et évolution', () => {
  it('le coffre donne l’évolution en premier, dans la même case ; l’arme de base ne revient plus', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.choose({ kind: 'weapon', id: 'dague', level: 1 });
    g.choose({ kind: 'weapon', id: 'dague', level: 8 });
    g.choose({ kind: 'passive', id: 'fer', level: 1 });
    const slot = g.weapons.findIndex((w) => w.id === 'dague');
    g.openChest();
    expect(g.chestRewards![0]).toEqual({ kind: 'evolution', id: 'destin' });
    expect(g.weapons[slot]).toMatchObject({ id: 'destin', kind: 'dagger', level: 1 });
    for (let k = 0; k < 20; k++) for (const c of g.choices()) expect(c.kind === 'weapon' && (c.id === 'dague' || c.id === 'destin')).toBe(false);
  });
  it('sans évolution prête, le coffre monte des niveaux comme avant', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.openChest();
    expect(g.chestRewards!.every((c) => c.kind !== 'evolution')).toBe(true);
    expect(g.weapons[0].level).toBeGreaterThan(1);
  });
  it('Nuée et Couronne deviennent permanentes', () => {
    expect(weaponKind('nuee')).toBe('ball');
    const g = evolved('couronne');
    expect(g.projectiles.count).toBe(8);
  });
});

describe('chaque évolution tue', () => {
  // Où poser le crâne pour être dans la zone de l'arme.
  const spot = (g: Game) => {
    const w = g.weapons[0];
    return w.kind === 'ball' ? w.s.orbit : w.kind === 'puddle' ? -Math.sqrt(0.5) * w.s.range : 40;
  };
  it.each(EVOLUTION_IDS.filter((id) => weaponKind(id) !== 'curse'))('%s', (id) => {
    const g = evolved(id);
    const x = spot(g);
    g.spawnEnemy(SKULL, x, 0);
    const e = g.enemies.f;
    for (let i = 0; i < 10 / STEP && !g.kills; i++) {
      g.update(still);
      if (!g.enemies.count) continue;
      e.x[0] = e.px[0] = x;
      e.y[0] = e.py[0] = 0;
    }
    expect(g.kills).toBe(1);
  });
  it('Malédiction totale marque tout ce qui est à portée', () => {
    const g = evolved('malediction');
    for (let k = 0; k < 20; k++) g.spawnEnemy(SKULL, 100 + k * 10, 50);
    g.update(still);
    const e = g.enemies.f;
    for (let i = 0; i < g.enemies.count; i++) expect(e.mark[i]).toBeGreaterThan(0);
  });
});

describe('effets des évolutions', () => {
  it('Rose éternelle : chaque ennemi tué soigne', () => {
    const g = evolved('rose_eternelle');
    g.player.hp = 50;
    g.spawnEnemy(SKULL, 30, 0);
    for (let i = 0; i < 60 && !g.kills; i++) g.update(still);
    expect(g.kills).toBe(1);
    expect(g.player.hp).toBe(51);
  });
  it('Dague du destin : critique garanti, ricochet vers un deuxième ennemi', () => {
    const g = evolved('destin');
    const e = g.enemies.f;
    const s = g.weapons[0].s;
    g.spawnEnemy(SKULL, 60, 0);
    g.spawnEnemy(SKULL, 60, 80);
    e.hp[0] = e.hp[1] = 1e6;
    for (let i = 0; i < 1 / STEP; i++) g.update(still);
    expect((1e6 - e.hp[0]) % (s.damage * 2)).toBeCloseTo(0);
    expect(e.hp[1]).toBeLessThan(1e6); // touché par ricochet, alors que la dague vise le plus proche
  });
  it('Hydre : le poison continue après l’éclair', () => {
    const g = evolved('hydre');
    g.weapons[0].cool = 0;
    g.spawnEnemy(SKULL, 100, 0);
    const e = g.enemies.f;
    e.hp[0] = 1e6;
    g.update(still);
    g.weapons[0].cool = 1e9; // plus d'éclair
    const hp = e.hp[0];
    for (let i = 0; i < 30; i++) g.update(still);
    expect(e.hp[0]).toBeLessThan(hp);
    expect(e.psnT[0]).toBeGreaterThan(0);
  });
  it('Baiser fatal : le charmé épargne le joueur et frappe ses voisins', () => {
    const g = evolved('baiser_fatal');
    g.weapons[0].cool = 1e9;
    g.player.iframes = 0;
    g.spawnEnemy(SKULL, 5, 0); // charmé, au contact du joueur
    g.spawnEnemy(SKULL, 300, 0); // charmé, loin
    g.spawnEnemy(SKULL, 315, 0); // collé au précédent
    const e = g.enemies.f;
    e.hp[0] = e.hp[1] = e.hp[2] = 1e6;
    e.charm[0] = e.charm[1] = 5;
    g.update(still);
    expect(g.player.hp).toBe(g.player.maxHp);
    expect(e.hp[2]).toBeLessThan(1e6);
  });
  it('Boulet de canon : l’onde de choc touche aussi les voisins', () => {
    const g = evolved('canon');
    const x = g.weapons[0].s.orbit;
    g.spawnEnemy(SKULL, x, 0);
    g.spawnEnemy(SKULL, x + 50, 0); // hors du boulet, dans l'onde
    const e = g.enemies.f;
    e.hp[0] = e.hp[1] = 1e6;
    for (let i = 0; i < 3 && e.hp[0] === 1e6; i++) g.update(still);
    expect(e.hp[0]).toBeLessThan(1e6);
    expect(e.hp[1]).toBeLessThan(1e6);
  });
  it('Chaîne de l’enfer : le coup laisse du feu au sol', () => {
    const g = evolved('enfer');
    g.update(still);
    const f = g.projectiles.f;
    const zones = Array.from({ length: g.projectiles.count }, (_, i) => f.kind[i]).filter((k) => k === K_ZONE);
    expect(zones).toHaveLength(g.weapons[0].s.fire * g.weapons[0].s.amount); // un feu par coup de fouet
  });
});
