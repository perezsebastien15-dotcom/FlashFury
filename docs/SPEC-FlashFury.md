# SPEC — FLASH FURY
*Survivors-like (Vampire Survivors) — univers flash tattoo old school*
Version 1.3 — Cible : Web (VPS) + APK Android (Capacitor) + console/TV avec manette — comptes via le **hub des jeux** du VPS

> **v1.3 (2026-11-30)** : même architecture que **NeonRift** — PixiJS au lieu de Phaser, serveur Node maison (`server/server.mjs`), comptes et sauvegarde en ligne via le **hub** (`jeux.aurelsea.ovh`) au lieu d'Authelia + PocketBase, menus HTML navigables à la manette repris de NeonRift. Le gameplay ne change pas.

---

## 0. Pitch

Un tatoueur maudit s'est fait voler ses flashs. Les motifs prennent vie et déferlent par vagues : crânes, serpents, démons, panthères. Le joueur se déplace, ses armes tirent toutes seules, il ramasse l'encre des ennemis vaincus et choisit ses upgrades à chaque niveau. Survivre jusqu'à la fin du chrono (20 min par défaut, réglable par map). Au gong, la Faucheuse débarque et met fin au run.

**Boucle** : bouger → tuer en auto → ramasser l'XP (gouttes d'encre) → level up → choisir 1 upgrade parmi 3 → survivre → or → déblocages permanents → recommencer.

---

## 1. Stack technique

| Élément | Choix | Pourquoi |
|---|---|---|
| Moteur | **PixiJS v8** + **TypeScript** | Même socle que NeonRift : rendu WebGL rapide sur mobile, logique de jeu pure (sans Pixi), boucle à pas fixe 60 Hz |
| Build | **Vite** | Build rapide, HMR |
| APK | **Capacitor** (Android) | Même code web emballé, accès Preferences/Haptics |
| Déploiement web | **Dockerfile** (build Vite → `node:22-alpine` + `server/server.mjs`, sans dépendance) | Comme NeonRift : sert le jeu, donne l'adresse du hub, relaie le duo en ligne (WebSocket) |
| Sauvegarde locale | `localStorage` (web) / `@capacitor/preferences` (APK) via une couche d'abstraction | Jeu jouable hors ligne |
| Identité / connexion | **Hub des jeux** (`HUB_URL`, cookie de session partagé sur `*.jeux.aurelsea.ovh`) | Un seul compte joueur pour tous les jeux du VPS, inscription libre, déjà en place |
| Sauvegarde en ligne | API du hub : `saves/flashfury` (JSON par joueur), `scores/flashfury` | Aucun backend à maintenir côté jeu |
| Manette | **Gamepad API** (`input/Gamepad.ts` repris de NeonRift : actions réglables, affectation manuelle) | Manettes USB / Bluetooth (Xbox, PlayStation, 8BitDo, génériques) |
| Audio | SFX et musique générés en Web Audio (partitions dans `data/music.json`, une piste par map + menus + boss) | Zéro dépendance externe, zéro fichier audio |

**Contraintes** :
- Backend : **serveur Node du jeu** + **hub existant**. Aucune API tierce, aucun abonnement.
- Le jeu reste **jouable hors ligne** : la sauvegarde locale fait foi pendant le jeu, la synchro se fait dès que le réseau revient.
- Pas de pub, pas d'achat in-app, pas de tracking.
- Tout le contenu (armes, ennemis, persos, maps, vagues) est **data-driven en JSON** dans `src/data/`, pour équilibrer sans toucher au code.

---

## 2. Direction artistique — Flash tattoo old school

