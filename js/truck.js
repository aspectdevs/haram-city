// ---------- The shipment truck: the crew rides in the back while Muhammad drives ----------
// A box truck that drives itself along one long, fixed route (the same on every screen). The host
// moves it and tells everyone how far along it is. The crew stands in the cargo box and walks
// around in it; two big holes in each side let them shoot out, and the roller shutter at the back
// keeps sliding up when the broken latch gives, which is when the infected can get at them.
import { G, THREE, clamp, damp, hyp, rand, pick, mat, canvasTex } from './core.js';
import { roadPos, groundY, CELL } from './world.js';
import { SITE } from './interiors.js';
import { seatedDriver, LOOKS } from './actors.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Net } from './net.js';
import { Outbreak, KIND } from './outbreak.js';

let scene;
const HW = 1.25, BACK = -4.3, FRONT = 2.0, FLOOR = 1.05, ROOF = 3.55; // the cargo box, in the truck's own frame
const HOLES = [[-3.25, -1.95], [-0.65, 0.65]], HY = [1.75, 2.6]; // side holes: along the box, and how high
const SPOTS = [[-0.6, -3.4], [0.6, -3.4], [-0.75, -1.3], [0.75, -1.3], [-0.6, 0.9], [0.6, 0.9]];
const LANE_OFF = 3.6;

// the long way round: start at the depot, end at the warehouse door (block intersections)
const ROUTE = [[6, 18], [6, 8], [12, 8], [12, 4], [20, 4], [20, 12], [16, 12], [16, 14], [22, 14]];
const LINES = {
  go: [['Muhammad', "Everyone in the back? Hold on to something. It's a long way round to the port."], ['Muhammad', "Rayyan's men watch the main roads. We take the back streets."]],
  open: [[['Muhammad', "The shutter's going up! The latch is broken. Keep them off the back!"]], [['Muhammad', "It's open again! Shoot anything that grabs on!"]], [['Muhammad', 'Shutter! Watch the back!']]],
  shut: [[['Muhammad', 'Shutter is down. Breathe.']], [['Muhammad', 'Closed again. Reload while you can.']]],
  chat: [
    [['Muhammad', 'My father drove this road every morning. Flour for the bakery. He knew every pothole.']],
    [['Muhammad', 'Use the holes in the sides. Pick them off before they reach us.']],
    [['Muhammad', "If anyone goes down back there, the prayer mat is by the cab. Make dua. I'll keep driving."]],
  ],
  block: [['Muhammad', "Roadblock! Two of Rayyan's cars across the road. I have to stop. Clear them out!"]],
  blockDone: [['Muhammad', "Road's clear. Hold on!"]],
  jam: [['Muhammad', "A bus across the road. I'm pushing it out of the way. Slow and loud. They're coming!"]],
  jamDone: [['Muhammad', "We're through! Alhamdulillah."]],
  gate: [['Muhammad', "Rayyan's checkpoint. I'm dropping the shutter. Nobody make a sound."]],
  gateOk: [['Muhammad', "We're past them. They didn't even look up."]],
  gateBad: [['Muhammad', 'They heard us! Hold on, I am not stopping!']],
  end: [['Muhammad', "Bay nine. Rayyan's warehouse. Everyone out. Quietly."]],
};

