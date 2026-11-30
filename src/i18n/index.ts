import fr from './fr.json';

// Textes du jeu : tous dans fr.json (une seule langue en V1).
export type TextKey = keyof typeof fr;
export const t = (key: TextKey) => fr[key];
