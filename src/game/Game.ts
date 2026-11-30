import CHARACTERS from '../data/characters.json';
import ENEMIES from '../data/enemies.json';
import GAME from '../data/game.json';
import MAPS from '../data/maps.json';
import WEAPONS from '../data/weapons.json';
import { Pool } from './entities/Pool';
import { type Choice, drawChoices } from './levelup';
import { SpatialHash } from './systems/SpatialHash';
import { xpRequired } from './xp';

export const STEP = 1 / 60; // pas fixe de la logique : même vitesse de jeu à 30, 60 ou 120 Hz

export const ENEMY_IDS = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
export const ENEMY_DEFS = ENEMY_IDS.map((id) => ENEMIES[id]);
export const WEAPON_IDS = Object.keys(WEAPONS) as (keyof typeof WEAPONS)[];
const MAX_ENEMY_RADIUS = Math.max(...ENEMY_DEFS.map((d) => d.radius));

export type MapId = keyof typeof MAPS;
export type CharacterId = keyof typeof CHARACTERS;
export type WeaponId = keyof typeof WEAPONS;

export interface Input {
  moveX: number; // longueur ≤ 1
  moveY: number;
}

interface OwnedWeapon {
  id: WeaponId;
  level: number; // 1..levels.length
  cool: number; // s avant la prochaine rafale
  burst: number; // projectiles restant à tirer dans la rafale en cours
  burstCool: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

// État d'un run et sa logique, sans aucune dépendance au rendu : update() avance d'un pas fixe.
export class Game {
  time = 0; // s de run, en pas de jeu (jamais le temps réel)
  readonly duration: number;
  readonly player;
  level = 1;
  xp = 0;
  xpNext = xpRequired(1);
  pendingLevels = 0; // level ups à proposer (le jeu attend que main les présente)
  kills = 0;
  gold = 0;
  over = false;
  stress = 0; // mode stress : nombre d'ennemis maintenu, joueur invulnérable
  readonly weapons: OwnedWeapon[] = [];
  readonly enemies = new Pool(GAME.enemyMax, ['x', 'y', 'px', 'py', 'hp', 'type', 'uid', 'dead'] as const);
  readonly projectiles = new Pool(GAME.projectileMax, ['x', 'y', 'px', 'py', 'vx', 'vy', 'life', 'damage', 'radius', 'pierce', 'lastHit', 'sprite'] as const);
  readonly gems = new Pool(GAME.gemMax, ['x', 'y', 'px', 'py', 'value', 'pulled'] as const);
  private readonly map: (typeof MAPS)[MapId];
  private grid: SpatialHash;
  private readonly found = new Int32Array(512); // résultat des requêtes de la grille
  private readonly pushX = new Float32Array(GAME.enemyMax); // poussées de séparation du pas
  private readonly pushY = new Float32Array(GAME.enemyMax);
  private view = { w: 1280, h: GAME.viewHeight }; // zone visible, en unités monde
  private spawnAcc = 0;
  private uid = 1;

  constructor(mapId: MapId = 'port', charId: CharacterId = 'tatoueur', private readonly rng: () => number = Math.random) {
    this.map = MAPS[mapId];
    this.duration = this.map.duration;
    const c = CHARACTERS[charId];
    this.player = { x: 0, y: 0, px: 0, py: 0, hp: c.hp, maxHp: c.hp, speed: c.speed, magnet: c.magnet, armor: c.armor, radius: c.radius, iframes: 0, faceX: 1, faceY: 0 };
    this.addWeapon(c.weapon as WeaponId);
    this.grid = this.makeGrid();
  }

  // Zone visible (unités monde) : anneau d'apparition, distance de repositionnement, taille de la grille.
  setView(w: number, h: number) {
    if (w === this.view.w && h === this.view.h) return;
    this.view = { w, h };
    this.grid = this.makeGrid();
  }

  private makeGrid() {
    const cols = Math.ceil((this.view.w * GAME.gridScreens) / GAME.cellSize);
    const rows = Math.ceil((this.view.h * GAME.gridScreens) / GAME.cellSize);
    return new SpatialHash(cols, rows, GAME.cellSize, GAME.enemyMax);
  }

  update(input: Input) {
    if (this.over || this.pendingLevels) return;
    this.time += STEP;
    this.movePlayer(input);
    this.spawn();
    this.moveEnemies();
    this.fire();
    this.moveProjectiles();
    this.touchPlayer();
    this.reap();
    this.collectGems();
    if (this.player.hp <= 0) this.over = true;
  }

  private movePlayer(input: Input) {
    const p = this.player;
    p.px = p.x;
    p.py = p.y;
    p.iframes = Math.max(0, p.iframes - STEP);
    p.x += input.moveX * p.speed * STEP;
    p.y += input.moveY * p.speed * STEP;
    const len = Math.hypot(input.moveX, input.moveY);
    if (len > 0.05) {
      p.faceX = input.moveX / len; // le Dermographe tire dans la direction du mouvement
      p.faceY = input.moveY / len;
    }
  }