export const Truck = {
  on: false, s: 0, v: 0, door: 0, doorT: 40, doorWant: 0, ev: null, evDone: {},
  init(sc) { scene = sc; G.truck = this; },
  // ---- the route ----
  buildPath() {
    const dep = SITE.depot, wh = SITE.warehouse;
    const start = { x: dep.doorOut.x + 14, z: roadPos(dep.bz) }, end = { x: wh.doorOut.x - 10.4, z: wh.doorOut.z }; // the road in front of the warehouse door
    const raw = [start, ...ROUTE.map(([i, j]) => ({ x: roadPos(i), z: roadPos(j) })), end];
    // keep to the right-hand lane, and round the corners
    const dir = (a, b) => { const l = hyp(a.x, a.z, b.x, b.z) || 1; return { x: (b.x - a.x) / l, z: (b.z - a.z) / l }; };
    const right = (d) => ({ x: d.z, z: -d.x });
    const pts = [];
    for (let k = 0; k < raw.length; k++) {
      const p = raw[k], dIn = k > 0 ? dir(raw[k - 1], p) : dir(p, raw[k + 1]), dOut = k < raw.length - 1 ? dir(p, raw[k + 1]) : dIn;
      const rIn = right(dIn), rOut = right(dOut);
      const turn = Math.abs(dIn.x * dOut.z - dIn.z * dOut.x) > 0.5;
      const c = { x: p.x + (rIn.x + (turn ? rOut.x : 0)) * LANE_OFF, z: p.z + (rIn.z + (turn ? rOut.z : 0)) * LANE_OFF };
      if (turn) {
        const R = 9, A = { x: c.x - dIn.x * R, z: c.z - dIn.z * R }, B = { x: c.x + dOut.x * R, z: c.z + dOut.z * R };
        for (let t = 0; t <= 6; t++) { const a = t / 6, k0 = (1 - a) * (1 - a), k1 = 2 * a * (1 - a), k2 = a * a; pts.push({ x: A.x * k0 + c.x * k1 + B.x * k2, z: A.z * k0 + c.z * k1 + B.z * k2, corner: true }); }
      } else pts.push(c);
    }
    let L = 0; pts[0].s = 0;
    for (let k = 1; k < pts.length; k++) { L += hyp(pts[k].x, pts[k].z, pts[k - 1].x, pts[k - 1].z); pts[k].s = L; }
    this.pts = pts; this.L = L;
    // where things happen on the way (as distances along the route)
    this.events = [{ id: 'block', at: L * 0.22, dur: 50 }, { id: 'jam', at: L * 0.5, dur: 40 }, { id: 'gate', at: L * 0.78, dur: 26 }];
  },
  at(s) {
    const P = this.pts; s = clamp(s, 0, this.L);
    let lo = 0, hi = P.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].s <= s) lo = m; else hi = m; }
    const a = P[lo], b = P[hi], k = (s - a.s) / ((b.s - a.s) || 1);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  },
  cornerAhead(s) { for (const p of this.pts) if (p.corner && p.s > s && p.s < s + 26) return true; return false; },
  // ---- the truck itself ----
  build() {
    if (this.g) return;
    const g = new THREE.Group(), body = mat('#e7e4dc', { roughness: 0.6 }), dark = mat('#26282c', { roughness: 0.7 }), cabM = mat('#c62f2f', { roughness: 0.45, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({ color: '#9fc4d8', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.5, depthWrite: false });
    const bx = (w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    // chassis and floor
    bx(2.3, 0.45, 8.4, 0, 0.55, -0.9, dark); bx(2 * HW + 0.1, 0.1, FRONT - BACK, 0, FLOOR - 0.1, (FRONT + BACK) / 2, mat('#6b5a46', { roughness: 0.9 }));
    // cargo box: a solid front wall, sides with two big holes each, a roof
    const H = ROOF - FLOOR;
    bx(2 * HW + 0.1, H, 0.1, 0, FLOOR, FRONT, body);
    bx(2 * HW + 0.2, 0.1, FRONT - BACK + 0.1, 0, ROOF, (FRONT + BACK) / 2, body);
    for (const sx of [-1, 1]) {
      const x = sx * (HW + 0.03);
      bx(0.06, HY[0] - FLOOR, FRONT - BACK, x, FLOOR, (FRONT + BACK) / 2, body);
      bx(0.06, ROOF - HY[1], FRONT - BACK, x, HY[1], (FRONT + BACK) / 2, body);
      let z = BACK; for (const [a, b] of HOLES) { bx(0.06, HY[1] - HY[0], a - z, x, HY[0], (a + z) / 2, body); z = b; } bx(0.06, HY[1] - HY[0], FRONT - z, x, HY[0], (FRONT + z) / 2, body);
      for (const [a, b] of HOLES) { bx(0.1, 0.06, b - a + 0.1, x, HY[0] - 0.06, (a + b) / 2, dark); bx(0.1, 0.06, b - a + 0.1, x, HY[1], (a + b) / 2, dark); } // torn metal edges
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.55), new THREE.MeshBasicMaterial({ map: this.signTex(), transparent: true }));
      sign.position.set(sx * (HW + 0.07), 3.05, -2.0); sign.rotation.y = sx * Math.PI / 2; g.add(sign);
    }
    // the inside: lighter walls, sacks and crates, a lamp, Muhammad's prayer mat by the cab
    for (const sx of [-1, 1]) bx(0.02, 0.4, FRONT - BACK - 0.2, sx * (HW - 0.04), FLOOR + 0.05, (FRONT + BACK) / 2, mat('#8a6a3c'));
    bx(0.8, 0.5, 0.6, -0.8, FLOOR, 1.5, mat('#c9b48a')); bx(0.6, 0.45, 0.5, 0.85, FLOOR, 1.55, mat('#8a6a3c'));
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.6).rotateX(-Math.PI / 2), mat('#7a1424', { roughness: 0.95 })); rug.position.set(0, FLOOR + 0.02, 0.2); g.add(rug);
    const lampM = new THREE.MeshBasicMaterial({ color: '#ffe3a8' }); bx(0.5, 0.06, 0.2, 0, ROOF - 0.08, -1, lampM);
    this.lamp = new THREE.PointLight('#ffd9a0', 0, 9, 1.6); this.lamp.position.set(0, ROOF - 0.4, -1); g.add(this.lamp);
    // roller shutter at the back
    this.shutter = bx(2 * HW + 0.1, H, 0.08, 0, FLOOR, BACK - 0.04, mat('#b9bcc0', { roughness: 0.5, metalness: 0.5 }));
    for (let k = 0; k < 9; k++) { const rib = new THREE.Mesh(new THREE.BoxGeometry(2 * HW + 0.12, 0.03, 0.1), dark); rib.position.set(0, -H / 2 + (k + 0.5) * H / 9, 0); this.shutter.add(rib); }
    bx(2 * HW + 0.3, 0.12, 0.3, 0, FLOOR - 0.12, BACK - 0.1, dark); // bumper
    // cab
    bx(2.3, 1.2, 2.1, 0, 0.95, 3.2, cabM); bx(2.3, 0.9, 1.4, 0, 2.15, 2.85, cabM);
    const ws = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.8), glass); ws.position.set(0, 2.6, 3.56); ws.rotation.x = -0.2; g.add(ws);
    for (const sx of [-1, 1]) { const sw = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), glass); sw.position.set(sx * 1.16, 2.6, 2.85); sw.rotation.y = sx * Math.PI / 2; g.add(sw); }
    bx(2.4, 0.3, 0.3, 0, 0.7, 4.25, dark);
    const hl = new THREE.MeshBasicMaterial({ color: '#fff4d6' }); for (const sx of [-1, 1]) bx(0.35, 0.2, 0.05, sx * 0.8, 1.35, 4.27, hl);
    // wheels
    this.wheels = [];
    for (const [z, sx] of [[3.0, -1], [3.0, 1], [-2.4, -1], [-2.4, 1], [-3.4, -1], [-3.4, 1]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.36, 16).rotateZ(Math.PI / 2), dark); w.position.set(sx * 1.05, 0.52, z); g.add(w); this.wheels.push(w);
    }
    // Muhammad at the wheel
    const m = seatedDriver(LOOKS.muhammad); m.position.set(-0.05, 0.45, 2.45); g.add(m); this.driver = m;
    this.g = g; g.visible = false; scene.add(g);
  },
  signTex() { return canvasTex(512, 80, (c, w, h) => { c.fillStyle = '#c62f2f'; c.font = '900 50px Barlow, Anton, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('RAYYAN LOGISTICS', w / 2, h / 2); }); },
  // ---- the frame ----
  local(x, z) { const dx = x - this.pos.x, dz = z - this.pos.z; return { u: dx * this.rx + dz * this.rz, v: dx * this.fx + dz * this.fz }; },
  world(u, v) { return { x: this.pos.x + this.rx * u + this.fx * v, z: this.pos.z + this.rz * u + this.fz * v }; },
  place(s) {
    const a = this.at(s), b = this.at(s + 3), c = this.at(s - 3), h = Math.atan2(b.x - c.x, b.z - c.z);
    const ox = this.pos ? this.pos.x : a.x, oz = this.pos ? this.pos.z : a.z;
    this.pos = { x: a.x, z: a.z }; this.heading = h; this.y = groundY(a.x, a.z);
    this.fx = Math.sin(h); this.fz = Math.cos(h); this.rx = this.fz; this.rz = -this.fx;
    this.vx = (a.x - ox) / Math.max(1e-3, this.dt || 0.016); this.vz = (a.z - oz) / Math.max(1e-3, this.dt || 0.016);
    this.g.position.set(a.x, this.y, a.z); this.g.rotation.y = h;
  },
  // ---- start and stop ----
  start() {
    this.build(); if (!this.pts) this.buildPath();
    this.on = true; this.arrived = false; this.s = 0; this.v = 0; this.door = 0; this.doorWant = 0; this.doorT = rand(25, 40); this.ev = null; this.evDone = {}; this.chatI = 0; this.chatT = 70; this.pos = null;
    this.dt = 0.016; this.place(0); this.g.visible = true;
    // a mat in the back, so a downed rider can be brought back while the truck drives
    this.mat = { x: 0, z: 0, g: new THREE.Group(), glow: { material: { opacity: 0 } }, icon: { x: 0, z: 0, c: '#e8262f', r: 0, plus: true }, moving: true };
    Outbreak.mats.push(this.mat);
    this.passive = [];
    if (Net.isHost()) setTimeout(() => { if (this.on) this.say(LINES.go); }, 2500);
  },
  board(slot) {
    if (Player.car) Player.leaveCar(true);
    if (G.crew && Player.rideCar) G.crew.exitRide();
    const sp = SPOTS[slot % SPOTS.length], p = this.world(sp[0], sp[1]);
    Player.teleport(p.x, p.z, this.heading + Math.PI, this.y + FLOOR);
    Player.cargo = this; this.cl = { u: sp[0], v: sp[1] }; this.prev = { x: p.x, z: p.z };
    Player.camYaw = this.heading; // looking out the back
  },
  unboard(slot) {
    if (Player.cargo !== this) return;
    Player.cargo = null;
    const wh = SITE.warehouse, a = (slot / 6) * Math.PI * 2, x = wh.doorOut.x - 4 + Math.cos(a) * 2.2, z = wh.doorOut.z + Math.sin(a) * 2.2;
    Player.teleport(x, z, Math.atan2(wh.doorIn.x - x, wh.doorIn.z - z));
  },
  stop() {
    this.on = false; if (this.g) this.g.visible = false;
    const i = Outbreak.mats.indexOf(this.mat); if (i >= 0) Outbreak.mats.splice(i, 1);
    if (Player.cargo === this) Player.cargo = null;
  },
  // ---- the player in the back: walks around inside, carried by the truck ----
  hold(P) {
    if (!this.on || !this.pos) { P.cargo = null; return; }
    const prev = this.prev || { x: P.pos.x, z: P.pos.z }, dx = P.pos.x - prev.x, dz = P.pos.z - prev.z;
    let u = this.cl.u + dx * this.rx + dz * this.rz, v = this.cl.v + dx * this.fx + dz * this.fz;
    u = clamp(u, -HW + 0.35, HW - 0.35); v = clamp(v, BACK + 0.4, FRONT - 0.45);
    const p = this.world(u, v); P.pos.set(p.x, this.y + FLOOR, p.z);
    this.cl = { u, v }; this.prev = { x: p.x, z: p.z };
    P.cargoUV = this.cl;
  },
  // can an infected person at this spot get at the riders? (only through the openings)
  canReach(pos) {
    if (!this.on || !this.pos) return true;
    const L = this.local(pos.x, pos.z);
    if (L.v < BACK + 0.2 && Math.abs(L.u) < HW + 0.3) return this.door > 0.55;
    if (Math.abs(L.u) > HW - 0.1 && Math.abs(this.v) < 4) return HOLES.some(([a, b]) => L.v > a - 0.3 && L.v < b + 0.3);
    return false;
  },
  pushOut(p, r) {
    if (!this.pos) return;
    const L = this.local(p.x, p.z), hu = HW + r, v0 = BACK - r - 0.05, v1 = 4.3 + r;
    if (Math.abs(L.u) >= hu || L.v <= v0 || L.v >= v1) return;
    const du = hu - Math.abs(L.u), dvB = L.v - v0, dvF = v1 - L.v, m = Math.min(du, dvB, dvF);
    let u = L.u, v = L.v;
    if (m === du) u = Math.sign(L.u || 1) * hu; else if (m === dvB) v = v0; else v = v1;
    const w = this.world(u, v); p.x = w.x; p.z = w.z;
  },
  // how far a bullet fired from inside gets before it hits the box (the holes and an open shutter let it out)
  shotLimit(o, d, maxT) {
    if (Player.cargo !== this || !this.pos) return maxT;
    const L = this.local(o.x, o.z), du = d.x * this.rx + d.z * this.rz, dv = d.x * this.fx + d.z * this.fz, y0 = o.y - this.y;
    let t = maxT, face = null;
    if (Math.abs(du) > 1e-5) { const tu = ((du > 0 ? HW : -HW) - L.u) / du; if (tu > 0 && tu < t) { t = tu; face = 'side'; } }
    if (Math.abs(dv) > 1e-5) { const tv = ((dv > 0 ? FRONT : BACK) - L.v) / dv; if (tv > 0 && tv < t) { t = tv; face = dv > 0 ? 'front' : 'back'; } }
    if (Math.abs(d.y) > 1e-5) { const ty = ((d.y > 0 ? ROOF : FLOOR) - y0) / d.y; if (ty > 0 && ty < t) { t = ty; face = 'roofl'; } }
    if (!face) return maxT;
    const v = L.v + dv * t, y = y0 + d.y * t;
    if (face === 'side' && y > HY[0] && y < HY[1] && HOLES.some(([a, b]) => v > a && v < b)) return maxT;
    if (face === 'back' && y < FLOOR + this.door * (ROOF - FLOOR) - 0.05) return maxT;
    return t;
  },
  // ---- every frame ----
  update(dt) {
    if (!this.on) return;
    this.dt = dt;
    const host = Net.isHost();
    if (host) this.hostDrive(dt);
    else { this.s = this.ts === undefined ? this.s : damp(this.s, this.ts + (this.tv || 0) * 0.05, 6, dt); this.v = this.tv || 0; this.door = damp(this.door, this.tdoor || 0, 5, dt); }
    this.place(this.s);
    // the shutter rolls up into the roof
    const H = ROOF - FLOOR; this.shutter.scale.y = Math.max(0.04, 1 - this.door); this.shutter.position.y = FLOOR + H / 2 + (H / 2) * this.door;
    for (const w of this.wheels) w.rotation.x += this.v * dt / 0.52;
    this.lamp.intensity = Player.cargo === this ? 5 + Math.sin(G.t * 23) * (this.door > 0.5 ? 1.5 : 0.3) : 0;
    // Muhammad: seated, hands on the wheel
    const mp = this.world(0, 0.2); this.mat.x = mp.x; this.mat.z = mp.z;
    if (Player.cargo === this) {
      Player.cargo.vx = this.vx; Player.cargo.vz = this.vz;
      const left = Math.max(0, this.L - this.s);
      if (!G.cutCam) HUD.setObjective(`${this.ev ? this.evText() : 'Ride to the port · shoot through the holes'} · ${(left / 1000).toFixed(1)} km to go${this.door > 0.5 ? ' · SHUTTER OPEN' : ''}`);
    }
    // the passive goons at the checkpoint turn on everyone if one is hit
    if (this.passive.length) for (const e of this.passive) if (e.st >= 2 || e.flinch > 0.15) { this.alarm(); break; }
  },
  evText() { return { block: 'Roadblock · clear Rayyan\'s men', jam: 'Pushing the bus · hold them off', gate: 'Checkpoint · do not shoot' }[this.ev.id] || ''; },
  say(lines) { G.crewRadio && G.crewRadio(lines); },
  hostDrive(dt) {
    // events: stop for a roadblock, crawl past a bus, roll quietly through a checkpoint
    if (!this.ev) for (const e of this.events) if (!this.evDone[e.id] && this.s >= e.at) { this.ev = { ...e, t: 0 }; this.evDone[e.id] = true; this.startEvent(this.ev); break; }
    let want = this.cornerAhead(this.s) ? 5 : 10;
    if (this.ev) {
      const e = this.ev; e.t += dt;
      want = e.id === 'block' ? 0 : e.id === 'jam' ? 1.4 : 3;
      if (e.t > e.dur) { this.endEvent(e); this.ev = null; }
    }
    if (this.s > this.L - 40) want = Math.min(want, Math.max(0, (this.L - this.s) * 0.25));
    this.v = damp(this.v, want, want < this.v ? 1.6 : 0.7, dt);
    this.s = Math.min(this.L, this.s + this.v * dt);
    // the broken latch: the shutter slides up every so often, more often later on
    if (!this.ev || this.ev.id !== 'gate') {
      this.doorT -= dt;
      if (this.doorT <= 0) {
        this.doorWant = this.doorWant ? 0 : 1;
        this.doorT = this.doorWant ? rand(16, 26) : rand(28, 50) * (1 - 0.4 * this.s / this.L);
        this.say(pick(this.doorWant ? LINES.open : LINES.shut));
        if (this.doorWant) Sound.door();
      }
    }
    this.door = damp(this.door, this.doorWant, 3, dt);
    // a little talk on the long straights
    this.chatT -= dt; if (this.chatT <= 0 && this.chatI < LINES.chat.length && !this.ev) { this.say(LINES.chat[this.chatI++]); this.chatT = 95; }
    // the infected chase the truck: more of them when it is slow
    const slow = this.v < 4;
    const dz = this.ev && this.ev.id === 'gate' ? null : { max: slow ? 26 : 16, rate: slow ? 0.35 : 0.9, runners: 0.8, rMin: 26, rMax: 50 };
    if (!dz) { if (Outbreak.dir) Outbreak.setDirector(null); this.dz = null; }
    else { if (!this.dz || this.dz.max !== dz.max || Outbreak.dir !== this.dz) { this.dz = dz; Outbreak.setDirector(dz); } this.dz.at = slow ? { x: this.pos.x, z: this.pos.z } : this.ahead(70); }
    if (!this.arrived && this.s >= this.L - 0.5 && this.v < 0.5) { this.arrived = true; this.say(LINES.end); }
    this.sendT = (this.sendT || 0) - dt;
    if (this.sendT <= 0) { this.sendT = 0.1; Net.send('trk', { s: +this.s.toFixed(1), v: +this.v.toFixed(1), d: +this.doorWant, a: this.arrived ? 1 : 0 }); }
  },
  ahead(d) { const p = this.at(this.s + d); return { x: p.x, z: p.z }; },
  onPacket(m) { this.ts = m.s; this.tv = m.v; this.tdoor = m.d; if (m.a && !this.arrived) this.arrived = true; if (Math.abs(this.s - m.s) > 40) this.s = m.s; },
  startEvent(e) {
    const p = this.ahead(e.id === 'block' ? 14 : 10);
    if (e.id === 'block') {
      this.say(LINES.block); this.doorWant = 1; this.doorT = e.dur + 8;
      for (let i = 0; i < 3 + (Net.list().length || 1); i++) { const a = rand(0, 6.28); Outbreak.spawnOne(KIND.GOON, p.x + Math.cos(a) * rand(4, 9), p.z + Math.sin(a) * rand(4, 9)); }
      this.blockCars = this.blockCars || [];
    } else if (e.id === 'jam') { this.say(LINES.jam); this.doorWant = 1; this.doorT = e.dur + 5; }
    else if (e.id === 'gate') {
      this.say(LINES.gate); this.doorWant = 0; this.doorT = e.dur + 10; this.passive = [];
      for (let i = 0; i < 5; i++) { const side = i % 2 ? 1 : -1, q = this.at(this.s + 8 + i * 5), e2 = Outbreak.spawnOne(KIND.GOON, q.x + this.rx * side * 3.5, q.z + this.rz * side * 3.5); e2.passive = true; e2.vmax = 0; this.passive.push(e2); }
      Outbreak.setDirector(null);
    }
  },
  alarm() {
    if (!this.passive.length) return;
    for (const e of this.passive) { e.passive = false; e.vmax = 4.4; }
    this.passive = []; this.say(LINES.gateBad); this.doorWant = 1; this.doorT = 20;
  },
  endEvent(e) {
    if (e.id === 'block') this.say(LINES.blockDone);
    else if (e.id === 'jam') this.say(LINES.jamDone);
    else if (e.id === 'gate') { if (this.passive.length) this.say(LINES.gateOk); for (const g of this.passive) Outbreak.dropEnt(g); this.passive = []; }
  },
};
