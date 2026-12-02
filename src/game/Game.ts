import CHARACTERS from '../data/characters.json';
import ENEMIES from '../data/enemies.json';
import GAME from '../data/game.json';
import MAPS from '../data/maps.json';
import BAYOU from '../data/waves/bayou.json';
import CIMETIERE from '../data/waves/cimetiere.json';
import PORT from '../data/waves/port.json';
import SALON from '../data/waves/salon.json';
import { Pool } from './entities/Pool';
import { type Choice, drawChoices } from './levelup';
import { readyEvolutions } from './evolutions';
import { type Decor, type Fog, inWater, type Water } from './mapfx';
import type { RunRecord } from './meta';
import { addStats, BASE_STATS, effective, type EvolutionId, EVOLUTIONS, GEAR_IDS, type GearId, isEvolution, maxLevel, PASSIVE_IDS, type PassiveId, playerStats, type PlayerStats, WEAPON_IDS, type WeaponId, weaponKind, type WeaponKind, type WeaponStats } from './stats';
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
  spawn?: string; // générateur (tombe) : ennemi lâché toutes les `every` s
  boss?: { every: number; attacks: BossAttack[] }; // attaques jouées tour à tour, toutes les `every` s
}

// Attaque de boss (spec §8) : toujours annoncée par une zone d'avertissement de `warn` s, puis résolue à cet endroit.
// strike : frappe la zone (autour du joueur, à `spread` près), laisse une traînée de `trail` s ; fan : éventail
// d'épines sur `angle` rad vers le joueur ; summon : `count` ennemis autour du boss ; teleport : le boss saute sur la
// zone, frappe et laisse `enemy` derrière lui.
export interface BossAttack {
  type: 'strike' | 'fan' | 'summon' | 'teleport';
  warn: number;
  radius: number;
  damage?: number;
  count?: number;
  spread?: number;
  angle?: number;
  speed?: number;
  enemy?: string;
  trail?: number;
}
export const ENEMY_IDS = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
export const ENEMY_DEFS: EnemyDef[] = ENEMY_IDS.map((id) => ENEMIES[id] as EnemyDef);
const MOVES = ['chase', 'zigzag', 'turret', 'pounce', 'charge', 'trail', 'prop', 'spawner', 'boss'] as const;
// 0 = poursuite simple (cas par défaut)
const [M_ZIGZAG, M_TURRET, M_POUNCE, M_CHARGE, M_TRAIL, M_PROP, M_SPAWNER, M_BOSS] = [1, 2, 3, 4, 5, 6, 7, 8];
const ENEMY_MOVE = ENEMY_DEFS.map((d) => MOVES.indexOf(d.move as (typeof MOVES)[number]));
const enemyType = (id: string) => ENEMY_IDS.indexOf(id as (typeof ENEMY_IDS)[number]);
// Un boss n'est jamais élite : sa taille est celle de sa fiche.
export const MAX_ENEMY_RADIUS = Math.max(...ENEMY_DEFS.map((d) => d.radius * (d.move === 'boss' ? 1 : GAME.elite.scale)));
export const isProp = (type: number) => ENEMY_MOVE[type] === M_PROP;
export const isBoss = (type: number) => ENEMY_MOVE[type] === M_BOSS;
// Toutes les attaques de boss à plat : un danger d'avertissement garde l'index de la sienne (champ arg).
const REAPER = enemyType(GAME.reaper.enemy);
const ATTACKS: BossAttack[] = [];
const BOSS_ATTACKS = ENEMY_DEFS.map((d) => (d.boss?.attacks ?? []).map((a) => ATTACKS.push(a) - 1));
export { WEAPON_IDS };

const WAVES: Record<string, Waves> = { port: PORT as Waves, salon: SALON as Waves, cimetiere: CIMETIERE as Waves, bayou: BAYOU as Waves };
type MapDef = { duration: number; waves: string; ground: string; arena?: number; fog?: Fog; water?: Water; decor?: Decor };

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
export const H_WARN = 2; // zone d'avertissement d'une attaque de boss : se résout à la fin de sa vie

// Objets au sol (pool pickups, spec §4).
export const PICKUP_KINDS = ['chest', 'chicken', 'coin', 'magnet', 'bomb'] as const;
export type PickupKind = (typeof PICKUP_KINDS)[number];
const P_CHEST = 0;

// Effets visuels sans incidence sur le jeu : le rendu les lit, la logique les vieillit.
export const FX_BOLT = 0; // éclair (x, y) → (x2, y2)
export const FX_WHIP = 1; // coup de fouet : rectangle de coin (x, y), largeur x2 (signée), hauteur y2
export const FX_BURST = 2; // explosion de centre (x, y), rayon x2
export const FX_SPLASH = 3; // éclaboussure d'encre à la mort, centre (x, y), rayon x2

