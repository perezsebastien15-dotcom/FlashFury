import { type Application, BitmapFont, BitmapText, Container, Graphics, Particle, ParticleContainer, Sprite, type Texture, TilingSprite } from 'pixi.js';
import GAME from '../data/game.json';
import { ENEMY_DEFS, ENEMY_IDS, FX_BOLT, FX_BURST, FX_SPLASH, FX_WHIP, type Game, H_THORN, H_WARN, isBoss, K_AURA, K_BOOMERANG, K_ORBIT, K_ZONE, PICKUP_KINDS } from '../game/Game';
import { GEAR_IDS, gearSprite } from '../game/stats';
import { decorAt, fogLevel, inWater, waterPool } from '../game/mapfx';
import { QUALITY, settings } from '../settings';
import { BOSS_PAD, BOSS_PX, BOSS_SCALE, paperTile, RIG, RIG_SCALE, WHITE } from './atlas';

// Particules préallouées, une par place du pool : rien n'est créé ni détruit pendant le jeu.
// Chaque frame, les `count` premières sont recopiées dans le conteneur (le tableau garde sa capacité).
class Layer {
  readonly pc: ParticleContainer;
  readonly parts: Particle[];

  constructor(texture: Texture, max: number) {
    this.pc = new ParticleContainer({ texture, dynamicProperties: { position: true, rotation: true, uvs: true, vertex: true, color: true } });
    this.parts = Array.from({ length: max }, () => new Particle({ texture, anchorX: 0.5, anchorY: 0.5 }));
  }

  // fill(particule, index) positionne l'élément i du pool, ou renvoie false s'il n'est pas de cette couche.
  sync(n: number, fill: (p: Particle, i: number) => boolean | void) {
    const kids = this.pc.particleChildren;
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (fill(this.parts[k], i) === false) continue;
      kids[k] = this.parts[k];
      k++;
    }
    kids.length = k;
    this.pc.update();
  }
}


const MARKED = 0x6f8fc0; // marqué par la Poupée (teinte multipliée : crâne bleuté)
const SLOWED = 0xe8b48a; // charmé / dans une flaque
const FLASH = [WHITE];
const NO_FILTER: never[] = [];

// Boss en pantin (comme le joueur) : quelques pantins préparés, attribués aux boss présents à chaque frame.
type BossRig = { c: Container; parts: [Sprite, string][]; limbs: [Sprite, number][]; id: string; x: number; y: number; stride: number; swing: number };
const BOSS_RIGS = 4;

// Rendu du run : caméra centrée sur le joueur (lissée), carte infinie, pools affichés par ParticleContainer.
export class Scene {
  readonly world = new Container();
  private readonly bg: TilingSprite;
  readonly tex: Record<string, Texture>; // atlas, partagé avec le HUD
  private readonly gems: Layer;
  private readonly enemies: Layer;
  private readonly shots: Layer;
  private readonly ground: Layer; // Rose, flaques, traînées d'encre : sous les ennemis
  private readonly rings: Layer; // contour doré des élites
  private readonly items: Layer; // objets au sol
  private readonly thorns: Layer; // épines ennemies
  private readonly pickupTex: Texture[];
  private readonly fx = new Graphics();
  private readonly player = new Container();
  private readonly limbs: [Sprite, number][] = []; // pièces du pantin qui balancent, avec leur sens
  private readonly rig: [Sprite, string][] = []; // chaque pièce et sa clé sans le perso (« bd_o »…)
  private readonly bosses: BossRig[] = [];
  private readonly bossLayer = new Container();
  private readonly numbers: BitmapText[] = []; // chiffres de dégâts préalloués (spec §11 : 60 au plus)
  private readonly numberLayer = new Container();
  private readonly hitTex: Texture[]; // silhouette blanche de chaque ennemi touché
  private stride = 0; // phase de marche : avance avec la distance parcourue, donc s'arrête avec le jeu
  private swing = 0;
  private lastX = 0;
  private lastY = 0;
  private readonly terrain = new Graphics(); // murs du Salon, mares du Bayou (sous tout le reste)
  private readonly fog = new Graphics(); // brume du Cimetière, en coordonnées écran
  private readonly decor: Layer; // objets du décor visibles (tonneaux, tombes, cyprès…)
  private readonly enemyTex: Texture[];
  private readonly shotTex: Texture[];
  private camX = 0;
  private camY = 0;
  scale = 1; // px écran par unité monde

