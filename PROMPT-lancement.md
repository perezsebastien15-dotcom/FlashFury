# Prompts Claude Code — FLASH FURY

## 0. Mise en place (une seule fois)

```bash
mkdir flash-fury && cd flash-fury
git init
mkdir docs
# Déposer : docs/SPEC-FlashFury.md, CLAUDE.md et README.md à la racine
git add . && git commit -m "chore: spec, CLAUDE.md et README"
gh repo create flash-fury --private --source=. --push
# Les images Docker iront sur GHCR : vérifier que le repo autorise GitHub Actions à publier des packages
```

Puis lancer `claude` dans le dossier.

---

## 1. Prompt de lancement (phase 1)

```
Lis CLAUDE.md puis docs/SPEC-FlashFury.md en entier.

Avant de coder, donne-moi en 10 lignes max :
- ta compréhension du jeu
- les points de la spec qui te paraissent flous ou risqués
- ton plan pour la phase 1

Attends mon OK.

Ensuite, réalise la PHASE 1 (Socle) de la spec §16 :
- projet Vite + PixiJS v8 + TypeScript strict, architecture de ../NeonRift
- toutes les scènes vides et la navigation entre elles (Boot → Preload → Title → CharSelect → MapSelect → Game → GameOver, plus Shop, Book, Achievements, Settings accessibles depuis Title)
- arborescence complète de la spec §14, avec les JSON de data créés et typés (contenu minimal)
- SaveService avec l'abstraction localStorage / Capacitor Preferences
- Dockerfile multi-stage + config nginx
- ESLint + Vitest configurés
- docs/PROGRESS.md créé

Critère de fin : `npm run build`, `npm run lint` et `docker build .` passent, on navigue entre toutes les scènes. Commit, puis résumé.
```

---

## 2. Prompt pour chaque phase suivante

Remplacer `N` et le nom de la phase :

```
Relis docs/PROGRESS.md puis la PHASE N (<nom>) de docs/SPEC-FlashFury.md §16.

Donne-moi ton plan en 5-8 points, attends mon OK, puis réalise-la.

Critère de fin : jouable, build + lint + tests OK, PROGRESS.md à jour, commit.
Termine par : ce que je dois tester à la main, et les problèmes connus.
```

### Rappels à ajouter selon la phase

| Phase | À ajouter au prompt |
|---|---|
| 2 — Cœur du run | « Crée le stress test `?stress=500` et donne-moi les fps mesurés. On n'avance pas sous 55 fps. InputManager unique tactile + clavier + manette dès maintenant. » |
| 3 — Armes | « Chaque arme dans son fichier, une classe de base commune. Crée un mode debug pour donner n'importe quelle arme à n'importe quel niveau. » |
| 4 — Vagues | « Ajoute dans l'overlay debug un saut de temps (+1 min) pour tester les vagues tardives sans attendre. » |
| 5 — Boss | « Chaque attaque de boss doit être signalée au sol avant de frapper. Commande debug pour faire apparaître un boss direct. » |
| 7 — Méta | « Commande debug +10 000 doublons et reset de la sauvegarde. Teste la migration de sauvegarde. » |
| 7b — Comptes | « Sauvegarde de la méta sur le hub (`saves/flashfury`), fusion locale/hub testée, temps de fin de run envoyé au hub. Prépare l’ajout au hub (`HORS_LAUNCHER`, `JEUX`) et le service de la stack `jeux`, puis déploie avec le skill `deploiement-vps`. » |
| 7c — Manette | « Je dois pouvoir faire une soirée complète sans toucher la souris : connexion, menus, run, boutique. Liste-moi ce que tu as testé avec une manette Xbox et une PlayStation. » |
| 8 — DA | « Montre-moi d'abord 1 perso, 2 ennemis, 1 carte de level up et le HUD dans le style flash tattoo. On valide la DA avant de tout produire. » |
| 9 — APK | « Explique-moi chaque étape côté Android, je n'ai jamais fait de Capacitor. » |

---

## 3. Prompts utiles en cours de route

**Le jeu rame :**
```
Le jeu descend à <X> fps avec <Y> ennemis à <Z> min. Profile, trouve les 3 plus gros coûts, propose les correctifs avant de toucher au code.
```

**Équilibrage :**
```
Run de test : mort à <temps> avec <armes/passifs>. Trop facile / trop dur à cause de <ressenti>. Propose des ajustements dans les JSON uniquement, avec le raisonnement.
```

**Intégrer mes dessins :**
```
J'ai déposé de nouveaux PNG dans assets/custom/. Régénère l'atlas, vérifie que les clés correspondent bien et signale les tailles qui ne collent pas.
```

**Reprendre après une pause :**
```
Relis CLAUDE.md et docs/PROGRESS.md. Résume où on en est en 5 lignes et propose la suite.
```
