# Avancement — FLASH FURY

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
