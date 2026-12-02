import type { Meta } from '../game/meta';

const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];

// Fusion de deux méta (locale et hub, spec §13). Fonction pure : ne modifie ni a ni b.
// Déblocages, succès, Book : union (on ne perd rien) ; cumuls et meilleurs temps : max ;
// doublons et boutique : la sauvegarde la plus récente gagne (sinon l'argent se dupliquerait entre deux appareils).
export function mergeMeta(a: Meta, b: Meta): Meta {
  const newer = a.updatedAt >= b.updatedAt ? a : b;
  const best: Record<string, number> = { ...a.best };
  for (const [map, t] of Object.entries(b.best)) best[map] = Math.max(best[map] ?? 0, t);
  return {
    doublons: newer.doublons,
    shop: { ...newer.shop },
    achievements: union(a.achievements, b.achievements) as Meta['achievements'],
    book: union(a.book, b.book),
    stats: {
      kills: Math.max(a.stats.kills, b.stats.kills),
      runs: Math.max(a.stats.runs, b.stats.runs),
      time: Math.max(a.stats.time, b.stats.time),
      maxLevel: Math.max(a.stats.maxLevel, b.stats.maxLevel),
      evolutions: union(a.stats.evolutions, b.stats.evolutions),
      bosses: union(a.stats.bosses, b.stats.bosses),
    },
    best,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}