// Sons du pas (Game.sounds[id] = nombre de fois) : le jeu les joue puis remet à zéro. Ordre = data/sfx.json.
export const SFX = ['shot', 'hit', 'kill', 'gem', 'hurt', 'chest', 'levelup', 'warn', 'blast', 'evolve', 'boss'] as const;
const [S_SHOT, S_HIT, S_KILL, S_GEM, S_HURT, S_CHEST, S_LEVELUP, S_WARN, S_BLAST, S_EVOLVE, S_BOSS] = SFX.map((_, i) => i);

export interface Input {
  moveX: number; // longueur ≤ 1
  moveY: number;
}

export interface OwnedWeapon {
  id: GearId; // arme ou évolution
  wi: number; // index dans GEAR_IDS (sprite, recharge des coups par ennemi)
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
const W = GEAR_IDS.length;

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
  victory = false; // a tenu jusqu'à la fin du chrono (spec §4) : la Faucheuse est arrivée
  reaperKills = 0; // défi caché
  private nextReaper = 0;
  private reapers = 0;
  stress = 0; // mode stress : nombre d'ennemis maintenu, joueur invulnérable
  readonly weapons: OwnedWeapon[] = [];
  readonly passives: { id: PassiveId; level: number }[] = [];
  stats: PlayerStats = playerStats([]);
  readonly map: MapDef;
  // Réserves du run (boutique) : relances, bannissements, passer, résurrections.
  rerolls = 0;
  banishes = 0;
  skips = 0;
  revivals = 0;
  private readonly banned = new Set<string>();
  private readonly pool: readonly WeaponId[]; // armes débloquées (succès)
  private readonly startStats: PlayerStats; // perso + boutique
  private readonly levelBonus: Readonly<Record<string, number>>; // bonus du perso tous les 10 niveaux
  // Pour la méta (Game.record) : premier dégât subi, boss tués, évolutions obtenues, ennemis rencontrés (Book).
  private firstHit = Infinity;
  private readonly bossesKilled: string[] = [];
  private readonly evolved: string[] = [];
  private readonly seen = new Uint8Array(ENEMY_DEFS.length);
  inventoryVersion = 0; // change à chaque gain d'objet : le HUD redessine l'inventaire
  // r : rayon (×2 en élite) ; slow : s de ralentissement ; kx/ky : recul ; mark : explosion à la mort (Poupée) ;
  // t / phase / dx,dy : minuteur, étape et direction figée du déplacement (bond, charge, tirs).
  readonly enemies = new Pool(GAME.enemyMax, ['x', 'y', 'px', 'py', 'hp', 'type', 'uid', 'dead', 'slow', 'kx', 'ky', 'mark', 'r', 'elite', 't', 'phase', 'dx', 'dy', 'hpMax', 'psn', 'psnT', 'charm', 'flash'] as const);
  readonly projectiles = new Pool(GAME.projectileMax, ['x', 'y', 'px', 'py', 'vx', 'vy', 'life', 'age', 'damage', 'radius', 'pierce', 'lastHit', 'weapon', 'kind', 'knock', 'slow', 'hitCd', 'ang', 'orbit', 'turn', 'range', 'bounce'] as const);
  readonly hazards = new Pool(GAME.hazardMax, ['x', 'y', 'px', 'py', 'vx', 'vy', 'life', 'max', 'radius', 'damage', 'kind', 'arg', 'src'] as const);
  readonly gems = new Pool(GAME.gemMax, ['x', 'y', 'px', 'py', 'value', 'pulled'] as const);
  readonly pickups = new Pool(GAME.pickupMax, ['x', 'y', 'kind'] as const);
  readonly fx = new Pool(256, ['x', 'y', 'x2', 'y2', 'life', 'max', 'kind'] as const);
  // Juice (spec §11) : chiffres de dégâts (60 au plus), secousse, hit-stop, sons ; rien n'influe sur la partie.
  readonly numbers = new Pool(GAME.juice.numbers, ['x', 'y', 'v', 'crit', 'life'] as const);
  shake = 0; // amplitude de la secousse d'écran (unités monde), amortie
  hitStop = 0; // s de gel demandées (mort d'un boss) : le jeu les consomme en temps réel
  readonly sounds = new Uint8Array(SFX.length);
  readonly damageBy = new Float64Array(W); // dégâts infligés par arme (écran de fin)
  readonly found = new Int32Array(GAME.enemyMax); // résultat des requêtes de la grille (aussi pour les armes)
  private readonly aoe = new Int32Array(GAME.enemyMax); // à part : hitCircle peut être appelé pendant un parcours de found
  private readonly one = new Int32Array(1); // uid à exclure (ricochet)
  private readonly byWi: (OwnedWeapon | undefined)[] = new Array(W); // arme possédée par index (effets au coup)
  grid: SpatialHash;
  private readonly hitCd = new Float32Array(GAME.enemyMax * W); // [ennemi × arme] : instant où l'arme peut le retoucher
  private readonly pushX = new Float32Array(GAME.enemyMax); // poussées de séparation du pas
  private readonly pushY = new Float32Array(GAME.enemyMax);
  private readonly director: WaveDirector;
  private readonly base: { hp: number; magnet: number; armor: number; speed: number };
  view = { w: 1280, h: GAME.viewHeight }; // zone visible, en unités monde
  private uid = 1;
  private props = 0; // décors cassables présents