  constructor(private readonly app: Application, tex: Record<string, Texture>) {
    this.tex = tex;
    this.bg = new TilingSprite({ texture: paperTile(app), width: app.screen.width, height: app.screen.height });
    app.stage.addChild(this.bg, this.world, this.fog);
    this.gems = new Layer(this.tex.gem_black, GAME.gemMax);
    this.enemies = new Layer(this.tex.skull, GAME.enemyMax);
    this.shots = new Layer(this.tex.needle, GAME.projectileMax);
    this.ground = new Layer(this.tex.needle, GAME.projectileMax + GAME.hazardMax);
    this.rings = new Layer(this.tex.elite, GAME.enemyMax);
    this.items = new Layer(this.tex.chest, GAME.pickupMax);
    this.thorns = new Layer(this.tex.thorn, GAME.hazardMax);
    this.decor = new Layer(this.tex.needle, 256);
    this.pickupTex = PICKUP_KINDS.map((k) => this.tex[k]);
    // Pantin : tous les contours d'abord (ils fusionnent en une seule silhouette écusson), puis les pièces.
    for (const suffix of ['_o', '']) {
      for (const [part, jx, jy, dir] of RIG) {
        const sp = new Sprite(this.tex[`marin_${part}${suffix}`]);
        sp.anchor.set(jx / 100, jy / 100);
        sp.position.set((jx - 50) * RIG_SCALE, (jy - 50) * RIG_SCALE);
        this.player.addChild(sp);
        this.rig.push([sp, `${part}${suffix}`]);
        if (dir) this.limbs.push([sp, dir]);
      }
    }
    for (let b = 0; b < BOSS_RIGS; b++) {
      const r: BossRig = { c: new Container(), parts: [], limbs: [], id: '', x: 0, y: 0, stride: 0, swing: 0 };
      for (const suffix of ['_o', '']) {
        for (const [part, jx, jy, dir] of RIG) {
          const sp = new Sprite();
          sp.anchor.set((jx + BOSS_PAD) / (100 + 2 * BOSS_PAD), (jy + BOSS_PAD) / (100 + 2 * BOSS_PAD));
          sp.position.set(((jx - 50) * BOSS_PX) / 100, ((jy - 50) * BOSS_PX) / 100);
          r.c.addChild(sp);
          r.parts.push([sp, `${part}${suffix}`]);
          if (dir) r.limbs.push([sp, dir]);
        }
      }
      r.c.visible = false;
      this.bosses.push(r);
      this.bossLayer.addChild(r.c);
    }
    this.world.addChild(this.terrain, this.decor.pc, this.ground.pc, this.items.pc, this.gems.pc, this.rings.pc, this.enemies.pc, this.bossLayer, this.thorns.pc, this.shots.pc, this.fx, this.player, this.numberLayer);
    this.enemyTex = ENEMY_DEFS.map((d) => this.tex[d.sprite]);
    this.hitTex = ENEMY_DEFS.map((d) => this.tex[`${d.sprite}_hit`] ?? this.tex[d.sprite]);
    BitmapFont.install({ name: 'dmg', style: { fontFamily: 'Georgia, serif', fontWeight: '700', fontSize: 28, fill: 0xffffff, stroke: { color: 0x141414, width: 5 } }, chars: [['0', '9']], resolution: 2 });
    for (let i = 0; i < GAME.juice.numbers; i++) {
      const b = new BitmapText({ text: '', style: { fontFamily: 'dmg', fontSize: 16 } });
      b.anchor.set(0.5);
      this.numbers.push(b);
      this.numberLayer.addChild(b);
    }
    this.shotTex = GEAR_IDS.map((id) => this.tex[gearSprite(id)] ?? this.tex.needle); // éclair, fouet, marque : pas de projectile
  }

  // Texture d'une goutte selon sa valeur (seuils du plus gros au plus petit, dans game.json).
  private gemTex(v: number) {
    for (const t of GAME.gems) if (v >= t.min) return this.tex[t.sprite];
    return this.tex.gem_black;
  }

  set visible(v: boolean) {
    this.world.visible = this.fog.visible = v;
  }

  // Remet la caméra sur le joueur sans glissement (nouveau run).
  snap(game: Game) {
    for (const [sp, key] of this.rig) sp.texture = this.tex[`${game.charId}_${key}`];
    this.bg.tint = Number(game.map.ground);
    this.camX = this.lastX = game.player.x;
    this.camY = this.lastY = game.player.y;
  }

