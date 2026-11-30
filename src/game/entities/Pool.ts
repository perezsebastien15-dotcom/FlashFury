// Pool en structure de tableaux (Float32Array) : zéro allocation dans la boucle de jeu.
// Chaque champ est un tableau de taille max ; suppression par swap avec le dernier vivant.
export class Pool<K extends string> {
  count = 0;
  readonly f: Record<K, Float32Array>;
  private readonly keys: K[];

  constructor(readonly max: number, keys: readonly K[]) {
    this.keys = [...keys];
    this.f = Object.fromEntries(keys.map((k) => [k, new Float32Array(max)])) as Record<K, Float32Array>;
  }

  // Nouvel élément (champs à remplir par l'appelant), ou -1 si le pool est plein.
  add(): number {
    return this.count === this.max ? -1 : this.count++;
  }

  // Swap avec le dernier : en itérant, parcourir à l'envers (ou refaire l'index i).
  kill(i: number) {
    const l = --this.count;
    for (const k of this.keys) this.f[k][i] = this.f[k][l];
  }
}