  // opts.stats : stats de départ (méta/runStats : perso + boutique) ; opts.weapons : armes débloquées.
  constructor(readonly mapId: MapId = 'port', readonly charId: CharacterId = 'tatoueur', readonly rng: () => number = Math.random, opts: { stats?: PlayerStats; weapons?: readonly WeaponId[] } = {}) {
    this.map = MAPS[mapId] as MapDef;
    this.duration = this.map.duration;
    this.director = new WaveDirector(WAVES[this.map.waves], this.map.duration);
    const c = CHARACTERS[charId];
    this.base = { hp: c.hp, magnet: c.magnet, armor: c.armor, speed: c.speed };
    this.startStats = opts.stats ?? addStats(BASE_STATS, c.stats);
    this.levelBonus = c.levelBonus;
    this.pool = opts.weapons ?? WEAPON_IDS;
    const s = this.startStats;
    [this.rerolls, this.banishes, this.skips, this.revivals] = [s.rerolls, s.banishes, s.skips, s.revival];
    this.player = { x: 0, y: 0, px: 0, py: 0, hp: c.hp, maxHp: c.hp, speed: c.speed, magnet: c.magnet, armor: c.armor, radius: c.radius, iframes: 0, slow: 0, faceX: 1, faceY: 0, faceH: 1 };
    this.grid = this.makeGrid();
    this.gain('weapon', c.weapon, 1);
    this.player.hp = this.player.maxHp; // le bonus de PV du départ est plein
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
    this.reaper();
    this.spawn();
    this.moveEnemies();
    this.afflictions();
    for (const w of this.weapons) this.tickWeapon(w);
    this.moveProjectiles();
    this.moveHazards();
    this.touchPlayer();
    this.reap();
    this.collectGems();
    this.collectPickups();
    this.ageFx();
    const p = this.player;
    if (p.hp > 0) p.hp = Math.min(p.maxHp, p.hp + this.stats.recovery * STEP);
    else if (this.revivals > 0 && !this.stress) {
      // Résurrection (boutique) : une fois, avec une partie des PV et un temps d'invulnérabilité.
      this.revivals--;
      p.hp = p.maxHp * GAME.revival.hp;
      p.iframes = GAME.revival.iframes;
    } else this.over = true;
  }

  private movePlayer(input: Input) {
    const p = this.player;
    p.px = p.x;
    p.py = p.y;
    p.iframes = Math.max(0, p.iframes - STEP);
    const w = this.map.water;
    const sp = p.speed * (p.slow > 0 ? GAME.playerSlow : 1) * (w && inWater(w, p.x, p.y) ? w.slow : 1); // traînée d'encre, eau du Bayou
    p.slow = Math.max(0, p.slow - STEP);
    p.x = this.clampArena(p.x + input.moveX * sp * STEP);
    p.y = this.clampArena(p.y + input.moveY * sp * STEP);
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
    const p = this.player;
    let [x, y] = [p.x + Math.cos(angle) * r, p.y + Math.sin(angle) * r];
    const a = this.map.arena;
    if (a && (Math.abs(x) > a || Math.abs(y) > a)) {
      // Salon : hors de l'arène, on apparaît sur son bord, au plus loin du joueur parmi quelques tirages (collé au
      // mur, l'ennemi naissait sur le joueur acculé).
      let best = -1;
      for (let k = 0; k < 6; k++) {
        const t = this.rng() * 8 * a;
        const u = (t % (2 * a)) - a;
        const side = Math.floor(t / (2 * a));
        const [bx, by] = side === 0 ? [u, -a] : side === 1 ? [a, u] : side === 2 ? [-u, a] : [-a, -u];
        const d = (bx - p.x) ** 2 + (by - p.y) ** 2;
        if (d > best) [best, x, y] = [d, bx, by];
      }
    }
    return { x, y };
  }

  // Salon : arène fermée, carré de demi-côté `arena` autour de l'origine. Ailleurs : carte infinie.
  private clampArena(v: number) {
    const a = this.map.arena;
    return a ? Math.max(-a, Math.min(a, v)) : v;
  }

