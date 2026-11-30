import CHARACTERS from '../data/characters.json';
import ENEMIES from '../data/enemies.json';
import GAME from '../data/game.json';
import MAPS from '../data/maps.json';
import PORT from '../data/waves/port.json';
import { Pool } from './entities/Pool';
import { type Choice, drawChoices } from './levelup';
import { effective, maxLevel, PASSIVE_IDS, type PassiveId, playerStats, type PlayerStats, WEAPON_IDS, type WeaponId, weaponKind, type WeaponKind, type WeaponStats } from './stats';
import { SpatialHash } from './systems/SpatialHash';
import { type WaveEvent, WaveDirector, type Waves } from './systems/WaveDirector';
import { fireWeapon } from './weapons';
import { xpRequired } from './xp';

export const STEP = 1 / 60; // pas fixe de la logique : même vitesse de jeu à 30, 60 ou 120 Hz

// Un ennemi (enemies.json) : stats communes + réglages de son déplacement (spec §8).
export interface EnemyDef {
  hp: number;
  speed: number;
  damage: number;
  xp: number;
  radius: number;
  sprite: string;
  move: string;
  amp?: number; // zigzag : écart latéral
  freq?: number; // zigzag : rad/s
  every?: number; // tourelle : s entre deux épines ; traînée : s entre deux flaques
  range?: number; // tourelle : portée
  shotSpeed?: number;
  shotDamage?: number;
  rest?: number; // bond : s d'approche lente
  leap?: number; // bond : durée du saut
  leapSpeed?: number;
  trailLife?: number;
  trailRadius?: number;
}
export const ENEMY_IDS = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
export const ENEMY_DEFS: EnemyDef[] = ENEMY_IDS.map((id) => ENEMIES[id]);
const MOVES = ['chase', 'zigzag', 'turret', 'pounce', 'charge', 'trail', 'prop'] as const;
// 0 = poursuite simple (cas par défaut)
const [M_ZIGZAG, M_TURRET, M_POUNCE, M_CHARGE, M_TRAIL, M_PROP] = [1, 2, 3, 4, 5, 6];
const ENEMY_MOVE = ENEMY_DEFS.map((d) => MOVES.indexOf(d.move as (typeof MOVES)[number]));
export const MAX_ENEMY_RADIUS = Math.max(...ENEMY_DEFS.map((d) => d.radius)) * GAME.elite.scale;
export const isProp = (type: number) => ENEMY_MOVE[type] === M_PROP;
export { WEAPON_IDS };

const WAVES: Record<string, Waves> = { port: PORT as Waves };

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

// Dangers lâchés par les ennemis (pool hazards).
export const H_THORN = 0; // épine de la Rose carnivore : blesse au contact
export const H_TRAIL = 1; // traînée d'encre de la Méduse : ralentit

// Objets au sol (pool pickups, spec §4).
export const PICKUP_KINDS = ['chest', 'chicken', 'coin', 'magnet', 'bomb'] as const;
export type PickupKind = (typeof PICKUP_KINDS)[number];
const P_CHEST = 0;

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

