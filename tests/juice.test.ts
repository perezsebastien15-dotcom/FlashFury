import { describe, expect, it } from 'vitest';
import GAME from '../src/data/game.json';
import MAPS from '../src/data/maps.json';
import { ENEMY_IDS, Game, SFX } from '../src/game/Game';
import { decorAt } from '../src/game/mapfx';

const still = { moveX: 0, moveY: 0 };
const SKULL = ENEMY_IDS.indexOf('skull');

describe('juice (spec §11)', () => {
  it('un coup : chiffre de dégâts, flash, son, dégâts comptés pour son arme', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    const j = g.spawnEnemy(SKULL, 300, 0);
    g.hit(j, 0, 4, 0);
    expect(g.numbers.count).toBe(1);
    expect(g.numbers.f.v[0]).toBe(4);
    expect(g.enemies.f.flash[j]).toBeGreaterThan(0);
    expect(g.sounds[SFX.indexOf('hit')]).toBe(1);
    expect(g.damageBy[0]).toBe(4);
  });
  it('60 chiffres au plus à l’écran, puis ils s’effacent', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    const j = g.spawnEnemy(SKULL, 300, 0);
    g.enemies.f.hp[j] = 1e9;
    for (let k = 0; k < 100; k++) g.hit(j, 0, 1, 0);
    expect(g.numbers.count).toBe(GAME.juice.numbers);
    for (let k = 0; k < 60; k++) g.update(still);
    expect(g.numbers.count).toBe(0);
  });
  it('mort d’un boss : hit-stop, secousse et éclaboussure', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    const i = g.spawnEnemy(ENEMY_IDS.indexOf('kraken'), 600, 0);
    g.enemies.f.dead[i] = 1;
    g.update(still);
    expect(g.hitStop).toBe(GAME.juice.hitStop);
    expect(g.shake).toBeGreaterThan(0);
    expect(g.fx.count).toBeGreaterThan(0);
    expect(g.sounds[SFX.indexOf('boss')]).toBe(1);
  });
  it('le poison compte pour l’Hydre', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    g.choose({ kind: 'weapon', id: 'serpent', level: 8 });
    g.choose({ kind: 'passive', id: 'venin', level: 1 });
    g.evolve('hydre');
    g.weapons[0].cool = 1e9;
    const j = g.spawnEnemy(SKULL, 300, 0);
    const e = g.enemies.f;
    e.hp[j] = 1e6;
    e.psn[j] = 10;
    e.psnT[j] = 1;
    for (let k = 0; k < 30; k++) g.update(still);
    expect(g.damageBy[g.weapons[0].wi]).toBeCloseTo(5, 0);
  });
});

describe('décor des maps', () => {
  it('même décor à chaque run, case de départ dégagée, sprites de la map', () => {
    const d = MAPS.port.decor;
    expect(decorAt(d, 0, 0)).toBeNull();
    const found = [];
    for (let x = 1; x < 30; x++) {
      const a = decorAt(d, x, 3);
      expect(a).toEqual(decorAt(d, x, 3));
      if (a) found.push(a);
    }
    expect(found.length).toBeGreaterThan(5);
    for (const [x, , key] of found) {
      expect(d.sprites).toContain(key);
      expect(Math.floor(x / d.cell)).toBeGreaterThanOrEqual(1); // reste dans sa case
    }
  });
});