### Principes
- **Contours noirs épais** (3–4 px à l'échelle 1) sur tous les sprites, aplats de couleur, ombrages en hachures/pointillés (« dotwork »).
- Fond type **papier de flash vieilli** (crème avec texture légère, taches d'encre), sol de la map dessiné dans le même esprit.
- Typo titres : style lettrage tattoo (script/banderole). UI : banderoles, parchemins, cadres à coins ornementés.
- Textes à l'écran dans des **banderoles** (« LEVEL UP », « BOSS », noms des upgrades).

### Palette (stricte, 7 couleurs + variantes)
| Rôle | Hex |
|---|---|
| Encre noire | `#141414` |
| Rouge tattoo | `#C8102E` |
| Vert bouteille | `#2E7D32` |
| Jaune moutarde | `#E0A526` |
| Bleu marine | `#1F4E79` |
| Papier crème | `#F2E6CC` |
| Peau / chair | `#E8B48A` |

### Assets
- V1 : sprites générés en **SVG** par Claude Code, rasterisés en atlas PNG au build (`scripts/build-atlas`).
- Prévoir le **remplacement par mes propres dessins** : chaque sprite est référencé par une clé dans `src/data/sprites.json` ; déposer un PNG du même nom dans `assets/custom/` l'écrase automatiquement.
- Taille de référence : perso 48×48, ennemi standard 32–48, boss 128–192.
- Animations simples : 2–4 frames (marche = rebond + squash/stretch par code pour économiser les frames).

---

## 3. Contrôles

### Mobile (prioritaire)
- **Joystick virtuel flottant** : apparaît là où le pouce touche (moitié gauche OU n'importe où, option dans les réglages).
- Zone morte 10 %, vitesse proportionnelle à l'inclinaison au-delà de 60 %.
- Écran de level up : gros boutons tactiles (≥ 64 px de haut).
- Retour haptique léger : level up, dégâts subis, coffre ouvert (désactivable).
- Orientation : **paysage** verrouillé.

### Desktop
- ZQSD / WASD / flèches. Échap = pause. 1/2/3 = choix d'upgrade.

### Manette (console / TV / PC) — même niveau d'exigence que le tactile
- **Détection automatique** à la connexion/déconnexion (`gamepadconnected` / `gamepaddisconnected`) + scan au démarrage (certains navigateurs n'exposent la manette qu'après un premier appui : afficher « Appuie sur un bouton de ta manette »).
- **Mapping standard** (`mapping === "standard"`) : stick gauche **et** croix directionnelle = déplacement, **A** (Croix) = valider, **B** (Rond) = retour, **Start** = pause, **X** (Carré) = relancer au level up, **Y** (Triangle) = bannir.
- Manettes non standard : mapping de secours + écran **« Configurer la manette »** dans les Réglages (appuie sur le bouton pour…), sauvegardé dans le profil.
- Zone morte du stick : 15 % (réglable).
- **Tous les menus navigables sans toucher l'écran ni la souris** : système de focus (élément sélectionné entouré d'un cadre tattoo animé), navigation stick/croix, A/B. Aucun écran ne doit être bloquant à la manette, y compris la connexion (voir §13).
- **Icônes d'aide contextuelles** : l'UI affiche les boutons du périphérique utilisé en dernier (tactile / clavier / manette Xbox / manette PlayStation), bascule automatique.
- **Vibration** de la manette si supportée (`vibrationActuator`), mêmes événements que l'haptique mobile, désactivable.
- Déconnexion de la manette en plein run → pause automatique.
- **Mode TV** : détecté si manette + grand écran (ou forcé dans les Réglages) → UI agrandie de 25 %, textes lisibles à 3 m, marges de sécurité de 5 % sur les bords (overscan).

---

## 4. Gameplay — Règles du run

- Durée : **`duration` définie par map dans `maps.json`** (20:00 par défaut ; mettre 30:00 pour coller à l'original). À la fin du chrono apparaît **La Faucheuse** (quasi invincible, one-shot) → fin du run. Survivre jusqu'à son arrivée = victoire.
- Les timings de boss et de vagues sont exprimés **en % de la durée** dans les JSON de vagues, pour pouvoir changer la durée sans tout réécrire.
- **Défi caché** (fin de jeu) : avec un build maxé, la Faucheuse peut être tuée (PV énormes) ; une nouvelle apparaît chaque minute, plus forte. La tuer débloque un succès.
- Map **infinie** (tuiles qui se répètent) sauf le Salon (arène fermée).
- Caméra centrée sur le joueur, léger lissage.
- Le joueur a des **PV**, une **vitesse**, une **zone d'aimant**. Pas de bouton d'attaque.
- Ennemis : spawn hors écran (anneau autour de la caméra), vont vers le joueur. Les ennemis trop loin (> 1,5 écran) sont repositionnés devant le joueur au lieu d'être détruits.
- Dégâts de contact avec frames d'invulnérabilité joueur (0,5 s).

### XP & niveaux
- Les ennemis lâchent des **gouttes d'encre** : noire (1–2 XP : menu fretin), verte (3–9), rouge (10+ : costauds, élites, boss, gouttes fusionnées).
- Au-delà de 400 gouttes au sol, fusion automatique des plus éloignées en une grosse goutte (perf).
- Courbe : `xpRequis(n) = 5 + (n-1) * 10` jusqu'au niv. 20, puis `+13` par niveau, puis `+16` après 40.
- **Level up** : pause, 3 choix (4 avec un passif dédié). Contenu possible : nouvelle arme, niveau d'arme, nouveau passif, niveau de passif.
- Inventaire : **6 armes max, 6 passifs max**. Armes niv. max 8, passifs niv. max 5.
- Quand tout est max : choix = « Pièces d'or » ou « Soin ».
- **Relance** (reroll), **Bannir**, **Passer** : quantités limitées, débloquables en méta.

### Drops & objets au sol
- **Coffre** (lâché par élites et boss) : 1, 3 ou 5 upgrades, avec animation de roulette tattoo (aiguilles qui tournent). Si une évolution est possible, le coffre de boss la donne en priorité.
- **Poulet rôti → Cœur sacré** : soin 30 PV.
- **Aimant → Boussole de marin** : attire toute l'XP de la map.
- **Bombe → Flash** : tue tous les ennemis à l'écran (hors boss).
- **Pièces → Doublons** : monnaie méta.
- Objets posés sur la map à intervalles (lanternes/braseros cassables qui lâchent ces objets).

---

## 5. Personnages (6)

| Perso | Arme de départ | Bonus | Déblocage |
|---|---|---|---|
| **Le Marin** | Ancre | +10 % PV max | Dispo |
| **La Pin-up** | Baiser rouge | +10 % zone d'aimant | Dispo |
| **Le Biker** | Chaîne | +10 % vitesse | Survivre 10 min |
| **Le Tatoueur** | Dermographe | +10 % cadence | Atteindre niv. 30 |
| **La Sorcière vaudou** | Poupée maudite | +10 % durée des effets | Battre le boss du Bayou |
| **Le Prisonnier** | Boulet | +15 % dégâts, −10 % vitesse | Tuer 10 000 ennemis (cumul) |

Chaque perso gagne un petit bonus tous les 10 niveaux (défini dans `characters.json`).

---

## 6. Armes (12) + évolutions

Stats de base indicatives (équilibrage en JSON). Chaque niveau améliore dégâts / nombre de projectiles / zone / cadence selon une table par arme.

| # | Arme | Comportement | Évolution (arme niv. 8 + passif) |
|---|---|---|---|
| 1 | **Dermographe** | Rafale d'aiguilles dans la direction du mouvement | + Encre pure → **Machine rotative** (rafale continue perçante) |
| 2 | **Ancre** | Lancée, revient comme un boomerang, perce | + Corde de chanvre → **Ancre du Kraken** (2 ancres + tentacules à l'impact) |
| 3 | **Hirondelles** | Oiseaux à tête chercheuse | + Boussole → **Nuée migratoire** (vol permanent en essaim) |
| 4 | **Rose épineuse** | Aura de dégâts autour du joueur | + Cœur sacré → **Rose éternelle** (aura qui soigne sur kill) |
| 5 | **Dague** | Lancers rapides vers l'ennemi le plus proche | + Fer à cheval → **Dague du destin** (crits garantis, ricochets) |
| 6 | **Éclair** (id `serpent`) | Chaîne d'éclair qui saute entre ennemis | + Venin → **Hydre** (3 chaînes, empoisonne) |
| 7 | **Crâne enflammé** | Orbite autour du joueur | + Bougie noire → **Couronne de crânes** (8 crânes permanents) |
| 8 | **Baiser rouge** | Projectile en cœur qui charme (ralentit) | + Rouge à lèvres → **Baiser fatal** (charmés s'entretuent) |
| 9 | **Chaîne** | Fouet horizontal gauche/droite | + Gant clouté → **Chaîne de l'enfer** (enflamme le sol) |
| 10 | **Poupée maudite** | Marque des ennemis, explosion à leur mort | + Sablier → **Malédiction totale** (marque toute la zone) |
| 11 | **Boulet** | Tourne lentement en grand cercle, énorme knockback | + Plume de corbeau → **Boulet de canon** (2 boulets, onde de choc) |
| 12 | **Flaque d'encre** | Flaques au sol qui ralentissent et brûlent | + Encre pure → **Marée noire** (flaques géantes qui fusionnent) |

**Règle d'évolution** : arme au niveau max + passif requis possédé (n'importe quel niveau) → l'évolution apparaît dans le **prochain coffre d'élite ou de boss**.

---

## 7. Passifs (12)

| Passif | Effet par niveau (5 niv.) |
|---|---|
| Encre pure | +8 % dégâts |
| Corde de chanvre | +10 % zone d'effet |
| Boussole | +20 % zone d'aimant |
| Cœur sacré | +20 % PV max |
| Fer à cheval | +10 % chance / crit |
| Venin | +10 % durée des effets |
| Bougie noire | −8 % temps de recharge |
| Rouge à lèvres | +1 projectile (niv. 2 et 5) |
| Gant clouté | +1 armure |
| Sablier | +10 % durée des projectiles |
| Plume de corbeau | +10 % vitesse de projectile |
| Trèfle | +10 % XP gagnée |

---

## 8. Ennemis

### Standard (data-driven : PV, vitesse, dégâts, XP, sprite)
| Ennemi | Comportement |
|---|---|
| Crâne volant | Fonce en ligne droite, faible |
| Chauve-souris | Rapide, zigzag |
| Serpent | Ondule, résistant |
| Rose sauvage | Immobile, tire une épine |
| Panthère noire | Bondit par à-coups |
| Démon cornu | Lent, très résistant |
| Poignard ailé | Charge en ligne au passage |
| Méduse tatouée | Laisse une traînée d'encre qui ralentit |

### Élites
Version 2× taille, 10× PV, contour doré, lâche un **coffre**.

### Événements de vague
- **Encerclement** : anneau d'ennemis qui se resserre.
- **Ruée** : colonne d'ennemis rapides qui traverse l'écran.
- **Essaim** : 200 chauves-souris d'un coup.

### Boss (1 par map, à 50 % et 75 % du chrono — 10:00 et 15:00 sur 20 min)
| Map | Boss | Pattern |
|---|---|---|
| Le Port | **Le Kraken** | Tentacules qui frappent des zones signalées (cercle d'avertissement 1 s) |
| Le Salon | **Le Tatoueur fou** | Lance des aiguilles en éventail, invoque des flashs |
| Le Cimetière | **La Calavera** | Se téléporte, laisse des tombes qui crachent des squelettes |
| Le Bayou | **Baron du Bayou** | Pluie de poupées, zones de malédiction |

**Toujours** : zone de danger signalée avant chaque attaque de boss. Barre de PV du boss en haut, dans une banderole.

---

## 9. Maps (4)

| Map | Ambiance | Particularité | Déblocage |
|---|---|---|---|
| **Le Port** | Quais, filets, tonneaux, mouettes | Map tuto, infinie | Dispo |
| **Le Salon** | Parquet, fauteuils, flashs aux murs | Arène fermée, ennemis plus denses | Survivre 15 min au Port |
| **Le Cimetière** | Tombes, croix, brume | Brume qui réduit la visibilité par vagues | Battre le Kraken |
| **Le Bayou** | Marais, cyprès, lucioles | Eau profonde qui ralentit le joueur | Battre la Calavera |

Chaque map a son fichier `waves/<map>.json` : liste minute par minute des types d'ennemis, du rythme de spawn, du nombre max simultané et des événements.

### Courbe de difficulté type (Le Port, chrono de 20 min)
- 0–2 min : crânes uniquement, ~30 ennemis à l'écran
- 2–5 : + chauves-souris, ~80
- 5–10 : + serpents, panthères, 1er événement d'encerclement, ~150
- 10:00 : **Boss**
- 10–15 : élites toutes les 90 s, ~250
- 15:00 : **Boss** (version renforcée)
- 15–20 : tout le bestiaire, essaims, ~400
- 20:00 : **La Faucheuse**

---

## 10. Méta-progression

### Monnaie
**Doublons** gagnés pendant le run (drops + bonus de fin selon temps survécu et kills).

### Boutique du Salon (upgrades permanents)
Chaque upgrade a plusieurs rangs, prix croissant (×1,5 par rang) :
Dégâts, PV max, Armure, Récupération (PV/s), Vitesse, Aimant, Chance, Croissance (XP), Cupidité (doublons), Durée, Zone, Cadence, Relances, Bannissements, Passer, Résurrection (1 max).

Option **Remboursement** : récupérer tous les doublons dépensés pour redistribuer.

### Succès (24)
Chaque succès débloque quelque chose : perso, map, arme ajoutée au pool, rang de boutique. Exemples :
- Survivre 5 / 10 / 20 min sur chaque map
- Faire évoluer chaque arme
- Atteindre niv. 50
- Tuer 100 000 ennemis (cumul)
- Finir un run sans prendre de dégâts pendant les 5 premières minutes

### Collection — « Le Book »
Écran façon **book de tatoueur** : chaque arme, passif, ennemi et boss rencontré apparaît comme un flash dessiné. Non rencontré = silhouette noire.

---

## 11. Interface

### Écrans
1. **Connexion** : page du hub (sur le VPS, renvoi automatique si pas de session, retour au jeu ensuite). Hors VPS (APK, dev) : invité.
2. **Titre** : logo FLASH FURY en lettrage tattoo sur banderole, fond papier flash. Pseudo du joueur connecté + état de synchro. Boutons : Jouer, Boutique, Book, Succès, Réglages, Aide.
3. **Sélection perso** → **Sélection map**.
4. **HUD** : barre d'XP en haut (style banderole qui se remplit d'encre), timer au centre, niveau, kills, doublons. Icônes armes/passifs en bas à gauche avec niveau. PV en barre rouge juste sous la barre d'XP.
5. **Level up** : 3 cartes façon flash sur papier, nom en banderole, description courte, badge « NOUVEAU » ou « NIV. X ». Indicateur discret si le choix complète une évolution.
6. **Pause** : stats détaillées, inventaire, reprendre/quitter.
7. **Fin de run** : temps, niveau, kills, dégâts par arme (tableau), doublons gagnés, nouveaux déblocages.
8. **Réglages** : volume musique/SFX, haptique, joystick (fixe/flottant), afficher dégâts (oui/non), qualité (particules réduites), langue (FR uniquement en V1, textes externalisés dans `i18n/fr.json`).

### Feedback (le « juice »)
- Chiffres de dégâts qui pop (désactivables), crits en rouge plus gros.
- Flash blanc sur ennemi touché, petite éclaboussure d'encre à la mort.
- Screen shake léger sur explosion et boss.
- Hit-stop de 50 ms sur kill de boss.

---

## 12. Performances (critique)

**Cible** : 60 fps stables avec **500 ennemis + 300 projectiles** à l'écran sur un Android milieu de gamme (~3 ans).

Obligatoire :
- **Object pooling** pour ennemis, projectiles, gouttes, chiffres de dégâts, particules.
- **Grille spatiale** (spatial hash) pour les collisions — pas de physique Arcade sur chaque ennemi vs chaque projectile.
- Séparation entre ennemis simple (poussée légère via la grille), pas de vraie physique.
- Tout dans **un seul atlas** de textures, pas de textures individuelles.
- Limite de chiffres de dégâts affichés (max 60 simultanés).
- Mode « qualité réduite » auto si fps < 45 pendant 3 s (moins de particules, pas de shake).
- Overlay debug (touche F3 / triple tap coin haut gauche) : fps, nb d'entités, nb dans les pools.

---

## 13. Comptes & sauvegarde

### Comptes joueurs — via le hub des jeux
- Le VPS fait tourner le **hub** (`https://jeux.aurelsea.ovh`) : comptes joueurs (inscription libre), espace joueur, amis, tops 10 communs, liste des jeux. Flash Fury s'y branche **exactement comme NeonRift**.
- Le serveur du jeu expose `GET /api/hub` → `{ url: HUB_URL }`. Vide (dev, APK, hébergement sans hub) = **mode invité**, sauvegarde locale uniquement.
- Sur le VPS : au démarrage le jeu appelle `GET <hub>/api/me` avec le cookie de session (`credentials: include`). 401 → renvoi vers `<hub>/#/connexion?retour=<url du jeu>`, qui ramène au jeu une fois connecté. Hub en panne → on joue quand même, en local.
- **Pseudo affiché** = pseudo du compte hub. Aucun mot de passe géré par le jeu.
- **Console / TV** : même URL dans le navigateur ; la connexion se fait une fois sur la page du hub (session de 30 jours). Pas de connexion par code en V1.
- « Changer de joueur » : déconnexion depuis l'espace joueur du hub.

### Données sauvegardées
Doublons, upgrades de boutique, déblocages (persos, maps, armes), succès, stats cumulées, Book, réglages, meilleur temps par map.
Format JSON versionné (`version`) avec migration, lu défensivement (`storage/schema.ts` : tout champ invalide retombe sur sa valeur par défaut).

### Stockage
- **Local d'abord** (`storage/save.ts`, seul accès au stockage) : `@capacitor/preferences` (localStorage sur le web).
- **Hub** si connecté : `GET/PUT <hub>/api/saves/flashfury` (`{ data }`, un enregistrement par joueur, envois regroupés, au plus un toutes les 1,5 s). Réglages : ceux du jeu, sinon les réglages par défaut du compte (son, musique, vibrations).
- **Fin de run** (phase 7b) : `POST <hub>/api/scores/flashfury` (board `solo`, temps survécu, durée) — prépare le classement de la V2.

### Synchronisation
- Au lancement / à la connexion : sauvegarde du hub puis **fusion** avec la locale (`storage/merge.ts`, fonction pure testée) :
  - Déblocages, succès, Book → **union** (on ne perd jamais rien)
  - Stats cumulées, meilleurs temps → **max**
  - Doublons + boutique → **la plus récente** (`updatedAt`) gagne, pour éviter de dupliquer l'argent entre deux appareils
- Hors ligne : la locale fait foi, renvoyée au retour du réseau.
- **Pas de sauvegarde en cours de run** en V1, mais pause auto quand l'app passe en arrière-plan (`visibilitychange`, `App` Capacitor).

### Anti-triche
Aucune ambition (jeu entre potes). Le hub valide la taille et les types.

---

## 14. Architecture du projet (calquée sur NeonRift)

```
FlashFury/
├── src/
│   ├── main.ts           # bootstrap Pixi, boucle à pas fixe 60 Hz, états (menu / jeu / pause), manette des menus, arrière-plan
│   ├── settings.ts       # réglages joueur (défauts + bornes) et affectations manette par défaut
│   ├── game/             # Game.ts : état du run, update() pur (aucune dépendance Pixi) — testable
│   │   ├── entities/     # pools (Float32Array) : ennemis, projectiles, gouttes, objets
│   │   ├── systems/      # SpatialHash (collisions), WaveDirector, XP, armes, drops, boss
│   │   └── weapons/      # 1 comportement par arme
│   ├── render/           # Pixi : scène, caméra, HUD, particules, chiffres de dégâts
│   ├── input/            # Gamepad.ts (manette), TouchControls.ts (joystick flottant + clavier)
│   ├── ui/               # menus HTML/CSS par-dessus le canvas (Menu.ts, spatial.ts = navigation 2D manette, ui.css)
│   ├── storage/          # schema.ts (lecture défensive), save.ts (local), hub.ts (compte + sauvegarde en ligne), merge.ts
│   ├── audio/            # SFX synthétisés (Web Audio)
│   ├── data/             # *.json : persos, armes, passifs, ennemis, maps, waves/, shop, succès, sprites, qualité
│   └── i18n/fr.json      # tous les textes
├── assets/svg/ · assets/custom/ · scripts/build-atlas.ts
├── server/server.mjs     # Node sans dépendance : sert dist/, /api/hub, /api/scores, relais WebSocket /ws (duo)
├── tests/                # Vitest (logique pure)
├── android/              # Capacitor (phase 9)
└── Dockerfile
```

---

## 15. Déploiement

Comme NeonRift, via la stack `jeux` du VPS (skill `deploiement-vps`, dépôt `Sebinfo/stacks`, registre Forgejo `jo.aurelsea.ovh`).

### Conteneur
- `Dockerfile` multi-stage : `node:22-alpine` build Vite → `node:22-alpine` qui lance `server/server.mjs` sur le port 8080. Volume `/data` (tops 10 du serveur). ~96 Mo de RAM.
- Service `flashfury` dans `stacks/jeux/docker-compose.yml` : image `jo.aurelsea.ovh/sebinfo/flashfury:<version>`, `HUB_URL=https://jeux.aurelsea.ovh`, router Traefik `flashfury.jeux.aurelsea.ovh`.

### Accès par le hub
- Ajouter `flashfury` à la liste `HORS_LAUNCHER` de `Hub/server.mjs` (nom, description, accent) et à la variable `JEUX` du service `hub` : le jeu apparaît sur la page d'accueil du hub, lien `https://flashfury.jeux.aurelsea.ovh`.
- Le cookie de session du hub vaut pour `*.jeux.aurelsea.ovh` et l'origine est déjà autorisée par `ORIGINS` : rien d'autre à configurer.

### APK
- `npm run build && npx cap sync android` puis build Gradle (workflows repris de NeonRift, phase 9).
- Écran toujours allumé pendant un run. Pas de hub dans l'APK : invité.

### Console / TV
Le jeu web tourne dans le navigateur de la console (même URL). Pas de build spécifique : le mode TV et la manette sont gérés par le jeu.
Performances : la console peut être moins puissante qu'un téléphone → la qualité auto (§12) doit suffire à tenir 60 fps ; à défaut, plafonner les ennemis simultanés via un preset « console » dans les Réglages.

---

## 16. Plan de développement (phases pour Claude Code)

Chaque phase doit être **jouable et commitée** avant de passer à la suivante.

1. **Socle** : projet Vite + PixiJS + TS, boucle à pas fixe, menus (titre, réglages, pause, aide) navigables à la manette, connexion au hub, serveur Node + Dockerfile.
2. **Cœur du run** : joueur + joystick + **clavier + manette** (InputManager unique dès le départ), map infinie, 1 ennemi, 1 arme (Dermographe), XP + level up, pooling + grille spatiale. Test perf avec 500 ennemis factices.
3. **Contenu armes** : les 12 armes + 12 passifs, système de niveaux, inventaire 6+6.
4. **Ennemis & vagues** : bestiaire complet, WaveDirector piloté par JSON, élites, événements, coffres.
5. **Boss & Faucheuse** : 4 boss, fin de run à 20:00.
6. **Évolutions** : 12 évolutions + logique coffre.
7. **Méta** : doublons, boutique, persos, maps débloquables, succès, Book, sauvegarde locale.
7b. **Comptes** : méta sauvegardée sur le hub (`saves/flashfury`), fusion locale/hub (`merge.ts`), temps de fin de run envoyé au hub, ajout du jeu au hub et à la stack du VPS.
7c. **Manette & mode TV** : navigation complète des menus au focus, écran de configuration de la manette, icônes contextuelles, vibration, mode TV, test complet d'une soirée sans toucher la souris.
8. **DA & juice** : sprites SVG finaux dans le style flash tattoo, UI banderoles, SFX, feedbacks, écran de fin détaillé.
9. **APK** : Capacitor, haptique, pause en arrière-plan, GitHub Action de build.
10. **Équilibrage & polish** : passe d'équilibrage, overlay debug, qualité auto.

---

## 17. Critères d'acceptation V1

- [ ] Un run complet de 20 min est jouable sur chacune des 4 maps.
- [ ] 60 fps tenus avec 500 ennemis à l'écran sur mon téléphone Android.
- [ ] Les 6 persos, 12 armes, 12 passifs, 12 évolutions et 4 boss fonctionnent.
- [ ] La méta-progression se sauvegarde et survit à la fermeture de l'app.
- [ ] Je me connecte avec mon compte du hub sur le web et la console, et je retrouve la même progression partout.
- [ ] Le jeu apparaît sur la page d'accueil du hub ; sans session, il renvoie vers la connexion du hub puis revient.
- [ ] Tout le jeu (menus, level up, boutique, Book, réglages, connexion) se pilote à la manette seule.
- [ ] Brancher/débrancher une manette est détecté à chaud, l'aide affichée s'adapte.
- [ ] Une partie jouée hors ligne se synchronise au retour du réseau.
- [ ] Image publiée sur le registre du VPS, service `flashfury` en ligne dans la stack `jeux`, APK générée par la GitHub Action.
- [ ] Tout le contenu modifiable via les JSON sans toucher au code.
- [ ] Mes PNG dans `assets/custom/` remplacent bien les sprites générés.
- [ ] La DA respecte la palette et le style flash tattoo (contours noirs épais, banderoles, papier).

---

## 18. Hors périmètre V1

Multijoueur (le relais duo du serveur est déjà là pour la V2), classement en ligne (les temps envoyés au hub le préparent), mode infini, connexion par code sur console, autres langues, achats in-app, manette Bluetooth (nice-to-have V2).
