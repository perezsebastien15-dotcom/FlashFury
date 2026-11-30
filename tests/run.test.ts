import { describe, expect, it } from 'vitest';
import { ENEMY_IDS, Game, STEP } from '../src/game/Game';
import { drawChoices } from '../src/game/levelup';
import { SpatialHash } from '../src/game/systems/SpatialHash';
import { xpRequired } from '../src/game/xp';

describe('courbe d’XP (spec §4)', () => {
  it('5 + (n-1)·10 jusqu’au niv. 20, puis +13, puis +16 après 40', () => {
    expect(xpRequired(1)).toBe(5);
    expect(xpRequired(2)).toBe(15);
    expect(xpRequired(20)).toBe(195);
    expect(xpRequired(21)).toBe(208);
    expect(xpRequired(40)).toBe(195 + 20 * 13);
    expect(xpRequired(41)).toBe(195 + 20 * 13 + 16);
  });
});

describe('tirage du level up', () => {
  const max = () => 8;
  it('propose les niveaux des armes possédées et les armes nouvelles, sans doublon, au plus 3', () => {
    const c = drawChoices([{ id: 'a', level: 2 }], ['a', 'b', 'c', 'd'], max, 6, 3, Math.random);
    expect(c).toHaveLength(3);
    expect(new Set(c.map((x) => (x.kind === 'weapon' ? x.id : x.kind))).size).toBe(3);
    for (const x of c) if (x.kind === 'weapon') expect(x.level).toBe(x.id === 'a' ? 3 : 1);
  });
  it('inventaire plein : plus d’arme nouvelle', () => {
    const owned = ['a', 'b'].map((id) => ({ id, level: 1 }));
    const c = drawChoices(owned, ['a', 'b', 'c'], max, 2, 3, Math.random);
    expect(c.every((x) => x.kind === 'weapon' && x.id !== 'c')).toBe(true);
  });
  it('tout est au max : Soin ou Pièces d’or', () => {
    expect(drawChoices([{ id: 'a', level: 8 }], ['a'], max, 6, 3, Math.random)).toEqual([{ kind: 'heal' }, { kind: 'gold' }]);
  });
});

describe('grille spatiale (carte infinie)', () => {
  it('trouve un voisin loin de l’origine, range au bord ce qui sort de la fenêtre', () => {
    const g = new SpatialHash(10, 10, 64, 4);
    g.reset(10_000, -5_000);
    g.insert(0, 10_010, -4_990);
    g.insert(1, 99_999, 0);
    const out = new Int32Array(4);
    expect([...out.subarray(0, g.query(10_000, -5_000, 20, out))]).toEqual([0]);
    expect([...out.subarray(0, g.query(10_000 + 5 * 64 - 1, -5_000 + 5 * 64 - 1, 1, out))]).toEqual([1]); // case du coin bas-droit
  });
});

describe('run', () => {
  const still = { moveX: 0, moveY: 0 };
  const run = (g: Game, s: number) => {
    for (let i = 0; i < s / STEP && !g.pendingLevels && !g.over; i++) g.update(still);
  };

  it('le Dermographe tue un crâne en face, la goutte est ramassée', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    // rng = 0,5 : les apparitions tombent à gauche, hors de portée ; le joueur regarde (et tire) à droite.
    g.spawnEnemy(ENEMY_IDS.indexOf('skull'), 60, 0);
    run(g, 2);
    expect(g.kills).toBe(1);
    run(g, 2);
    expect(g.gems.count).toBe(0);
    expect(g.xp > 0 || g.level > 1).toBe(true);
  });

  it('assez d’XP : level up en attente, le run se fige jusqu’au choix', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.gainXp(5);
    expect(g.level).toBe(2);
    expect(g.pendingLevels).toBe(1);
    const t = g.time;
    g.update(still);
    expect(g.time).toBe(t);
    g.choose(g.choices()[0]);
    expect(g.weapons[0].level).toBe(2);
    g.update(still);
    expect(g.time).toBeGreaterThan(t);
  });

  it('au contact, le joueur perd des PV puis est invulnérable 0,5 s', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0; // pas d'arme : le crâne survit
    g.spawnEnemy(ENEMY_IDS.indexOf('skull'), 5, 0);
    g.update(still);
    const hp = g.player.hp;
    expect(hp).toBeLessThan(g.player.maxHp);
    g.update(still);
    expect(g.player.hp).toBe(hp);
  });

  it('la foule se resserre autour du joueur, sans dériver d’un côté', () => {
    const g = new Game();
    g.stress = 300;
    g.weapons.length = 0;
    g.setView(1280, 720);
    run(g, 20);
    const e = g.enemies.f;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < g.enemies.count; i++) {
      sx += e.x[i];
      sy += e.y[i];
    }
    expect(Math.hypot(sx, sy) / g.enemies.count).toBeLessThan(25);
  });
});
