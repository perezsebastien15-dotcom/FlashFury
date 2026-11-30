// Tirage des choix de level up (spec §4). Pur : testé sans le jeu.
export type Choice = { kind: 'weapon'; id: string; level: number } | { kind: 'heal' } | { kind: 'gold' };

export interface Owned {
  id: string;
  level: number;
}

// level = niveau atteint si choisi (1 = nouvelle arme). Rien à proposer : Soin ou Pièces d'or.
export function drawChoices(owned: readonly Owned[], pool: readonly string[], maxLevel: (id: string) => number, slots: number, count: number, rng: () => number): Choice[] {
  const c: Choice[] = owned.filter((w) => w.level < maxLevel(w.id)).map((w) => ({ kind: 'weapon', id: w.id, level: w.level + 1 }));
  if (owned.length < slots) for (const id of pool) if (!owned.some((w) => w.id === id)) c.push({ kind: 'weapon', id, level: 1 });
  if (!c.length) return [{ kind: 'heal' }, { kind: 'gold' }];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c.slice(0, count);
}
