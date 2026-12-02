import ACH from '../data/achievements.json';
import CHARACTERS from '../data/characters.json';
import GAME from '../data/game.json';
import SHOP from '../data/shop.json';
import { addStats, BASE_STATS, type PlayerStats, WEAPON_IDS, type WeaponId } from './stats';

// Méta-progression (spec §10) : doublons, boutique, succès et ce qu'ils débloquent. Pur, testé ; la sauvegarde
// (storage/) ne fait que lire et écrire cet objet.
export type AchievementId = keyof typeof ACH;
export type ShopId = keyof typeof SHOP;
export const ACHIEVEMENT_IDS = Object.keys(ACH) as AchievementId[];
export const SHOP_IDS = Object.keys(SHOP) as ShopId[];
type UnlockKind = 'character' | 'map' | 'weapon' | 'shop';
type Achievement = { type: 'survive' | 'boss' | 'level' | 'kills' | 'evolve' | 'nohit'; value: number; map?: string; boss?: string; unlock: Partial<Record<UnlockKind, string>> | null };
export const ACHIEVEMENTS = ACH as Record<AchievementId, Achievement>;

export interface Meta {
  doublons: number;
  shop: Partial<Record<ShopId, number>>; // rangs achetés
  achievements: AchievementId[];
  stats: { kills: number; runs: number; time: number; maxLevel: number; evolutions: string[]; bosses: string[] }; // cumul
  book: string[]; // rencontrés : w:<arme ou évolution>, p:<passif>, e:<ennemi>
  best: Record<string, number>; // meilleur temps (s) par map
  updatedAt: number;
}
export const emptyMeta = (): Meta => ({ doublons: 0, shop: {}, achievements: [], stats: { kills: 0, runs: 0, time: 0, maxLevel: 0, evolutions: [], bosses: [] }, book: [], best: {}, updatedAt: 0 });

// Ce qu'un run rapporte à la méta (Game.record()).
export interface RunRecord {
  map: string;
  time: number;
  level: number;
  kills: number;
  gold: number;
  greed: number; // multiplicateur de doublons (Cupidité)
  firstHit: number; // s de jeu avant le premier dégât subi (= time si aucun)
  bosses: string[]; // tués pendant le run
  evolutions: string[];
  seen: string[]; // entrées du Book
}

// Un objet cité comme récompense d'un succès est verrouillé tant que ce succès n'est pas obtenu.
export function lockedBy(kind: UnlockKind, id: string): AchievementId | undefined {
  return ACHIEVEMENT_IDS.find((a) => ACHIEVEMENTS[a].unlock?.[kind] === id);
}
export function isUnlocked(m: Meta, kind: UnlockKind, id: string) {
  const a = lockedBy(kind, id);
  return !a || m.achievements.includes(a);
}
export const allowedWeapons = (m: Meta): WeaponId[] => WEAPON_IDS.filter((id) => isUnlocked(m, 'weapon', id));

// Boutique : prix ×1,5 par rang déjà acheté.
// Date de la sauvegarde : toujours après la précédente, même si l'horloge de l'appareil retarde sur celle d'un autre.
const stamp = (m: Meta, now = Date.now()) => Math.max(now, m.updatedAt + 1);

export const shopPrice = (id: ShopId, rank: number) => Math.round(SHOP[id].price * 1.5 ** rank);
export function canBuy(m: Meta, id: ShopId) {
  const r = m.shop[id] ?? 0;
  return isUnlocked(m, 'shop', id) && r < SHOP[id].ranks && m.doublons >= shopPrice(id, r);
}
export function buy(m: Meta, id: ShopId): boolean {
  if (!canBuy(m, id)) return false;
  const r = m.shop[id] ?? 0;
  m.doublons -= shopPrice(id, r);
  m.shop[id] = r + 1;
  m.updatedAt = stamp(m);
  return true;
}
// Remboursement : tout ce qui a été dépensé revient, les rangs repartent de zéro.
export function refund(m: Meta) {
  for (const id of SHOP_IDS) for (let r = 0; r < (m.shop[id] ?? 0); r++) m.doublons += shopPrice(id, r);
  m.shop = {};
  m.updatedAt = stamp(m);
}

// Stats de départ d'un run : base + bonus du perso + rangs de boutique.
export function runStats(m: Meta, character: keyof typeof CHARACTERS): PlayerStats {
  let s = addStats(BASE_STATS, CHARACTERS[character].stats);
  for (const id of SHOP_IDS) s = addStats(s, { [SHOP[id].stat]: SHOP[id].value }, m.shop[id] ?? 0);
  return s;
}

export const runDoublons = (r: Pick<RunRecord, 'gold' | 'time' | 'kills' | 'greed'>) => Math.round((r.gold + (r.time / 60) * GAME.meta.perMinute + r.kills / GAME.meta.killsPerDoublon) * r.greed);

const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];

function earned(a: Achievement, m: Meta, r: RunRecord) {
  switch (a.type) {
    case 'survive':
      return r.time >= a.value && (!a.map || a.map === r.map);
    case 'boss':
      return m.stats.bosses.includes(a.boss!);
    case 'level':
      return m.stats.maxLevel >= a.value;
    case 'kills':
      return m.stats.kills >= a.value;
    case 'evolve':
      return m.stats.evolutions.length >= a.value;
    case 'nohit':
      return r.time >= a.value && r.firstHit >= a.value;
  }
}

// Fin de run : doublons, cumuls, meilleur temps, Book, puis les succès nouvellement obtenus.
export function applyRun(prev: Meta, r: RunRecord, now = Date.now()): { meta: Meta; doublons: number; unlocked: AchievementId[] } {
  const m: Meta = structuredClone(prev);
  const doublons = runDoublons(r);
  m.doublons += doublons;
  const s = m.stats;
  s.kills += r.kills;
  s.runs++;
  s.time += r.time;
  s.maxLevel = Math.max(s.maxLevel, r.level);
  s.evolutions = union(s.evolutions, r.evolutions);
  s.bosses = union(s.bosses, r.bosses);
  m.best[r.map] = Math.max(m.best[r.map] ?? 0, r.time);
  m.book = union(m.book, r.seen);
  const unlocked = ACHIEVEMENT_IDS.filter((a) => !m.achievements.includes(a) && earned(ACHIEVEMENTS[a], m, r));
  m.achievements.push(...unlocked);
  m.updatedAt = stamp(prev, now);
  return { meta: m, doublons, unlocked };
}
