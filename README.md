# FLASH FURY

Survivors-like (façon Vampire Survivors) dans un univers **flash tattoo old school**.
Tu bouges, ça tire tout seul, tu choisis tes upgrades, tu survis 20 minutes. Ensuite la Faucheuse arrive.

- **Web** : sur le VPS (`flashfury.jeux.aurelsea.ovh`), accessible depuis le **hub des jeux** avec ton compte du hub
- **Console / TV** : jouable à la manette (détection automatique, menus 100 % manette)
- **Android** : APK (Capacitor), en invité
- **Jouable hors ligne** : sauvegarde locale d'abord, puis sur ton compte du hub
- Même architecture que **NeonRift** (PixiJS, serveur Node maison, hub)

La spec complète est dans [`docs/SPEC-FlashFury.md`](docs/SPEC-FlashFury.md), l'avancement dans [`docs/PROGRESS.md`](docs/PROGRESS.md).

## Stack

PixiJS v8 · TypeScript · Vite · Capacitor · Node (serveur sans dépendance) · hub des jeux · Docker

## Commandes

| But | Commande |
|---|---|
| Install | `npm install` |
| Dev navigateur (hot reload, accessible sur le LAN) | `npm run dev` |
| Build (typecheck + bundle dans `dist/`) | `npm run build` |
| Vérifier le code | `npm run lint` |
| Tests (logique pure, Vitest) | `npm test` |
| Build + serveur de prod en local (port 8080) | `npm run serve` |

Le serveur lit `PORT`, `DIST`, `DATA_DIR` et `HUB_URL`. Sans `HUB_URL`, on joue en invité.

## APK (téléphone)

Chaque PR et chaque push sur `main` compile un APK debug (`.github/workflows/android.yml`).
GitHub → onglet **Actions** → dernier run vert → artefact `flashfury-debug-apk` (un zip) → extraire → installer l'APK (autoriser les sources inconnues). Gardé 14 jours.
Tous les APK debug sont signés avec la même clé de test (`android/app/debug.keystore`, pas un secret) : un nouvel APK s'installe par-dessus l'ancien.
En local (Android Studio) : `npm run android:run`.

## Déploiement

Comme NeonRift : image Docker poussée sur le registre du VPS, service `flashfury` dans la stack `jeux` (skill `deploiement-vps`).
Pour que le jeu apparaisse sur le hub : ajouter `flashfury` à `HORS_LAUNCHER` dans `Hub/server.mjs` et à la variable `JEUX` du service `hub`.

## Manette

Détectée automatiquement (USB ou Bluetooth). Si rien ne se passe, appuie sur un bouton : certains navigateurs ne la voient qu'après un premier appui.
Stick ou croix = déplacement / menus · A = valider · B = retour · Start = pause · X = relancer · Y = bannir · LB / RB = onglets · Select = plein écran.
Manette exotique : **Réglages → Manette**, choisir l'action puis appuyer sur le bouton voulu.
Sur Xbox (Edge) : maintenir le bouton Menu ≡ → « Utiliser les commandes de jeu ».

## Remplacer les sprites par mes dessins

(à partir de la phase 8) déposer `assets/custom/<clé>.png` ; la clé est dans `src/data/sprites.json`.
Garder la palette : `#141414` `#C8102E` `#2E7D32` `#E0A526` `#1F4E79` `#F2E6CC` `#E8B48A`
