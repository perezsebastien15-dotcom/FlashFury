import { describe, expect, it } from 'vitest';
import { ENEMY_IDS, Game, STEP } from '../src/game/Game';
import { drawChoices } from '../src/game/levelup';
import { effective, playerStats, WEAPON_IDS, WEAPON_LEVELS, weaponKind } from '../src/game/stats';
import { statRows, upgradeLines } from '../src/ui/describe';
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
  const weapons = (owned: { id: string; level: number }[], pool: string[], slots: number) => [{ kind: 'weapon' as const, owned, pool, slots }];
  it('propose les niveaux des armes possédées et les armes nouvelles, sans doublon, au plus 3', () => {
    const c = drawChoices(weapons([{ id: 'a', level: 2 }], ['a', 'b', 'c', 'd'], 6), max, 3, Math.random);
    expect(c).toHaveLength(3);
    expect(new Set(c.map((x) => (x.kind === 'weapon' ? x.id : x.kind))).size).toBe(3);
    for (const x of c) if (x.kind === 'weapon') expect(x.level).toBe(x.id === 'a' ? 3 : 1);
  });
  it('inventaire plein : plus d’arme nouvelle', () => {
    const owned = ['a', 'b'].map((id) => ({ id, level: 1 }));
    const c = drawChoices(weapons(owned, ['a', 'b', 'c'], 2), max, 3, Math.random);
    expect(c.every((x) => x.kind === 'weapon' && x.id !== 'c')).toBe(true);
  });
  it('armes et passifs se mélangent, chacun garde sa famille', () => {
    const c = drawChoices([...weapons([], ['a'], 6), { kind: 'passive', owned: [{ id: 'p', level: 5 }], pool: ['p', 'q'], slots: 6 }], (id) => (id === 'p' ? 5 : 8), 3, Math.random);
    expect(c.map((x) => (x.kind === 'weapon' || x.kind === 'passive' ? `${x.kind}:${x.id}` : x.kind)).sort()).toEqual(['passive:q', 'weapon:a']);
  });
  it('tout est au max : Soin ou Pièces d’or', () => {
    expect(drawChoices(weapons([{ id: 'a', level: 8 }], ['a'], 6), max, 3, Math.random)).toEqual([{ kind: 'heal' }, { kind: 'gold' }]);
  });
});

describe('armes et passifs (spec §6-7)', () => {
  it('les niveaux d’une arme cumulent leurs surcharges', () => {
    const l = WEAPON_LEVELS.dermographe;
    expect(l).toHaveLength(8);
    expect(l[1].amount).toBe(3);
    expect(l[2]).toMatchObject({ amount: 3, damage: 11 });
  });
  it('les passifs modifient les stats effectives des armes', () => {
    const p = playerStats([{ id: 'encre_pure', level: 5 }, { id: 'rouge', level: 2 }, { id: 'bougie', level: 1 }]);
    const s = effective('dermographe', 1, p);
    expect(s.damage).toBeCloseTo(8 * 1.4);
    expect(s.amount).toBe(3);
    expect(s.cooldown).toBeCloseTo(0.92);
  });
  it('Cœur sacré : PV max et PV actuels montent ensemble', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.choose({ kind: 'passive', id: 'coeur', level: 1 });
    expect(g.player.maxHp).toBe(120);
    expect(g.player.hp).toBe(120);
  });
  // Où poser le crâne pour être dans la zone de l'arme (rng = 0,5 : la flaque tombe à gauche, à √0,5 × portée).
  const spot: Partial<Record<string, number>> = { ball: 150, orbit: 80, puddle: -Math.sqrt(0.5) * 220 };
  it.each(WEAPON_IDS.filter((id) => weaponKind(id) !== 'curse'))('%s tue un crâne posé à portée', (id) => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    g.choose({ kind: 'weapon', id, level: 1 });
    const x = spot[weaponKind(id)] ?? 40;
    g.spawnEnemy(ENEMY_IDS.indexOf('skull'), x, 0);
    const e = g.enemies.f;
    for (let i = 0; i < 10 / STEP && !g.kills; i++) {
      g.player.iframes = 1e9; // le crâne ne doit pas tuer le joueur
      g.update({ moveX: 0, moveY: 0 });
      if (!g.enemies.count) continue;
      e.x[0] = e.px[0] = x; // tient sa position
      e.y[0] = e.py[0] = 0;
    }
    expect(g.kills).toBe(1);
  });
  it('Poupée maudite : la mort d’un marqué fait exploser ses voisins', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    g.choose({ kind: 'weapon', id: 'poupee', level: 1 });
    g.weapons[0].cool = 1e9; // pas de nouveau tir : on marque à la main
    g.player.iframes = 1e9;
    const skull = ENEMY_IDS.indexOf('skull');
    g.spawnEnemy(skull, 300, 0);
    g.spawnEnemy(skull, 330, 0);
    const e = g.enemies.f;
    e.mark[0] = 50;
    e.hp[0] = 0;
    e.dead[0] = 1;
    g.update({ moveX: 0, moveY: 0 });
    expect(g.kills).toBe(2);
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
    g.choose({ kind: 'weapon', id: 'dermographe', level: 2 });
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

describe('textes du level up (tirés des données)', () => {
  it('arme montée : chaque stat qui change, signée', () => {
    expect(upgradeLines({ kind: 'weapon', id: 'dermographe', level: 4 }, [])).toEqual(['Recharge −0,2 s']);
    expect(upgradeLines({ kind: 'weapon', id: 'dermographe', level: 8 }, [])).toEqual(['Projectiles +1', 'Recharge −0,2 s']);
    expect(upgradeLines({ kind: 'weapon', id: 'ancre', level: 1 }, [])).toEqual([]);
  });
  it('passif : bonus avant → après', () => {
    expect(upgradeLines({ kind: 'passive', id: 'encre_pure', level: 2 }, [{ id: 'encre_pure', level: 1 }])).toEqual(['Dégâts +8 % → +16 %']);
    expect(upgradeLines({ kind: 'passive', id: 'bougie', level: 1 }, [])).toEqual(['Recharge 0 % → −8 %']);
  });
  it('panneau : PV et aimant en valeur, bonus en écart', () => {
    const rows = statRows(playerStats([{ id: 'gant', level: 2 }]), { maxHp: 100, magnet: 70 });
    expect(rows[0]).toEqual(['PV max', '100']);
    expect(rows).toContainEqual(['Armure', '+2']);
    expect(rows).toContainEqual(['Dégâts', '0 %']);
  });
});
