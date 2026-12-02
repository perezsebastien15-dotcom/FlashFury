import PASSIVES from '../data/passives.json';
import type { Choice } from '../game/levelup';
import { BASE_STATS, playerStats, type PassiveId, type PlayerStats, WEAPON_LEVELS, type WeaponId, type WeaponStats } from '../game/stats';
import { t, type TextKey } from '../i18n';

// Textes du level up tirés des données (pur, testé) : ce que change exactement un niveau, et le panneau des stats.

// Nombre à la française, signé : +1, −0,2, 0 (une décimale au plus).
export function signed(v: number) {
  const r = Math.round(v * 10) / 10;
  return r ? `${r < 0 ? '−' : '+'}${Math.abs(r).toLocaleString('fr-FR')}` : '0';
}
const pct = (v: number) => `${signed(Math.round(v * 100))} %`;

// Valeur d'un bonus du joueur telle qu'on la lit : multiplicateurs en écart %, ajouts en nombre.
const ADDED: (keyof PlayerStats)[] = ['amount', 'armor', 'recovery', 'rerolls', 'banishes', 'skips', 'revival'];
export function fmtStat(stat: keyof PlayerStats, v: number) {
  if (ADDED.includes(stat)) return signed(v);
  return pct(v - BASE_STATS[stat]);
}

// Stats d'arme affichées quand elles changent d'un niveau à l'autre (ordre d'affichage).
const WEAPON_KEYS: (keyof WeaponStats)[] = ['damage', 'amount', 'cooldown', 'radius', 'pierce', 'jumps', 'speed', 'life', 'range', 'orbit', 'height', 'knock', 'slow', 'hitCd'];

// Lignes de la carte : arme montée = chaque stat qui change (« Dégâts +3 ») ; passif = bonus avant → après.
// Arme nouvelle : rien (la description générale suffit).
export function upgradeLines(c: Choice, owned: readonly { id: string; level: number }[]): string[] {
  if (c.kind === 'weapon') {
    if (c.level === 1) return [];
    const [a, b] = [WEAPON_LEVELS[c.id as WeaponId][c.level - 2], WEAPON_LEVELS[c.id as WeaponId][c.level - 1]];
    return WEAPON_KEYS.filter((k) => a[k] !== b[k]).map((k) => t(`ws_${k}` as TextKey).replace('{n}', signed(b[k] - a[k])));
  }
  if (c.kind === 'passive') {
    const id = c.id as PassiveId;
    const stat = PASSIVES[id].stat as keyof PlayerStats;
    const before = playerStats(owned.filter((o) => o.id === id && c.level > 1).map((o) => ({ id, level: o.level })));
    const after = playerStats([{ id, level: c.level }]);
    return [`${t(`ps_${stat}` as TextKey)} ${fmtStat(stat, before[stat])} → ${fmtStat(stat, after[stat])}`];
  }
  return [];
}

// Panneau du level up : stats du joueur, PV et aimant en valeur absolue, le reste en bonus.
const PANEL: (keyof PlayerStats)[] = ['might', 'area', 'speed', 'duration', 'cooldown', 'amount', 'armor', 'crit', 'effect', 'growth'];

export function statRows(s: PlayerStats, player: { maxHp: number; magnet: number }): [string, string][] {
  return [
    [t('ps_maxHp'), String(Math.round(player.maxHp))],
    [t('ps_magnet'), String(Math.round(player.magnet))],
    ...PANEL.map((k): [string, string] => [t(`ps_${k}` as TextKey), fmtStat(k, s[k])]),
  ];
}
