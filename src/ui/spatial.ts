export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Navigation à la manette : index de la case la plus proche dans la direction (dx, dy), -1 si aucune.
// Priorité aux cases qui chevauchent la sienne sur l'autre axe (même ligne / même colonne) : la plus proche dans l'axe.
// Sinon : écart dans l'axe + 2 × décalage des centres sur l'autre axe.
export function nearest(boxes: readonly Box[], from: number, dx: number, dy: number): number {
  const r = boxes[from];
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  let best = -1;
  let bestD = Infinity;
  boxes.forEach((q, i) => {
    if (i === from) return;
    const along = dx > 0 ? q.left - r.right : dx < 0 ? r.left - q.right : dy > 0 ? q.top - r.bottom : r.top - q.bottom;
    if (along < -2) return; // pas entièrement de ce côté
    const side = dx ? Math.abs((q.top + q.bottom) / 2 - cy) : Math.abs((q.left + q.right) / 2 - cx);
    const overlap = dx ? q.top < r.bottom && q.bottom > r.top : q.left < r.right && q.right > r.left;
    const d = Math.max(0, along) + (overlap ? side / 2 : 1e6 + 2 * side);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