  // Apparitions : le directeur de vagues (data/waves), ou en mode stress un nombre fixe de crânes.
  private spawn() {
    if (this.victory) return; // il ne reste que la Faucheuse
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
      this.game.spawnEnemy(enemyType(enemy), at.x, at.y, elite);
    },
    boss(enemy: string, hp: number) {
      this.game.spawnBoss(enemyType(enemy), hp);
    },
    event: (ev: WaveEvent) => this.waveEvent(ev),
  };

  // Événements de vague (spec §8) : ils passent outre le plafond d'ennemis du moment.
  private waveEvent(ev: WaveEvent) {
    const type = enemyType(ev.enemy);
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
    e.hp[i] = e.hpMax[i] = def.hp * (elite ? GAME.elite.hp : 1);
    e.r[i] = def.radius * (elite ? GAME.elite.scale : 1);
    e.elite[i] = +elite;
    e.type[i] = type;
    this.seen[type] = 1;
    e.uid[i] = this.uid = (this.uid % 0xffffff) + 1; // exact en Float32 jusqu'à 2^24
    e.dead[i] = e.slow[i] = e.kx[i] = e.ky[i] = e.mark[i] = e.phase[i] = e.psnT[i] = e.charm[i] = e.flash[i] = 0;
    e.t[i] = this.rng() * (def.every ?? def.rest ?? 1); // déphasés : pas tous les tirs au même instant
    this.aim(i);
    if (isProp(type)) this.props++;
    this.hitCd.fill(0, i * W, i * W + W);
    return i;
  }

  // Boss à l'anneau d'apparition ; hp multiplie ses PV (passage renforcé, Faucheuses successives).
  spawnBoss(type: number, hp = 1): number {
    const at = this.ring(this.rng() * Math.PI * 2);
    const i = this.spawnEnemy(type, at.x, at.y);
    if (i >= 0) this.enemies.f.hp[i] = this.enemies.f.hpMax[i] *= hp;
    return i;
  }

  // Boss affiché par la barre de PV du HUD : la Faucheuse d'abord, sinon le premier boss vivant ; -1 si aucun.
  bossIndex() {
    const e = this.enemies.f;
    let best = -1;
    for (let i = 0; i < this.enemies.count; i++) {
      if (!isBoss(e.type[i]) || e.dead[i]) continue;
      if (e.type[i] === REAPER) return i;
      if (best < 0) best = i;
    }
    return best;
  }

  // Fin du chrono (spec §4) : victoire, le terrain se vide et la Faucheuse arrive ; une nouvelle, plus forte, chaque minute.
  private reaper() {
    if (this.stress || this.time < this.duration) return;
    const R = GAME.reaper;
    if (!this.victory) {
      this.victory = true;
      const e = this.enemies.f;
      for (let i = this.enemies.count - 1; i >= 0; i--) if (!isBoss(e.type[i])) this.removeEnemy(i);
      this.props = 0;
      this.nextReaper = this.time;
    }
    if (this.time < this.nextReaper) return;
    this.nextReaper += R.every;
    this.spawnBoss(REAPER, 1 + R.hpGrowth * this.reapers++);
  }

  private removeEnemy(i: number) {
    const l = this.enemies.count - 1;
    this.hitCd.copyWithin(i * W, l * W, l * W + W); // suit le swap du pool
    this.enemies.kill(i);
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
          this.addHazard(H_THORN, e.x[i], e.y[i], (dx / d) * def.shotSpeed!, (dy / d) * def.shotSpeed!, def.range! / def.shotSpeed!, GAME.thornRadius, def.shotDamage!);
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
      } else if (m === M_SPAWNER) {
        sp = 0;
        if (e.t[i] >= def.every!) {
          e.t[i] = 0;
          this.spawnEnemy(enemyType(def.spawn!), e.x[i] + (this.rng() - 0.5) * 40, e.y[i] + (this.rng() - 0.5) * 40);
        }
      } else if (m === M_BOSS) {
        const list = BOSS_ATTACKS[type];
        if (list.length && e.t[i] >= def.boss!.every) {
          e.t[i] = 0;
          this.launchAttack(i, list[e.phase[i]++ % list.length]);
        }
      }
      // Charmé (Baiser rouge) ou dans une flaque : ralenti tant que dure l'effet.
      const slowed = e.slow[i] > 0;
      if (slowed) e.slow[i] -= STEP;
      const v = sp * STEP * (slowed ? GAME.slowFactor : 1);
      e.x[i] = this.clampArena(e.x[i] + ux * v + e.kx[i] * STEP);
      e.y[i] = this.clampArena(e.y[i] + uy * v + e.ky[i] * STEP);
      e.kx[i] *= decay; // recul (Boulet, Chaîne…) qui s'amortit
      e.ky[i] *= decay;
    }
    // Séparation légère via la grille : chacun s'écarte d'une part du chevauchement, pas de vraie physique.
    // Poussées calculées d'abord, appliquées ensuite : appliquées au fil de la boucle, l'ordre de parcours de la grille
    // décalait toute la foule vers le haut-gauche du joueur. Les décors et les boss ne sont pas bousculés.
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
      if (isProp(e.type[i]) || isBoss(e.type[i])) continue;
      e.x[i] += sx[i];
      e.y[i] += sy[i];
    }
  }

  private addHazard(kind: number, x: number, y: number, vx: number, vy: number, life: number, radius: number, damage: number): number {
    const i = this.hazards.add();
    if (i < 0) return -1;
    const h = this.hazards.f;
    h.kind[i] = kind;
    h.max[i] = life;
    h.arg[i] = -1;
    h.src[i] = 0;
    h.x[i] = h.px[i] = x;
    h.y[i] = h.py[i] = y;
    h.vx[i] = vx;
    h.vy[i] = vy;
    h.life[i] = life;
    h.radius[i] = radius;
    h.damage[i] = damage;
    return i;
  }

  // Lance l'attaque a du boss i : seulement ses zones d'avertissement, la suite à leur expiration (resolveAttack).
  private launchAttack(i: number, a: number) {
    this.sounds[S_WARN]++;
    const atk = ATTACKS[a];
    const p = this.player;
    const e = this.enemies.f;
    const warn = (x: number, y: number) => {
      const h = this.addHazard(H_WARN, x, y, 0, 0, atk.warn, atk.radius, atk.damage ?? 0);
      if (h < 0) return;
      this.hazards.f.arg[h] = a;
      this.hazards.f.src[h] = e.uid[i];
    };
    if (atk.type === 'strike') {
      // La première sur le joueur, les autres autour.
      for (let k = 0; k < (atk.count ?? 1); k++) {
        const ang = this.rng() * Math.PI * 2;
        const d = k ? Math.sqrt(this.rng()) * (atk.spread ?? 0) : 0;
        warn(p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d);
      }
    } else if (atk.type === 'teleport') {
      const ang = this.rng() * Math.PI * 2;
      const d = (atk.spread ?? 0) * (0.5 + this.rng() * 0.5);
      warn(p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d);
    } else warn(e.x[i], e.y[i]); // éventail, invocation : annoncés sur le boss
  }

  private resolveAttack(h: number) {
    const hz = this.hazards.f;
    const atk = ATTACKS[hz.arg[h]];
    const p = this.player;
    const [x, y, r] = [hz.x[h], hz.y[h], atk.radius];
    if (atk.type === 'strike' || atk.type === 'teleport') {
      const rr = r + p.radius;
      if (atk.damage && (p.x - x) ** 2 + (p.y - y) ** 2 < rr * rr && p.iframes <= 0 && !this.stress) this.hurt(atk.damage);
      this.addFx(FX_BURST, x, y, r, 0, 0.3);
      this.shake = Math.max(this.shake, GAME.juice.shakeBlast);
      this.sounds[S_BLAST]++;
      if (atk.trail) this.addHazard(H_TRAIL, x, y, 0, 0, atk.trail, r, 0);
    }
    if (atk.type === 'teleport') {
      const e = this.enemies.f;
      for (let b = 0; b < this.enemies.count; b++) {
        if (e.uid[b] !== hz.src[h] || e.dead[b]) continue;
        if (atk.enemy) this.spawnEnemy(enemyType(atk.enemy), e.x[b], e.y[b]); // laissé à l'ancienne place
        e.x[b] = e.px[b] = x;
        e.y[b] = e.py[b] = y;
        break;
      }
    } else if (atk.type === 'fan') {
      const n = atk.count ?? 1;
      const aim = Math.atan2(p.y - y, p.x - x);
      const full = (atk.angle ?? 0) >= 2 * Math.PI - 0.01; // cercle complet : pas de doublon aux deux bouts
      const sp = atk.speed ?? 200;
      for (let k = 0; k < n; k++) {
        const a = aim + (atk.angle ?? 0) * (full ? k / n : n > 1 ? k / (n - 1) - 0.5 : 0);
        this.addHazard(H_THORN, x, y, Math.cos(a) * sp, Math.sin(a) * sp, this.ringRadius() / sp, GAME.thornRadius, atk.damage ?? 0);
      }
    } else if (atk.type === 'summon') {
      const n = atk.count ?? 1;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * Math.PI;
        this.spawnEnemy(enemyType(atk.enemy!), x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
    }
  }

  // Épines : avancent et blessent au contact ; traînées : ralentissent le joueur tant qu'il est dedans ;
  // avertissements : l'attaque de boss tombe quand ils expirent.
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
      if (h.life[i] > 0) continue;
      if (h.kind[i] === H_WARN) this.resolveAttack(i);
      this.hazards.kill(i);
    }
  }

  private hurt(damage: number) {
    const p = this.player;
    this.firstHit = Math.min(this.firstHit, this.time);
    this.sounds[S_HURT]++;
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
      this.sounds[S_SHOT]++;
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
    f.bounce[i] = s.bounce;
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
  // Recul depuis (fromX, fromY), critique selon le Fer à cheval, ralentissement de slow s. Élites, boss et décors ne reculent pas.
  hit(j: number, wi: number, damage: number, cd: number, knock = 0, slow = 0, fromX = this.player.x, fromY = this.player.y): boolean {
    const e = this.enemies.f;
    if (e.dead[j]) return false;
    const k = j * W + wi;
    if (this.hitCd[k] > this.time) return false;
    this.hitCd[k] = this.time + cd;
    const w = this.byWi[wi];
    const crit = this.rng() < this.stats.crit + (w ? w.s.crit : 0);
    const dmg = crit ? damage * GAME.critMul : damage;
    e.hp[j] -= dmg;
    this.damageBy[wi] += dmg;
    e.flash[j] = GAME.juice.flash;
    this.sounds[S_HIT]++;
    const n = this.numbers.add();
    if (n >= 0) {
      const nf = this.numbers.f;
      nf.x[n] = e.x[j] + (this.rng() - 0.5) * e.r[j];
      nf.y[n] = e.y[j] - e.r[j];
      nf.v[n] = dmg;
      nf.crit[n] = +crit;
      nf.life[n] = GAME.juice.numberLife;
    }
    if (knock && !e.elite[j] && !isProp(e.type[j]) && !isBoss(e.type[j])) {
      const dx = e.x[j] - fromX;
      const dy = e.y[j] - fromY;
      const d = Math.hypot(dx, dy) || 1;
      e.kx[j] += (dx / d) * knock;
      e.ky[j] += (dy / d) * knock;
    }
    if (slow) e.slow[j] = Math.max(e.slow[j], slow);
    if (e.hp[j] <= 0) {
      e.dead[j] = 1;
      if (w && w.s.heal) this.player.hp = Math.min(this.player.maxHp, this.player.hp + w.s.heal); // Rose éternelle
    }
    return true;
  }

  // Frappe tous les ennemis dans le cercle (x, y, r).
  hitCircle(x: number, y: number, r: number, wi: number, damage: number, cd: number, knock = 0, slow = 0) {
    const e = this.enemies.f;
    const n = this.grid.query(x, y, r + MAX_ENEMY_RADIUS, this.aoe);
    for (let q = 0; q < n; q++) {
      const j = this.aoe[q];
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
        const w = this.byWi[f.weapon[i]];
        if (w && w.s.charm) e.charm[j] = Math.max(e.charm[j], w.s.charm); // Baiser fatal
        if (w && w.s.blast) {
          // Tentacules de l'Ancre du Kraken, onde de choc du Boulet de canon.
          this.hitCircle(e.x[j], e.y[j], w.s.blast, f.weapon[i], f.damage[i], f.hitCd[i]);
          this.addFx(FX_BURST, e.x[j], e.y[j], w.s.blast, 0, 0.25);
        }
        if (f.bounce[i] > 0) {
          // Ricochet (Dague du destin) : repart vers l'ennemi le plus proche, sans user son perçage.
          this.one[0] = e.uid[j];
          const t = this.nearest(f.x[i], f.y[i], f.range[i], this.one, 1);
          if (t >= 0) {
            const a = Math.atan2(e.y[t] - f.y[i], e.x[t] - f.x[i]);
            const sp = Math.hypot(f.vx[i], f.vy[i]);
            f.vx[i] = Math.cos(a) * sp;
            f.vy[i] = Math.sin(a) * sp;
            f.bounce[i]--;
            continue;
          }
        }
        if (all) continue;
        if (f.pierce[i] > 0) f.pierce[i]--;
        else alive = false;
      }
      if (!alive) this.projectiles.kill(i);
    }
  }

  // Poison (Hydre) : dégâts continus. Charme (Baiser fatal) : le charmé ne blesse plus le joueur et frappe ses voisins.
  private afflictions() {
    const e = this.enemies.f;
    const kiss = this.weapons.find((w) => w.s.charm);
    const venom = this.weapons.find((w) => w.s.poison);
    for (let i = 0; i < this.enemies.count; i++) {
      if (e.flash[i] > 0) e.flash[i] -= STEP;
      if (e.dead[i]) continue;
      if (e.psnT[i] > 0) {
        e.psnT[i] -= STEP;
        if (venom) this.damageBy[venom.wi] += e.psn[i] * STEP;
        if ((e.hp[i] -= e.psn[i] * STEP) <= 0) e.dead[i] = 1;
      }
      if (e.charm[i] <= 0) continue;
      e.charm[i] -= STEP;
      if (!kiss) continue;
      const n = this.grid.query(e.x[i], e.y[i], e.r[i] + MAX_ENEMY_RADIUS, this.found);
      for (let q = 0; q < n; q++) {
        const j = this.found[q];
        const r = e.r[i] + e.r[j];
        if (j !== i && (e.x[j] - e.x[i]) ** 2 + (e.y[j] - e.y[i]) ** 2 <= r * r) this.hit(j, kiss.wi, kiss.s.damage, kiss.s.hitCd, 0, 0, e.x[i], e.y[i]);
      }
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
      if (e.dead[j] || !def.damage || e.charm[j] > 0 || (e.x[j] - p.x) ** 2 + (e.y[j] - p.y) ** 2 > r * r) continue;
      this.hurt(def.damage);
      return;
    }
  }

  // Morts du pas. D'abord les explosions de la Poupée maudite, en chaîne (une explosion peut tuer un autre marqué),
  // tant qu'aucun ennemi n'a été retiré : la grille indexe encore les places du début du pas.
  // Ensuite : butin (goutte d'encre, coffre d'élite ou de boss, objet de décor), compteur, retrait du pool.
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
        this.shake = Math.max(this.shake, GAME.juice.shakeBlast * 0.5);
        this.sounds[S_BLAST]++;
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
        this.sounds[S_KILL]++;
        this.addFx(FX_SPLASH, e.x[i], e.y[i], e.r[i], 0, GAME.juice.splash);
        if (isBoss(e.type[i])) {
          this.shake = Math.max(this.shake, GAME.juice.shakeBoss);
          this.hitStop = GAME.juice.hitStop;
          this.sounds[S_BOSS]++;
        }
        if (def.xp) this.dropGem(e.x[i], e.y[i], def.xp * (e.elite[i] ? GAME.elite.xp : 1));
        if (e.type[i] === REAPER) this.reaperKills++;
        if (isBoss(e.type[i]) && !this.bossesKilled.includes(ENEMY_IDS[e.type[i]])) this.bossesKilled.push(ENEMY_IDS[e.type[i]]);
        else if (e.elite[i] || isBoss(e.type[i])) this.dropPickup(P_CHEST, e.x[i], e.y[i]);
      }
      this.removeEnemy(i);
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
        this.sounds[S_GEM]++;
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
      // Flash : tue tout ce qui est à l'écran, hors décors et boss.
      const e = this.enemies.f;
      const [hw, hh] = [this.view.w / 2, this.view.h / 2];
      for (let i = 0; i < this.enemies.count; i++) if (!isProp(e.type[i]) && !isBoss(e.type[i]) && Math.abs(e.x[i] - p.x) < hw && Math.abs(e.y[i] - p.y) < hh) e.dead[i] = 1;
      this.addFx(FX_BURST, p.x, p.y, hw, 0, 0.5);
      this.shake = Math.max(this.shake, GAME.juice.shakeBoss);
      this.sounds[S_BLAST]++;
    }
  }

  // Coffre : 1, 3 ou 5 récompenses. Une évolution prête passe en premier (spec §6), le reste est pris au hasard dans
  // ce qu'on possède (Pièces d'or si tout est au max). Le run attend que main montre chestRewards, puis le remette à null.
  openChest() {
    this.sounds[S_CHEST]++;
    const n = weighted(GAME.chest.rolls, this.rng).count;
    const got: Choice[] = [];
    const ready = readyEvolutions([...this.weapons, ...this.passives]);
    if (ready.length) {
      const id = ready[Math.floor(this.rng() * ready.length)];
      this.evolve(id);
      this.sounds[S_EVOLVE]++;
      got.push({ kind: 'evolution', id });
    }
    while (got.length < n) {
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

  // L'arme de base laisse sa place (même case de l'inventaire) à son évolution.
  evolve(id: EvolutionId) {
    const w = this.weapons.find((o) => o.id === EVOLUTIONS[id].weapon);
    if (!w) return;
    this.killShots(w.wi);
    if (!this.evolved.includes(id)) this.evolved.push(id);
    Object.assign(w, { id, wi: GEAR_IDS.indexOf(id), kind: weaponKind(id), level: 1, cool: 0, burst: 0, burstCool: 0 });
    this.refresh();
  }

  private ageFx() {
    const f = this.fx.f;
    for (let i = this.fx.count - 1; i >= 0; i--) if ((f.life[i] -= STEP) <= 0) this.fx.kill(i);
    const n = this.numbers.f;
    for (let i = this.numbers.count - 1; i >= 0; i--) if ((n.life[i] -= STEP) <= 0) this.numbers.kill(i);
    this.shake = Math.max(0, this.shake - GAME.juice.shakeDecay * STEP);
  }

  gainXp(v: number) {
    this.xp += v;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.pendingLevels++;
      this.sounds[S_LEVELUP]++;
      this.xpNext = xpRequired(this.level);
      if (this.level % 10 === 0) this.refresh(); // palier du perso
    }
  }

  // Choix du prochain level up (à présenter au joueur) : inventaire 6 armes + 6 passifs.
  choices(): Choice[] {
    const lu = GAME.levelUp;
    return drawChoices(
      [
        // Une arme qui a évolué ne revient pas dans les propositions.
        { kind: 'weapon', owned: this.weapons, pool: this.pool.filter((id) => !this.weapons.some((w) => isEvolution(w.id) && EVOLUTIONS[w.id].weapon === id)), slots: lu.weaponSlots },
        { kind: 'passive', owned: this.passives, pool: PASSIVE_IDS, slots: lu.passiveSlots },
      ],
      maxLevel,
      lu.choices,
      this.rng,
      (id) => this.banned.has(id),
    );
  }

  // Level up : bannir un choix le retire du run (spec §4). Vrai si la réserve le permettait.
  banish(c: Choice): boolean {
    if (this.banishes <= 0 || (c.kind !== 'weapon' && c.kind !== 'passive')) return false;
    this.banishes--;
    this.banned.add(c.id);
    return true;
  }
  useReroll(): boolean {
    if (this.rerolls <= 0) return false;
    this.rerolls--;
    return true;
  }
  skip(): boolean {
    if (this.skips <= 0 || !this.pendingLevels) return false;
    this.skips--;
    this.pendingLevels--;
    return true;
  }

  // Bilan du run pour la méta (spec §10).
  record(): RunRecord {
    const seen = [...this.weapons.map((w) => `w:${w.id}`), ...this.evolved.map((id) => `w:${EVOLUTIONS[id as EvolutionId].weapon}`), ...this.passives.map((p) => `p:${p.id}`)];
    this.seen.forEach((v, k) => v && seen.push(`e:${ENEMY_IDS[k]}`));
    return { map: this.mapId, time: this.time, level: this.level, kills: this.kills, gold: this.gold, greed: this.stats.greed, firstHit: Math.min(this.firstHit, this.time), bosses: [...this.bossesKilled], evolutions: [...this.evolved], seen };
  }

  choose(c: Choice) {
    if (c.kind === 'heal') this.player.hp = Math.min(this.player.maxHp, this.player.hp + GAME.levelUp.heal);
    else if (c.kind === 'gold') this.gold += GAME.levelUp.gold;
    else if (c.kind === 'evolution') this.evolve(c.id as EvolutionId);
    else this.gain(c.kind, c.id, c.level);
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
  }

  // Arme ou passif obtenu / monté de niveau : bonus du joueur et stats de toutes les armes recalculés.
  private gain(kind: 'weapon' | 'passive', id: string, level: number) {
    if (kind === 'weapon') {
      const w = this.weapons.find((o) => o.id === id);
      if (w) w.level = level;
      else {
        const wid = id as GearId;
        this.weapons.push({ id: wid, wi: GEAR_IDS.indexOf(wid), kind: weaponKind(wid), level, s: effective(wid, level, this.stats), cool: 0, burst: 0, burstCool: 0 });
      }
    } else {
      const p = this.passives.find((o) => o.id === id);
      if (p) p.level = level;
      else this.passives.push({ id: id as PassiveId, level });
    }
    this.refresh();
  }

  // Bonus du joueur et stats de toutes les armes recalculés après un gain.
  private refresh() {
    this.stats = playerStats(this.passives, addStats(this.startStats, this.levelBonus, Math.floor(this.level / 10)));
    const pl = this.player;
    const maxHp = this.base.hp * this.stats.maxHp;
    pl.hp += Math.max(0, maxHp - pl.maxHp); // le Cœur sacré donne aussi les PV gagnés
    pl.maxHp = maxHp;
    pl.magnet = this.base.magnet * this.stats.magnet;
    pl.armor = this.base.armor + this.stats.armor;
    pl.speed = this.base.speed * this.stats.move;
    this.byWi.fill(undefined);
    for (const w of this.weapons) {
      w.s = effective(w.id, w.level, this.stats);
      this.byWi[w.wi] = w;
      if (PERMANENT.has(w.kind)) this.respawnPermanent(w);
    }
    this.inventoryVersion++;
  }

  // Rose et Boulet : projectiles permanents, recréés à chaque changement de stats.
  private respawnPermanent(w: OwnedWeapon) {
    this.killShots(w.wi);
    for (let k = 0; k < w.s.amount; k++) fireWeapon(this, w, k);
  }

  private killShots(wi: number) {
    const f = this.projectiles.f;
    for (let i = this.projectiles.count - 1; i >= 0; i--) if (f.weapon[i] === wi) this.projectiles.kill(i);
  }
}
