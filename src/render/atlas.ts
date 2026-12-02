import { type Application, Container, Graphics, Rectangle, Texture } from 'pixi.js';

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

// Le Marin provisoire (chibi flash + contour écusson, planche de styles validée par Seb), dessiné en SVG sur 100×100
// puis réduit en sprite 48×48. Découpé en pantin : chaque membre pivote sur son articulation (marche par code, spec §2).
// [pièce, x, y de l'articulation sur 100, sens du balancement] ; ordre = ordre d'affichage.
export const MARIN_RIG = [['lb', 45.5, 70, 1], ['lf', 54.5, 70, -1], ['ab', 37, 57, -1], ['bd', 50, 50, 0], ['af', 63, 57, 1]] as const;
export const MARIN_SCALE = 0.48;
type RigPart = (typeof MARIN_RIG)[number][0];
type Pal = { line: string; lw: number; shirt: string; collar: string; stripe: string; pants: string; cap: string; skin: string; scarf: string; shoe: string; cheek: string };
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const MARIN: Pal = { line: hex(INK), lw: 4.5, shirt: hex(PAPER), collar: hex(NAVY), stripe: hex(PAPER), pants: hex(NAVY), cap: hex(PAPER), skin: hex(SKIN), scarf: hex(RED), shoe: hex(INK), cheek: hex(RED) };
// Contour écusson : la même pièce, toute d'une couleur, en trait large (encre puis papier par-dessus).
const mono = (n: number, lw: number): Pal => {
  const c = hex(n);
  return { line: c, lw, shirt: c, collar: c, stripe: c, pants: c, cap: c, skin: c, scarf: c, shoe: c, cheek: c };
};
function marinSvg(p: Pal): Record<RigPart, string> {
  const lw = p.lw * MARIN_SCALE; // la réduction (scaleTransform) ne touche pas l'épaisseur des traits : on la fait ici
  const o = `stroke="${p.line}" stroke-width="${lw}" stroke-linejoin="round" stroke-linecap="round"`;
  const d = (w: number) => `stroke="${p.line}" stroke-width="${lw * w}" stroke-linecap="round" fill="none"`;
  return {
    lb: `<path d="M41 69L38 87H51L50 69Z" fill="${p.pants}" ${o}/><ellipse cx="43.5" cy="89" rx="8" ry="3.6" fill="${p.shoe}" ${o}/>`,
    lf: `<path d="M50 69L49 87H62L59 69Z" fill="${p.pants}" ${o}/><ellipse cx="57" cy="89" rx="8" ry="3.6" fill="${p.shoe}" ${o}/>`,
    ab: `<path d="M37 55Q30 58 29.5 66L35 67Q36 61 39 58Z" fill="${p.shirt}" ${o}/><path d="M29.5 66L29 72H35V67Z" fill="${p.skin}" ${o}/><circle cx="32" cy="74.5" r="4" fill="${p.skin}" ${o}/>`,
    bd: `<path d="M35 55Q34 70 37 75H63Q66 70 65 55Q50 49 35 55Z" fill="${p.shirt}" ${o}/><path d="M37 68H63V76H37Z" fill="${p.pants}" ${o}/>` +
      `<path d="M37 53L50 65L63 53L58 50.5L50 58L42 50.5Z" fill="${p.collar}" ${o}/><path d="M40 53.5L50 62.5L60 53.5" stroke="${p.stripe}" stroke-width="${1.6 * MARIN_SCALE}" fill="none"/>` +
      `<path d="M48.5 63L45.5 71L50 69Z" fill="${p.scarf}" ${o}/><path d="M51.5 63L54.5 71L50 69Z" fill="${p.scarf}" ${o}/><path d="M45.5 59H54.5L50 64Z" fill="${p.scarf}" ${o}/>` +
      `<circle cx="33.5" cy="35" r="4.5" fill="${p.skin}" ${o}/><circle cx="50" cy="33" r="19" fill="${p.skin}" ${o}/>` +
      `<path d="M48 29.8L55 28.6M58.5 28.6L64.5 30" ${d(0.8)}/><circle cx="52.5" cy="34.5" r="2.4" fill="${p.line}"/><circle cx="61" cy="34.5" r="2.4" fill="${p.line}"/>` +
      `<path d="M58 36Q61.5 40 57 41" ${d(0.55)}/><circle cx="64" cy="40" r="2.6" fill="${p.cheek}" opacity="0.45"/>` +
      `<path d="M47 46Q43 46 42.5 42Q46 44.5 50 43.5Q55 41 57 43Q59 41 64 43.5Q67.5 44.5 70 41.5Q69.5 46 64.5 46.5Q59.5 46.5 57 45Q54 47 47 46Z" fill="${p.line}"/>` +
      `<path d="M31 25.5Q34 11 50 10Q65 11 67 23.5Q50 19 31 25.5Z" fill="${p.cap}" ${o}/><path d="M28.5 26Q50 18.5 70.5 23.5L71 28.5Q50 23.5 29 31Z" fill="${p.cap}" ${o}/>`,
    af: `<path d="M63 55Q70 57 70.5 65L65 66Q64 61 61 58Z" fill="${p.shirt}" ${o}/><path d="M65 66L70.5 65L71 72H65.5Z" fill="${p.skin}" ${o}/><circle cx="68.5" cy="74.5" r="4.2" fill="${p.skin}" ${o}/><circle cx="68" cy="68.8" r="1.3" fill="${p.scarf}"/>`,
  };
}
const marinCell = (svg: string): [number, number, Draw] => [48, 48, (g) => {
  g.scaleTransform(MARIN_SCALE).svg(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`);
}];
const [mFill, mInk, mPaper] = [marinSvg(MARIN), marinSvg(mono(INK, 15)), marinSvg(mono(PAPER, 10))];
// marin_xx_o : contour écusson de la pièce (affiché sous toutes les pièces), marin_xx : la pièce.
const MARIN_SPRITES = Object.fromEntries(MARIN_RIG.flatMap(([k]) => [[`marin_${k}_o`, marinCell(mInk[k] + mPaper[k])], [`marin_${k}`, marinCell(mFill[k])]]));

const SPRITES: Record<string, [number, number, Draw]> = {
  ...MARIN_SPRITES,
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
  // Sol en feu (Chaîne de l'enfer) : zone posée, mise à l'échelle de son rayon comme les flaques.
  fire: [64, 64, (g) => {
    g.circle(32, 34, 28).fill({ color: RED, alpha: 0.35 });
    for (const [x, h] of [[18, 22], [32, 30], [46, 20]]) g.moveTo(x - 9, 50).quadraticCurveTo(x - 10, 50 - h * 0.6, x, 50 - h).quadraticCurveTo(x + 10, 50 - h * 0.6, x + 9, 50).closePath();
    g.fill(GOLD).stroke({ color: INK, width: 2.5, join: 'round' });
    for (const x of [18, 32, 46]) g.moveTo(x - 4, 50).quadraticCurveTo(x, 40, x + 4, 50).closePath();
    g.fill(RED);
  }],
  bat: [36, 24, (g) => {
    g.poly([18, 10, 10, 2, 2, 8, 6, 12, 2, 18, 12, 14, 18, 20, 24, 14, 34, 18, 30, 12, 34, 8, 26, 2]).fill(INK).stroke({ color: INK, width: 2, join: 'round' });
    g.circle(15, 11, 1.6).circle(21, 11, 1.6).fill(RED);
  }],
  snake: [40, 24, (g) => {
    g.moveTo(4, 16).bezierCurveTo(10, 4, 16, 22, 24, 12).bezierCurveTo(28, 7, 32, 8, 34, 11).stroke({ color: INK, width: 9, cap: 'round' });
    g.moveTo(4, 16).bezierCurveTo(10, 4, 16, 22, 24, 12).bezierCurveTo(28, 7, 32, 8, 34, 11).stroke({ color: GREEN, width: 5, cap: 'round' });
    g.circle(34, 10, 1.5).fill(GOLD);
  }],
  flower: [40, 40, (g) => {
    for (let k = 0; k < 6; k++) g.circle(20 + Math.cos(k) * 10, 18 + Math.sin(k) * 10, 7);
    g.fill(RED).stroke({ color: INK, width: 2.5 });
    g.circle(20, 18, 7).fill(GOLD).stroke({ color: INK, width: 2 });
    g.moveTo(20, 28).lineTo(20, 39).stroke({ color: GREEN, width: 4 });
  }],
  panther: [44, 30, (g) => {
    g.ellipse(22, 18, 17, 9).fill(INK);
    g.circle(36, 11, 7).fill(INK);
    g.poly([32, 6, 33, 1, 36, 5, 39, 1, 40, 6]).fill(INK);
    g.moveTo(6, 16).quadraticCurveTo(0, 8, 4, 2).stroke({ color: INK, width: 3, cap: 'round' });
    g.circle(38, 10, 1.6).fill(GOLD);
  }],
  demon: [48, 48, (g) => {
    g.poly([10, 14, 6, 2, 16, 10]).poly([38, 14, 42, 2, 32, 10]).fill(PAPER).stroke({ color: INK, width: 2.5 });
    g.circle(24, 26, 17).fill(RED).stroke({ color: INK, width: 4 });
    g.poly([15, 22, 21, 25, 15, 27]).poly([33, 22, 27, 25, 33, 27]).fill(GOLD);
    g.moveTo(16, 35).lineTo(32, 35).stroke({ color: INK, width: 3 });
  }],
  wingdagger: [36, 24, (g) => {
    g.poly([4, 12, 14, 2, 18, 10]).poly([4, 12, 14, 22, 18, 14]).fill(PAPER).stroke({ color: INK, width: 2 });
    g.poly([14, 9, 35, 12, 14, 15]).fill(PAPER).stroke({ color: INK, width: 2 });
    g.rect(10, 9, 5, 6).fill(RED).stroke({ color: INK, width: 1.5 });
  }],
  jelly: [36, 40, (g) => {
    for (const x of [9, 15, 21, 27]) g.moveTo(x, 18).quadraticCurveTo(x - 4, 28, x, 38);
    g.stroke({ color: NAVY, width: 3, cap: 'round' });
    g.arc(18, 18, 14, Math.PI, 0).lineTo(32, 20).lineTo(4, 20).fill(NAVY).stroke({ color: INK, width: 3 });
    g.circle(13, 13, 2).circle(23, 13, 2).fill(PAPER);
  }],
  brazier: [32, 36, (g) => {
    g.poly([8, 8, 12, 0, 16, 6, 20, 0, 24, 8]).fill(GOLD).stroke({ color: INK, width: 2 });
    g.poly([4, 10, 28, 10, 22, 24, 10, 24]).fill(INK);
    g.moveTo(16, 24).lineTo(16, 34).moveTo(10, 34).lineTo(22, 34).stroke({ color: INK, width: 3 });
  }],
  thorn: [16, 10, (g) => {
    g.poly([1, 2, 15, 5, 1, 8]).fill(GREEN).stroke({ color: INK, width: 1.5 });
  }],
  trail: [64, 64, (g) => {
    g.circle(32, 32, 30).fill({ color: NAVY, alpha: 0.4 });
    g.circle(24, 26, 6).circle(40, 38, 5).fill({ color: INK, alpha: 0.35 });
  }],
  elite: [64, 64, (g) => {
    g.circle(32, 32, 28).stroke({ color: GOLD, width: 5 }).stroke({ color: INK, width: 1.5 });
  }],
  chest: [34, 28, (g) => {
    g.roundRect(2, 8, 30, 18, 3).fill(RED).stroke({ color: INK, width: 3 });
    g.moveTo(2, 14).lineTo(32, 14).stroke({ color: INK, width: 2.5 });
    g.rect(14, 11, 6, 7).fill(GOLD).stroke({ color: INK, width: 2 });
  }],
  chicken: [30, 26, (g) => {
    g.ellipse(12, 14, 10, 8).fill(SKIN).stroke({ color: INK, width: 2.5 });
    g.moveTo(20, 12).lineTo(27, 6).stroke({ color: INK, width: 4, cap: 'round' });
    g.circle(27, 6, 2.5).fill(PAPER).stroke({ color: INK, width: 1.5 });
  }],
  coin: [20, 20, (g) => {
    g.circle(10, 10, 8).fill(GOLD).stroke({ color: INK, width: 2.5 });
    g.circle(10, 10, 4).stroke({ color: INK, width: 1.5 });
  }],
  magnet: [28, 28, (g) => {
    g.circle(14, 14, 11).fill(PAPER).stroke({ color: INK, width: 3 });
    g.poly([14, 4, 17, 14, 14, 24, 11, 14]).fill(RED).stroke({ color: INK, width: 1.5 });
  }],
  bomb: [28, 28, (g) => {
    g.poly([14, 1, 17, 10, 27, 10, 19, 16, 22, 26, 14, 20, 6, 26, 9, 16, 1, 10, 11, 10]).fill(GOLD).stroke({ color: INK, width: 2.5 });
  }],
  tomb: [32, 40, (g) => {
    g.roundRect(4, 6, 24, 32, 10).fill(PAPER).stroke({ color: INK, width: 3 });
    g.moveTo(16, 12).lineTo(16, 28).moveTo(10, 18).lineTo(22, 18).stroke({ color: INK, width: 3 });
  }],
  warn: [64, 64, (g) => {
    g.circle(32, 32, 30).fill({ color: RED, alpha: 0.22 }).stroke({ color: RED, width: 3 });
    g.circle(32, 32, 20).stroke({ color: RED, width: 2, alpha: 0.6 });
  }],
  // Boss (spec §8) : bien plus gros que la piétaille, lisibles au premier coup d'œil.
  kraken: [96, 96, (g) => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      g.moveTo(48, 52).quadraticCurveTo(48 + Math.cos(a + 0.5) * 34, 52 + Math.sin(a + 0.5) * 34, 48 + Math.cos(a) * 44, 52 + Math.sin(a) * 42);
    }
    g.stroke({ color: NAVY, width: 9, cap: 'round' }).stroke({ color: INK, width: 2 });
    g.ellipse(48, 40, 26, 30).fill(NAVY).stroke({ color: INK, width: 4 });
    g.circle(38, 44, 6).circle(58, 44, 6).fill(GOLD).stroke({ color: INK, width: 2 });
    g.circle(38, 45, 2.5).circle(58, 45, 2.5).fill(INK);
    g.circle(42, 24, 3).circle(54, 20, 2).fill({ color: PAPER, alpha: 0.6 });
  }],
  madtattoo: [72, 72, (g) => {
    g.roundRect(18, 40, 36, 28, 8).fill(INK);
    g.poly([16, 26, 20, 6, 28, 18, 36, 2, 44, 18, 52, 6, 56, 26]).fill(INK);
    g.circle(36, 30, 16).fill(SKIN).stroke({ color: INK, width: 4 });
    g.rect(20, 18, 32, 7).fill(RED).stroke({ color: INK, width: 2 });
    g.circle(30, 31, 3).circle(42, 31, 3).fill(INK);
    g.moveTo(28, 39).lineTo(44, 39).stroke({ color: INK, width: 3 });
    g.moveTo(54, 50).lineTo(70, 38).stroke({ color: INK, width: 5, cap: 'round' });
    g.poly([66, 36, 71, 33, 70, 40]).fill(RED);
  }],
  calavera: [72, 72, (g) => {
    g.roundRect(22, 44, 28, 20, 6).fill(PAPER).stroke({ color: INK, width: 4 });
    g.circle(36, 32, 24).fill(PAPER).stroke({ color: INK, width: 4 });
    g.circle(27, 32, 8).circle(45, 32, 8).fill(GREEN).stroke({ color: INK, width: 2.5 });
    g.circle(27, 32, 3).circle(45, 32, 3).fill(INK);
    g.poly([36, 40, 32, 47, 40, 47]).fill(INK);
    for (const x of [28, 34, 40, 46]) g.moveTo(x - 2, 52).lineTo(x - 2, 60);
    g.stroke({ color: INK, width: 2 });
    for (let k = 0; k < 5; k++) g.circle(22 + k * 7, 14 + Math.abs(k - 2) * 2, 3.2);
    g.fill(RED);
  }],
  baron: [72, 84, (g) => {
    g.roundRect(14, 50, 44, 32, 6).fill(NAVY).stroke({ color: INK, width: 3 });
    g.circle(36, 42, 16).fill(PAPER).stroke({ color: INK, width: 4 });
    g.circle(30, 42, 4).circle(42, 42, 4).fill(INK);
    g.moveTo(30, 51).lineTo(42, 51).stroke({ color: INK, width: 2.5 });
    g.rect(22, 4, 28, 24).fill(INK);
    g.rect(14, 26, 44, 6).fill(INK);
    g.rect(22, 20, 28, 5).fill(RED);
  }],
  reaper: [64, 76, (g) => {
    g.moveTo(52, 6).lineTo(52, 74).stroke({ color: INK, width: 4, cap: 'round' });
    g.moveTo(52, 6).quadraticCurveTo(30, 2, 18, 18).quadraticCurveTo(34, 10, 52, 14).fill(PAPER).stroke({ color: INK, width: 3 });
    g.poly([32, 14, 50, 34, 54, 74, 10, 74, 14, 34]).fill(INK);
    g.circle(32, 32, 10).fill(PAPER).stroke({ color: INK, width: 3 });
    g.circle(28, 32, 2.5).circle(36, 32, 2.5).fill(RED);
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


export function buildAtlas(app: Application): Record<string, Texture> {
  const g = new Container();
  const frames: Record<string, Rectangle> = {};
  // Rangées de ROW px au plus : une texture trop large dépasse la taille max des GPU mobiles.
  const ROW = 1000;
  let x = 2;
  let y = 2;
  let rowH = 0;
  let maxX = 0;
  for (const [key, [w, hh, draw]] of Object.entries(SPRITES)) {
    if (x + w > ROW) {
      x = 2;
      y += rowH + 4;
      rowH = 0;
    }
    const cell = new Graphics();
    draw(cell);
    cell.x = x;
    cell.y = y;
    g.addChild(cell);
    frames[key] = new Rectangle(x, y, w, hh);
    x += w + 4; // marge : pas de bavure d'un sprite sur son voisin au filtrage
    rowH = Math.max(rowH, hh);
    maxX = Math.max(maxX, x);
  }
  const source = app.renderer.generateTexture({ target: g, frame: new Rectangle(0, 0, maxX, y + rowH + 4), resolution: 2, antialias: true }).source;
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