  // a : fraction du pas suivant déjà écoulée (interpolation entre les deux derniers pas) ; dt : s réelles (caméra).
  render(game: Game, a: number, dt: number) {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    const L = (p: number, c: number) => p + (c - p) * a;
    const pl = game.player;
    const px = L(pl.px, pl.x);
    const py = L(pl.py, pl.y);
    const k = Math.min(1, dt * GAME.cameraSmooth);
    this.camX += (px - this.camX) * k;
    this.camY += (py - this.camY) * k;
    const s = this.scale;
    this.world.scale.set(s);
    // Secousse (spec §11) : désactivable, coupée en qualité basse.
    const shake = settings.shake && QUALITY[settings.quality].juice ? game.shake * s : 0;
    this.world.position.set(w / 2 - this.camX * s + (Math.random() - 0.5) * 2 * shake, h / 2 - this.camY * s + (Math.random() - 0.5) * 2 * shake);
    this.bg.width = w;
    this.bg.height = h;
    this.bg.tileScale.set(s);
    this.bg.tilePosition.set(this.world.x, this.world.y);
    this.drawMap(game, w, h);

    const g = game.gems.f;
    this.gems.sync(game.gems.count, (p, i) => {
      p.x = L(g.px[i], g.x[i]);
      p.y = L(g.py[i], g.y[i]);
      p.texture = this.gemTex(g.value[i]);
    });
    const e = game.enemies.f;
    let slot = 0;
    this.enemies.sync(game.enemies.count, (p, i) => {
      if (isBoss(e.type[i]) && slot < BOSS_RIGS) {
        const r = this.bosses[slot++];
        const id = ENEMY_IDS[e.type[i]];
        const [x, y] = [L(e.px[i], e.x[i]), L(e.py[i], e.y[i])];
        if (r.id !== id) {
          r.id = id;
          for (const [sp, key] of r.parts) sp.texture = this.tex[`${id}_${key}`];
          [r.x, r.y, r.stride, r.swing] = [x, y, 0, 0];
        }
        const sc = BOSS_SCALE(id);
        const moved = Math.hypot(x - r.x, y - r.y);
        [r.x, r.y] = [x, y];
        r.stride += (moved * GAME.walk.stride * 48) / (BOSS_PX * sc); // pas plus amples pour un grand pantin
        r.swing += ((moved > 0.01 ? GAME.walk.swing : 0) - r.swing) * Math.min(1, dt * GAME.walk.settle);
        for (const [sp, dir] of r.limbs) sp.rotation = Math.sin(r.stride) * r.swing * dir;
        r.c.position.set(x, y);
        r.c.scale.set(e.x[i] > pl.x ? -sc : sc, sc); // regarde le joueur
        r.c.filters = e.flash[i] > 0 ? FLASH : NO_FILTER;
        r.c.tint = e.mark[i] ? MARKED : e.slow[i] > 0 ? SLOWED : 0xffffff;
        r.c.visible = true;
        return false;
      }
      p.x = L(e.px[i], e.x[i]);
      p.y = L(e.py[i], e.y[i]);
      p.texture = e.flash[i] > 0 ? this.hitTex[e.type[i]] : this.enemyTex[e.type[i]];
      const s = e.elite[i] ? GAME.elite.scale : 1;
      p.scaleX = e.x[i] > pl.x ? -s : s; // regarde le joueur
      p.scaleY = s;
      p.tint = e.mark[i] ? MARKED : e.slow[i] > 0 ? SLOWED : 0xffffff;
    });
    for (let b = slot; b < BOSS_RIGS; b++) this.bosses[b].c.visible = false;
    this.rings.sync(game.enemies.count, (p, i) => {
      if (!e.elite[i]) return false;
      p.x = L(e.px[i], e.x[i]);
      p.y = L(e.py[i], e.y[i]);
      p.scaleX = p.scaleY = (2.3 * e.r[i]) / 64;
    });
    const it = game.pickups.f;
    this.items.sync(game.pickups.count, (p, i) => {
      p.x = it.x[i];
      p.y = it.y[i];
      p.texture = this.pickupTex[it.kind[i]];
    });
    const hz = game.hazards.f;
    this.thorns.sync(game.hazards.count, (p, i) => {
      if (hz.kind[i] !== H_THORN) return false;
      p.x = L(hz.px[i], hz.x[i]);
      p.y = L(hz.py[i], hz.y[i]);
      p.rotation = Math.atan2(hz.vy[i], hz.vx[i]);
    });
    const f = game.projectiles.f;
    const onGround = (i: number) => f.kind[i] === K_AURA || f.kind[i] === K_ZONE;
    const place = (p: Particle, i: number) => {
      p.x = L(f.px[i], f.x[i]);
      p.y = L(f.py[i], f.y[i]);
      p.texture = this.shotTex[f.weapon[i]];
    };
    // Une couche, deux pools : d'abord les zones des armes, puis les traînées d'encre et les avertissements de boss.
    const np = game.projectiles.count;
    this.ground.sync(np + game.hazards.count, (p, i) => {
      if (i >= np) {
        const h = i - np;
        if (hz.kind[h] === H_THORN) return false;
        const warn = hz.kind[h] === H_WARN;
        p.x = hz.x[h];
        p.y = hz.y[h];
        p.texture = warn ? this.tex.warn : this.tex.trail;
        p.scaleX = p.scaleY = (2 * hz.radius[h]) / 64;
        // Avertissement : de plus en plus net à l'approche du coup, et il clignote.
        p.alpha = warn ? (0.35 + 0.65 * (1 - hz.life[h] / hz.max[h])) * (Math.floor(hz.life[h] * 8) % 2 ? 0.7 : 1) : Math.min(1, hz.life[h]);
        return;
      }
      if (!onGround(i)) return false;
      place(p, i);
      p.scaleX = p.scaleY = (2 * f.radius[i]) / p.texture.width; // la texture couvre la zone de dégâts
      p.alpha = Math.min(1, f.life[i] * 3); // les flaques s'effacent
    });
    this.shots.sync(game.projectiles.count, (p, i) => {
      if (onGround(i)) return false;
      place(p, i);
      const k = f.kind[i];
      p.rotation = k === K_ORBIT || k === K_BOOMERANG ? f.ang[i] : Math.atan2(f.vy[i], f.vx[i]);
      p.scaleX = p.scaleY = k === K_ORBIT ? (2 * f.radius[i]) / p.texture.width : 1;
    });
    this.drawFx(game);
    // Chiffres de dégâts : montent et s'effacent ; critiques en rouge, plus gros.
    const nf = game.numbers.f;
    const show = settings.damageNumbers ? game.numbers.count : 0;
    for (let i = 0; i < this.numbers.length; i++) {
      const b = this.numbers[i];
      b.visible = i < show;
      if (!b.visible) continue;
      const k = nf.life[i] / GAME.juice.numberLife;
      const txt = String(Math.max(1, Math.round(nf.v[i])));
      if (b.text !== txt) b.text = txt;
      b.position.set(nf.x[i], nf.y[i] - (1 - k) * 24);
      b.tint = nf.crit[i] ? 0xc8102e : 0xf2e6cc;
      b.scale.set(nf.crit[i] ? 1.35 : 1);
      b.alpha = Math.min(1, k * 2.5);
    }

    this.player.position.set(px, py);
    this.player.scale.x = pl.faceX < -0.1 ? -1 : pl.faceX > 0.1 ? 1 : this.player.scale.x;
    // Marche : bras et jambes balancent tant qu'il avance, puis reviennent au repos.
    const moved = Math.hypot(px - this.lastX, py - this.lastY);
    this.lastX = px;
    this.lastY = py;
    this.stride += moved * GAME.walk.stride;
    const target = moved > 0.01 ? GAME.walk.swing : 0;
    this.swing += (target - this.swing) * Math.min(1, dt * GAME.walk.settle);
    const rot = Math.sin(this.stride) * this.swing;
    for (const [sp, dir] of this.limbs) sp.rotation = rot * dir;
    this.player.alpha = pl.iframes > 0 && Math.floor(pl.iframes * 20) % 2 ? 0.45 : 1; // clignote pendant l'invulnérabilité
  }

