import { type Application, Graphics, Rectangle, Texture } from 'pixi.js';

// Un seul atlas de textures, dessiné au démarrage : tous les sprites partagent la même source, ce qui permet à un
// ParticleContainer de les afficher en un seul appel de dessin.
// shortcut: formes provisoires (armes comprises) dessinées en code ; remplacées par l'atlas SVG + assets/custom/ en phase 8.
const INK = 0x141414;
const RED = 0xc8102e;
const PAPER = 0xf2e6cc;
const SKIN = 0xe8b48a;
const NAVY = 0x1f4e79;
const GREEN = 0x2e7d32;
const GOLD = 0xe0a526;

type Draw = (g: Graphics) => void;
const SPRITES: Record<string, [number, number, Draw]> = {
  player: [48, 48, (g) => {
    g.circle(24, 26, 16).fill(SKIN).stroke({ color: INK, width: 4 });
    g.arc(24, 24, 16, Math.PI, 0).lineTo(40, 18).lineTo(8, 18).fill(RED).stroke({ color: INK, width: 3 });
    g.circle(18, 28, 2.5).circle(30, 28, 2.5).fill(INK);
  }],
  skull: [40, 40, (g) => {
    g.roundRect(13, 22, 14, 12, 3).fill(PAPER).stroke({ color: INK, width: 3 });
    g.circle(20, 17, 13).fill(PAPER).stroke({ color: INK, width: 3 });
    g.circle(15, 18, 4).circle(25, 18, 4).fill(INK);
    g.poly([20, 22, 17.5, 26, 22.5, 26]).fill(INK);
  }],
  needle: [26, 8, (g) => {
    g.moveTo(2, 4).lineTo(18, 4).stroke({ color: INK, width: 4, cap: 'round' });
    g.poly([17, 1, 25, 4, 17, 7]).fill(RED).stroke({ color: INK, width: 1.5 });
  }],
  anchor: [32, 32, (g) => {
    g.moveTo(16, 4).lineTo(16, 27).stroke({ color: INK, width: 5, cap: 'round' });
    g.moveTo(9, 10).lineTo(23, 10).stroke({ color: INK, width: 4, cap: 'round' });
    g.circle(16, 4, 3).stroke({ color: INK, width: 2.5 });
    g.arc(16, 18, 11, 0.15, Math.PI - 0.15).stroke({ color: INK, width: 5 });
    g.poly([3, 18, 7, 12, 9, 19]).poly([29, 18, 25, 12, 23, 19]).fill(RED).stroke({ color: INK, width: 1.5 });
  }],
  swallow: [30, 22, (g) => {
    g.poly([28, 11, 18, 5, 4, 1, 10, 9, 2, 13, 10, 13, 4, 21, 18, 16]).fill(NAVY).stroke({ color: INK, width: 2.5, join: 'round' });
    g.poly([28, 11, 18, 16, 17, 10]).fill(RED);
    g.circle(23, 10, 1.4).fill(PAPER);
  }],
  aura: [64, 64, (g) => {
    g.circle(32, 32, 30).fill({ color: RED, alpha: 0.12 }).stroke({ color: RED, width: 2, alpha: 0.5 });
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      g.poly([32 + Math.cos(a - 0.1) * 28, 32 + Math.sin(a - 0.1) * 28, 32 + Math.cos(a) * 31.5, 32 + Math.sin(a) * 31.5, 32 + Math.cos(a + 0.1) * 28, 32 + Math.sin(a + 0.1) * 28]);
    }
    g.fill({ color: GREEN, alpha: 0.8 });
  }],
  dagger: [28, 10, (g) => {
    g.poly([10, 2, 27, 5, 10, 8]).fill(PAPER).stroke({ color: INK, width: 2 });
    g.moveTo(9, 0.5).lineTo(9, 9.5).stroke({ color: INK, width: 3 });
    g.roundRect(1, 3, 8, 4, 1.5).fill(RED).stroke({ color: INK, width: 1.5 });
  }],
  flameskull: [32, 36, (g) => {
    g.poly([6, 22, 4, 8, 11, 14, 16, 1, 21, 14, 28, 8, 26, 22]).fill(GOLD).stroke({ color: INK, width: 2 });
    g.circle(16, 22, 10).fill(PAPER).stroke({ color: INK, width: 3 });
    g.circle(12, 22, 3).circle(20, 22, 3).fill(INK);
    g.roundRect(12, 29, 8, 5, 1.5).fill(PAPER).stroke({ color: INK, width: 2 });
  }],
  heart: [24, 22, (g) => {
    g.moveTo(12, 20).bezierCurveTo(-4, 9, 6, -3, 12, 6).bezierCurveTo(18, -3, 28, 9, 12, 20).fill(RED).stroke({ color: INK, width: 2.5 });
    g.circle(8, 7, 1.6).fill({ color: PAPER, alpha: 0.8 });
  }],
  ball: [40, 40, (g) => {
    g.circle(20, 20, 17).fill(INK).stroke({ color: INK, width: 3 });
    g.circle(14, 14, 4).fill({ color: PAPER, alpha: 0.35 });
  }],
  puddle: [64, 64, (g) => {
    g.moveTo(32, 3).bezierCurveTo(52, 2, 62, 18, 60, 32).bezierCurveTo(63, 50, 46, 62, 30, 60).bezierCurveTo(12, 63, 1, 48, 4, 32).bezierCurveTo(2, 14, 14, 4, 32, 3);
    g.fill({ color: INK, alpha: 0.55 });
    g.circle(22, 22, 4).circle(40, 42, 3).fill({ color: NAVY, alpha: 0.6 });
  }],
  gem_black: [16, 20, (g) => drop(g, INK)],
  gem_blue: [16, 20, (g) => drop(g, NAVY)],
  gem_red: [16, 20, (g) => drop(g, RED)],
};

