// Tirage des choix de level up (spec §4). Pur : testé sans le jeu.
export type ItemKind = 'weapon' | 'passive';
export type Choice = { kind: ItemKind; id: string; level: number } | { kind: 'evolution'; id: string } | { kind: 'heal' } | { kind: 'gold' };

export interface Owned {
  id: string;
  level: number;
}

// Une famille d'objets (armes ou passifs) : ce qu'on possède, tout ce qui existe, le nombre de places.
export interface Group {
  kind: ItemKind;
  owned: readonly Owned[];
  pool: readonly string[];
  slots: number;
}

// level = niveau atteint si choisi (1 = nouveau). Niveaux à monter + nouveautés tant qu'il reste des places, tirés au
// hasard sans doublon. Rien à proposer : Soin ou Pièces d'or.
// banned : objets bannis du run, jamais proposés.
export function drawChoices(groups: readonly Group[], maxLevel: (id: string) => number, count: number, rng: () => number, banned: (id: string) => boolean = () => false): Choice[] {
  const c: Choice[] = [];
  for (const g of groups) {
    for (const o of g.owned) if (o.level < maxLevel(o.id) && !banned(o.id)) c.push({ kind: g.kind, id: o.id, level: o.level + 1 });
    if (g.owned.length < g.slots) for (const id of g.pool) if (!banned(id) && !g.owned.some((o) => o.id === id)) c.push({ kind: g.kind, id, level: 1 });
  }
  if (!c.length) return [{ kind: 'heal' }, { kind: 'gold' }];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c.slice(0, count);
}
