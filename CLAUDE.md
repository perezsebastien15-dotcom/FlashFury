# CLAUDE.md — FLASH FURY

## Le projet
Survivors-like en **PixiJS v8** + TypeScript, univers flash tattoo old school. Cible : web (VPS, stack `jeux`, `flashfury.jeux.aurelsea.ovh`) + APK Android (Capacitor) + console/TV à la manette.
**Même architecture que `../NeonRift`** (référence de code : manette, menus, serveur, hub) : logique de jeu pure sans Pixi, boucle à pas fixe 60 Hz, menus HTML par-dessus le canvas, serveur Node sans dépendance (`server/server.mjs`), comptes et sauvegarde en ligne via le **hub des jeux** (`storage/hub.ts`). Phaser, PocketBase et Authelia ont été abandonnés (spec v1.3).
**La référence absolue est `docs/SPEC-FlashFury.md`.** En cas de doute, la spec gagne. Si la spec est floue ou contradictoire, demande au lieu d'inventer.

## Façon de bosser
- **Une phase à la fois** (spec §16). Pas d'anticipation des phases suivantes.
- À la fin de chaque phase : le jeu se lance, c'est jouable, `npm run build` et `npm run lint` passent, puis commit.
- Commits courts au format Conventional Commits (`feat:`, `fix:`, `perf:`, `chore:`).
- À la fin de chaque phase, mettre à jour `docs/PROGRESS.md` : ce qui est fait, ce qui reste, problèmes connus, comment tester.
- Faire au plus simple. Pas d'abstraction « au cas où », pas de lib ajoutée sans raison claire (la mentionner dans PROGRESS.md).

## Règles techniques non négociables
- **Data-driven** : aucune stat, aucun texte de jeu en dur dans le code. Tout passe par `src/data/*.json` et `src/i18n/fr.json`.
- **Pooling** de toutes les entités nombreuses (ennemis, projectiles, gouttes d'XP, chiffres de dégâts, particules). Aucun `new` / `destroy` dans la boucle de jeu.
- **Collisions via la grille spatiale** (`game/systems/SpatialHash`, comme NeonRift). Pas de physique.
- **Un seul atlas** de textures.
- **Le timer de jeu ne se base pas sur le temps réel** : il se met en pause avec le jeu (level up, pause, arrière-plan).
- **Delta time** partout : le jeu doit tourner à la même vitesse à 30, 60 ou 120 Hz.
- TypeScript `strict`. Pas de `any` sauf justification en commentaire.
- **Sauvegarde** uniquement via `storage/save.ts` (jamais `localStorage` en direct). Le jeu écrit toujours en local d'abord ; `storage/hub.ts` pousse vers le hub. Le jeu doit rester 100 % jouable sans réseau. Tout ce qui est lu (disque, hub) passe par la lecture défensive de `storage/schema.ts`.
- **Règles de fusion** des sauvegardes dans `storage/merge.ts`, fonction pure, testée à fond (union / max / plus récent, cf. spec §13).
- **Durée de run** jamais en dur : lue depuis `maps.json`. Timings de vagues et de boss en % de la durée.
- **Entrées** : manette = `input/Gamepad.ts` (actions logiques réglables, jamais un index de bouton en dur dans le jeu) ; tactile + clavier = `input/TouchControls.ts` (phase 2). Le gameplay ne lit qu'un objet `Input` rempli par ces deux-là. Chaque nouvel écran doit être **navigable à la manette** (`Menu.nav` + `ui/spatial.ts`, onglets LB/RB) : c'est un critère de fin de phase.
- **Auth** : jamais de mot de passe géré par le jeu. Sur le VPS, session du hub (cookie) ; sans hub (dev, APK) : invité. Le jeu ne touche pas au VPS : déploiement via le skill `deploiement-vps`, et l'ajout au hub (`HORS_LAUNCHER`, `JEUX`) se fait dans `../Hub` et la stack.

## Perfs
Objectif : 60 fps avec 500 ennemis + 300 projectiles sur un Android milieu de gamme.
Dès la phase 2, un mode stress (`?stress=500` dans l'URL, ou `T` avec le compteur FPS comme NeonRift) fait apparaître N ennemis factices. Vérifie les fps avant d'avancer.

## DA
- Palette stricte : `#141414` `#C8102E` `#2E7D32` `#E0A526` `#1F4E79` `#F2E6CC` `#E8B48A`.
- Contours noirs épais, aplats, ombrage en dotwork/hachures, banderoles pour les textes.
- Sprites générés en SVG dans `assets/svg/`, puis rasterisés par `scripts/build-atlas.ts`.
- Un PNG dans `assets/custom/` avec la même clé **écrase** le sprite généré. Ne jamais toucher à `assets/custom/` : ce sont les dessins de Seb.
- Pas de personnages, logos ou motifs reconnaissables d'une œuvre existante. Tout est original.

## Tests
Tests unitaires (Vitest) pour la logique pure : courbe d'XP, tirage des level up, conditions d'évolution, WaveDirector, navigation spatiale des menus, lecture, migration et **fusion** de sauvegarde. Pas besoin de tester le rendu.
`npm run lint` = `tsc --noEmit` (strict + variables inutilisées), pas d'ESLint : comme NeonRift.

## Déploiement
- `Dockerfile` multi-stage (node:22-alpine build → node:22-alpine + `server/server.mjs`), port 8080, volume `/data`. Variable d'exécution : `HUB_URL` (vide = invité).
- Mise en ligne via le skill **`deploiement-vps`** (registre `jo.aurelsea.ovh`, dépôt `Sebinfo/stacks`), comme NeonRift. Git local seulement : jamais de push sans demande.
- APK : workflows GitHub de NeonRift à reprendre en phase 9.
- Ne jamais committer de keystore ni de secret.

## Communication
Seb est chef de projet, ancien dev, pas expert en infra. Explications courtes, sans jargon inutile. Quand une décision technique a un impact (perf, DA, périmètre), la signaler avant de la prendre.