  // Anneau juste hors de l'écran, autour du joueur.
  private ring(angle: number) {
    const r = Math.hypot(this.view.w, this.view.h) / 2 + GAME.spawnMargin;
    return { x: this.player.x + Math.cos(angle) * r, y: this.player.y + Math.sin(angle) * r };
  }

  private spawn() {
    const s = this.map.spawn;
    const t = this.time / this.duration;
    const max = this.stress || Math.round(lerp(s.maxStart, s.maxEnd, t));
    this.spawnAcc += lerp(s.rateStart, s.rateEnd, t) * STEP;
    while ((this.spawnAcc >= 1 || this.stress) && this.enemies.count < max) {
      this.spawnAcc = Math.max(0, this.spawnAcc - 1);
      const type = ENEMY_IDS.indexOf(s.enemies[Math.floor(this.rng() * s.enemies.length)] as keyof typeof ENEMIES);
      const at = this.ring(this.rng() * Math.PI * 2);
      this.spawnEnemy(type, at.x, at.y);
    }
    this.spawnAcc = Math.min(this.spawnAcc, 1);
  }

  spawnEnemy(type: number, x: number, y: number) {
    const i = this.enemies.add();
    if (i < 0) return;
    const e = this.enemies.f;
    e.x[i] = e.px[i] = x;
    e.y[i] = e.py[i] = y;
    e.hp[i] = ENEMY_DEFS[type].hp;
    e.type[i] = type;
    e.uid[i] = this.uid = (this.uid % 0xffffff) + 1; // exact en Float32 jusqu'à 2^24
    e.dead[i] = 0;
  }

  private moveEnemies() {
    const p = this.player;
    const e = this.enemies.f;
    const far = this.view.w * GAME.relocateScreens;
    const n = this.enemies.count;
    for (let i = 0; i < n; i++) {
      e.px[i] = e.x[i];
      e.py[i] = e.y[i];
      const dx = p.x - e.x[i];
      const dy = p.y - e.y[i];
      const d = Math.hypot(dx, dy) || 1;
      if (d > far) {
        // Trop loin : replacé devant le joueur plutôt que détruit (spec §4).
        const at = this.ring(Math.atan2(p.faceY, p.faceX) + (this.rng() - 0.5) * 1.2);
        e.x[i] = e.px[i] = at.x;
        e.y[i] = e.py[i] = at.y;
        continue;
      }
      const v = ENEMY_DEFS[e.type[i]].speed * STEP;
      e.x[i] += (dx / d) * v;
      e.y[i] += (dy / d) * v;
    }
    // Séparation légère via la grille : chacun s'écarte d'une part du chevauchement, pas de vraie physique.
    // Poussées calculées d'abord, appliquées ensuite : appliquées au fil de la boucle, l'ordre de parcours de la grille
    // décalait toute la foule vers le haut-gauche du joueur.
    this.grid.reset(p.x, p.y);
    for (let i = 0; i < n; i++) this.grid.insert(i, e.x[i], e.y[i]);
    const sx = this.pushX;
    const sy = this.pushY;
    for (let i = 0; i < n; i++) {
      sx[i] = sy[i] = 0;
      const ri = ENEMY_DEFS[e.type[i]].radius;
      const k = this.grid.query(e.x[i], e.y[i], ri + MAX_ENEMY_RADIUS, this.found);
      for (let q = 0; q < k; q++) {
        const j = this.found[q];
        if (j === i) continue;
        const dx = e.x[i] - e.x[j];
        const dy = e.y[i] - e.y[j];
        const min = ri + ENEMY_DEFS[e.type[j]].radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        if (!d2) {
          sx[i] += (this.rng() - 0.5) * min * GAME.separation; // pile au même point : direction au hasard
          continue;
        }
        const d = Math.sqrt(d2);
        const push = ((min - d) / d) * GAME.separation;
        sx[i] += dx * push;
        sy[i] += dy * push;
      }
    }
    for (let i = 0; i < n; i++) {
      e.x[i] += sx[i];
      e.y[i] += sy[i];
    }
  }

  private fire() {
    const p = this.player;
    for (const w of this.weapons) {
      const def = WEAPONS[w.id];
      const s = def.levels[w.level - 1];
      const sprite = WEAPON_IDS.indexOf(w.id);
      w.cool -= STEP;
      if (w.cool <= 0) {
        w.cool += s.cooldown;
        w.burst = s.count;
        w.burstCool = 0;
      }
      // Rafale : un projectile tous les s.burst, léger écart aléatoire autour de la direction du mouvement.
      w.burstCool -= STEP;
      while (w.burst > 0 && w.burstCool <= 0) {
        w.burst--;
        w.burstCool += s.burst;
        const a = Math.atan2(p.faceY, p.faceX) + (this.rng() - 0.5) * 2 * s.spread;
        const i = this.projectiles.add();
        if (i < 0) return; // pool plein : la rafale est perdue, pas d'allocation
        const f = this.projectiles.f;
        f.x[i] = f.px[i] = p.x;
        f.y[i] = f.py[i] = p.y;
        f.vx[i] = Math.cos(a) * s.speed;
        f.vy[i] = Math.sin(a) * s.speed;
        f.life[i] = s.life;
        f.damage[i] = s.damage;
        f.radius[i] = s.radius;
        f.pierce[i] = s.pierce;
        f.lastHit[i] = 0;
        f.sprite[i] = sprite;
      }
    }
  }