  // Particularités de la map (spec §9) : murs de l'arène, mares d'eau profonde visibles, brume par vagues.
  private drawMap(game: Game, w: number, h: number) {
    const t = this.terrain;
    t.clear();
    const m = game.map;
    if (m.arena) t.rect(-m.arena - 12, -m.arena - 12, 2 * m.arena + 24, 2 * m.arena + 24).stroke({ color: 0x141414, width: 24 }).stroke({ color: 0xc8102e, width: 6 });
    if (m.water) {
      const c = m.water.cell;
      const [x0, y0] = [Math.floor((this.camX - w / 2 / this.scale) / c) - 1, Math.floor((this.camY - h / 2 / this.scale) / c) - 1];
      for (let cx = x0; cx <= x0 + Math.ceil(w / this.scale / c) + 2; cx++)
        for (let cy = y0; cy <= y0 + Math.ceil(h / this.scale / c) + 2; cy++) {
          const p = waterPool(m.water, cx, cy);
          if (p) t.circle(p[0], p[1], m.water.radius);
        }
      t.fill({ color: 0x1f4e79, alpha: 0.5 }).stroke({ color: 0x141414, width: 3, alpha: 0.6 });
    }
    // Décor : cases visibles parcourues en ligne (i → colonne, rangée), une particule par objet.
    const d = m.decor;
    if (d) {
      const [x0, y0] = [Math.floor((this.camX - w / 2 / this.scale) / d.cell) - 1, Math.floor((this.camY - h / 2 / this.scale) / d.cell) - 1];
      const cols = Math.ceil(w / this.scale / d.cell) + 3;
      const rows = Math.ceil(h / this.scale / d.cell) + 3;
      this.decor.sync(Math.min(cols * rows, 256), (p, i) => {
        const at = decorAt(d, x0 + (i % cols), y0 + Math.floor(i / cols));
        if (!at || (m.arena && (Math.abs(at[0]) > m.arena || Math.abs(at[1]) > m.arena)) || (m.water && inWater(m.water, at[0], at[1]))) return false;
        p.x = at[0];
        p.y = at[1];
        p.texture = this.tex[at[2]] ?? this.tex.needle;
      });
    } else this.decor.sync(0, () => false);
    const f = this.fog;
    f.clear();
    const k = m.fog ? fogLevel(m.fog, game.time / game.duration) : 0;
    if (!k) return;
    // Trou de visibilité autour du joueur, bord adouci par un anneau à moitié opaque.
    const [px, py, r] = [w / 2 + (game.player.x - this.camX) * this.scale, h / 2 + (game.player.y - this.camY) * this.scale, m.fog!.radius * this.scale];
    f.rect(0, 0, w, h).fill({ color: 0x8a8578, alpha: 0.9 * k }).circle(px, py, r * 1.35).cut();
    f.circle(px, py, r * 1.35).fill({ color: 0x8a8578, alpha: 0.45 * k }).circle(px, py, r).cut();
  }

