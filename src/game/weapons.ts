import { FOREVER, FX_BOLT, FX_WHIP, type Game, K_AURA, K_BOOMERANG, K_HOMING, K_ORBIT, K_STRAIGHT, K_ZONE, isProp, MAX_ENEMY_RADIUS, type OwnedWeapon, PIERCE_ALL } from './Game';

const chainHit = new Int32Array(32); // uid déjà touchés par l'éclair en cours (sans allocation)

// Un tir de l'arme w ; shot = rang dans la salve (0..amount-1). Comportements : spec §6.
export function fireWeapon(g: Game, w: OwnedWeapon, shot: number) {
  const s = w.s;
  const p = g.player;
  const e = g.enemies.f;
  const face = Math.atan2(p.faceY, p.faceX);
  const f = g.projectiles.f;
  switch (w.kind) {
    case 'needles': {
      // Rafale d'aiguilles dans la direction du mouvement.
      const a = face + (g.rng() - 0.5) * 2 * s.spread;
      g.shoot(w, K_STRAIGHT, p.x, p.y, Math.cos(a) * s.speed, Math.sin(a) * s.speed, s.life);
      break;
    }
    case 'anchor': {
      // Lancée vers l'ennemi le plus proche (sinon devant), revient comme un boomerang, perce tout.
      const t = g.nearest(p.x, p.y, s.range);
      const a = (t >= 0 ? Math.atan2(e.y[t] - p.y, e.x[t] - p.x) : face) + shot * ((2 * Math.PI) / Math.max(1, s.amount));
      const i = g.shoot(w, K_BOOMERANG, p.x, p.y, Math.cos(a) * s.speed, Math.sin(a) * s.speed, s.life * 3);
      if (i >= 0) {
        f.orbit[i] = s.life / 2; // durée de l'aller
        f.range[i] = s.speed; // vitesse du retour
        f.pierce[i] = PIERCE_ALL;
      }
      break;
    }
    case 'homing': {
      // Hirondelles : partent en éventail puis virent vers l'ennemi le plus proche.
      const a = face + (shot - (s.amount - 1) / 2) * 0.5 + (g.rng() - 0.5) * 0.3;
      g.shoot(w, K_HOMING, p.x, p.y, Math.cos(a) * s.speed, Math.sin(a) * s.speed, s.life);
      break;
    }
    case 'aura': {
      if (shot > 0) break; // une seule Rose, même avec un projectile en plus
      const i = g.shoot(w, K_AURA, p.x, p.y, 0, 0, FOREVER);
      if (i >= 0) f.pierce[i] = PIERCE_ALL;
      break;
    }
    case 'dagger':
    case 'heart': {
      // Vers l'ennemi le plus proche ; personne à portée : rien. Le Baiser rouge ralentit (slow).
      const t = g.nearest(p.x, p.y, s.range);
      if (t < 0) break;
      const a = Math.atan2(e.y[t] - p.y, e.x[t] - p.x) + (g.rng() - 0.5) * 0.15;
      g.shoot(w, K_STRAIGHT, p.x, p.y, Math.cos(a) * s.speed, Math.sin(a) * s.speed, s.life);
      break;
    }
    case 'chain': {
      // Éclair (id serpent) : `amount` éclairs, chacun saute `jumps` fois vers l'ennemi le plus proche pas encore touché.
      for (let c = 0; c < s.amount; c++) {
        let x = p.x;
        let y = p.y;
        let reach = s.range;
        for (let n = 0; n <= s.jumps && n < chainHit.length; n++) {
          const t = g.nearest(x, y, reach, chainHit, n);
          if (t < 0) break;
          chainHit[n] = e.uid[t];
          g.addFx(FX_BOLT, x, y, e.x[t], e.y[t], 0.18);
          x = e.x[t];
          y = e.y[t];
          g.hit(t, w.wi, s.damage, 0);
          if (s.poison) {
            // Hydre : empoisonne.
            e.psn[t] = Math.max(e.psn[t], s.poison);
            e.psnT[t] = Math.max(e.psnT[t], s.poisonTime);
          }
          reach = s.reach;
        }
      }
      break;
    }
    case 'orbit': {
      // Crânes enflammés répartis sur le cercle, pour s.life s.
      for (let k = 0; k < s.amount; k++) {
        const i = g.shoot(w, K_ORBIT, p.x, p.y, 0, 0, s.life);
        if (i < 0) break;
        f.ang[i] = (k / s.amount) * 2 * Math.PI;
        f.turn[i] = s.speed; // rad/s
        f.pierce[i] = PIERCE_ALL;
      }
      break;
    }
    case 'whip': {
      // Chaîne : coups alternés devant / derrière (côté du dernier mouvement), décalés vers le bas à partir du 3e.
      for (let k = 0; k < s.amount; k++) {
        const side = p.faceH * (k % 2 ? -1 : 1);
        const y0 = p.y - s.height / 2 + (k >> 1) * s.height;
        const x0 = side > 0 ? p.x : p.x - s.range;
        const n = g.grid.query(x0 + s.range / 2, y0 + s.height / 2, s.range / 2 + s.height / 2 + MAX_ENEMY_RADIUS, g.found);
        for (let q = 0; q < n; q++) {
          const j = g.found[q];
          const r = e.r[j];
          if (e.x[j] + r >= x0 && e.x[j] - r <= x0 + s.range && e.y[j] + r >= y0 && e.y[j] - r <= y0 + s.height) g.hit(j, w.wi, s.damage, s.hitCd, s.knock);
        }
        g.addFx(FX_WHIP, p.x, y0, side * s.range, s.height, 0.15);
        // Chaîne de l'enfer : le sol frappé brûle (zones de feu le long du coup).
        for (let z = 0; z < s.fire; z++) {
          const i = g.shoot(w, K_ZONE, x0 + ((z + 0.5) * s.range) / s.fire, y0 + s.height / 2, 0, 0, s.life);
          if (i < 0) break;
          f.radius[i] = s.height / 2;
          f.damage[i] = s.burn;
          f.pierce[i] = PIERCE_ALL;
        }
      }
      break;
    }
    case 'curse': {
      // Poupée maudite : marque `amount` ennemis à portée, pris au hasard ; ils explosent à leur mort (Game.reap).
      const n = g.grid.query(p.x, p.y, s.range, g.found);
      for (let k = 0; k < s.amount && k < n; k++) {
        const r = k + Math.floor(g.rng() * (n - k)); // tirage sans remise, en place
        const j = g.found[r];
        g.found[r] = g.found[k];
        if (!e.dead[j] && !isProp(e.type[j])) e.mark[j] = Math.max(e.mark[j], s.damage);
      }
      break;
    }
    case 'ball': {
      // Boulet : tourne lentement en grand cercle, en permanence.
      const i = g.shoot(w, K_ORBIT, p.x, p.y, 0, 0, FOREVER);
      if (i >= 0) {
        f.ang[i] = (shot / Math.max(1, s.amount)) * 2 * Math.PI;
        f.turn[i] = s.speed;
        f.pierce[i] = PIERCE_ALL;
      }
      break;
    }
    case 'puddle': {
      // Flaques au sol, au hasard autour du joueur : brûlent et ralentissent.
      for (let k = 0; k < s.amount; k++) {
        const a = g.rng() * 2 * Math.PI;
        const d = Math.sqrt(g.rng()) * s.range;
        const i = g.shoot(w, K_ZONE, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 0, 0, s.life);
        if (i >= 0) f.pierce[i] = PIERCE_ALL;
      }
      break;
    }
  }
}
