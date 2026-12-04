import { describe, it } from 'vitest';
import { type CharacterId, ENEMY_IDS, Game, type Input, type MapId } from '../src/game/Game';
import type { Choice } from '../src/game/levelup';
import { emptyMeta, runStats } from '../src/game/meta';

// Passe d'équilibrage (phase 10) : un bot fuit les ennemis, ramasse l'encre et les coffres, choisit ses upgrades, et
// on regarde combien de temps il tient. Long (run complet de 20 min simulé) : lancé à la main seulement.
//   BALANCE=1 npx vitest run tests/balance.test.ts   (IMMORTEL=1 : le bot ne meurt pas, on chronomètre les boss)
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Monter ce qu'on a avant d'ouvrir de nouvelles cases, armes avant passifs.
const score = (c: Choice) => (c.kind === 'weapon' ? (c.level > 1 ? 4 : 3) : c.kind === 'passive' ? (c.level > 1 ? 2 : 1) : 0);

function steer(g: Game, input: Input) {
  const p = g.player;
  const e = g.enemies.f;
  let [fx, fy] = [0, 0];
  let near = Infinity;
  for (let i = 0; i < g.enemies.count; i++) {
    const dx = p.x - e.x[i];
    const dy = p.y - e.y[i];
    const d2 = dx * dx + dy * dy;
    near = Math.min(near, d2);
    if (d2 < 260 * 260) {
      fx += dx / d2;
      fy += dy / d2;
    }
  }
  // Arène : les murs repoussent aussi, sinon le bot s'accule dans un coin.
  const a = g.map.arena;
  if (a) {
    const wall = (d: number) => (d < 250 ? 1 / Math.max(10, d) ** 2 : 0);
    fx += wall(a + p.x) - wall(a - p.x);
    fy += wall(a + p.y) - wall(a - p.y);
  }
  // Attirance vers la goutte (ou l'objet) la plus proche, d'autant plus forte que le danger est loin.
  let best = Infinity;
  let [gx, gy] = [0, 0];
  const take = (x: number, y: number) => {
    const d2 = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (d2 < best) [best, gx, gy] = [d2, x - p.x, y - p.y];
  };
  for (let i = 0; i < g.gems.count; i++) take(g.gems.f.x[i], g.gems.f.y[i]);
  for (let i = 0; i < g.pickups.count; i++) take(g.pickups.f.x[i], g.pickups.f.y[i]);
  const rep = Math.hypot(fx, fy);
  if (best < Infinity) {
    const k = Math.min(1, near / (90 * 90)) * (rep || 1e-3) * 1.5;
    fx += (gx / Math.sqrt(best)) * k;
    fy += (gy / Math.sqrt(best)) * k;
  }
  const len = Math.hypot(fx, fy);
  input.moveX = len ? fx / len : 0;
  input.moveY = len ? fy / len : 0;
}

function run(map: MapId, char: CharacterId, seed: number) {
  const g = new Game(map, char, rng(seed), { stats: runStats(emptyMeta(), char) });
  g.setView(1280, 720);
  const input = { moveX: 0, moveY: 0 };
  let next = 60;
  const log: string[] = [];
  const fights: string[] = []; // durée de chaque combat de boss (IMMORTEL=1 : mesure les PV des boss sans mourir avant)
  let since = -1;
  while (!g.over && g.time < g.duration + 30) {
    steer(g, input);
    if (import.meta.env.IMMORTEL) g.player.hp = g.player.maxHp;
    g.update(input);
    const boss = g.time < g.duration && g.bossIndex() >= 0;
    if (boss && since < 0) since = g.time;
    else if (!boss && since >= 0) [fights[fights.length], since] = [`${Math.round(g.time - since)} s`, -1];
    if (import.meta.env.TRACE === '2' && g.time > Number(import.meta.env.FROM ?? 300) && Math.floor(g.time * 60) % 60 === 0) {
      const e = g.enemies.f;
      const near: string[] = [];
      for (let i = 0; i < g.enemies.count; i++) if ((e.x[i] - g.player.x) ** 2 + (e.y[i] - g.player.y) ** 2 < 60 * 60) near.push(ENEMY_IDS[e.type[i]]);
      log.push(`${g.time.toFixed(0)}s hp ${Math.round(g.player.hp)} pos ${Math.round(g.player.x)},${Math.round(g.player.y)} près: ${near.join(',')} dangers ${g.hazards.count}`);
    }
    if (import.meta.env.TRACE && g.time >= next) {
      next += 60;
      log.push(`${Math.round(g.time / 60)}m hp ${Math.round(g.player.hp)}/${g.player.maxHp} niv ${g.level} ennemis ${g.enemies.count} armes ${g.weapons.map((w) => w.id + w.level).join(' ')}`);
    }
    while (g.pendingLevels) g.choose(g.choices().sort((a, b) => score(b) - score(a))[0]);
    g.chestRewards = null;
  }
  const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (log.length) console.log(log.join('\n'));
  if (since >= 0) fights.push(`pas tué (${Math.round(Math.min(g.time, g.duration) - since)} s)`);
  return `${map.padEnd(10)} ${char.padEnd(11)} tenu ${mm(g.time)}  niv ${g.level}  kills ${g.kills}  boss ${fights.join(' / ') || '-'}  ${g.victory ? 'VICTOIRE' : ''}`;
}

describe.skipIf(!import.meta.env.BALANCE)('équilibrage', () => {
  const maps = (import.meta.env.MAPS ?? 'port,salon,cimetiere,bayou').split(',') as MapId[];
  const chars = (import.meta.env.CHARS ?? 'marin,pinup').split(',') as CharacterId[];
  for (const map of maps)
    for (const char of chars)
      it(`${map} / ${char}`, () => {
        console.log(run(map, char, 1));
      }, 600_000);
});
