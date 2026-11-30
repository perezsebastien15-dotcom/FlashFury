import { describe, expect, it } from 'vitest';
import { nearest } from '../src/ui/spatial';

const box = (left: number, top: number, w = 100, h = 30) => ({ left, top, right: left + w, bottom: top + h });

describe('navigation spatiale', () => {
  // Deux colonnes de réglages : un curseur large à gauche, une case à cocher étroite au bout de la ligne.
  const grid = [box(0, 0, 160), box(400, 0, 24), box(140, 40, 24), box(400, 40, 160), box(200, 100, 120)];

  it('reste dans sa colonne en descendant', () => {
    expect(nearest(grid, 0, 0, 1)).toBe(2);
    expect(nearest(grid, 1, 0, 1)).toBe(3);
  });

  it('passe à la colonne voisine sur la même ligne', () => {
    expect(nearest(grid, 2, 1, 0)).toBe(3);
    expect(nearest(grid, 3, -1, 0)).toBe(2);
  });

  it('rien dans cette direction : -1', () => {
    expect(nearest(grid, 0, 0, -1)).toBe(-1);
    expect(nearest(grid, 4, 0, 1)).toBe(-1);
  });
});
