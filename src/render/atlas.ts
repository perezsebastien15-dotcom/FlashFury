import { type Application, Graphics, Rectangle, Texture } from 'pixi.js';

// Un seul atlas de textures, dessiné au démarrage : tous les sprites partagent la même source, ce qui permet à un
// ParticleContainer de les afficher en un seul appel de dessin.
// shortcut: formes provisoires dessinées en code ; remplacées par l'atlas SVG + assets/custom/ en phase 8.
const INK = 0x141414;
const RED = 0xc8102e;
const PAPER = 0xf2e6cc;
const SKIN = 0xe8b48a;
const NAVY = 0x1f4e79;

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
