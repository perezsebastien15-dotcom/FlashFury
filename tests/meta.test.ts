import { describe, expect, it } from 'vitest';
import { ENEMY_IDS, Game, STEP } from '../src/game/Game';
import { inWater, waterPool } from '../src/game/mapfx';
import { allowedWeapons, applyRun, buy, emptyMeta, isUnlocked, type RunRecord, refund, runDoublons, runStats, shopPrice } from '../src/game/meta';
import { WEAPON_IDS } from '../src/game/stats';
import { parseSave, SAVE_VERSION } from '../src/storage/schema';

const run = (o: Partial<RunRecord> = {}): RunRecord => ({ map: 'port', time: 60, level: 5, kills: 100, gold: 10, greed: 1, firstHit: 10, bosses: [], evolutions: [], seen: [], ...o });

describe('méta : fin de run (spec §10)', () => {
  it('doublons : or ramassé + bonus de temps et de kills, × Cupidité', () => {
    expect(runDoublons(run())).toBe(10 + 10 + 2);
    expect(runDoublons(run({ greed: 1.5 }))).toBe(33);
  });
  it('cumule, garde le meilleur temps, complète le Book, sans toucher l’original', () => {
    const m0 = emptyMeta();
    const { meta: m1, doublons } = applyRun(m0, run({ time: 400, seen: ['e:skull', 'w:dague'] }));
    const { meta: m2 } = applyRun(m1, run({ time: 100, seen: ['e:skull', 'e:bat'] }));
    expect(m0.doublons).toBe(0);
    expect(m1.doublons).toBe(doublons);
    expect(m2.stats).toMatchObject({ kills: 200, runs: 2 });
    expect(m2.best.port).toBe(400);
    expect(m2.book.sort()).toEqual(['e:bat', 'e:skull', 'w:dague']);
  });
  it('succès : survie par map, boss, niveau, cumul de kills, sans dégâts', () => {
    expect(applyRun(emptyMeta(), run({ time: 650 })).unlocked).toEqual(['survive5_port', 'survive10']);
    expect(applyRun(emptyMeta(), run({ map: 'salon', time: 310, firstHit: 400 })).unlocked).toEqual(['survive5_salon', 'nohit5']);
    expect(applyRun(emptyMeta(), run({ bosses: ['kraken'], level: 30 })).unlocked).toEqual(['boss_kraken', 'level30']);
    const m = emptyMeta();
    m.stats.kills = 9950;
    expect(applyRun(m, run()).unlocked).toEqual(['kills1000', 'kills10000']);
  });
  it('un succès n’est donné qu’une fois', () => {
    const { meta } = applyRun(emptyMeta(), run({ time: 650 }));
    expect(applyRun(meta, run({ time: 650 })).unlocked).toEqual([]);
  });
});

describe('déblocages', () => {
  it('persos, maps, armes et rangs de boutique verrouillés par leur succès', () => {
    const m = emptyMeta();
    expect(isUnlocked(m, 'character', 'marin')).toBe(true);
    expect(isUnlocked(m, 'character', 'biker')).toBe(false);
    expect(isUnlocked(m, 'map', 'salon')).toBe(false);
    expect(allowedWeapons(m)).not.toContain('serpent');
    m.achievements.push('survive10', 'survive15_port', 'survive5_port');
    expect(isUnlocked(m, 'character', 'biker')).toBe(true);
    expect(isUnlocked(m, 'map', 'salon')).toBe(true);
    expect(allowedWeapons(m)).toContain('serpent');
  });
  it('les armes de départ des persos dispos sont débloquées', () => {
    expect(allowedWeapons(emptyMeta())).toEqual(expect.arrayContaining(['ancre', 'baiser']));
    expect(allowedWeapons(emptyMeta()).length).toBeLessThan(WEAPON_IDS.length);
  });
});

describe('boutique', () => {
  it('prix ×1,5 par rang, plafond de rangs, pas d’achat à crédit', () => {
    const m = emptyMeta();
    m.doublons = 1000;
    expect(buy(m, 'pv')).toBe(true);
    expect(buy(m, 'pv')).toBe(true);
    expect(m.doublons).toBe(1000 - 150 - 225);
    expect(shopPrice('pv', 2)).toBe(338);
    expect(buy(m, 'pv')).toBe(true);
    expect(buy(m, 'pv')).toBe(false); // 3 rangs
    m.doublons = 10;
    expect(buy(m, 'degats')).toBe(false);
  });
  it('rang verrouillé par un succès : pas d’achat', () => {
    const m = emptyMeta();
    m.doublons = 1e6;
    expect(buy(m, 'resurrection')).toBe(false);
    m.achievements.push('win_port');
    expect(buy(m, 'resurrection')).toBe(true);
  });
  it('remboursement : tout revient, rangs à zéro', () => {
    const m = emptyMeta();
    m.doublons = 2000;
    buy(m, 'pv');
    buy(m, 'degats');
    buy(m, 'degats');
    refund(m);
    expect(m.doublons).toBe(2000);
    expect(m.shop).toEqual({});
  });
  it('rangs + perso donnent les stats de départ du run', () => {
    const m = emptyMeta();
    m.shop = { degats: 2, relances: 3, resurrection: 1 };
    const s = runStats(m, 'prisonnier');
    expect(s.might).toBeCloseTo(1 + 0.15 + 0.1);
    expect(s.rerolls).toBe(3);
    const g = new Game('port', 'prisonnier', () => 0.5, { stats: s });
    expect([g.rerolls, g.revivals]).toEqual([3, 1]);
  });
});

