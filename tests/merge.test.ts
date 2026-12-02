import { describe, expect, it } from 'vitest';
import { applyRun, emptyMeta, type Meta } from '../src/game/meta';
import { mergeMeta } from '../src/storage/merge';

const meta = (over: Partial<Meta>, stats: Partial<Meta['stats']> = {}): Meta => ({ ...emptyMeta(), ...over, stats: { ...emptyMeta().stats, ...stats } });

describe('fusion des sauvegardes (spec §13)', () => {
  const pc = meta({ doublons: 500, shop: { degats: 2 }, achievements: ['survive5_port'], book: ['w:ancre', 'e:skull'], best: { port: 600, salon: 100 }, updatedAt: 2000 }, { kills: 900, runs: 4, time: 2400, maxLevel: 22, evolutions: ['kraken'], bosses: ['kraken'] });
  const tel = meta({ doublons: 80, shop: { pv: 1 }, achievements: ['level30'], book: ['w:ancre', 'p:fer'], best: { port: 300, bayou: 700 }, updatedAt: 1000 }, { kills: 1200, runs: 6, time: 1800, maxLevel: 31, evolutions: ['machine'], bosses: [] });

  it('déblocages, succès et Book : union', () => {
    const m = mergeMeta(pc, tel);
    expect(m.achievements.sort()).toEqual(['level30', 'survive5_port']);
    expect(m.book.sort()).toEqual(['e:skull', 'p:fer', 'w:ancre']);
    expect(m.stats.evolutions.sort()).toEqual(['kraken', 'machine']);
    expect(m.stats.bosses).toEqual(['kraken']);
  });
  it('cumuls et meilleurs temps : max, map par map', () => {
    const m = mergeMeta(pc, tel);
    expect(m.stats).toMatchObject({ kills: 1200, runs: 6, time: 2400, maxLevel: 31 });
    expect(m.best).toEqual({ port: 600, salon: 100, bayou: 700 });
  });
  it('doublons et boutique : la plus récente gagne, dans les deux sens', () => {
    for (const m of [mergeMeta(pc, tel), mergeMeta(tel, pc)]) {
      expect(m.doublons).toBe(500);
      expect(m.shop).toEqual({ degats: 2 });
      expect(m.updatedAt).toBe(2000);
    }
  });
  it('égalité de date : la première (locale) gagne', () => {
    expect(mergeMeta({ ...tel, updatedAt: 2000 }, pc).doublons).toBe(80);
  });
  it('pure : ne touche pas aux entrées, fusionner deux fois ne change rien', () => {
    const before = JSON.stringify([pc, tel]);
    const m = mergeMeta(pc, tel);
    expect(JSON.stringify([pc, tel])).toBe(before);
    expect(mergeMeta(m, m)).toEqual(m);
    expect(mergeMeta(m, tel)).toEqual(m);
    m.shop.vitesse = 1;
    expect(pc.shop).toEqual({ degats: 2 });
  });
  it('sauvegarde vide d’un nouvel appareil : on garde tout', () => {
    expect(mergeMeta(emptyMeta(), pc)).toEqual(pc);
  });
  it('horloge en retard : un run joué après une fusion reste le plus récent', () => {
    const futur = meta({ doublons: 100, updatedAt: 9e12 });
    const run = { map: 'port', time: 120, level: 5, kills: 50, gold: 0, greed: 1, firstHit: 0, bosses: [], evolutions: [], seen: [] };
    const apres = applyRun(futur, run, 1000).meta;
    expect(apres.updatedAt).toBeGreaterThan(9e12);
    expect(mergeMeta(futur, apres).doublons).toBe(apres.doublons);
  });
});
