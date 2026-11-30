import CHARACTERS from '../data/characters.json';
import ENEMIES from '../data/enemies.json';
import GAME from '../data/game.json';
import MAPS from '../data/maps.json';
import { Pool } from './entities/Pool';
import { type Choice, drawChoices } from './levelup';
import { effective, maxLevel, PASSIVE_IDS, type PassiveId, playerStats, type PlayerStats, WEAPON_IDS, type WeaponId, weaponKind, type WeaponKind, type WeaponStats } from './stats';
import { SpatialHash } from './systems/SpatialHash';
import { fireWeapon } from './weapons';
import { xpRequired } from './xp';

export const STEP = 1 / 60; // pas fixe de la logique : même vitesse de jeu à 30, 60 ou 120 Hz

export const ENEMY_IDS = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
export const ENEMY_DEFS = ENEMY_IDS.map((id) => ENEMIES[id]);
export const MAX_ENEMY_RADIUS = Math.max(...ENEMY_DEFS.map((d) => d.radius));
export { WEAPON_IDS };

export type MapId = keyof typeof MAPS;
export type CharacterId = keyof typeof CHARACTERS;

// Mouvement d'un projectile (champ kind du pool).
export const K_STRAIGHT = 0; // ligne droite
export const K_BOOMERANG = 1; // part pendant `orbit` s, puis revient au joueur à la vitesse `range`
export const K_HOMING = 2; // vire vers l'ennemi le plus proche, au plus `turn` rad/s
export const K_AURA = 3; // collée au joueur
export const K_ORBIT = 4; // tourne autour du joueur : rayon `orbit`, `turn` rad/s
export const K_ZONE = 5; // posée au sol
export const PIERCE_ALL = 255;
export const FOREVER = 1e9; // durée de vie des projectiles permanents (Rose, Boulet)

// Effets visuels sans incidence sur le jeu : le rendu les lit, la logique les vieillit.
export const FX_BOLT = 0; // éclair (x, y) → (x2, y2)
export const FX_WHIP = 1; // coup de fouet : rectangle de coin (x, y), largeur x2 (signée), hauteur y2
export const FX_BURST = 2; // explosion de centre (x, y), rayon x2

export interface Input {
  moveX: number; // longueur ≤ 1
  moveY: number;
}

export interface OwnedWeapon {
  id: WeaponId;
  wi: number; // index dans WEAPON_IDS (sprite, recharge des coups par ennemi)
  kind: WeaponKind;
  level: number;
  s: WeaponStats; // stats effectives (niveau + passifs), recalculées au level up
  cool: number; // s avant la prochaine salve
  burst: number; // projectiles restant à tirer dans la salve en cours
  burstCool: number;
}

// Armes qui tirent toute leur salve d'un coup (éclairs, fouet, marques, flaques, crânes répartis sur le cercle).
const ALL_AT_ONCE: ReadonlySet<WeaponKind> = new Set(['chain', 'whip', 'curse', 'puddle', 'orbit']);
const PERMANENT: ReadonlySet<WeaponKind> = new Set(['aura', 'ball']);
const W = WEAPON_IDS.length;
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));

