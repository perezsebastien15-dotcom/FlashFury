// Particularités des maps (spec §9), pures : partagées par la logique (Game) et le rendu (Scene).

// Bayou : mares d'eau profonde, une au plus par case de `cell`, placées par hachage (même carte à chaque run,
// rien à stocker). Le rayon tient dans la case : une seule case à tester.
export interface Water {
  cell: number;
  chance: number;
  radius: number;
  slow: number; // multiplicateur de vitesse du joueur dans l'eau
}

function hash(x: number, y: number, k: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(k, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Centre de la mare de la case (cx, cy), ou null.
export function waterPool(w: Water, cx: number, cy: number): [number, number] | null {
  if ((cx | cy) === 0 || hash(cx, cy, 1) >= w.chance) return null; // case de départ toujours sèche
  const m = w.cell / 2 - w.radius;
  return [(cx + 0.5) * w.cell + (hash(cx, cy, 2) - 0.5) * 2 * m, (cy + 0.5) * w.cell + (hash(cx, cy, 3) - 0.5) * 2 * m];
}

export function inWater(w: Water, x: number, y: number) {
  const c = waterPool(w, Math.floor(x / w.cell), Math.floor(y / w.cell));
  return !!c && (x - c[0]) ** 2 + (y - c[1]) ** 2 < w.radius ** 2;
}

// Cimetière : la brume tombe par vagues. t = fraction du run ; 0 = dégagé, 1 = brume pleine (fondu sur un quart de vague).
export interface Fog {
  every: number;
  length: number;
  radius: number; // rayon de visibilité sous la brume (unités monde)
}
export function fogLevel(f: Fog, t: number) {
  const into = (t % f.every) - (f.every - f.length); // < 0 : pas de brume
  if (into < 0) return 0;
  const edge = f.length / 4;
  return Math.min(1, into / edge, (f.length - into) / edge);
}

// Décor dessiné (spec §9) : un objet au plus par case, placé et choisi par hachage ; aucune collision.
export interface Decor {
  cell: number;
  chance: number;
  sprites: string[];
}
export function decorAt(d: Decor, cx: number, cy: number): [number, number, string] | null {
  if ((cx | cy) === 0 || hash(cx, cy, 7) >= d.chance) return null;
  return [(cx + 0.15 + hash(cx, cy, 8) * 0.7) * d.cell, (cy + 0.15 + hash(cx, cy, 9) * 0.7) * d.cell, d.sprites[Math.floor(hash(cx, cy, 10) * d.sprites.length)]];
}
