import EVOS from '../data/evolutions.json';
import GAME from '../data/game.json';
import PASSIVES from '../data/passives.json';
import WEAPONS from '../data/weapons.json';

export type WeaponId = keyof typeof WEAPONS;
export type PassiveId = keyof typeof PASSIVES;
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const PASSIVE_IDS = Object.keys(PASSIVES) as PassiveId[];

export type WeaponStats = typeof GAME.weaponDefaults;
export type WeaponKind = 'needles' | 'anchor' | 'homing' | 'aura' | 'dagger' | 'chain' | 'orbit' | 'heart' | 'whip' | 'curse' | 'ball' | 'puddle';

// Stats complètes de chaque arme à chaque niveau : défauts + base + surcharges cumulées des niveaux (weapons.json).
export const WEAPON_LEVELS: Record<WeaponId, WeaponStats[]> = Object.fromEntries(
  WEAPON_IDS.map((id) => {
    let cur: WeaponStats = { ...GAME.weaponDefaults, ...WEAPONS[id].base };
    return [id, WEAPONS[id].levels.map((o) => (cur = { ...cur, ...(o as Partial<WeaponStats>) }))];
  }),
) as Record<WeaponId, WeaponStats[]>;

// Évolutions (spec §6) : une arme au niveau max + un passif la remplacent par une version plus forte. Ce sont des armes
// à part entière (index, sprite, recharge des coups), rangées après les 12 armes de base.
export type EvolutionId = keyof typeof EVOS;
export const EVOLUTION_IDS = Object.keys(EVOS) as EvolutionId[];
export const EVOLUTIONS = EVOS as Record<EvolutionId, { weapon: WeaponId; passive: PassiveId; sprite: string; kind?: WeaponKind; stats: Partial<WeaponStats> }>;
export type GearId = WeaponId | EvolutionId;
export const GEAR_IDS: GearId[] = [...WEAPON_IDS, ...EVOLUTION_IDS]; // index = OwnedWeapon.wi
export const isEvolution = (id: string): id is EvolutionId => id in EVOS;
// Stats d'une évolution : celles de son arme au niveau max, plus ses surcharges.
const EVO_STATS = Object.fromEntries(
  EVOLUTION_IDS.map((id) => [id, { ...WEAPON_LEVELS[EVOLUTIONS[id].weapon].at(-1)!, ...EVOLUTIONS[id].stats }]),
) as Record<EvolutionId, WeaponStats>;

export const weaponKind = (id: GearId) => (isEvolution(id) ? (EVOLUTIONS[id].kind ?? WEAPONS[EVOLUTIONS[id].weapon].kind) : WEAPONS[id].kind) as WeaponKind;
export const gearSprite = (id: GearId) => (isEvolution(id) ? EVOLUTIONS[id].sprite : WEAPONS[id].sprite);
// Une évolution n'a qu'un niveau.
export const maxLevel = (id: string) => (isEvolution(id) ? 1 : id in WEAPONS ? WEAPON_LEVELS[id as WeaponId].length : PASSIVES[id as PassiveId].values.length);

// Bonus du joueur, cumulés par les passifs (spec §7) : multiplicateurs (1 = neutre) et ajouts.
// recovery : PV/s ; move : vitesse de déplacement ; greed : doublons ; rerolls / banishes / skips / revival : réserves du run.
export const BASE_STATS = { might: 1, area: 1, magnet: 1, maxHp: 1, crit: 0, effect: 1, cooldown: 1, amount: 0, armor: 0, duration: 1, speed: 1, growth: 1, recovery: 0, move: 1, greed: 1, rerolls: 0, banishes: 0, skips: 0, revival: 0 };
export type PlayerStats = typeof BASE_STATS;

// base : bonus hors passifs (perso, boutique, paliers de niveau), déjà cumulés.
export function playerStats(passives: readonly { id: PassiveId; level: number }[], base: PlayerStats = BASE_STATS): PlayerStats {
  const s = { ...base };
  for (const p of passives) {
    const def = PASSIVES[p.id];
    s[def.stat as keyof PlayerStats] += def.values[p.level - 1];
  }
  return s;
}

// Stats effectives d'une arme avec les bonus du joueur (calculées au level up, pas à chaque tir).
export function effective(id: GearId, level: number, p: PlayerStats): WeaponStats {
  const b = isEvolution(id) ? EVO_STATS[id] : WEAPON_LEVELS[id][level - 1];
  return {
    ...b,
    damage: b.damage * p.might,
    cooldown: b.cooldown * Math.max(0.1, p.cooldown),
    amount: b.amount + p.amount,
    speed: b.speed * p.speed,
    life: b.life * p.duration,
    radius: b.radius * p.area,
    range: b.range * (weaponKind(id) === 'whip' ? p.area : 1), // longueur du fouet
    height: b.height * p.area,
    slow: b.slow * p.effect,
    poisonTime: b.poisonTime * p.effect,
    charm: b.charm * p.effect,
  };
}

// Ajoute des bonus (clé de PlayerStats → valeur, ×n) à des stats : perso, rangs de boutique, paliers de niveau.
export function addStats(s: PlayerStats, bonus: Readonly<Record<string, number>>, n = 1): PlayerStats {
  const out = { ...s };
  for (const [k, v] of Object.entries(bonus)) if (k in out) out[k as keyof PlayerStats] += v * n;
  return out;
}