describe('run : réserves et méta', () => {
  it('relance, bannir, passer : limités par la réserve ; un banni ne revient plus', () => {
    const g = new Game('port', 'marin', () => 0.5, { stats: { ...runStats(emptyMeta(), 'marin'), rerolls: 1, banishes: 1, skips: 1 } });
    expect(g.useReroll()).toBe(true);
    expect(g.useReroll()).toBe(false);
    expect(g.banish({ kind: 'weapon', id: 'ancre', level: 2 })).toBe(true);
    for (let k = 0; k < 20; k++) expect(g.choices().some((c) => c.kind === 'weapon' && c.id === 'ancre')).toBe(false);
    g.gainXp(5);
    expect(g.skip()).toBe(true);
    expect(g.pendingLevels).toBe(0);
    expect(g.skip()).toBe(false);
  });
  it('résurrection : une fois, avec la moitié des PV', () => {
    const g = new Game('port', 'marin', () => 0.5, { stats: { ...runStats(emptyMeta(), 'marin'), revival: 1 } });
    g.weapons.length = 0;
    g.player.hp = 0;
    g.update({ moveX: 0, moveY: 0 });
    expect(g.over).toBe(false);
    expect(g.player.hp).toBe(g.player.maxHp / 2);
    g.player.hp = 0;
    g.player.iframes = 0;
    g.update({ moveX: 0, moveY: 0 });
    expect(g.over).toBe(true);
  });
  it('armes verrouillées : jamais proposées', () => {
    const g = new Game('port', 'marin', () => 0.5, { weapons: ['ancre', 'dague'] });
    for (let k = 0; k < 20; k++) for (const c of g.choices()) if (c.kind === 'weapon') expect(['ancre', 'dague']).toContain(c.id);
  });
  it('bilan : boss tués, premier dégât, ennemis rencontrés', () => {
    const g = new Game('port', 'tatoueur', () => 0.5);
    g.weapons.length = 0;
    const i = g.spawnEnemy(ENEMY_IDS.indexOf('kraken'), 600, 0);
    g.enemies.f.dead[i] = 1;
    g.spawnEnemy(ENEMY_IDS.indexOf('skull'), 5, 0);
    for (let k = 0; k < 10; k++) g.update({ moveX: 0, moveY: 0 });
    const r = g.record();
    expect(r.bosses).toEqual(['kraken']);
    expect(r.firstHit).toBeCloseTo(STEP);
    expect(r.seen.sort()).toEqual(['e:kraken', 'e:skull']);
  });
  it('palier du perso tous les 10 niveaux', () => {
    const g = new Game('port', 'prisonnier', () => 0.5);
    const might = g.stats.might;
    while (g.level < 10) g.gainXp(g.xpNext);
    expect(g.stats.might).toBeCloseTo(might + 0.03);
  });
});

describe('maps', () => {
  it('Salon : arène fermée', () => {
    const g = new Game('salon', 'marin', () => 0.5);
    g.weapons.length = 0;
    for (let k = 0; k < 20 / STEP; k++) {
      g.player.iframes = 1e9;
      g.update({ moveX: 1, moveY: 0 });
    }
    expect(g.player.x).toBe(g.map.arena);
  });
  it('Bayou : mares fixes, le joueur y ralentit', () => {
    const w = new Game('bayou').map.water!;
    let c: [number, number] | null = null;
    for (let x = 1; !c; x++) c = waterPool(w, x, 0);
    expect(inWater(w, c[0], c[1])).toBe(true);
    expect(inWater(w, 0, 0)).toBe(false); // départ au sec
    const g = new Game('bayou', 'marin', () => 0.5);
    g.weapons.length = 0;
    g.player.x = c[0];
    g.player.y = c[1];
    g.update({ moveX: 1, moveY: 0 });
    expect(g.player.x - c[0]).toBeCloseTo(g.player.speed * w.slow * STEP);
  });
});

describe('sauvegarde v2', () => {
  it('migre une v1 : réglages gardés, méta vide', () => {
    const s = parseSave(JSON.stringify({ version: 1, settings: { shake: false } }));
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.settings.shake).toBe(false);
    expect(s.meta).toEqual(emptyMeta());
  });
  it('méta : garde le valide, ignore l’inconnu, borne les rangs', () => {
    const meta = { doublons: 120.7, shop: { pv: 99, degats: -2, inconnu: 3 }, achievements: ['level30', 'faux', 'level30'], book: ['e:skull', 'x:y'], best: { port: 400, lune: 9 }, stats: { kills: 'x', runs: 3, evolutions: ['canon', 'nope'], bosses: ['kraken'] } };
    const m = parseSave(JSON.stringify({ version: SAVE_VERSION, meta })).meta;
    expect(m.doublons).toBe(120);
    expect(m.shop).toEqual({ pv: 3 });
    expect(m.achievements).toEqual(['level30']);
    expect(m.book).toEqual(['e:skull']);
    expect(m.best).toEqual({ port: 400 });
    expect(m.stats).toMatchObject({ kills: 0, runs: 3, evolutions: ['canon'], bosses: ['kraken'] });
  });
});
