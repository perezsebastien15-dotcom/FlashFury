# Avancement — FLASH FURY

## Équilibrage des boss (2026-12-04) ✅
- Retour de partie : après ~35 parties et des achats en boutique, impossible d'entamer le Kraken. Le bot de la phase 10 mourait avant 10:00 : les PV des boss n'avaient jamais été mesurés.
- Mesure : `BALANCE=1 IMMORTEL=1 npx vitest run tests/balance.test.ts` (le bot ne meurt pas, durée de chaque combat de boss). Même immortel, il lui fallait ~3 min 30 pour le Kraken, jusqu'à 9 min pour la Calavera ; la boutique entièrement achetée ne gagnait que 30 s à 1 min (dégâts plafonnés à +25 %).
- PV : Kraken 6000 → **2000**, Calavera 5500 → **2200**, Baron 6500 → **4500**, Tatoueur fou inchangé (5000, ~80 s). Premier combat du bot immortel : ~1 à 1 min 30 partout. Second passage toujours ×2.
- **Bug corrigé** : le premier boss tué d'une partie ne lâchait pas de coffre (donc pas d'évolution). Le test passait à tort : sur un pool vide, `kind[0]` vaut 0 = « coffre ».
- Reste : chiffres d'un bot qui fuit, à confirmer en jouant.

## Icône du jeu (2026-12-02) ✅
- Crâne enflammé sur fond rouge (choix de Seb). Web : `public/favicon.svg` + `favicon-32.png` (repli) + `apple-touch-icon.png`, liés dans `index.html`.
- Android : icône adaptative (fond `#C8102E` + premier plan dans la zone sûre), anciennes icônes carrée et ronde, toutes densités. Même signature : la mise à jour passe sans désinstaller.
- Source : SVG généré (crâne et flammes des sprites du jeu) ; PNG rendus une fois et versionnés.

## Phase 7b — Comptes (2026-12-02) ✅ (côté jeu)

