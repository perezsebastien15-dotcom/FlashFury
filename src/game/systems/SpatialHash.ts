// Grille uniforme + listes chaînées dans des Int32Array : reconstruite à chaque pas, zéro allocation (reprise de NeonRift).
// Carte infinie : la grille couvre une fenêtre centrée sur le joueur ; ce qui en sort est rangé dans les cases du bord.
// Un élément est rangé dans la cellule de son centre : la requête doit élargir son rayon du rayon max des éléments.
export class SpatialHash {
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  private ox = 0; // coin haut-gauche de la fenêtre, en coordonnées monde
  private oy = 0;

  constructor(private readonly cols: number, private readonly rows: number, private readonly cell: number, maxItems: number) {
    this.head = new Int32Array(cols * rows).fill(-1);
    this.next = new Int32Array(maxItems);
  }

  // Recentre la fenêtre sur (x, y) et la vide.
  reset(x: number, y: number) {
    this.ox = x - (this.cols * this.cell) / 2;
    this.oy = y - (this.rows * this.cell) / 2;
    this.head.fill(-1);
  }

  insert(id: number, x: number, y: number) {
    const c = this.row(y) * this.cols + this.col(x);
    this.next[id] = this.head[c];
    this.head[c] = id;
  }

  // Remplit out avec les ids des cellules touchées par le carré [x±r, y±r]. Retourne le nombre trouvé.
  query(x: number, y: number, r: number, out: Int32Array): number {
    let n = 0;
    const c0 = this.col(x - r);
    const c1 = this.col(x + r);
    const r1 = this.row(y + r);
    for (let row = this.row(y - r); row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        for (let id = this.head[row * this.cols + col]; id !== -1 && n < out.length; id = this.next[id]) out[n++] = id;
      }
    }
    return n;
  }

  private col(x: number) {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.ox) / this.cell)));
  }

  private row(y: number) {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.oy) / this.cell)));
  }
}
