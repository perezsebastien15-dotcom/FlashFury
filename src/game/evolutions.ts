import type { Choice } from './levelup';
import { EVOLUTION_IDS, EVOLUTIONS, type EvolutionId, maxLevel } from './stats';

type Owned = readonly { id: string; level: number }[];

// Évolutions prêtes (spec §6) : arme au niveau max + passif requis possédé, à n'importe quel niveau. Pur, testé.
export function readyEvolutions(owned: Owned): EvolutionId[] {
  return EVOLUTION_IDS.filter((id) => {
    const e = EVOLUTIONS[id];
    return owned.some((o) => o.id === e.weapon && o.level >= maxLevel(e.weapon)) && owned.some((o) => o.id === e.passive);
  });
}

// Ce choix de level up rend-il une évolution prête ? (indicateur discret sur la carte, spec §11)
export function completesEvolution(c: Choice, owned: Owned): boolean {
  if (c.kind !== 'weapon' && c.kind !== 'passive') return false;
  const after = [...owned.filter((o) => o.id !== c.id), { id: c.id, level: c.level }];
  return readyEvolutions(after).length > readyEvolutions(owned).length;
}