// État d'un run et sa logique, sans aucune dépendance au rendu : update() avance d'un pas fixe.
// La section « pour les armes » est l'API qu'utilise weapons.ts.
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
  readonly passives: { id: PassiveId; level: number }[] = [];
  stats: PlayerStats = playerStats([]);
  inventoryVersion = 0; // change à chaque gain d'objet : le HUD redessine l'inventaire
  // slow : s de ralentissement restantes ; kx/ky : recul en cours ; mark : dégâts de l'explosion à la mort (Poupée).
  readonly enemies = new Pool(GAME.enemyMax, ['x', 'y', 'px', 'py', 'hp', 'type', 'uid', 'dead', 'slow', 'kx', 'ky', 'mark'] as const);
  readonly projectiles = new Pool(GAME.projectileMax, ['x', 'y', 'px', 'py', 'vx', 'vy', 'life', 'age', 'damage', 'radius', 'pierce', 'lastHit', 'weapon', 'kind', 'knock', 'slow', 'hitCd', 'ang', 'orbit', 'turn', 'range'] as const);
  readonly gems = new Pool(GAME.gemMax, ['x', 'y', 'px', 'py', 'value', 'pulled'] as const);
  readonly fx = new Pool(256, ['x', 'y', 'x2', 'y2', 'life', 'max', 'kind'] as const);
  readonly found = new Int32Array(GAME.enemyMax); // résultat des requêtes de la grille (aussi pour les armes)
  grid: SpatialHash;
  private readonly hitCd = new Float32Array(GAME.enemyMax * W); // [ennemi × arme] : instant où l'arme peut le retoucher
  private readonly pushX = new Float32Array(GAME.enemyMax); // poussées de séparation du pas
  private readonly pushY = new Float32Array(GAME.enemyMax);
  private readonly map: (typeof MAPS)[MapId];
  private readonly base: { hp: number; magnet: number; armor: number };
  view = { w: 1280, h: GAME.viewHeight }; // zone visible, en unités monde
  private spawnAcc = 0;
  private uid = 1;

  constructor(mapId: MapId = 'port', charId: CharacterId = 'tatoueur', readonly rng: () => number = Math.random) {
    this.map = MAPS[mapId];
    this.duration = this.map.duration;
    const c = CHARACTERS[charId];
    this.base = { hp: c.hp, magnet: c.magnet, armor: c.armor };
    this.player = { x: 0, y: 0, px: 0, py: 0, hp: c.hp, maxHp: c.hp, speed: c.speed, magnet: c.magnet, armor: c.armor, radius: c.radius, iframes: 0, faceX: 1, faceY: 0, faceH: 1 };
    this.grid = this.makeGrid();
    this.gain('weapon', c.weapon, 1);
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
    for (const w of this.weapons) this.tickWeapon(w);
    this.moveProjectiles();
    this.touchPlayer();
    this.reap();
    this.collectGems();
    this.ageFx();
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
    if (Math.abs(input.moveX) > 0.05) p.faceH = Math.sign(input.moveX); // côté du premier coup de Chaîne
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
    e.dead[i] = e.slow[i] = e.kx[i] = e.ky[i] = e.mark[i] = 0;
    this.hitCd.fill(0, i * W, i * W + W);
  }

  private moveEnemies() {
    const p = this.player;
    const e = this.enemies.f;
    const far = this.view.w * GAME.relocateScreens;
    const decay = Math.exp(-GAME.knockDecay * STEP);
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
      // Charmé (Baiser rouge) ou dans une flaque : ralenti tant que dure l'effet.
      const slowed = e.slow[i] > 0;
      if (slowed) e.slow[i] -= STEP;
      const v = ENEMY_DEFS[e.type[i]].speed * STEP * (slowed ? GAME.slowFactor : 1);
      e.x[i] += (dx / d) * v + e.kx[i] * STEP;
      e.y[i] += (dy / d) * v + e.ky[i] * STEP;
      e.kx[i] *= decay; // recul (Boulet, Chaîne…) qui s'amortit
      e.ky[i] *= decay;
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

  // Recharge et salves d'une arme ; les armes permanentes (Rose, Boulet) n'ont rien à tirer.
  private tickWeapon(w: OwnedWeapon) {
    if (PERMANENT.has(w.kind)) return;
    w.cool -= STEP;
    if (w.cool <= 0) {
      w.cool += w.s.cooldown;
      w.burst = w.s.amount;
      w.burstCool = 0;
    }
    w.burstCool -= STEP;
    while (w.burst > 0 && w.burstCool <= 0) {
      const shot = w.s.amount - w.burst; // rang du tir dans la salve
      w.burst = ALL_AT_ONCE.has(w.kind) ? 0 : w.burst - 1;
      w.burstCool += w.s.burst;
      fireWeapon(this, w, shot);
    }
  }

  // ---- Pour les armes ----

  // Nouveau projectile aux stats de l'arme ; renvoie son index (-1 : pool plein, le tir est perdu, pas d'allocation).
  shoot(w: OwnedWeapon, kind: number, x: number, y: number, vx: number, vy: number, life: number): number {
    const i = this.projectiles.add();
    if (i < 0) return -1;
    const f = this.projectiles.f;
    const s = w.s;
    f.x[i] = f.px[i] = x;
    f.y[i] = f.py[i] = y;
    f.vx[i] = vx;
    f.vy[i] = vy;
    f.life[i] = life;
    f.age[i] = f.ang[i] = f.lastHit[i] = 0;
    f.damage[i] = s.damage;
    f.radius[i] = s.radius;
    f.pierce[i] = s.pierce;
    f.weapon[i] = w.wi;
    f.kind[i] = kind;
    f.knock[i] = s.knock;
    f.slow[i] = s.slow;
    f.hitCd[i] = s.hitCd;
    f.orbit[i] = s.orbit;
    f.turn[i] = s.turn;
    f.range[i] = s.range;
    return i;
  }

  // Ennemi vivant le plus proche de (x, y) à moins de r, hors des uid de exclude[0..nEx) ; -1 si aucun.
  nearest(x: number, y: number, r: number, exclude?: Int32Array, nEx = 0): number {
    const e = this.enemies.f;
    let best = -1;
    let bd = r * r;
    for (let i = 0; i < this.enemies.count; i++) {
      if (e.dead[i]) continue;
      const d = (e.x[i] - x) ** 2 + (e.y[i] - y) ** 2;
      if (d >= bd) continue;
      let skip = false;
      for (let k = 0; k < nEx && !skip; k++) skip = exclude![k] === e.uid[i];
      if (skip) continue;
      bd = d;
      best = i;
    }
    return best;
  }

  // Coup porté à l'ennemi j par l'arme wi ; faux si cette arme l'a touché il y a moins de cd s, ou s'il est mort.
  // Recul depuis (fromX, fromY), critique selon le Fer à cheval, ralentissement de slow s.
  hit(j: number, wi: number, damage: number, cd: number, knock = 0, slow = 0, fromX = this.player.x, fromY = this.player.y): boolean {
    const e = this.enemies.f;
    if (e.dead[j]) return false;
    const k = j * W + wi;
    if (this.hitCd[k] > this.time) return false;
    this.hitCd[k] = this.time + cd;
    e.hp[j] -= this.rng() < this.stats.crit ? damage * GAME.critMul : damage;
    if (knock) {
      const dx = e.x[j] - fromX;
      const dy = e.y[j] - fromY;
      const d = Math.hypot(dx, dy) || 1;
      e.kx[j] += (dx / d) * knock;
      e.ky[j] += (dy / d) * knock;
    }
    if (slow) e.slow[j] = Math.max(e.slow[j], slow);
    if (e.hp[j] <= 0) e.dead[j] = 1;
    return true;
  }

  // Frappe tous les ennemis dans le cercle (x, y, r).
  hitCircle(x: number, y: number, r: number, wi: number, damage: number, cd: number, knock = 0, slow = 0) {
    const e = this.enemies.f;
    const n = this.grid.query(x, y, r + MAX_ENEMY_RADIUS, this.found);
    for (let q = 0; q < n; q++) {
      const j = this.found[q];
      const rr = r + ENEMY_DEFS[e.type[j]].radius;
      if ((e.x[j] - x) ** 2 + (e.y[j] - y) ** 2 <= rr * rr) this.hit(j, wi, damage, cd, knock, slow, x, y);
    }
  }

  addFx(kind: number, x: number, y: number, x2: number, y2: number, life: number) {
    const i = this.fx.add();
    if (i < 0) return;
    const f = this.fx.f;
    f.kind[i] = kind;
    f.x[i] = x;
    f.y[i] = y;
    f.x2[i] = x2;
    f.y2[i] = y2;
    f.life[i] = f.max[i] = life;
  }

  // ---- Fin de l'API des armes ----

  private moveProjectiles() {
    const f = this.projectiles.f;
    const e = this.enemies.f;
    const p = this.player;
    for (let i = this.projectiles.count - 1; i >= 0; i--) {
      f.px[i] = f.x[i];
      f.py[i] = f.y[i];
      f.age[i] += STEP;
      f.life[i] -= STEP;
      const kind = f.kind[i];
      if (kind === K_AURA) {
        f.x[i] = f.px[i] = p.x;
        f.y[i] = f.py[i] = p.y;
      } else if (kind === K_ORBIT) {
        f.ang[i] += f.turn[i] * STEP;
        f.x[i] = p.x + Math.cos(f.ang[i]) * f.orbit[i];
        f.y[i] = p.y + Math.sin(f.ang[i]) * f.orbit[i];
      } else if (kind === K_BOOMERANG) {
        if (f.age[i] < f.orbit[i]) {
          // Aller : la vitesse retombe jusqu'au point de retour.
          const k = Math.max(0.15, 1 - f.age[i] / f.orbit[i]) / Math.max(0.15, 1 - (f.age[i] - STEP) / f.orbit[i]);
          f.vx[i] *= k;
          f.vy[i] *= k;
        } else {
          const dx = p.x - f.x[i];
          const dy = p.y - f.y[i];
          const d = Math.hypot(dx, dy) || 1;
          if (d < p.radius + f.radius[i]) f.life[i] = 0; // rattrapée
          f.vx[i] = (dx / d) * f.range[i];
          f.vy[i] = (dy / d) * f.range[i];
        }
        f.x[i] += f.vx[i] * STEP;
        f.y[i] += f.vy[i] * STEP;
        f.ang[i] += 12 * STEP; // tourne sur elle-même (rendu)
      } else if (kind === K_HOMING) {
        const t = this.nearest(f.x[i], f.y[i], f.range[i]);
        if (t >= 0) {
          const want = Math.atan2(e.y[t] - f.y[i], e.x[t] - f.x[i]);
          const cur = Math.atan2(f.vy[i], f.vx[i]);
          let da = want - cur;
          da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
          const a = cur + Math.max(-f.turn[i] * STEP, Math.min(f.turn[i] * STEP, da));
          const sp = Math.hypot(f.vx[i], f.vy[i]);
          f.vx[i] = Math.cos(a) * sp;
          f.vy[i] = Math.sin(a) * sp;
        }
        f.x[i] += f.vx[i] * STEP;
        f.y[i] += f.vy[i] * STEP;
      } else if (kind === K_STRAIGHT) {
        f.x[i] += f.vx[i] * STEP;
        f.y[i] += f.vy[i] * STEP;
      }
      let alive = f.life[i] > 0;
      const all = f.pierce[i] >= PIERCE_ALL;
      const around = kind === K_AURA || kind === K_ORBIT || kind === K_ZONE; // recul depuis le joueur ou le centre
      const k = alive ? this.grid.query(f.x[i], f.y[i], f.radius[i] + MAX_ENEMY_RADIUS, this.found) : 0;
      for (let q = 0; q < k && alive; q++) {
        const j = this.found[q];
        // Un projectile qui perce ne retouche pas tout de suite l'ennemi qu'il traverse (les persistants ont hitCd).
        if (!all && e.uid[j] === f.lastHit[i]) continue;
        const r = f.radius[i] + ENEMY_DEFS[e.type[j]].radius;
        if ((e.x[j] - f.x[i]) ** 2 + (e.y[j] - f.y[i]) ** 2 > r * r) continue;
        const fx = kind === K_AURA || kind === K_ORBIT ? p.x : around ? f.x[i] : f.x[i] - f.vx[i];
        const fy = kind === K_AURA || kind === K_ORBIT ? p.y : around ? f.y[i] : f.y[i] - f.vy[i];
        if (!this.hit(j, f.weapon[i], f.damage[i], f.hitCd[i], f.knock[i], f.slow[i], fx, fy)) continue;
        f.lastHit[i] = e.uid[j];
        if (all) continue;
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

  // Morts du pas. D'abord les explosions de la Poupée maudite, en chaîne (une explosion peut tuer un autre marqué),
  // tant qu'aucun ennemi n'a été retiré : la grille indexe encore les places du début du pas.
  // Ensuite : goutte d'encre, compteur, retrait du pool.
  private reap() {
    const e = this.enemies.f;
    const doll = this.weapons.find((w) => w.kind === 'curse');
    for (let again = !!doll; again; ) {
      again = false;
      for (let i = 0; i < this.enemies.count; i++) {
        if (e.dead[i] !== 1 || !e.mark[i]) continue;
        e.dead[i] = 2; // a explosé
        this.hitCircle(e.x[i], e.y[i], doll!.s.radius, doll!.wi, e.mark[i], 0);
        this.addFx(FX_BURST, e.x[i], e.y[i], doll!.s.radius, 0, 0.3);
        again = true;
      }
    }
    for (let i = this.enemies.count - 1; i >= 0; i--) {
      if (!e.dead[i]) continue;
      this.kills++;
      this.dropGem(e.x[i], e.y[i], ENEMY_DEFS[e.type[i]].xp);
      const l = this.enemies.count - 1;
      this.hitCd.copyWithin(i * W, l * W, l * W + W); // suit le swap du pool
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
        this.gainXp(g.value[i] * this.stats.growth);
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

  private ageFx() {
    const f = this.fx.f;
    for (let i = this.fx.count - 1; i >= 0; i--) if ((f.life[i] -= STEP) <= 0) this.fx.kill(i);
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

  // Choix du prochain level up (à présenter au joueur) : inventaire 6 armes + 6 passifs.
  choices(): Choice[] {
    const lu = GAME.levelUp;
    return drawChoices(
      [
        { kind: 'weapon', owned: this.weapons, pool: WEAPON_IDS, slots: lu.weaponSlots },
        { kind: 'passive', owned: this.passives, pool: PASSIVE_IDS, slots: lu.passiveSlots },
      ],
      maxLevel,
      lu.choices,
      this.rng,
    );
  }

  choose(c: Choice) {
    if (c.kind === 'heal') this.player.hp = Math.min(this.player.maxHp, this.player.hp + GAME.levelUp.heal);
    else if (c.kind === 'gold') this.gold += GAME.levelUp.gold;
    else this.gain(c.kind, c.id, c.level);
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
  }

  // Arme ou passif obtenu / monté de niveau : bonus du joueur et stats de toutes les armes recalculés.
  private gain(kind: 'weapon' | 'passive', id: string, level: number) {
    if (kind === 'weapon') {
      const w = this.weapons.find((o) => o.id === id);
      if (w) w.level = level;
      else {
        const wid = id as WeaponId;
        this.weapons.push({ id: wid, wi: WEAPON_IDS.indexOf(wid), kind: weaponKind(wid), level, s: effective(wid, level, this.stats), cool: 0, burst: 0, burstCool: 0 });
      }
    } else {
      const p = this.passives.find((o) => o.id === id);
      if (p) p.level = level;
      else this.passives.push({ id: id as PassiveId, level });
    }
    this.stats = playerStats(this.passives);
    const pl = this.player;
    const maxHp = this.base.hp * this.stats.maxHp;
    pl.hp += Math.max(0, maxHp - pl.maxHp); // le Cœur sacré donne aussi les PV gagnés
    pl.maxHp = maxHp;
    pl.magnet = this.base.magnet * this.stats.magnet;
    pl.armor = this.base.armor + this.stats.armor;
    for (const w of this.weapons) {
      w.s = effective(w.id, w.level, this.stats);
      if (PERMANENT.has(w.kind)) this.respawnPermanent(w);
    }
    this.inventoryVersion++;
  }

  // Rose et Boulet : projectiles permanents, recréés à chaque changement de stats.
  private respawnPermanent(w: OwnedWeapon) {
    const f = this.projectiles.f;
    for (let i = this.projectiles.count - 1; i >= 0; i--) if (f.weapon[i] === w.wi) this.projectiles.kill(i);
    for (let k = 0; k < w.s.amount; k++) fireWeapon(this, w, k);
  }
}