**Fait**
- **Méta sur le hub** : la sauvegarde du compte (`saves/flashfury`) contient maintenant réglages + méta (avant : réglages seuls).
- **Fusion** `storage/merge.ts` (fonction pure, 7 tests) : succès, Book, évolutions et boss vus → union ; cumuls et meilleurs temps → max ; doublons et boutique → la plus récente gagne.
- Synchro : au démarrage (après la connexion), avant chaque envoi (on refusionne, pour ne pas effacer ce qu'un autre appareil a écrit), et au retour du réseau (`online`, avec reconnexion si le hub ne répondait pas au démarrage). Hors ligne : la locale fait foi.
- Date de sauvegarde toujours croissante (`stamp`) : un appareil à l'horloge en retard ne perd pas ses achats face à un autre.
- **Fin de run** : `POST scores/flashfury` (`{ board: 'solo', score, duration }` en secondes).
- **APK** : seules les builds de `main` sont publiées et notifiées. Les APK de PR avaient un numéro plus petit que celle de main qui suivait : installée après, c'était une rétrogradation, qu'Android refuse sans désinstaller.

**Reste / connu**
- Format du corps de `scores/flashfury` supposé : à vérifier contre le hub (code de NeonRift pas accessible d'ici). Un refus est ignoré sans bruit.
- Ajout du jeu au hub (`../Hub`) et à la stack `jeux` : hors de ce dépôt, avec le déploiement.
- Testé avec un faux hub (Playwright) : fusion à la connexion, envoi, score de fin de run. Pas encore contre le vrai hub.

## Retouches de la planche des items n°2 (2026-12-02) ✅
- Rose éternelle : rose dorée (`aura_gold`) ; Couronne de crânes : crânes jaunes à flammes rouges, sans couronne (`skullgold`) ; Baiser fatal : empreinte de lèvres (`kiss`).
- Objet « aimant » : fer à cheval rouge au lieu de la boussole (spec §4 mise à jour).
- Faucheuse : lame de faux deux fois plus grande.

## Retouches de la planche des items n°1 (2026-12-02) ✅
- **Boss en pantins corps entier**, animés comme le joueur (bras et jambes qui balancent en marchant, regard vers le joueur, flash blanc au coup) : Kraken (tentacules = membres), Tatoueur fou (tignasse, lunettes, dermographe géant), Calavera (tête de mort en sucre, roses, robe), Baron du Bayou (haut-de-forme, canne, cigare), Faucheuse (capuche, robe, faux). Pièces dessinées à 120 px avec marge (`BOSS_PX`, `BOSS_PAD`) ; 4 pantins de boss préparés dans `Scene` ; le sprite fixe du Book est le pantin au repos.
- **Tatoueur** : banane rockabilly, débardeur, bras tatoués, boucle d'oreille (plus de casquette, ne ressemble plus au Biker). Gabarit : option `arms` (dessin en plus sur les bras).
- **Armes** : Dermographe = simple aiguille ; Hirondelles = vraie hirondelle ; Rose épineuse = grande rose old school qui remplit la zone, couronne de tige à longues épines ; Serpent renommé **Éclair** (id `serpent` gardé pour les sauvegardes), icône éclair, éclairs en jeu dorés cernés d'encre ; Crâne enflammé = crâne d'origine + flammes.
- **Évolutions** avec leur propre dessin : Machine rotative (faisceau d'aiguilles dorées), Hydre (trois éclairs), Couronne de crânes (crâne couronné). Nuée et Rose éternelle reprennent l'hirondelle et la rose.
- **Passifs** : Corde de chanvre = glène de cordage ; Cœur sacré = grande croix.
- **Goutte verte** à la place de la bleue (`gem_green`).
- **Rose sauvage** (ex-Rose carnivore) : rose old school.

## Musique (2026-12-02) ✅
- **Musique générée en code** (`src/audio/music.ts`, Web Audio, comme les sons) : aucun fichier audio, zéro poids en plus dans l'APK.
- Style psychobilly / surf : contrebasse slappée, guitare twang avec écho court, accords en contretemps, batterie.
- Partitions dans `src/data/music.json` : une piste par map (Port surf, Salon rockabilly swing, Cimetière psychobilly en mineur, Bayou swamp blues), plus `title` (menus) et `boss` (tant qu'un boss est en vie).
- Format : 16 pas par mesure, nombres = demi-tons au-dessus de l'accord de la mesure (`prog`), `-` tient la note, `.` silence, `x` coup.
- Volume : réglage « Volume de la musique » existant. En pause, la musique se coupe et reprend où elle en était ; appli en arrière-plan = silence.
- Tester : lancer un run, écouter ; `npx vitest run tests/music.test.ts` vérifie que toutes les partitions se lisent.

## Retours de playtest n°1 (2026-12-02) ✅
- **Gouttes d'encre** : seuils de couleur revus (`game.json` → `gems`) : noire 1–2 XP, bleue 3–9, rouge 10+. Avant, presque tout le menu fretin donnait du noir. Spec §4 mise à jour.
- **Doublons au HUD** : le compteur affiche ce que le run rapporterait maintenant (pièces + temps + kills, × cupidité, même formule que l'écran de fin). Avant il ne comptait que les pièces, donc restait à 0.
- **Le Port** : les tonneaux sont maintenant les objets cassables (ennemi `barrel`, lâche poulet/pièce/aimant/bombe) ; le décor n'a plus que des planches de quai estompées et des mouettes. Corde (le « halo jaune ») supprimée.
- **Pin-up** redessinée : rousse glamour années 40 (mèche sur l'œil, fourreau vert pailleté fendu, gants blancs). Archétype, pas un perso existant. Le gabarit des persos accepte maintenant un torse sur mesure (`torso`) et des couleurs de manches/gants.
- **Panthère** redessinée : gueule ouverte, crocs, reflets papier, œil doré.
- **Barre de PV** : retirée de sous le perso, affichée en rouge juste sous la barre d'XP (le reste du HUD descend d'autant). Spec §11 mise à jour.
- Limite connue : la pin-up reste un chibi (gabarit commun). Pour une silhouette élancée, il faudra un dessin dans `assets/custom/` ou un gabarit dédié.

## Phase 10 — Équilibrage et polish (2026-12-02) ✅

**Fait**
- **Overlay debug** (spec §12) : F3, ou trois appuis rapides dans le coin haut gauche. Il affiche fps, qualité, et l'occupation de chaque pool (ennemis, tirs, gouttes, dangers, objets, effets, chiffres).
- **Qualité auto** : sous 45 fps pendant 3 s de jeu, passage en qualité basse pour la session : moins de particules, pas de secousse, résolution 1. Ce n'est pas écrit dans la sauvegarde. Seuils dans `game.json` → `autoQuality`.
- **Bug corrigé** : dans l'arène du Salon, les ennemis naissaient collés au mur, parfois sur le joueur acculé. Ils apparaissent maintenant sur le bord de l'arène, au plus loin du joueur. L'arène est aussi agrandie (760 → 1100).
- **Passe d'équilibrage** avec un bot (`tests/balance.test.ts`, lancé à la main : `BALANCE=1 npx vitest run tests/balance.test.ts`, options `MAPS=`, `CHARS=`, `TRACE=1`). Le bot fuit les ennemis, ramasse l'encre et les coffres et choisit ses upgrades.
  - Avant : le bot mourait vers 5:30 partout. Son PV fondait dès la 1re minute face aux crânes. La Pin-up tuait 3× plus que le Marin. Il mourait en 48 s dans le Salon (bug ci-dessus).
  - Réglages : crânes 6 → 4 dégâts, chauves-souris 4 → 3, serpents 8 → 6, panthères 8 → 6 (bond 340 → 300), épines de la Rose 8 → 4, aimant de base 70 → 90, Ancre plus rapide au début (recharge 2,2 → 1,7 s, dégâts 14 → 18).
  - Après, sans aucun achat en boutique : le bot tient de 6 à 10 min, sur toutes les maps, avec le Marin comme avec la Pin-up. Le Salon est un peu plus dur, le Cimetière un peu plus facile. Un joueur, avec la boutique, doit atteindre les boss.

**Reste / connu**
- L'équilibrage reste à affiner en jouant pour de vrai. Le bot est simple : il ne contourne pas les bonds des panthères.
- Pas de preset « console » (plafond d'ennemis) : la qualité auto devrait suffire, à vérifier sur la console.

## Phase 9 — APK (2026-12-02) ✅

**Fait**
- Déjà en place (phases 1-2) : Capacitor, écran toujours allumé, plein écran immersif, encoche, appui long de la WebView coupé, workflow GitHub qui construit l'APK debug à chaque push et PR (pré-release `apk-main` / `apk-pr-N` et notification ntfy).
- **Haptique** (`@capacitor/haptics`, plugin officiel Capacitor, ajouté pour la spec §3) : vibration légère au level up, moyenne au coffre, forte au dégât subi. La manette vibre aussi. Désactivable dans les Réglages (Vibrations).
- **Cycle de vie Android** (`@capacitor/app`, plugin officiel) : le bouton retour d'Android fait Retour dans le jeu (pause en run, retour au titre dans les menus, quitte depuis le titre). Appli mise de côté = pause, en plus de `visibilitychange`.

**Reste / connu**
- Pas d'APK release signée pour le Play Store : il faudrait une clé de release dans les secrets GitHub (jamais committée). L'APK debug, toujours signée avec la même clé, s'installe et se met à jour.

## Phase 8 — DA et juice (2026-12-02) ✅

**Fait**
- **Sprites SVG** dans `assets/svg/<clé>.svg` (53 fichiers) : les 10 ennemis, les 5 boss agrandis (112–128 px), les icônes des 12 armes, les objets, les **12 passifs** (HUD et Book) et le décor des maps. Contours noirs épais, aplats, ombrage en dotwork, palette stricte.
- **Atlas unique** (`render/atlas.ts`) : SVG rastérisés au lancement par le parseur de Pixi. **Un PNG `assets/custom/<clé>.png` écrase le sprite généré de même clé** (même case, image ajustée). Écart à la spec : pas de script `scripts/build-atlas.ts` ni de lib de rastérisation (le parseur de Pixi suffit, aucune dépendance ajoutée).
- **6 persos dessinés** : un gabarit pantin paramétré (palette, coiffe, visage, détails) : Marin (bachi), Pin-up (bandana à pois, rouge à lèvres), Biker (bandana, lunettes, barbe), Tatoueur (casquette à l'envers, tablier), Sorcière vaudou (haut-de-forme, visage peint), Prisonnier (rayures). Portraits sur l'écran de choix.
- **Décor des maps** sans collision, placé par hachage : tonneaux, cordages et mouettes (Port), fauteuils et cadres de flashs (Salon), croix et tombes (Cimetière), cyprès, roseaux et lucioles (Bayou).
- **Juice** (spec §11) : chiffres de dégâts (60 au plus, critiques en rouge plus gros, désactivables), flash blanc sur l'ennemi touché, éclaboussure d'encre à la mort, secousse d'écran sur les explosions et les boss (désactivable, coupée en qualité basse), hit-stop de 50 ms à la mort d'un boss, roulette d'aiguilles à l'ouverture du coffre. Réglages dans `game.json` → `juice`.
- **SFX** synthétisés en Web Audio (`audio/sfx.ts`, réglages dans `data/sfx.json`) : tir, coup, kill, goutte, dégât subi, coffre, level up, alerte de boss, explosion, évolution, mort de boss. Écart minimum par son, volume des Réglages, son débloqué au premier geste.
- **HUD** : barre d'XP en banderole que l'encre remplit, icônes des passifs avec leur niveau.
- **Écran de fin détaillé** : temps, niveau, kills, doublons, **dégâts par arme** (une évolution compte aussi son arme d'avant), nouveaux succès.
- Tests : chiffres de dégâts plafonnés, flash, sons, dégâts par arme (poison compris), juice de mort de boss, décor déterministe. 101 tests.

**Perf mesurée** (Chromium headless, rendu logiciel, 500 ennemis, 3 armes max) : 42 fps contre 45 avant la phase, soit environ 7 % pour le juice. À vérifier sur ton Android.

**Reste / connu**
- Pas de musique (spec : « optionnelle »).
- Retour haptique : phase 9 (Capacitor Haptics).
- Remplacement par un PNG de `assets/custom/` pas essayé avec un vrai dessin (dossier pas touché, c'est le tien).
- Les sons n'ont été vérifiés que sans erreur, pas à l'oreille.

**Tester** : lancer un run avec chaque perso ; le Book montre les sprites ; pour un PNG perso, déposer `assets/custom/skull.png` (même clé que `assets/svg/skull.svg`).

## Phase 7 — Méta-progression (2026-12-02) ✅

**Fait**
- **6 persos** (`data/characters.json`) : arme de départ, bonus de la spec §5, petit bonus tous les 10 niveaux (`levelBonus`). Le Marin et la Pin-up sont dispos, les 4 autres se débloquent par succès. Écran « Ton perso » puis « Ta map ».
- **4 maps** (`data/maps.json` + `data/waves/<map>.json`) avec leur boss : Port (Kraken), Salon (Tatoueur fou, arène fermée et plus dense), Cimetière (Calavera, la brume tombe par vagues), Bayou (Baron, mares d'eau profonde qui ralentissent, placées par hachage : rien à stocker). Logique pure dans `game/mapfx.ts`.
- **Doublons** : or ramassé + bonus de temps et de kills (`game.json` → `meta`), × Cupidité, versés à la fin du run (mort, abandon ou relance).
- **Boutique** (`data/shop.json`) : les 16 upgrades de la spec §10, rangs à prix ×1,5, **remboursement** total. Relances, Bannir et Passer sont utilisables au level up (boutons, X / Y à la manette) ; Résurrection relève une fois avec la moitié des PV.
- **24 succès** (`data/achievements.json`) : survie par map, boss, niveaux, kills cumulés, évolutions, aucun dégât pendant 5 min. Chacun débloque un perso, une map, une arme (5 armes verrouillées au départ) ou un rang de boutique. C'est la seule source des déblocages.
- **Book** : armes et évolutions, passifs, ennemis, boss ; non rencontré = silhouette noire. Onglets LB / RB.
- **Sauvegarde v2** (`storage/schema.ts`) : doublons, boutique, succès, stats cumulées, Book, meilleur temps par map, `updatedAt`. Migration depuis la v1 (réglages gardés), lecture défensive champ par champ (ids inconnus ignorés, rangs bornés). Logique pure dans `game/meta.ts`.
- Fin de run : doublons gagnés et nouveaux succès. Titre : Jouer, Boutique, Book, Succès, Réglages, Aide, et le solde de doublons.
- Tous les nouveaux écrans se pilotent à la manette (boutons, navigation spatiale, onglets).
- Tests : fin de run, succès, déblocages, boutique, réserves du run, résurrection, armes verrouillées, bilan du run, paliers, arène, eau, migration et lecture de la sauvegarde. 96 tests.

**Reste / connu**
- La sauvegarde de la méta reste locale : synchro et fusion avec le hub en phase 7b (`merge.ts`).
- Tous les persos ont encore le look du Marin, et plusieurs armes ou passifs n'ont pas de sprite (Book, choix du perso) : phase 8.
- Le décor des maps se limite à une teinte de sol, aux murs, aux mares et à la brume : décor dessiné en phase 8.
- Équilibrage des prix, des vagues et des bonus : phase 10.

**Tester** : en dev, `ff.meta.doublons = 5000` puis Boutique ; `ff.meta.achievements.push('survive15_port', 'boss_kraken', 'boss_calavera')` puis `ff.menu.show('maps')` pour ouvrir les maps.

## Phase 6 — Évolutions (2026-12-02) ✅

**Fait**
- Les 12 évolutions de la spec §6 dans `data/evolutions.json` : arme de base, passif requis, sprite, et stats (celles de l'arme au niveau max + surcharges). Une évolution est une arme à part entière (son index, son sprite), qui prend la case de l'arme de base dans l'inventaire.
- Règle : arme au niveau max + passif requis possédé (n'importe quel niveau) → le **prochain coffre** (élite ou boss) donne l'évolution en premier, puis ses autres récompenses. Carte dorée « ÉVOLUTION » dans le coffre, ★ à la place du niveau dans le HUD. Une arme évoluée ne revient plus dans les propositions de level up.
- Indicateur discret au level up (spec §11) : « ★ Évolution au prochain coffre » sur la carte qui complète une évolution.
- Nouvelles mécaniques, réglées par des stats d'arme (`game.json` → `weaponDefaults`) :
  - `blast` : dégâts en zone à l'impact (Ancre du Kraken, Boulet de canon).
  - `heal` : PV rendus à chaque ennemi tué (Rose éternelle).
  - `crit` : chance de critique en plus (Dague du destin : 100 %) ; `bounce` : ricochets vers l'ennemi le plus proche.
  - `poison` / `poisonTime` : dégâts continus (Hydre), durée allongée par le Venin.
  - `charm` : le charmé n'attaque plus le joueur et frappe ses voisins (Baiser fatal), durée allongée par le Venin.
  - `fire` / `burn` : zones de feu le long du coup de fouet (Chaîne de l'enfer).
- Les autres évolutions ne sont que des stats : Machine rotative, Nuée migratoire et Couronne de crânes (orbites permanentes), Malédiction totale, Marée noire.
- Nouveau sprite provisoire : `fire` (sol en feu).
- Tests : évolutions prêtes, indicateur, coffre (évolution en premier, même case, plus proposée ensuite), chaque évolution tue, et chaque nouvelle mécanique. 77 tests.

**Perf mesurée** (Chromium headless, dev) : 60 fps avec 400 ennemis et 6 évolutions actives.

**Reste / connu**
- La Nuée migratoire tourne en orbite autour du joueur (essaim permanent) ; pas de piqué vers les ennemis.
- Les flaques de la Marée noire sont géantes mais ne fusionnent pas visuellement (effet de rendu, phase 8).
- Pas encore de roulette animée à l'ouverture du coffre (juice, phase 8).
- Stats des évolutions à équilibrer (phase 10).

**Tester** : en dev, dans la console : `ff.game.choose({ kind: 'weapon', id: 'boulet', level: 8 })`, `ff.game.choose({ kind: 'passive', id: 'plume', level: 1 })`, puis `ff.game.usePickup('chest')` → le coffre donne le Boulet de canon.

## Hors phase — Marin provisoire (2026-12-02)

**Fait**
- Le joueur n'est plus une tête : c'est le Marin en chibi flash avec un contour écusson (crème + noir), le style retenu sur la planche de styles.
- Dessiné en SVG dans `render/atlas.ts` (rendu par le parseur SVG de Pixi), découpé en pantin : jambes et bras pivotent sur leurs articulations. 10 petits sprites de 48×48 dans l'atlas (5 pièces + leurs contours).
- Marche par code : la phase avance avec la distance parcourue, donc l'animation s'arrête quand il s'arrête et se fige avec la pause. Réglages dans `game.json` → `walk` (`stride`, `swing`, `settle`).

**Connu**
- Le seul perso jouable reste le Tatoueur : il porte le look du Marin jusqu'à la phase 7 (persos), qui donnera un sprite par perso.
- Provisoire : les sprites SVG finaux arrivent en phase 8.

**Tester** : lancer un run et se déplacer, les bras et les jambes balancent ; à l'arrêt, il revient au repos.

## Phase 5 — Boss et Faucheuse (2026-12-02) ✅

**Fait**
- Les 4 boss de la spec §8 (`data/enemies.json`, déplacement `boss`), chacun avec 2 attaques jouées tour à tour, **toujours annoncées** par une zone rouge qui clignote 1 s avant le coup :
  - Le Kraken (Port) : tentacules qui frappent 3 zones autour du joueur, puis 6.
  - Le Tatoueur fou (Salon) : éventail de 9 aiguilles, puis invoque 6 poignards ailés.
  - La Calavera (Cimetière) : se téléporte sur une zone signalée et y frappe, laisse une tombe qui crache des crânes ; éventail d'épines en cercle.
  - Le Baron du Bayou (Bayou) : pluie de 8 poupées qui laissent des zones ralentissantes, puis une grande zone de malédiction.
- Attaques décrites dans les données (frappe, éventail, invocation, téléportation) : ajouter ou régler un boss ne touche pas au code.
- Boss dans `data/waves/port.json` (`bosses`) : Kraken à 50 % du chrono, version renforcée (×2 PV) à 75 %. Les trois autres sont prêts pour leurs maps (phase 7).
- Un boss ne recule pas, n'est pas bousculé par la foule, résiste au Flash et lâche un coffre.
- Barre de PV du boss en haut, dans une banderole à son nom.
- **Fin du chrono** (durée lue dans `maps.json`) : victoire, le terrain se vide et la Faucheuse arrive (tue en un coup). Défi caché : elle a 655 350 PV ; tuée, une nouvelle plus forte revient chaque minute (`game.json` → `reaper`). L'écran de fin dit « VICTOIRE ! » et compte les Faucheuses vaincues.
- Tests : directeur (boss à son heure), chaque boss (avertissement puis dégâts, éventail, invocation, téléportation + tombe, zones du Baron), boss insensible au recul et au Flash, coffre, passage renforcé, victoire et Faucheuses successives. 52 tests.

**Perf mesurée** (Chrome sur PC, dev) : 166 fps (écran haute fréquence) à 16:00 avec 418 ennemis et les deux Kraken.

**Reste / connu**
- Pas de hit-stop ni de screen shake sur les boss (juice, phase 8). Sprites provisoires (phase 8).
- Le coffre de boss ne donne pas encore d'évolution en priorité (phase 6).
- Stats des boss à équilibrer (phase 10).

**Tester** : en dev, `ff.boss('kraken')` (ou `madtattoo`, `calavera`, `baron`, `reaper`) fait venir un boss ; `ff.game.time = ff.game.duration - 5` pour voir la fin du chrono.

## Phase 4 — Ennemis et vagues (2026-11-30) ✅

**Fait**
- Bestiaire complet de la spec §8 (`data/enemies.json`), chaque ennemi avec son déplacement :
  - Crâne volant et Démon cornu : poursuite (le Démon est lent et très résistant).
  - Chauve-souris et Serpent : zigzag (rapide pour l'une, lent et résistant pour l'autre).
  - Rose carnivore : immobile, tire des épines.
  - Panthère noire : approche lente puis bond.
  - Poignard ailé : charge en ligne droite sans virer.
  - Méduse tatouée : laisse une traînée d'encre qui ralentit le joueur.
- **WaveDirector** piloté par `data/waves/port.json` (`game/systems/WaveDirector.ts`, pur et testé) : segments en % de la durée (ennemis, rythme et plafond interpolés), courbe de la spec (30 → 80 → 150 → 250 → 400 ennemis).
- Événements de vague : Encerclement (anneau qui se resserre), Ruée (colonne qui traverse l'écran), Essaim (jusqu'à 200 chauves-souris).
- Élites toutes les 90 s à partir de 10:00 : 2× taille, 10× PV, contour doré, insensibles au recul, lâchent un **coffre**.
- Coffre : 1, 3 ou 5 niveaux (70 / 25 / 5 %) tirés parmi les armes et passifs possédés, écran où les gains tombent un par un.
- Objets au sol : braseros cassables (un toutes les 30 s, 3 au plus) qui lâchent Poulet rôti (+30 PV), Doublon (+10 or), Boussole de marin (attire toute l'XP) ou Flash (tue tout l'écran). Or affiché dans le HUD.
- Atlas rangé en lignes de 1000 px (une seule texture qui reste sous la taille max des GPU mobiles).
- Tests : directeur de vagues (interpolation, plafond, événements, élites, décors), vagues du Port cohérentes, Rose, Méduse, Panthère, élite et coffre, brasero, Flash. 45 tests.

**Perf mesurée** (Chrome sur PC, dev) : 56 fps à 16:00 avec ~230 ennemis, épines et traînées.

**Reste / connu**
- Pas de boss ni de Faucheuse à 20:00 (phase 5) : le run continue après le chrono.
- La roulette d'aiguilles du coffre et les évolutions (phase 6 ; le coffre de boss donnera l'évolution en priorité).
- Sprites provisoires dessinés en code (phase 8).

**Tester** : `npm run dev` et jouer. Pour sauter dans le temps en dev : `ff.game.time = 0.8 * ff.game.duration` dans la console (déclenche d'un coup les événements passés). `ff.game.usePickup('chest')` ouvre un coffre.

## Phase 3 — Contenu armes (2026-11-30) ✅

**Fait**
- Les 12 armes de la spec §6, 8 niveaux chacune (`data/weapons.json` : stats de base + ce que change chaque niveau ; `game/stats.ts` cumule). Comportements dans `game/weapons.ts` :
  - Dermographe : rafale dans la direction du mouvement.
  - Ancre : boomerang qui perce tout.
  - Hirondelles : tête chercheuse.
  - Rose épineuse : aura autour du joueur.
  - Dague et Baiser rouge : vers l'ennemi le plus proche ; le Baiser ralentit.
  - Serpent : éclair qui saute d'ennemi en ennemi.
  - Crâne enflammé : orbite.
  - Chaîne : fouet gauche/droite.
  - Poupée maudite : marque, puis explosion en chaîne à la mort.
  - Boulet : grand cercle, gros recul.
  - Flaque d'encre : zones au sol qui brûlent et ralentissent.
- Les 12 passifs de la spec §7, 5 niveaux (`data/passives.json`) : dégâts, zone, aimant, PV max (les PV gagnés sont donnés), critique, durée des effets, recharge, projectiles en plus, armure, durée et vitesse des projectiles, XP.
- Inventaire 6 armes + 6 passifs : le level up mélange les deux familles ; cases dans le HUD sous le niveau (icône + niveau de l'arme, initiales + niveau du passif). Cartes de passif en banderole bleue.
- Level up plus lisible : panneau « Tes stats » à gauche des cartes (masqué sous 720 px de large), et chaque carte dit exactement ce que change le niveau (« Recharge −0,2 s », « Dégâts +8 % → +16 % »), texte tiré des données (`ui/describe.ts`).
- Dégâts centralisés (`Game.hit`) : critique, recul qui s'amortit, ralentissement, recharge par couple ennemi × arme pour les armes qui restent en contact.
- Tests : niveaux cumulés, effet des passifs, Cœur sacré, chacune des armes tue un crâne à portée, explosion en chaîne de la Poupée, textes du level up. 34 tests.

**Perf mesurée** (Chrome sur PC, dev) : 56 fps avec 300 ennemis et 6 armes actives.

**Reste / connu**
- Équilibrage indicatif (phase 10) ; sprites des armes provisoires, dessinés en code (phase 8).
- Les passifs n'ont pas encore d'icône : initiales dans le HUD.
- Pas d'évolutions (phase 6) ni de coffres (phase 4).

**Tester** : `npm run dev`, jouer et monter de niveau. En dev, la console permet `ff.game.choose({ kind: 'weapon', id: 'boulet', level: 1 })` pour essayer une arme précise.

## Phase 2 — Cœur du run (2026-11-30) ✅

**Fait**
- Logique du run pure, sans Pixi (`src/game/Game.ts`), pas fixe 60 Hz, rendu interpolé : même vitesse à 30, 60 ou 120 Hz.
- Joueur (Tatoueur), carte infinie (papier en mosaïque), caméra lissée.
- Entrées en un seul point (`input/TouchControls.ts`) : joystick flottant ou fixe (Réglages), ZQSD / WASD / flèches, stick ou croix de la manette.
- 1 ennemi (Crâne volant) : apparition sur un anneau hors écran, poursuite, séparation légère via la grille, repositionnement devant le joueur au-delà de 1,5 écran, dégâts de contact + 0,5 s d'invulnérabilité.
- 1 arme (Dermographe, 8 niveaux) : rafale d'aiguilles dans la direction du mouvement, perforation aux niveaux hauts.
- Gouttes d'encre (noire / bleue / rouge selon la valeur), aimant, fusion dans la plus lointaine au-delà de 400.
- XP + level up : courbe de la spec, écran de cartes (gros boutons, 1/2/3, manette), Soin / Pièces d'or quand tout est au max.
- Fin de run quand les PV tombent à 0 (temps, niveau, kills ; Rejouer / Titre).
- Pools en Float32Array (`game/entities/Pool.ts`) + grille spatiale centrée sur le joueur ; un seul atlas dessiné au démarrage ; ennemis, tirs et gouttes affichés par `ParticleContainer` (un appel de dessin par couche).
- Toutes les valeurs dans `src/data/` (game, characters, enemies, weapons, maps, xp), tous les textes dans `i18n/fr.json`.
- Tests : courbe d'XP, tirage du level up, grille, kill + ramassage, gel au level up, contact + invulnérabilité, foule centrée sur le joueur.

**Perf mesurée** (`?stress=500`, Chrome sur PC, build de dev) : 55-58 fps avec 500 ennemis serrés autour du joueur. **Pas encore mesuré sur Android** : à faire sur ton téléphone avant la phase 3 (ouvrir `http://<ip du PC>:5173/?stress=500` après `npm run dev`).

**Corrigé en route** : la séparation des ennemis, appliquée au fil de la boucle, décalait toute la foule vers le haut-gauche du joueur (moyenne à 200 unités) ; elle est maintenant calculée puis appliquée d'un coup.

**Reste / connu**
- Apparitions linéaires provisoires (`maps.json` : rythme et plafond qui montent avec le chrono) ; le WaveDirector piloté par JSON est la phase 4. Pas encore de fin à 20:00 (Faucheuse : phase 5).
- Sprites provisoires dessinés en code (`render/atlas.ts`), pas de flash au coup, pas de chiffres de dégâts : phase 8.
- Relancer / Bannir / Passer : quantités débloquées en méta (phase 7).

**Tester**
- `npm run dev` → Jouer ; bouger au clavier, au doigt (joystick) ou à la manette ; level up au clavier (1), au doigt ou à la manette (A).
- `?stress=500` dans l'URL : 500 crânes, joueur invulnérable, compteurs fps / entités en haut à gauche (aussi avec « Compteur FPS » dans les Réglages).

## Phase 1 — Socle (2026-11-30) ✅

Architecture alignée sur NeonRift (spec v1.3) : PixiJS au lieu de Phaser, hub des jeux au lieu d'Authelia + PocketBase.

**Fait**
- Projet Vite + PixiJS v8 + TypeScript strict. Boucle à pas fixe 60 Hz (chrono du run compté en pas : s'arrête en pause et en arrière-plan).
- Menus HTML sur le canvas, style flash tattoo (papier, encre, banderoles) : titre, aide, réglages (onglets contrôles / audio / graphismes / manette), pause.
- Manette (repris de NeonRift) : navigation 2D dans les menus, A / B, Start = pause, LB/RB = onglets, Select = plein écran, cadre de sélection animé, affectation des boutons dans Réglages → Manette (sauvegardée), détection à chaud, pause si la manette est débranchée en jeu.
- Sauvegarde locale des réglages (`@capacitor/preferences`), lecture défensive (`storage/schema.ts`).
- Hub : connexion obligatoire sur le VPS (renvoi vers la page de connexion du hub), pseudo au titre, réglages suivis sur le compte (`saves/flashfury`). Sans hub : invité.
- Serveur `server/server.mjs` (copie de NeonRift : statique, `/api/hub`, `/api/scores`, relais duo `/ws`) + `Dockerfile`.
- Tests : navigation spatiale, lecture de sauvegarde.

**Libs** : `pixi.js`, `@capacitor/core`, `@capacitor/preferences` (mêmes que NeonRift). Pas d'ESLint : `lint` = `tsc --noEmit`.

**Reste / connu**
- Pas encore de joueur ni d'ennemi : « Jouer » lance un run vide (chrono + pause), c'est la phase 2.
- `/api/scores` et le relais duo du serveur ne servent pas encore (gardés pour le classement et le duo V2).
- Pas encore déclaré dans le hub ni dans la stack du VPS : à faire au premier déploiement (phase 7b, ou avant si tu veux le voir en ligne).
- Mode TV, icônes PlayStation, vibration manette : phase 7c.

**Tester**
- `npm run dev` → menus à la souris, au doigt ou à la manette ; Réglages → Manette pour réaffecter un bouton ; Jouer puis Échap / Start / B pour la pause.
- `npm test`, `npm run lint`, `npm run build`.
- `npm run serve` → même chose servi par le serveur de prod sur http://localhost:8080.