  private moveProjectiles() {
    const f = this.projectiles.f;
    const e = this.enemies.f;
    for (let i = this.projectiles.count - 1; i >= 0; i--) {
      f.px[i] = f.x[i];
      f.py[i] = f.y[i];
      f.x[i] += f.vx[i] * STEP;
      f.y[i] += f.vy[i] * STEP;
      f.life[i] -= STEP;
      let alive = f.life[i] > 0;
      const k = alive ? this.grid.query(f.x[i], f.y[i], f.radius[i] + MAX_ENEMY_RADIUS, this.found) : 0;
      for (let q = 0; q < k && alive; q++) {
        const j = this.found[q];
        if (e.dead[j] || e.uid[j] === f.lastHit[i]) continue;
        const r = f.radius[i] + ENEMY_DEFS[e.type[j]].radius;
        if ((e.x[j] - f.x[i]) ** 2 + (e.y[j] - f.y[i]) ** 2 > r * r) continue;
        e.hp[j] -= f.damage[i];
        if (e.hp[j] <= 0) e.dead[j] = 1;
        f.lastHit[i] = e.uid[j];
        if (f.pierce[i] > 0) f.pierce[i]--;
        else alive = false;
      }
      if (!alive) this.projectiles.kill(i);
    }
  }

  private touchPlayer() {
    const p = this.player;
    if (p.iframes > 0 || this.stress) return;
    const e = this.enemies.f;
    const k = this.grid.query(p.x, p.y, p.radius + MAX_ENEMY_RADIUS, this.found);
    for (let q = 0; q < k; q++) {
      const j = this.found[q];
      const def = ENEMY_DEFS[e.type[j]];
      const r = p.radius + def.radius;
      if (e.dead[j] || (e.x[j] - p.x) ** 2 + (e.y[j] - p.y) ** 2 > r * r) continue;
      p.hp -= Math.max(1, def.damage - p.armor);
      p.iframes = GAME.iframes;
      return;
    }
  }

  // Morts du pas : goutte d'encre, compteur, puis retrait du pool.
  private reap() {
    const e = this.enemies.f;
    for (let i = this.enemies.count - 1; i >= 0; i--) {
      if (!e.dead[i]) continue;
      this.kills++;
      this.dropGem(e.x[i], e.y[i], ENEMY_DEFS[e.type[i]].xp);
      this.enemies.kill(i);
    }
  }

  private dropGem(x: number, y: number, value: number) {
    const g = this.gems.f;
    const i = this.gems.add();
    if (i >= 0) {
      g.x[i] = g.px[i] = x;
      g.y[i] = g.py[i] = y;
      g.value[i] = value;
      g.pulled[i] = 0;
      return;
    }
    // Plafond atteint : la goutte se fond dans la plus éloignée du joueur (spec §4 : perf).
    let far = 0;
    let best = -1;
    for (let j = 0; j < this.gems.count; j++) {
      const d = (g.x[j] - this.player.x) ** 2 + (g.y[j] - this.player.y) ** 2;
      if (d > best && !g.pulled[j]) {
        best = d;
        far = j;
      }
    }
    g.value[far] += value;
  }

  private collectGems() {
    const p = this.player;
    const g = this.gems.f;
    for (let i = this.gems.count - 1; i >= 0; i--) {
      g.px[i] = g.x[i];
      g.py[i] = g.y[i];
      const dx = p.x - g.x[i];
      const dy = p.y - g.y[i];
      const d = Math.hypot(dx, dy);
      if (d < GAME.pickupRadius + p.radius) {
        this.gainXp(g.value[i]);
        this.gems.kill(i);
        continue;
      }
      if (d < p.magnet) g.pulled[i] = 1;
      if (!g.pulled[i]) continue;
      const v = Math.min(d, GAME.magnetSpeed * STEP);
      g.x[i] += (dx / d) * v;
      g.y[i] += (dy / d) * v;
    }
  }

  gainXp(v: number) {
    this.xp += v;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.pendingLevels++;
      this.xpNext = xpRequired(this.level);
    }
  }

  // Choix du prochain level up (à présenter au joueur).
  choices(): Choice[] {
    const lu = GAME.levelUp;
    return drawChoices(this.weapons, WEAPON_IDS, (id) => WEAPONS[id as WeaponId].levels.length, lu.weaponSlots, lu.choices, this.rng);
  }

  choose(c: Choice) {
    if (c.kind === 'heal') this.player.hp = Math.min(this.player.maxHp, this.player.hp + GAME.levelUp.heal);
    else if (c.kind === 'gold') this.gold += GAME.levelUp.gold;
    else {
      const w = this.weapons.find((o) => o.id === c.id);
      if (w) w.level = c.level;
      else this.addWeapon(c.id as WeaponId);
    }
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
  }

  private addWeapon(id: WeaponId) {
    this.weapons.push({ id, level: 1, cool: 0, burst: 0, burstCool: 0 });
  }
}