  // Éclairs (arme Éclair), coups de Chaîne, explosions de la Poupée : quelques traits redessinés à chaque frame.
  private drawFx(game: Game) {
    const g = this.fx;
    const f = game.fx.f;
    g.clear();
    for (let i = 0; i < game.fx.count; i++) {
      const a = f.life[i] / f.max[i];
      if (f.kind[i] === FX_BOLT) g.moveTo(f.x[i], f.y[i]).lineTo(f.x2[i], f.y2[i]).stroke({ color: 0x141414, width: 7 * a + 3, alpha: a }).moveTo(f.x[i], f.y[i]).lineTo(f.x2[i], f.y2[i]).stroke({ color: 0xe0a526, width: 4 * a + 1, alpha: a });
      else if (f.kind[i] === FX_WHIP) g.rect(Math.min(f.x[i], f.x[i] + f.x2[i]), f.y[i], Math.abs(f.x2[i]), f.y2[i]).fill({ color: 0x141414, alpha: 0.35 * a });
      else if (f.kind[i] === FX_SPLASH) {
        // Éclaboussure d'encre : gouttes qui s'écartent du centre (coupées en qualité basse).
        if (!QUALITY[settings.quality].juice) continue;
        const d = f.x2[i] * (1.6 - a);
        for (let k = 0; k < 6; k++) g.circle(f.x[i] + Math.cos(k * 1.05 + f.x[i]) * d, f.y[i] + Math.sin(k * 1.05 + f.x[i]) * d, 2 + (k % 3));
        g.fill({ color: 0x141414, alpha: a });
      } else if (f.kind[i] === FX_BURST) g.circle(f.x[i], f.y[i], f.x2[i] * (1.2 - a * 0.4)).fill({ color: 0x1f4e79, alpha: 0.4 * a });
    }
  }
}
