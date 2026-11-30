import { type Application, Container, Graphics, Particle, ParticleContainer, Sprite, type Texture, TilingSprite } from 'pixi.js';
import GAME from '../data/game.json';
import WEAPONS from '../data/weapons.json';
import { ENEMY_DEFS, type Game, WEAPON_IDS } from '../game/Game';
import { buildAtlas, paperTile } from './atlas';

// Particules préallouées, une par place du pool : rien n'est créé ni détruit pendant le jeu.
// Chaque frame, les `count` premières sont recopiées dans le conteneur (le tableau garde sa capacité).
class Layer {
  readonly pc: ParticleContainer;
  readonly parts: Particle[];

  constructor(texture: Texture, max: number) {
    this.pc = new ParticleContainer({ texture, dynamicProperties: { position: true, rotation: true, uvs: true, vertex: true, color: true } });
    this.parts = Array.from({ length: max }, () => new Particle({ texture, anchorX: 0.5, anchorY: 0.5 }));
  }

  // fill(particule, index) positionne la i-ème ; n = nombre d'éléments vivants.
  sync(n: number, fill: (p: Particle, i: number) => void) {
    const kids = this.pc.particleChildren;
    for (let i = 0; i < n; i++) {
      fill(this.parts[i], i);
      kids[i] = this.parts[i];
    }
    kids.length = n;
    this.pc.update();
  }
}


// Rendu du run : caméra centrée sur le joueur (lissée), carte infinie, pools affichés par ParticleContainer.
export class Scene {
  readonly world = new Container();
  private readonly bg: TilingSprite;
  private readonly tex: Record<string, Texture>;
  private readonly gems: Layer;
  private readonly enemies: Layer;
  private readonly shots: Layer;
  private readonly player: Sprite;
  private readonly hpBar = new Graphics();
  private readonly enemyTex: Texture[];
  private readonly shotTex: Texture[];
  private camX = 0;
  private camY = 0;
  scale = 1; // px écran par unité monde

  constructor(private readonly app: Application) {
    this.tex = buildAtlas(app);
    this.bg = new TilingSprite({ texture: paperTile(app), width: app.screen.width, height: app.screen.height });
    app.stage.addChild(this.bg, this.world);
    this.gems = new Layer(this.tex.gem_black, GAME.gemMax);
    this.enemies = new Layer(this.tex.skull, GAME.enemyMax);
    this.shots = new Layer(this.tex.needle, GAME.projectileMax);
    this.player = new Sprite(this.tex.player);
    this.player.anchor.set(0.5);
    this.world.addChild(this.gems.pc, this.enemies.pc, this.shots.pc, this.player, this.hpBar);
    this.enemyTex = ENEMY_DEFS.map((d) => this.tex[d.sprite]);
    this.shotTex = WEAPON_IDS.map((id) => this.tex[WEAPONS[id].sprite]);
  }

  // Texture d'une goutte selon sa valeur (seuils du plus gros au plus petit, dans game.json).
  private gemTex(v: number) {
    for (const t of GAME.gems) if (v >= t.min) return this.tex[t.sprite];
    return this.tex.gem_black;
  }

  // Remet la caméra sur le joueur sans glissement (nouveau run).
  snap(game: Game) {
    this.camX = game.player.x;
    this.camY = game.player.y;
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
    this.world.position.set(w / 2 - this.camX * s, h / 2 - this.camY * s);
    this.bg.width = w;
    this.bg.height = h;
    this.bg.tileScale.set(s);
    this.bg.tilePosition.set(this.world.x, this.world.y);

    const g = game.gems.f;
    this.gems.sync(game.gems.count, (p, i) => {
      p.x = L(g.px[i], g.x[i]);
      p.y = L(g.py[i], g.y[i]);
      p.texture = this.gemTex(g.value[i]);
    });
    const e = game.enemies.f;
    this.enemies.sync(game.enemies.count, (p, i) => {
      p.x = L(e.px[i], e.x[i]);
      p.y = L(e.py[i], e.y[i]);
      p.texture = this.enemyTex[e.type[i]];
      p.scaleX = e.x[i] > pl.x ? -1 : 1; // regarde le joueur
    });
    const f = game.projectiles.f;
    this.shots.sync(game.projectiles.count, (p, i) => {
      p.x = L(f.px[i], f.x[i]);
      p.y = L(f.py[i], f.y[i]);
      p.texture = this.shotTex[f.sprite[i]];
      p.rotation = Math.atan2(f.vy[i], f.vx[i]);
    });

    this.player.position.set(px, py);
    this.player.scale.x = pl.faceX < -0.1 ? -1 : pl.faceX > 0.1 ? 1 : this.player.scale.x;
    this.player.alpha = pl.iframes > 0 && Math.floor(pl.iframes * 20) % 2 ? 0.45 : 1; // clignote pendant l'invulnérabilité
    // Barre de PV sous le perso.
    const bw = 40;
    this.hpBar.clear();
    this.hpBar.rect(px - bw / 2, py + 26, bw, 6).fill(0x141414);
    this.hpBar.rect(px - bw / 2 + 1, py + 27, (bw - 2) * Math.max(0, pl.hp / pl.maxHp), 4).fill(0xc8102e);
  }
}