// Goutte d'encre : pointe en haut, ventre rond.
function drop(g: Graphics, color: number) {
  g.moveTo(8, 1).lineTo(13.5, 11).arc(8, 13, 6, -0.35, Math.PI + 0.35).lineTo(8, 1).fill(color).stroke({ color: INK, width: 2 });
  g.circle(6, 13, 1.5).fill({ color: PAPER, alpha: 0.7 });
}

export type SpriteKey = keyof typeof SPRITES;

export function buildAtlas(app: Application): Record<string, Texture> {
  const g = new Graphics();
  const frames: Record<string, Rectangle> = {};
  let x = 2;
  let h = 0;
  for (const [key, [w, hh, draw]] of Object.entries(SPRITES)) {
    const cell = new Graphics();
    draw(cell);
    cell.x = x;
    cell.y = 2;
    g.addChild(cell);
    frames[key] = new Rectangle(x, 2, w, hh);
    x += w + 4; // marge : pas de bavure d'un sprite sur son voisin au filtrage
    h = Math.max(h, hh);
  }
  const source = app.renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, x, h + 4), resolution: 2, antialias: true }).source;
  g.destroy({ children: true });
  return Object.fromEntries(Object.entries(frames).map(([k, frame]) => [k, new Texture({ source, frame })]));
}

// Papier de flash qui se répète à l'infini (fond de la carte). Texture à part : un TilingSprite répète toute sa source.
export function paperTile(app: Application): Texture {
  const g = new Graphics();
  g.rect(0, 0, 64, 64).fill(PAPER);
  for (const [x, y, r] of [[8, 10, 1.6], [40, 6, 1.2], [26, 30, 1.8], [54, 38, 1.3], [12, 50, 1.4], [44, 56, 1.1]]) g.circle(x, y, r);
  g.fill({ color: INK, alpha: 0.13 });
  const t = app.renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, 64, 64) });
  g.destroy();
  return t;
}
