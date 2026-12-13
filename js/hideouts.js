// Places to hide from the police: covered parking bays to pull a car into, and dumpsters to climb into on foot.
// While you're hidden the cops can only find you by coming right up to the spot, and they give up much sooner.
import { G, THREE, mat, colliders, hyp, rng } from './core.js';
import { N, bc, district, mapData } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';

const SIDES = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

export const Hideouts = {
  spots: [], // { x, z, ax, az, tx, tz, bin: {x, z} }  a = across the road (out of the block), t = along it
  hidingIn: null,
  init(scene) {
    const R = rng(4242), used = [];
    const m = { wall: mat('#8c857a', 0.9), roof: mat('#4a4f57', 0.7), stripe: mat('#e0b23a', 0.6), bin: mat('#2f6b3f', 0.6), lid: mat('#1f4a2b', 0.7) };
    const box = (g, w, h, d, x, y, z, mt) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mt); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    for (let tries = 0; tries < 400 && this.spots.length < 16; tries++) {
      const bx = 2 + Math.floor(R() * (N - 4)), bz = 2 + Math.floor(R() * (N - 4));
      const dist = district(bx, bz); if (dist === 'park') continue;
      const k = bc(bx, bz), side = 'nswe'[Math.floor(R() * 4)], [ax, az] = SIDES[side], tx = -az, tz = ax;
      const off = (R() - 0.5) * 30;
      // centre of the bay: in the parking lane, just off the block's edge
      const x = k.x + ax * 34 + tx * off, z = k.z + az * 34 + tz * off;
      if (used.some((u) => hyp(u.x, u.z, x, z) < 170)) continue;
      used.push({ x, z });
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = Math.atan2(tx, tz); // local z = along the road, local x = across
      // local +x points back toward the block
      const back = -1; // block side in local x
      box(g, 0.3, 3.4, 8, back * 2.3, 1.7, 0, m.wall); // back wall on the pavement edge
      box(g, 4.4, 0.25, 8.6, -0.2, 3.45, 0, m.roof); // roof over the bay
      box(g, 4.4, 0.12, 0.2, -0.2, 3.3, 4.2, m.stripe); box(g, 4.4, 0.12, 0.2, -0.2, 3.3, -4.2, m.stripe);
      box(g, 1.8, 3.4, 0.25, back * 1.45, 1.7, 4.2, m.wall); box(g, 1.8, 3.4, 0.25, back * 1.45, 1.7, -4.2, m.wall); // half side walls
      // a dumpster on the pavement next to it
      const bin = new THREE.Group(); box(bin, 1.1, 1.2, 1.9, 0, 0.85, 0, m.bin); box(bin, 1.2, 0.12, 2.0, 0, 1.5, 0, m.lid);
      bin.position.set(back * 1.3, 0, 6.2); g.add(bin);
      g.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = true; });
      scene.add(g);
      // world-space bits
      const sgn = Math.atan2(tx, tz), c = Math.cos(sgn), s = Math.sin(sgn);
      const toW = (lx, lz) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c });
      const bw = toW(back * 1.3, 6.2), wb = toW(back * 2.3, 0);
      colliders.add({ x0: bw.x - 1.1, x1: bw.x + 1.1, z0: bw.z - 1.1, z1: bw.z + 1.1, h: 1.6 });
      const along = Math.abs(tx) > 0.5;
      colliders.add(along ? { x0: wb.x - 4, x1: wb.x + 4, z0: wb.z - 0.2, z1: wb.z + 0.2, h: 3.4 } : { x0: wb.x - 0.2, x1: wb.x + 0.2, z0: wb.z - 4, z1: wb.z + 4, h: 3.4 });
      const spot = { x, z, ax, az, tx, tz, bin: bw };
      this.spots.push(spot);
      mapData.landmarks.push({ x, z, label: 'Hide', c: '#7d93c9', small: true });
      G.interactables.push({
        getPos: () => spot.bin, r: 2.2, carR: 0.01,
        label: 'Hide in the dumpster',
        active: () => !this.hidingIn && !Player.car && G.wanted > 0 && G.mode === 'play',
        act: () => this.climbIn(spot),
      });
    }
    G.interactables.push({ getPos: () => (this.hidingIn ? this.hidingIn.bin : { x: 1e9, z: 1e9 }), r: 3, carR: 0.01, label: 'Climb out', active: () => !!this.hidingIn, act: () => this.climbOut() });
    G.hideouts = this;
  },
  climbIn(spot) {
    this.hidingIn = spot; G.hiding = true; Player.human.root.visible = false;
    Player.pos.set(spot.bin.x, Player.pos.y, spot.bin.z); Player.vx = Player.vz = 0;
    Sound.thud && Sound.thud(); HUD.toast('Hiding. Stay put until the police give up.', 'calm');
  },
  climbOut() {
    const s = this.hidingIn; if (!s) return;
    this.hidingIn = null; G.hiding = false; Player.human.root.visible = true;
    Player.pos.x = s.bin.x + s.ax * 1.6; Player.pos.z = s.bin.z + s.az * 1.6; // step out toward the road
  },
  // is the player tucked into a parking bay (car stopped under the roof) or a dumpster?
  update() {
    let hid = null;
    if (this.hidingIn) { hid = this.hidingIn; if (Player.car) this.climbOut(); }
    else if (Player.car && Math.abs(Player.car.speed) < 1.5) {
      const p = Player.car.pos;
      for (const s of this.spots) {
        const dx = p.x - s.x, dz = p.z - s.z, across = dx * s.ax + dz * s.az, along = dx * s.tx + dz * s.tz;
        if (Math.abs(along) < 4 && across > -2.6 && across < 2.2) { hid = s; break; }
      }
    }
    if (hid && !G.hidden && G.wanted > 0) HUD.toast(this.hidingIn ? 'Hidden in the dumpster.' : 'Hidden under the roof. Stay still.', 'calm');
    G.hidden = !!hid; G.hideSpot = hid;
  },
  nearest(x, z, max = 1e9) { let b = null, bd = max; for (const s of this.spots) { const d = hyp(s.x, s.z, x, z); if (d < bd) { bd = d; b = s; } } return b; },
};