// Tirage pondéré dans une liste { weight } de game.json.
function weighted<T extends { weight: number }>(list: readonly T[], rng: () => number): T {
  let r = rng() * list.reduce((s, x) => s + x.weight, 0);
  for (const x of list) if ((r -= x.weight) < 0) return x;
  return list[list.length - 1];
}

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
  chestRewards: Choice[] | null = null; // coffre ouvert : ce qu'il a donné (le jeu attend que main le montre)
  kills = 0;
  gold = 0;
  over = false;
  stress = 0; // mode stress : nombre d'ennemis maintenu, joueur invulnérable
  readonly weapons: OwnedWeapon[] = [];
  readonly passives: { id: PassiveId; level: number }[] = [];
  stats: PlayerStats = playerStats([]);
  inventoryVersion = 0; // change à chaque gain d'objet : le HUD redessine l'inventaire
  // r : rayon (×2 en élite) ; slow : s de ralentissement ; kx/ky : recul ; mark : explosion à la mort (Poupée) ;
  // t / phase / dx,dy : minuteur, étape et direction figée du déplacement (bond, charge, tirs).
  readonly enemies = new Pool(GAME.enemyMax, ['x', 'y', 'px', 'py', 'hp', 'type', 'uid', 'dead', 'slow', 'kx', 'ky', 'mark', 'r', 'elite', 't', 'phase', 'dx', 'dy'] as const);
  readonly projectiles = new Pool(GAME.projectileMax, ['x', 'y', 'px', 'py', 'vx', 'vy', 'life', 'age', 'damage', 'radius', 'pierce', 'lastHit', 'weapon', 'kind', 'knock', 'slow', 'hitCd', 'ang', 'orbit', 'turn', 'range'] as const);
  readonly hazards = new Pool(GAME.hazardMax, ['x', 'y', 'px', 'py', 'vx', 'vy', 'life', 'radius', 'damage', 'kind'] as const);
  readonly gems = new Pool(GAME.gemMax, ['x', 'y', 'px', 'py', 'value', 'pulled'] as const);
  readonly pickups = new Pool(GAME.pickupMax, ['x', 'y', 'kind'] as const);
  readonly fx = new Pool(256, ['x', 'y', 'x2', 'y2', 'life', 'max', 'kind'] as const);
  readonly found = new Int32Array(GAME.enemyMax); // résultat des requêtes de la grille (aussi pour les armes)
  grid: SpatialHash;
  private readonly hitCd = new Float32Array(GAME.enemyMax * W); // [ennemi × arme] : instant où l'arme peut le retoucher
  private readonly pushX = new Float32Array(GAME.enemyMax); // poussées de séparation du pas
  private readonly pushY = new Float32Array(GAME.enemyMax);
  private readonly director: WaveDirector;
  private readonly base: { hp: number; magnet: number; armor: number };
  view = { w: 1280, h: GAME.viewHeight }; // zone visible, en unités monde
  private uid = 1;
  private props = 0; // décors cassables présents

  constructor(mapId: MapId = 'port', charId: CharacterId = 'tatoueur', readonly rng: () => number = Math.random) {
    const map = MAPS[mapId];
    this.duration = map.duration;
    this.director = new WaveDirector(WAVES[map.waves], map.duration);
    const c = CHARACTERS[charId];
    this.base = { hp: c.hp, magnet: c.magnet, armor: c.armor };
    this.player = { x: 0, y: 0, px: 0, py: 0, hp: c.hp, maxHp: c.hp, speed: c.speed, magnet: c.magnet, armor: c.armor, radius: c.radius, iframes: 0, slow: 0, faceX: 1, faceY: 0, faceH: 1 };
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
    if (this.over || this.pendingLevels || this.chestRewards) return;
    this.time += STEP;
    this.movePlayer(input);
    this.spawn();
    this.moveEnemies();
    for (const w of this.weapons) this.tickWeapon(w);
    this.moveProjectiles();
    this.moveHazards();
    this.touchPlayer();
    this.reap();
    this.collectGems();
    this.collectPickups();
    this.ageFx();
    if (this.player.hp <= 0) this.over = true;
  }

  private movePlayer(input: Input) {
    const p = this.player;
    p.px = p.x;
    p.py = p.y;
    p.iframes = Math.max(0, p.iframes - STEP);
    const sp = p.speed * (p.slow > 0 ? GAME.playerSlow : 1); // dans une traînée d'encre
    p.slow = Math.max(0, p.slow - STEP);
    p.x += input.moveX * sp * STEP;
    p.y += input.moveY * sp * STEP;
    const len = Math.hypot(input.moveX, input.moveY);
    if (len > 0.05) {
      p.faceX = input.moveX / len; // le Dermographe tire dans la direction du mouvement
      p.faceY = input.moveY / len;
    }
    if (Math.abs(input.moveX) > 0.05) p.faceH = Math.sign(input.moveX); // côté du premier coup de Chaîne
  }

  // Anneau juste hors de l'écran, autour du joueur.
  private ringRadius() {
    return Math.hypot(this.view.w, this.view.h) / 2 + GAME.spawnMargin;
  }
  private ring(angle: number, r = this.ringRadius()) {
    return { x: this.player.x + Math.cos(angle) * r, y: this.player.y + Math.sin(angle) * r };
  }

  // Apparitions : le directeur de vagues (data/waves), ou en mode stress un nombre fixe de crânes.
  private spawn() {
    if (!this.stress) {
      this.director.step(this.time, STEP, this.spawner, this.rng);
      return;
    }
    while (this.enemies.count < this.stress) {
      const at = this.ring(this.rng() * Math.PI * 2);
      if (this.spawnEnemy(0, at.x, at.y) < 0) break;
    }
  }

  private readonly spawner = {
    game: this,
    get alive() {
      return this.game.enemies.count - this.game.props;
    },
    get props() {
      return this.game.props;
    },
    spawn(enemy: string, elite: boolean) {
      const at = this.game.ring(this.game.rng() * Math.PI * 2);
      this.game.spawnEnemy(ENEMY_IDS.indexOf(enemy as keyof typeof ENEMIES), at.x, at.y, elite);
    },
    event: (ev: WaveEvent) => this.waveEvent(ev),
  };

  // Événements de vague (spec §8) : ils passent outre le plafond d'ennemis du moment.
  private waveEvent(ev: WaveEvent) {
    const type = ENEMY_IDS.indexOf(ev.enemy as keyof typeof ENEMIES);
    const R = this.ringRadius();
    const e = this.enemies.f;
    if (ev.type === 'encircle') {
      // Anneau complet qui se resserre (chacun fonce vers le joueur).
      for (let k = 0; k < ev.count; k++) {
        const at = this.ring((k / ev.count) * Math.PI * 2, R * GAME.eventRadius);
        this.spawnEnemy(type, at.x, at.y);
      }
    } else if (ev.type === 'rush') {
      // Colonne qui traverse l'écran d'un bord à l'autre, en ligne droite.
      const a = this.rng() * Math.PI * 2;
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      const gap = (this.view.h * 0.9) / ev.count;
      for (let k = 0; k < ev.count; k++) {
        const side = (k - (ev.count - 1) / 2) * gap;
        const i = this.spawnEnemy(type, this.player.x - ux * R - uy * side, this.player.y - uy * R + ux * side);
        if (i < 0) break;
        e.dx[i] = ux;
        e.dy[i] = uy;
      }
    } else {
      // Essaim : tout le paquet arrive du même côté.
      const a = this.rng() * Math.PI * 2;
      for (let k = 0; k < ev.count; k++) {
        const at = this.ring(a + (this.rng() - 0.5) * 0.6, R + this.rng() * 160);
        this.spawnEnemy(type, at.x, at.y);
      }
    }
  }

  // Nouvel ennemi ; renvoie son index (-1 : pool plein). Élite : 2× taille, 10× PV, lâche un coffre (spec §8).
  spawnEnemy(type: number, x: number, y: number, elite = false): number {
    const i = this.enemies.add();
    if (i < 0) return -1;
    const e = this.enemies.f;
    const def = ENEMY_DEFS[type];
    e.x[i] = e.px[i] = x;
    e.y[i] = e.py[i] = y;
    e.hp[i] = def.hp * (elite ? GAME.elite.hp : 1);
    e.r[i] = def.radius * (elite ? GAME.elite.scale : 1);
    e.elite[i] = +elite;
    e.type[i] = type;
    e.uid[i] = this.uid = (this.uid % 0xffffff) + 1; // exact en Float32 jusqu'à 2^24
    e.dead[i] = e.slow[i] = e.kx[i] = e.ky[i] = e.mark[i] = e.phase[i] = 0;
    e.t[i] = this.rng() * (def.every ?? def.rest ?? 1); // déphasés : pas tous les tirs au même instant
    this.aim(i);
    if (isProp(type)) this.props++;
    this.hitCd.fill(0, i * W, i * W + W);
    return i;
  }

  // Direction figée vers le joueur (charge, bond).
  private aim(i: number) {
    const e = this.enemies.f;
    const dx = this.player.x - e.x[i];
    const dy = this.player.y - e.y[i];
    const d = Math.hypot(dx, dy) || 1;
    e.dx[i] = dx / d;
    e.dy[i] = dy / d;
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
        this.aim(i);
        continue;
      }
      const type = e.type[i];
      const def = ENEMY_DEFS[type];
      const m = ENEMY_MOVE[type];
      if (m === M_PROP) continue;
      e.t[i] += STEP;
      let ux = dx / d;
      let uy = dy / d;
      let sp = def.speed;
      if (m === M_ZIGZAG) {
        // Ondule de ±amp autour de l'axe vers le joueur (dérivée de amp·sin(freq·t)).
        const w = def.amp! * def.freq! * Math.cos(def.freq! * e.t[i]);
        ux = (ux * sp - uy * w) / sp;
        uy = (uy * sp + (dx / d) * w) / sp;
      } else if (m === M_TURRET) {
        sp = 0;
        if (e.t[i] >= def.every! && d < def.range!) {
          e.t[i] = 0;
          this.addHazard(H_THORN, e.x[i], e.y[i], (dx / d) * def.shotSpeed!, (dy / d) * def.shotSpeed!, def.range! / def.shotSpeed!, 6, def.shotDamage!);
        }
      } else if (m === M_POUNCE) {
        // Approche lente, puis bond en ligne droite vers où était le joueur.
        if (e.phase[i] === 0 && e.t[i] >= def.rest!) {
          e.phase[i] = 1;
          e.t[i] = 0;
          this.aim(i);
        } else if (e.phase[i] === 1 && e.t[i] >= def.leap!) {
          e.phase[i] = 0;
          e.t[i] = 0;
        }
        if (e.phase[i] === 1) {
          ux = e.dx[i];
          uy = e.dy[i];
          sp = def.leapSpeed!;
        }
      } else if (m === M_CHARGE) {
        ux = e.dx[i]; // ne vire pas : traverse en ligne droite
        uy = e.dy[i];
      } else if (m === M_TRAIL && e.t[i] >= def.every!) {
        e.t[i] = 0;
        this.addHazard(H_TRAIL, e.x[i], e.y[i], 0, 0, def.trailLife!, def.trailRadius!, 0);
      }
      // Charmé (Baiser rouge) ou dans une flaque : ralenti tant que dure l'effet.
      const slowed = e.slow[i] > 0;
      if (slowed) e.slow[i] -= STEP;
      const v = sp * STEP * (slowed ? GAME.slowFactor : 1);
      e.x[i] += ux * v + e.kx[i] * STEP;
      e.y[i] += uy * v + e.ky[i] * STEP;
      e.kx[i] *= decay; // recul (Boulet, Chaîne…) qui s'amortit
      e.ky[i] *= decay;
    }
    // Séparation légère via la grille : chacun s'écarte d'une part du chevauchement, pas de vraie physique.
    // Poussées calculées d'abord, appliquées ensuite : appliquées au fil de la boucle, l'ordre de parcours de la grille
    // décalait toute la foule vers le haut-gauche du joueur. Les décors ne bougent pas.
    this.grid.reset(p.x, p.y);
    for (let i = 0; i < n; i++) this.grid.insert(i, e.x[i], e.y[i]);
    const sx = this.pushX;
    const sy = this.pushY;
    for (let i = 0; i < n; i++) {
      sx[i] = sy[i] = 0;
      const ri = e.r[i];
      const k = this.grid.query(e.x[i], e.y[i], ri + MAX_ENEMY_RADIUS, this.found);
      for (let q = 0; q < k; q++) {
        const j = this.found[q];
        if (j === i) continue;
        const dx = e.x[i] - e.x[j];
        const dy = e.y[i] - e.y[j];
        const min = ri + e.r[j];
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
      if (isProp(e.type[i])) continue;
      e.x[i] += sx[i];
      e.y[i] += sy[i];
    }
  }

  private addHazard(kind: number, x: number, y: number, vx: number, vy: number, life: number, radius: number, damage: number) {
    const i = this.hazards.add();
    if (i < 0) return;
    const h = this.hazards.f;
    h.kind[i] = kind;
    h.x[i] = h.px[i] = x;
    h.y[i] = h.py[i] = y;
    h.vx[i] = vx;
    h.vy[i] = vy;
    h.life[i] = life;
    h.radius[i] = radius;
    h.damage[i] = damage;
  }

  // Épines : avancent et blessent au contact ; traînées : ralentissent le joueur tant qu'il est dedans.
  private moveHazards() {
    const p = this.player;
    const h = this.hazards.f;
    for (let i = this.hazards.count - 1; i >= 0; i--) {
      h.px[i] = h.x[i];
      h.py[i] = h.y[i];
      h.x[i] += h.vx[i] * STEP;
      h.y[i] += h.vy[i] * STEP;
      h.life[i] -= STEP;
      const r = h.radius[i] + p.radius;
      const inside = (h.x[i] - p.x) ** 2 + (h.y[i] - p.y) ** 2 < r * r;
      if (inside && h.kind[i] === H_TRAIL) p.slow = Math.max(p.slow, 2 * STEP);
      if (inside && h.kind[i] === H_THORN && p.iframes <= 0 && !this.stress) {
        this.hurt(h.damage[i]);
        h.life[i] = 0;
      }
      if (h.life[i] <= 0) this.hazards.kill(i);
    }
  }

  private hurt(damage: number) {
    const p = this.player;
    p.hp -= Math.max(1, damage - p.armor);
    p.iframes = GAME.iframes;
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

  // Ennemi vivant le plus proche de (x, y) à moins de r, hors décors et hors des uid de exclude[0..nEx) ; -1 si aucun.
  nearest(x: number, y: number, r: number, exclude?: Int32Array, nEx = 0): number {
    const e = this.enemies.f;
    let best = -1;
    let bd = r * r;
    for (let i = 0; i < this.enemies.count; i++) {
      if (e.dead[i] || isProp(e.type[i])) continue;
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
  // Recul depuis (fromX, fromY), critique selon le Fer à cheval, ralentissement de slow s. Un élite ne recule pas.
  hit(j: number, wi: number, damage: number, cd: number, knock = 0, slow = 0, fromX = this.player.x, fromY = this.player.y): boolean {
    const e = this.enemies.f;
    if (e.dead[j]) return false;
    const k = j * W + wi;
    if (this.hitCd[k] > this.time) return false;
    this.hitCd[k] = this.time + cd;
    e.hp[j] -= this.rng() < this.stats.crit ? damage * GAME.critMul : damage;
    if (knock && !e.elite[j] && !isProp(e.type[j])) {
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
      const rr = r + e.r[j];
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
        const r = f.radius[i] + e.r[j];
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
      const r = p.radius + e.r[j];
      if (e.dead[j] || !def.damage || (e.x[j] - p.x) ** 2 + (e.y[j] - p.y) ** 2 > r * r) continue;
      this.hurt(def.damage);
      return;
    }
  }

  // Morts du pas. D'abord les explosions de la Poupée maudite, en chaîne (une explosion peut tuer un autre marqué),
  // tant qu'aucun ennemi n'a été retiré : la grille indexe encore les places du début du pas.
  // Ensuite : butin (goutte d'encre, coffre d'élite, objet de décor), compteur, retrait du pool.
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
      const def = ENEMY_DEFS[e.type[i]];
      if (isProp(e.type[i])) {
        this.props--;
        this.dropPickup(PICKUP_KINDS.indexOf(weighted(GAME.pickups.drops, this.rng).kind as PickupKind), e.x[i], e.y[i]);
      } else {
        this.kills++;
        this.dropGem(e.x[i], e.y[i], def.xp * (e.elite[i] ? GAME.elite.xp : 1));
        if (e.elite[i]) this.dropPickup(P_CHEST, e.x[i], e.y[i]);
      }
      const l = this.enemies.count - 1;
      this.hitCd.copyWithin(i * W, l * W, l * W + W); // suit le swap du pool
      this.enemies.kill(i);
    }
  }

  private dropPickup(kind: number, x: number, y: number) {
    const i = this.pickups.add();
    if (i < 0) return;
    const k = this.pickups.f;
    k.x[i] = x;
    k.y[i] = y;
    k.kind[i] = kind;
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

  // Objets ramassés au contact.
  private collectPickups() {
    const p = this.player;
    const k = this.pickups.f;
    const r = GAME.pickupRadius + p.radius;
    for (let i = this.pickups.count - 1; i >= 0; i--) {
      if ((k.x[i] - p.x) ** 2 + (k.y[i] - p.y) ** 2 > r * r) continue;
      this.usePickup(PICKUP_KINDS[k.kind[i]]);
      this.pickups.kill(i);
    }
  }

  usePickup(kind: PickupKind) {
    const p = this.player;
    if (kind === 'chest') this.openChest();
    else if (kind === 'chicken') p.hp = Math.min(p.maxHp, p.hp + GAME.pickups.chicken.heal);
    else if (kind === 'coin') this.gold += GAME.pickups.coin.gold;
    else if (kind === 'magnet') this.gems.f.pulled.fill(1, 0, this.gems.count); // toute l'XP de la map
    else {
      // Flash : tue tout ce qui est à l'écran (hors décors ; les boss arrivent en phase 5).
      const e = this.enemies.f;
      const [hw, hh] = [this.view.w / 2, this.view.h / 2];
      for (let i = 0; i < this.enemies.count; i++) if (!isProp(e.type[i]) && Math.abs(e.x[i] - p.x) < hw && Math.abs(e.y[i] - p.y) < hh) e.dead[i] = 1;
      this.addFx(FX_BURST, p.x, p.y, hw, 0, 0.5);
    }
  }

  // Coffre : 1, 3 ou 5 niveaux pris au hasard dans ce qu'on possède (Pièces d'or si tout est au max).
  // Le run attend que main montre chestRewards, puis le remette à null.
  openChest() {
    const n = weighted(GAME.chest.rolls, this.rng).count;
    const got: Choice[] = [];
    for (let k = 0; k < n; k++) {
      const can = [...this.weapons.map((w) => ({ kind: 'weapon' as const, id: w.id as string, level: w.level })), ...this.passives.map((p) => ({ kind: 'passive' as const, id: p.id as string, level: p.level }))].filter((o) => o.level < maxLevel(o.id));
      if (!can.length) {
        this.gold += GAME.levelUp.gold;
        got.push({ kind: 'gold' });
        continue;
      }
      const c = can[Math.floor(this.rng() * can.length)];
      this.gain(c.kind, c.id, c.level + 1);
      got.push({ kind: c.kind, id: c.id, level: c.level + 1 });
    }
    this.chestRewards = got;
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
