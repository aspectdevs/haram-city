// Gas stations: only three in the whole city, so running low is a real decision.
// Each is a roadside stop over the parking lane: pull in under the canopy, stop, and the tank fills
// (or the battery charges, for electric cars and scooters).
import { G, THREE, mat, colliders, hyp, rng } from './core.js';
import { N, bc, mapData } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';

const SIDES = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

function signTex(text, bg, fg) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 256, 96); x.fillStyle = fg; x.font = 'bold 58px Anton, Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export const Stations = {
  list: [],
  init(scene) {
    const R = rng(9131);
    const m = { roof: mat('#f2f0ea', 0.6), band: mat('#e8452c', 0.5), post: mat('#c9ccd1', 0.4), pump: mat('#2b2f36', 0.5), pumpTop: mat('#e8452c', 0.5), ev: mat('#1f8fff', 0.4), base: mat('#9a958c', 0.9) };
    const glowM = new THREE.MeshBasicMaterial({ color: '#fff6dd' });
    const signM = new THREE.MeshBasicMaterial({ map: signTex('GAS · EV', '#e8452c', '#fff') });
    const box = (g, w, h, d, x, y, z, mt, shadow = true) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mt); b.position.set(x, y, z); b.castShadow = b.receiveShadow = shadow; g.add(b); return b; };
    const taken = (G.hideouts ? G.hideouts.spots : []).map((s) => ({ x: s.x, z: s.z }));
    for (let tries = 0; tries < 500 && this.list.length < 3; tries++) {
      const bx = 2 + Math.floor(R() * (N - 4)), bz = 2 + Math.floor(R() * (N - 4));
      const k = bc(bx, bz), side = 'nswe'[Math.floor(R() * 4)], [ax, az] = SIDES[side], tx = -az, tz = ax;
      const x = k.x + ax * 34, z = k.z + az * 34;
      // spread out across the city, and clear of the hiding spots
      if (this.list.some((s) => hyp(s.x, s.z, x, z) < 420) || taken.some((s) => hyp(s.x, s.z, x, z) < 40)) continue;
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = Math.atan2(tx, tz); // local z along the road, local x across (−x toward the block)
      box(g, 0.25, 0.25, 16, -2.6, 0.12, 0, m.base); // pump island kerb
      box(g, 5.6, 0.35, 16.5, -0.4, 4.4, 0, m.roof); // canopy
      box(g, 5.7, 0.5, 16.6, -0.4, 4.05, 0, m.band); // red fascia
      for (const lz of [-5.5, 0, 5.5]) box(g, 3.2, 0.04, 0.5, -0.4, 4.0, lz, glowM, false); // canopy lights
      for (const lz of [-6.5, 6.5]) box(g, 0.3, 4.0, 0.3, -2.6, 2.0, lz, m.post);
      for (const lz of [-3.2, 3.2]) { // fuel pumps
        box(g, 0.6, 1.5, 0.9, -2.6, 0.95, lz, m.pump); box(g, 0.62, 0.3, 0.92, -2.6, 1.8, lz, m.pumpTop);
        box(g, 0.05, 0.3, 0.4, -2.28, 1.25, lz, glowM, false);
      }
      box(g, 0.45, 1.6, 0.5, -2.6, 1.0, 0, m.ev); box(g, 0.05, 0.25, 0.3, -2.36, 1.35, 0, glowM, false); // EV charger
      const pole = box(g, 0.25, 6, 0.25, -3.4, 3, 9.4, m.post); pole.castShadow = true;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), signM); sign.position.set(-3.4, 6.3, 9.4); sign.rotation.y = Math.PI / 2; g.add(sign);
      const sign2 = sign.clone(); sign2.rotation.y = -Math.PI / 2; g.add(sign2);
      scene.add(g);
      // pumps are solid
      const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y), toW = (lx, lz) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c });
      for (const lz of [-3.2, 0, 3.2]) { const p = toW(-2.6, lz); colliders.add({ x0: p.x - 0.5, x1: p.x + 0.5, z0: p.z - 0.5, z1: p.z + 0.5, h: 2 }); }
      const st = { x, z, ax, az, tx, tz };
      this.list.push(st);
      mapData.landmarks.push({ x, z, label: 'Gas', c: '#ff7a3d' });
    }
    G.stations = this.list;
  },
  // stopped under a canopy: fill up
  update(dt) {
    const car = Player.car; let at = null;
    if (car && Math.abs(car.speed) < 1.5) {
      for (const s of this.list) {
        const dx = car.pos.x - s.x, dz = car.pos.z - s.z, along = dx * s.tx + dz * s.tz, across = dx * s.ax + dz * s.az;
        if (Math.abs(along) < 8.5 && across > -2.4 && across < 3.2) { at = s; break; }
      }
    }
    if (at && car.fuel < 99.5) {
      if (!this.filling) { this.filling = true; Sound.tone && Sound.tone(car.electric ? 1200 : 520, 0.12, 'sine', 0.05); }
      car.fuel = Math.min(100, car.fuel + dt * (car.electric ? 14 : 22));
      HUD.prompt(`${car.electric ? 'Charging' : 'Filling up'}… ${Math.floor(car.fuel)}%`);
      if (car.fuel >= 99.5) { HUD.toast(car.electric ? 'Battery full.' : 'Tank full.', 'good'); Sound.blip && Sound.blip(); }
    } else this.filling = false;
  },
};
