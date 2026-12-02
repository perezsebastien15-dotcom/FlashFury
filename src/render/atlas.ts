import { Assets, type Application, ColorMatrixFilter, Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import CHARACTERS from '../data/characters.json';
import ENEMIES from '../data/enemies.json';

// Un seul atlas de textures, dessiné au démarrage : tous les sprites partagent la même source, ce qui permet à un
// ParticleContainer de les afficher en un seul appel de dessin. Sources, de la plus forte à la plus faible :
// 1. assets/custom/<clé>.png : les dessins de Seb, ils écrasent le sprite généré de même clé ;
// 2. assets/svg/<clé>.svg : sprites dessinés en SVG (width/height = taille du sprite, viewBox = repère du dessin) ;
// 3. ici : persos (gabarit SVG paramétré) et effets (auras, zones, gouttes) dessinés en code.
// Le SVG est rastérisé par le parseur de Pixi au lancement plutôt que par un script de build : aucune dépendance en plus.
const INK = 0x141414;
const RED = 0xc8102e;
const PAPER = 0xf2e6cc;
const NAVY = 0x1f4e79;
const GREEN = 0x2e7d32;
const GOLD = 0xe0a526;
const C = { ink: '#141414', red: '#c8102e', green: '#2e7d32', gold: '#e0a526', navy: '#1f4e79', paper: '#f2e6cc', skin: '#e8b48a' };

const SVGS = import.meta.glob('../../assets/svg/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const CUSTOM = import.meta.glob('../../assets/custom/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const keyOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.'));

type Draw = (g: Graphics) => void;
type Entry = { w: number; h: number; make: () => Container };

// SVG → sprite : réduit du viewBox à width × height. La réduction (scaleTransform) ne touche pas l'épaisseur des
// traits : on la fait sur le texte.
function svgEntry(src: string): Entry {
  const num = (a: string) => Number(src.match(new RegExp(`\\s${a}="([\\d.]+)"`))?.[1] ?? 0);
  const [w, h] = [num('width'), num('height')];
  const vb = src.match(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) [\d.]+"/);
  const k = vb ? w / Number(vb[1]) : 1;
  const body = k === 1 ? src : src.replace(/stroke-width="([\d.]+)"/g, (_, v) => `stroke-width="${Number(v) * k}"`);
  return { w, h, make: () => new Graphics().scaleTransform(k).svg(body) };
}
const codeEntry = ([w, h, draw]: [number, number, Draw]): Entry => ({ w, h, make: () => { const g = new Graphics(); draw(g); return g; } });

// ---- Persos : chibi flash découpé en pantin (planche de styles validée par Seb), un gabarit pour les 6. ----
// [pièce, x, y de l'articulation sur 100, sens du balancement] ; ordre = ordre d'affichage. Sprite 48×48.
export const RIG = [['lb', 45.5, 70, 1], ['lf', 54.5, 70, -1], ['ab', 37, 57, -1], ['bd', 50, 50, 0], ['af', 63, 57, 1]] as const;
export const RIG_SCALE = 0.48;
type RigPart = (typeof RIG)[number][0];
// 'none' : pièce absente (col, foulard).
type Pal = { line: string; lw: number; shirt: string; collar: string; stripe: string; legs: string; band: string; cap: string; skin: string; scarf: string; shoe: string; cheek: string; hair: string; sleeve?: string; glove?: string };
type Look = { pal: Partial<Pal>; hat: (p: Pal, o: string) => string; face?: (p: Pal, o: string) => string; body?: (p: Pal, o: string) => string; torso?: (p: Pal, o: string) => string; mustache?: boolean };
const BASE: Pal = { line: C.ink, lw: 4.5, shirt: C.paper, collar: C.navy, stripe: C.paper, legs: C.navy, band: C.navy, cap: C.paper, skin: C.skin, scarf: C.red, shoe: C.ink, cheek: C.red, hair: C.ink };
const LOOKS: Record<keyof typeof CHARACTERS, Look> = {
  marin: {
    pal: {},
    mustache: true,
    hat: (p, o) => `<path d="M31 25.5Q34 11 50 10Q65 11 67 23.5Q50 19 31 25.5Z" fill="${p.cap}" ${o}/><path d="M28.5 26Q50 18.5 70.5 23.5L71 28.5Q50 23.5 29 31Z" fill="${p.cap}" ${o}/>`,
  },
  // Pin-up glamour années 40 (archétype, pas un perso existant) : rousse à la mèche sur l'œil, fourreau vert pailleté.
  pinup: {
    pal: { shirt: C.skin, sleeve: C.skin, glove: C.paper, legs: C.skin, collar: 'none', scarf: 'none', shoe: C.red, hair: C.red, cheek: C.red, band: C.green, stripe: C.gold },
    torso: (p, o) => `<path d="M36 57Q50 50 64 57L62 61H38Z" fill="${p.skin}" ${o}/>` +
      `<path d="M38 59Q44 55 50 59.5Q56 55 62 59Q61 64 57 68Q63 77 66 88Q50 92 34 88Q37 77 43 68Q39 64 38 59Z" fill="${p.band}" ${o}/>` +
      `<path d="M55 73L61 88H55.5Z" fill="${p.skin}" stroke="${p.line}" stroke-width="2" stroke-linejoin="round"/>` +
      `<g fill="${p.stripe}"><circle cx="45" cy="62" r="1"/><circle cx="54" cy="63" r="1"/><circle cx="49" cy="70" r="1"/><circle cx="43" cy="78" r="1"/><circle cx="50" cy="82" r="1"/><circle cx="40" cy="85" r="1"/><circle cx="58" cy="66" r="1"/><circle cx="47" cy="75" r="1"/></g>`,
    hat: (p, o) => `<path d="M31 61Q22 58 25 50Q19 44 24 37Q20 28 28 22Q30 13 40 12Q47 6 57 9Q67 8 69 15Q75 19 71 26Q66 20 58 21Q54 26 55 31Q56 38 49 43Q46 46 45 50Q47 56 42 58Q40 64 34 63Q32 64 31 61Z" fill="${p.hair}" ${o}/>` +
      `<path d="M36 19Q44 14 53 15M29 31Q27 38 31 44M33 48Q32 54 37 57M47 24Q49 32 44 40M40 30Q42 26 46 24" stroke="${p.line}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
    face: (p) => `<path d="M54 44.5Q57 42 59.5 43.5Q62 42 64 44.5Q61 48 59 47.5Q56 48 54 44.5Z" fill="${C.red}" stroke="${p.line}" stroke-width="1.4" stroke-linejoin="round"/><path d="M54.5 44.6Q59 45.5 63.5 44.6" stroke="${p.line}" stroke-width="0.8" fill="none"/>` +
      `<path d="M57.5 32Q61 30.5 64.5 32.5M64 32L66.5 30M63 31.2L64.6 29" stroke="${p.line}" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="66" cy="44" r="0.8" fill="${p.line}"/>`,
  },
  biker: {
    pal: { shirt: C.ink, collar: C.ink, stripe: C.gold, band: C.ink, scarf: 'none', cap: C.red, legs: C.navy },
    hat: (p, o) => `<path d="M31 28Q32 12 50 11Q68 12 69 28Q50 22 31 28Z" fill="${p.cap}" ${o}/><path d="M32 26L23 30L25 35L33 29Z" fill="${p.cap}" ${o}/><circle cx="42" cy="18" r="1.3" fill="${C.paper}"/><circle cx="56" cy="16" r="1.3" fill="${C.paper}"/>`,
    face: (p) => `<path d="M38 41Q50 57 66 43Q64 53 52 54Q41 53 38 41Z" fill="${p.hair}"/><path d="M48 31H66V36Q57 38 48 36Z" fill="${p.line}"/>`,
  },
  tatoueur: {
    pal: { collar: 'none', scarf: 'none', legs: C.ink, band: C.ink, cap: C.red },
    mustache: true,
    hat: (p, o) => `<path d="M31 26Q33 11 50 10Q66 11 68 25Q50 20 31 26Z" fill="${p.cap}" ${o}/><path d="M34 24L21 27L23 32L36 28Z" fill="${p.cap}" ${o}/>`,
    body: (p, o) => `<path d="M41 58H59V77H41Z" fill="${p.line}" ${o}/><path d="M43 58L39 53M57 58L61 53" stroke="${p.line}" stroke-width="2.5"/><circle cx="50" cy="66" r="2.5" fill="${p.cheek}"/>`,
  },
  sorciere: {
    pal: { shirt: C.green, collar: C.gold, stripe: C.red, legs: C.green, band: C.green, cap: C.ink, scarf: 'none' },
    hat: (p, o) => `<path d="M30 30Q26 46 32 52M70 30Q74 46 68 52" fill="none" stroke="${p.hair}" stroke-width="5"/><rect x="38" y="1" width="24" height="23" fill="${p.cap}" ${o}/><rect x="38" y="17" width="24" height="5" fill="${C.gold}"/>` +
      `<path d="M26 26Q50 18 74 26L73 30Q50 23 27 30Z" fill="${p.cap}" ${o}/><path d="M60 16Q70 2 74 8Q68 10 62 20Z" fill="${C.green}" stroke="${p.line}" stroke-width="1.5"/>`,
    face: (p) => `<circle cx="52.5" cy="34.5" r="4.6" fill="${p.line}"/><circle cx="61" cy="34.5" r="4.6" fill="${p.line}"/><circle cx="52.5" cy="34.5" r="1.4" fill="${C.paper}"/><circle cx="61" cy="34.5" r="1.4" fill="${C.paper}"/><path d="M52 45H64M55 43V47M58 43V47M61 43V47" stroke="${p.line}" stroke-width="1.3"/>`,
  },
  prisonnier: {
    pal: { collar: 'none', scarf: 'none', legs: C.paper, band: C.paper, cap: C.paper },
    hat: (p, o) => `<path d="M32 25Q33 13 50 12Q67 13 68 25Z" fill="${p.cap}" ${o}/><path d="M36 16H64M33 21H67" stroke="${p.line}" stroke-width="3"/>`,
    face: (p) => `<circle cx="47" cy="44" r="0.9" fill="${p.line}"/><circle cx="52" cy="47" r="0.9" fill="${p.line}"/><circle cx="58" cy="46" r="0.9" fill="${p.line}"/><circle cx="63" cy="44" r="0.9" fill="${p.line}"/><path d="M55 44H62" stroke="${p.line}" stroke-width="1.6"/>`,
    body: (p) => `<path d="M36 59H64M35 64H65M36 69H64M37 73H63" stroke="${p.line}" stroke-width="2.4"/>`,
  },
};
// Contour écusson : la même pièce, toute d'une couleur, en trait large (encre puis papier par-dessus).
const mono = (p: Pal, c: string, lw: number): Pal => ({ ...(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === 'none' ? v : c])) as unknown as Pal), lw });
function charSvg(look: Look, p: Pal): Record<RigPart, string> {
  const o = `stroke="${p.line}" stroke-width="${p.lw}" stroke-linejoin="round" stroke-linecap="round"`;
  const d = (w: number) => `stroke="${p.line}" stroke-width="${p.lw * w}" stroke-linecap="round" fill="none"`;
  const has = (c: string) => c !== 'none';
  const stripes = look.body === LOOKS.prisonnier.body ? `<path d="M40 76H50M50 81H60" stroke="${p.line}" stroke-width="2"/>` : '';
  return {
    lb: `<path d="M41 69L38 87H51L50 69Z" fill="${p.legs}" ${o}/><ellipse cx="43.5" cy="89" rx="8" ry="3.6" fill="${p.shoe}" ${o}/>${stripes}`,
    lf: `<path d="M50 69L49 87H62L59 69Z" fill="${p.legs}" ${o}/><ellipse cx="57" cy="89" rx="8" ry="3.6" fill="${p.shoe}" ${o}/>`,
    ab: `<path d="M37 55Q30 58 29.5 66L35 67Q36 61 39 58Z" fill="${p.sleeve ?? p.shirt}" ${o}/><path d="M29.5 66L29 72H35V67Z" fill="${p.glove ?? p.skin}" ${o}/><circle cx="32" cy="74.5" r="4" fill="${p.glove ?? p.skin}" ${o}/>`,
    bd: (look.torso ? look.torso(p, o) : `<path d="M35 55Q34 70 37 75H63Q66 70 65 55Q50 49 35 55Z" fill="${p.shirt}" ${o}/><path d="M37 68H63V76H37Z" fill="${p.band}" ${o}/>`) +
      (look.body ? look.body(p, o) : '') +
      (has(p.collar) ? `<path d="M37 53L50 65L63 53L58 50.5L50 58L42 50.5Z" fill="${p.collar}" ${o}/><path d="M40 53.5L50 62.5L60 53.5" stroke="${p.stripe}" stroke-width="1.6" fill="none"/>` : '') +
      (has(p.scarf) ? `<path d="M48.5 63L45.5 71L50 69Z" fill="${p.scarf}" ${o}/><path d="M51.5 63L54.5 71L50 69Z" fill="${p.scarf}" ${o}/><path d="M45.5 59H54.5L50 64Z" fill="${p.scarf}" ${o}/>` : '') +
      `<circle cx="33.5" cy="35" r="4.5" fill="${p.skin}" ${o}/><circle cx="50" cy="33" r="19" fill="${p.skin}" ${o}/>` +
      `<path d="M48 29.8L55 28.6M58.5 28.6L64.5 30" ${d(0.8)}/><circle cx="52.5" cy="34.5" r="2.4" fill="${p.line}"/><circle cx="61" cy="34.5" r="2.4" fill="${p.line}"/>` +
      `<path d="M58 36Q61.5 40 57 41" ${d(0.55)}/><circle cx="64" cy="40" r="2.6" fill="${p.cheek}" opacity="0.45"/>` +
      (look.mustache ? `<path d="M47 46Q43 46 42.5 42Q46 44.5 50 43.5Q55 41 57 43Q59 41 64 43.5Q67.5 44.5 70 41.5Q69.5 46 64.5 46.5Q59.5 46.5 57 45Q54 47 47 46Z" fill="${p.line}"/>` : '') +
      (look.face ? look.face(p, o) : '') +
      look.hat(p, o),
    af: `<path d="M63 55Q70 57 70.5 65L65 66Q64 61 61 58Z" fill="${p.sleeve ?? p.shirt}" ${o}/><path d="M65 66L70.5 65L71 72H65.5Z" fill="${p.glove ?? p.skin}" ${o}/><circle cx="68.5" cy="74.5" r="4.2" fill="${p.glove ?? p.skin}" ${o}/><circle cx="68" cy="68.8" r="1.3" fill="${C.red}"/>`,
  };
}
const rigSvg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 100 100">${inner}</svg>`;
// <perso>_<pièce>_o : contour écusson de la pièce (affiché sous toutes les pièces) ; <perso>_<pièce> : la pièce.
const CHARACTER_SPRITES: Record<string, Entry> = {};
for (const [id, look] of Object.entries(LOOKS)) {
  const p = { ...BASE, ...look.pal } as Pal;
  const [fill, ink, paper] = [charSvg(look, p), charSvg(look, mono(p, C.ink, 15)), charSvg(look, mono(p, C.paper, 10))];
  for (const [part] of RIG) {
    CHARACTER_SPRITES[`${id}_${part}_o`] = svgEntry(rigSvg(ink[part] + paper[part]));
    CHARACTER_SPRITES[`${id}_${part}`] = svgEntry(rigSvg(fill[part]));
  }
}

// ---- Effets dessinés en code (zones, auras, gouttes d'encre) ----
const FX: Record<string, [number, number, Draw]> = {
  aura: [64, 64, (g) => {
    g.circle(32, 32, 30).fill({ color: RED, alpha: 0.12 }).stroke({ color: RED, width: 2, alpha: 0.5 });
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      g.poly([32 + Math.cos(a - 0.1) * 28, 32 + Math.sin(a - 0.1) * 28, 32 + Math.cos(a) * 31.5, 32 + Math.sin(a) * 31.5, 32 + Math.cos(a + 0.1) * 28, 32 + Math.sin(a + 0.1) * 28]);
    }
    g.fill({ color: GREEN, alpha: 0.8 });
  }],
  puddle: [64, 64, (g) => {
    g.moveTo(32, 3).bezierCurveTo(52, 2, 62, 18, 60, 32).bezierCurveTo(63, 50, 46, 62, 30, 60).bezierCurveTo(12, 63, 1, 48, 4, 32).bezierCurveTo(2, 14, 14, 4, 32, 3);
    g.fill({ color: INK, alpha: 0.55 });
    g.circle(22, 22, 4).circle(40, 42, 3).fill({ color: NAVY, alpha: 0.6 });
  }],
  // Sol en feu (Chaîne de l'enfer) : zone posée, mise à l'échelle de son rayon comme les flaques.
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
  warn: [64, 64, (g) => {
    g.circle(32, 32, 30).fill({ color: RED, alpha: 0.22 }).stroke({ color: RED, width: 3 });
    g.circle(32, 32, 20).stroke({ color: RED, width: 2, alpha: 0.6 });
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

// Sprites qui clignotent en blanc quand ils sont touchés (spec §11) : <clé>_hit, silhouette blanche de chaque ennemi.
const WHITE = new ColorMatrixFilter();
WHITE.matrix = [0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0];
const HIT_KEYS = new Set(Object.values(ENEMIES).map((e) => e.sprite));

export async function buildAtlas(app: Application): Promise<Record<string, Texture>> {
  const entries: Record<string, Entry> = { ...CHARACTER_SPRITES };
  for (const [k, v] of Object.entries(FX)) entries[k] = codeEntry(v);
  for (const [path, src] of Object.entries(SVGS)) entries[keyOf(path)] = svgEntry(src);
  // PNG de Seb : prend la case du sprite généré (taille gardée, image centrée et ajustée), sinon sa taille propre.
  for (const [path, url] of Object.entries(CUSTOM)) {
    try {
      const tex = await Assets.load<Texture>(url);
      const key = keyOf(path);
      const [w, h] = entries[key] ? [entries[key].w, entries[key].h] : [tex.width, tex.height];
      entries[key] = { w, h, make: () => {
        const s = new Sprite(tex);
        const k = Math.min(w / tex.width, h / tex.height);
        s.scale.set(k);
        s.position.set((w - tex.width * k) / 2, (h - tex.height * k) / 2);
        return s;
      } };
    } catch {
      // image illisible : on garde le sprite généré
    }
  }
  for (const k of HIT_KEYS) if (entries[k]) entries[`${k}_hit`] = { ...entries[k], make: () => Object.assign(entries[k].make(), { filters: [WHITE] }) };

  const root = new Container();
  const frames: Record<string, Rectangle> = {};
  // Rangées de ROW px au plus : une texture trop large dépasse la taille max des GPU mobiles.
  const ROW = 1000;
  let [x, y, rowH, maxX] = [2, 2, 0, 0];
  for (const [key, { w, h, make }] of Object.entries(entries)) {
    if (x + w > ROW) {
      x = 2;
      y += rowH + 4;
      rowH = 0;
    }
    const cell = new Container();
    cell.addChild(make());
    cell.position.set(x, y);
    root.addChild(cell);
    frames[key] = new Rectangle(x, y, w, h);
    x += w + 4; // marge : pas de bavure d'un sprite sur son voisin au filtrage
    rowH = Math.max(rowH, h);
    maxX = Math.max(maxX, x);
  }
  const source = app.renderer.generateTexture({ target: root, frame: new Rectangle(0, 0, maxX, y + rowH + 4), resolution: 2, antialias: true }).source;
  root.destroy({ children: true });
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
