import { G, THREE, clamp, damp, dampAngle, angDiff, key, hit, axis, mat, colliders, rayHit, resolveCircle, canvasTex } from './core.js';
import { HALF } from './world.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { cutscene } from './cutscene.js';

// ---------- The old airfield south of the city, and the secret in Hangar 3 ----------
// The jet can fly anywhere, but it never hits a building: it pulls itself up and away.
const AZ = HALF - 720; // the airfield sits just south of the city's edge
const RWY_Z = 772 + AZ, RWY_X0 = -620, RWY_X1 = 380, RWY_W = 36;
const HANGAR = { x0: 400, x1: 470, z0: 748 + AZ, z1: 796 + AZ, h: 16 };
const JET_SPOT = { x: 438, z: 772 + AZ, h: -Math.PI / 2 };
let scene;

function m(geo, material, x, y, z, parent) { const o = new THREE.Mesh(geo, material); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; (parent || scene).add(o); return o; }
function solid(x0, x1, z0, z1, h, color, y0 = 0) {
  const o = m(new THREE.BoxGeometry(x1 - x0, h - y0, z1 - z0), mat(color, { roughness: 0.8 }), (x0 + x1) / 2, y0 + (h - y0) / 2, (z0 + z1) / 2);
  colliders.add({ x0, x1, z0, z1, h });
  return o;
}

function buildAirfield() {
  const runwayT = canvasTex(1024, 64, (x, w, h) => {
    x.fillStyle = '#3c3d40'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; x.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    x.fillStyle = '#e8e4d8'; for (let X = 10; X < w; X += 64) x.fillRect(X, h / 2 - 1.5, 32, 3);
    x.fillRect(0, 3, w, 2); x.fillRect(0, h - 5, w, 2);
  }, { repeat: [6, 1] });
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(RWY_X1 - RWY_X0, RWY_W), new THREE.MeshStandardMaterial({ map: runwayT, roughness: 0.9 }));
  rw.rotation.x = -Math.PI / 2; rw.position.set((RWY_X0 + RWY_X1) / 2, 0.02, RWY_Z); rw.receiveShadow = true; scene.add(rw);
  // threshold stripes at each end
  const white = mat('#e8e4d8', { roughness: 0.8 });
  for (const ex of [RWY_X0 + 10, RWY_X1 - 10]) for (let i = -3; i <= 3; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), white); s.rotation.x = -Math.PI / 2; s.position.set(ex, 0.03, RWY_Z + i * 4.4); scene.add(s); }
  // apron + access road from the city's south edge
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(120, 70), mat('#58595c', { roughness: 0.95 }));
  apron.rotation.x = -Math.PI / 2; apron.position.set(410, 0.015, 770 + AZ); apron.receiveShadow = true; scene.add(apron);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 50), mat('#4a4a4c', { roughness: 0.95 }));
  road.rotation.x = -Math.PI / 2; road.position.set(-40, 0.012, HALF + 28); road.receiveShadow = true; scene.add(road);
  // runway edge lights
  const lampG = new THREE.SphereGeometry(0.35, 6, 4), lampM = new THREE.MeshBasicMaterial({ color: '#ffd28a' });
  const lights = new THREE.InstancedMesh(lampG, lampM, 2 * Math.ceil((RWY_X1 - RWY_X0) / 40));
  let li = 0; const d = new THREE.Object3D();
  for (let x = RWY_X0; x < RWY_X1; x += 40) for (const s of [-1, 1]) { d.position.set(x, 0.3, RWY_Z + s * (RWY_W / 2 + 1.5)); d.updateMatrix(); lights.setMatrixAt(li++, d.matrix); }
  lights.count = li; scene.add(lights); G.runwayLights = lampM;
  // Hangar 3: three walls and a curved roof, open towards the runway
  const H = HANGAR, wallC = '#8a8f93';
  solid(H.x0, H.x1, H.z0, H.z0 + 1, H.h, wallC);
  solid(H.x0, H.x1, H.z1 - 1, H.z1, H.h, wallC);
  solid(H.x1 - 1, H.x1, H.z0, H.z1, H.h, wallC);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry((H.z1 - H.z0) / 2, (H.z1 - H.z0) / 2, H.x1 - H.x0, 24, 1, true, 0, Math.PI), mat('#9aa0a5', { roughness: 0.7, metalness: 0.3, side: THREE.DoubleSide }));
  roof.rotation.set(0, 0, Math.PI / 2);
  roof.scale.set(0.35, 1, 1); roof.position.set((H.x0 + H.x1) / 2, H.h - 0.5, (H.z0 + H.z1) / 2); roof.castShadow = true; scene.add(roof);
  const sign = canvasTex(512, 96, (x, w, h) => { x.fillStyle = '#22262a'; x.fillRect(0, 0, w, h); x.fillStyle = '#f2c14e'; x.font = '700 58px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('HANGAR 3', w / 2, h / 2 + 3); });
  const sg = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.4), new THREE.MeshBasicMaterial({ map: sign })); sg.position.set(H.x0 - 0.2, H.h - 2, (H.z0 + H.z1) / 2); sg.rotation.y = -Math.PI / 2; scene.add(sg);
  // terminal, control tower and a closed sign
  solid(-180, -60, 806 + AZ, 836 + AZ, 12, '#cfc6b4');
  const glass = mat('#5f8fa8', { roughness: 0.15, metalness: 0.6 });
  m(new THREE.BoxGeometry(118, 5, 0.4), glass, -120, 7, 805.7 + AZ);
  solid(-40, -30, 810 + AZ, 820 + AZ, 34, '#d9d2c2');
  m(new THREE.CylinderGeometry(7.5, 6, 6, 8), glass, -35, 37, 815 + AZ);
  m(new THREE.CylinderGeometry(8, 8, 0.8, 8), mat('#d9d2c2'), -35, 40.4, 815 + AZ);
  const ts = canvasTex(1024, 128, (x, w, h) => { x.fillStyle = '#efe9dc'; x.fillRect(0, 0, w, h); x.fillStyle = '#1d4e63'; x.font = '700 64px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('HARAM CITY INTERNATIONAL', w / 2, h / 2 - 4); x.fillStyle = '#c3162b'; x.font = '700 30px Barlow'; x.fillText('CLOSED UNTIL FURTHER NOTICE', w / 2, h - 18); });
  const tsm = new THREE.Mesh(new THREE.PlaneGeometry(60, 7.5), new THREE.MeshBasicMaterial({ map: ts })); tsm.position.set(-120, 13.5, 805.2 + AZ); tsm.rotation.y = Math.PI; scene.add(tsm);
  // windsock
  m(new THREE.CylinderGeometry(0.12, 0.12, 8, 6), mat('#ddd'), 300, 4, 800 + AZ);
  const sock = m(new THREE.ConeGeometry(0.8, 4, 10, 1, true), mat('#ff7a1a', { side: THREE.DoubleSide }), 302, 7.6, 800 + AZ); sock.rotation.z = Math.PI / 2;
}

export function buildJet() {
  const g = new THREE.Group();
  const white = mat('#f2f1ec', { roughness: 0.35, metalness: 0.2 }), gold = mat('#c9a13a', { roughness: 0.3, metalness: 0.8 }), dark = mat('#14171b', { roughness: 0.2, metalness: 0.4 }), grey = mat('#9da3a8', { roughness: 0.4, metalness: 0.6 });
  const add = (geo, mm, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, mm); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); return o; };
  add(new THREE.CylinderGeometry(1.15, 1.15, 13, 18), white, 0, 2.2, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(1.15, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), white, 0, 2.2, 6.5, Math.PI / 2).scale.set(1, 2.1, 1);
  add(new THREE.ConeGeometry(1.15, 4.2, 18), white, 0, 2.5, -8.6, -Math.PI / 2).scale.set(1, 1, 0.75);
  add(new THREE.BoxGeometry(2.3, 0.14, 11.5), gold, 0, 1.55, 0.2).scale.set(1.01, 1, 1);
  add(new THREE.BoxGeometry(1.4, 0.55, 1.2), dark, 0, 2.85, 8.0, -0.35);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.36, 0.5), dark, s * 1.13, 2.45, 4.2 - i * 1.25);
  // swept wings
  const wing = new THREE.Shape(); wing.moveTo(0, 0); wing.lineTo(7.6, -2.6); wing.lineTo(7.6, -3.6); wing.lineTo(0, -4.4);
  const wg = new THREE.ExtrudeGeometry(wing, { depth: 0.22, bevelEnabled: false }); wg.rotateX(Math.PI / 2);
  for (const s of [-1, 1]) { const w = add(wg, white, 0.6 * s, 1.55, 1.8); w.scale.x = s; add(new THREE.BoxGeometry(0.15, 1.1, 0.9), gold, 8.15 * s, 2.0, -1.0); }
  // engines at the tail
  for (const s of [-1, 1]) { add(new THREE.CylinderGeometry(0.62, 0.55, 3.2, 14), grey, 1.95 * s, 2.75, -4.2, Math.PI / 2); add(new THREE.CylinderGeometry(0.48, 0.48, 0.1, 14), dark, 1.95 * s, 2.75, -2.6, Math.PI / 2); add(new THREE.BoxGeometry(1.0, 0.18, 1.2), white, 1.35 * s, 2.75, -4.1); }
  // T-tail
  const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.lineTo(2.6, 3.6); fin.lineTo(3.9, 3.6); fin.lineTo(3.6, 0);
  const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.2, bevelEnabled: false }); fg.rotateY(Math.PI / 2);
  add(fg, white, -0.1, 3.0, -3.9);
  add(new THREE.BoxGeometry(6.2, 0.16, 1.5), white, 0, 6.6, -7.2);
  add(new THREE.BoxGeometry(0.24, 0.5, 2.6), gold, 0, 4.0, -5.8, 0.9);
  // landing gear
  const gear = [];
  for (const [x, z] of [[0, 6.2], [-1.9, 0.2], [1.9, 0.2]]) { const s = add(new THREE.CylinderGeometry(0.08, 0.08, 1.3, 6), grey, x, 0.95, z); const w = add(new THREE.CylinderGeometry(0.38, 0.38, 0.3, 12), dark, x, 0.38, z, 0, 0, Math.PI / 2); gear.push(s, w); }
  // tail number
  const tn = canvasTex(256, 64, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = '#c9a13a'; x.font = '700 44px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('HC-786', w / 2, h / 2); });
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ map: tn, transparent: true })); p.position.set(s * 1.17, 2.5, -2.4); p.rotation.y = s * Math.PI / 2; g.add(p); }
  // strobe
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), new THREE.MeshBasicMaterial({ color: '#ff3040' })); strobe.position.set(0, 7.0, -8.1); g.add(strobe);
  return { g, gear, strobe };
}

export const Plane = {
  pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, speed: 0, thr: 0, vy: 0, onGround: true, active: false, warn: 0, camYaw: 0, gearT: 1, alive: true, y: 0,
  init(sc) {
    scene = sc;
    buildAirfield();
    const j = buildJet(); this.mesh = j.g; this.gear = j.gear; this.strobe = j.strobe; scene.add(this.mesh);
    this.reset();
    G.plane = this;
    const S = G.state;
    G.interactables.push({
      getPos: () => this.pos, r: 9.5, carR: 1,
      get label() { return S.secretJet ? 'Board the jet' : 'Look under the dust sheet'; },
      active: () => !this.active && this.onGround && this.speed < 1 && !G.player.car && G.mode === 'play',
      act: () => this.board(),
    });
  },
  reset() {
    this.pos.set(JET_SPOT.x, 0, JET_SPOT.z); this.yaw = JET_SPOT.h; this.pitch = this.roll = this.speed = this.thr = this.vy = 0; this.onGround = true; this.sync(0);
  },
  get fx() { return Math.sin(this.yaw); },
  get fz() { return Math.cos(this.yaw); },
  async board() {
    const P = G.player, S = G.state;
    if (!S.secretJet) {
      S.secretJet = true;
      const p = this.pos;
      await cutscene([
        { from: [p.x - 30, 3, p.z + 14], to: [p.x - 18, 2.4, p.z + 8], look: [p.x, 2.4, p.z], dur: 3.6, text: 'Under a dust sheet in Hangar 3 sits something nobody was meant to find.' },
        { from: [p.x - 9, 5, p.z - 10], to: [p.x + 2, 6, p.z - 12], look: [p.x, 2.6, p.z], dur: 3.4, text: "Rayyan's private jet. Gold trim. Tail number HC-786." },
        { from: [p.x - 26, 1.4, p.z], to: [p.x - 14, 2.0, p.z], look: [p.x, 2.6, p.z], lookTo: [p.x, 3.4, p.z], dur: 3, text: 'The keys are still in it.' },
      ]);
      HUD.banner('SECRET FOUND', "Rayyan's jet", false, 2600); Sound.win();
      try { localStorage.setItem('haramcity.save.v1', JSON.stringify(S)); } catch (e) {}
    }
    this.active = true; P.plane = this; P.human.root.visible = false; this.camYaw = this.yaw + Math.PI;
    G.onPlane && G.onPlane(true);
    HUD.toast('W/S throttle · A/D turn · SPACE climb · SHIFT dive · E to get out once stopped', 'calm');
    Sound.engineStart();
  },
  exit() {
    const P = G.player; this.active = false; P.plane = null; P.human.root.visible = true; this.thr = 0;
    const lx = Math.cos(this.yaw), lz = -Math.sin(this.yaw);
    P.pos.set(this.pos.x + lx * 5, 0, this.pos.z + lz * 5); P.heading = this.yaw; P.root.position.copy(P.pos);
    P.camYaw = this.yaw + Math.PI; G.onPlane && G.onPlane(false);
  },
  // how tall the tallest building under (x,z) is, padded
  roofAt(x, z, pad) {
    let h = 0;
    for (const b of colliders.query(x, z, pad + 1)) if (b.h > 0 && x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad) h = Math.max(h, b.h);
    return h;
  },
  update(dt) {
    this.strobe.visible = Math.floor(G.t * 1.4) % 2 === 0 && this.active;
    if (G.runwayLights) G.runwayLights.color.setScalar(0.6 + (G.night || 0) * 4);
    if (!this.active) { if (!this.onGround || this.speed > 0.1) { this.speed = Math.max(0, this.speed - 10 * dt); this.integrate(dt, 0, 0, 0); } return; }
    const P = G.player, lock = G.lock, ax = lock ? { x: 0, y: 0 } : axis();
    if (!lock && hit('KeyE') && this.onGround && this.speed < 4) { G.pressed.KeyE = false; this.exit(); return; }
    this.thr = clamp(this.thr + ax.y * dt * 0.6, 0, 1);
    const climb = !lock && (key('Space') || G.tbtn.brake) ? 1 : 0, dive = !lock && (key('ShiftLeft') || key('ShiftRight') || G.tbtn.dive) ? 1 : 0;
    this.integrate(dt, ax.x, climb - dive, this.thr);
    P.pos.set(this.pos.x, this.pos.y, this.pos.z); P.speed = this.speed;
    if (!lock && P.car == null && hit('KeyR')) G.radioNext && G.radioNext();
    HUD.prompt(this.onGround && this.speed < 4 ? 'Get out' : null);
  },
  integrate(dt, turn, pitchIn, thr) {
    const MAXV = 92, LIFT_V = 52;
    // engine and drag
    const target = thr * MAXV;
    this.speed += (this.onGround ? clamp(target - this.speed, -9, 4.6) : (target - this.speed) * 0.3) * dt + (this.onGround ? 0 : -Math.sin(this.pitch) * 9.8 * dt * 0.6);
    if (this.onGround && thr < 0.05) this.speed = Math.max(0, this.speed - 8 * dt);
    this.speed = clamp(this.speed, 0, MAXV * 1.15);
    // steering: rudder on the ground, banked turns in the air
    if (this.onGround) {
      this.yaw -= turn * dt * clamp(this.speed / 12, 0.25, 0.9);
      this.roll = damp(this.roll, 0, 6, dt);
      if (this.speed > LIFT_V && pitchIn > 0) { this.onGround = false; this.pitch = 0.12; HUD.toast('Wheels up.', 'calm'); }
      else this.pitch = damp(this.pitch, 0, 6, dt);
    } else {
      this.roll = damp(this.roll, -turn * 0.75, 2.4, dt);
      this.yaw += Math.sin(this.roll) * dt * 0.9 * clamp(this.speed / 50, 0.4, 1.2);
      let pt = pitchIn * 0.42;
      if (this.speed < 32) pt = Math.min(pt, -0.25); // stall: the nose drops
      this.pitch = damp(this.pitch, pt, 1.6, dt);
    }
    // never into a building: look ahead and pull up and away
    this.warn = Math.max(0, this.warn - dt);
    if (!this.onGround && this.speed > 5) {
      const cp = Math.cos(this.pitch), dx = this.fx * cp, dy = Math.sin(this.pitch), dz = this.fz * cp;
      const look = 30 + this.speed * 1.4;
      const t = rayHit(this.pos.x, this.pos.y, this.pos.z, dx, dy, dz, look);
      const tl = rayHit(this.pos.x, this.pos.y, this.pos.z, dx * 0.9 - dz * 0.4, dy, dz * 0.9 + dx * 0.4, look);
      if (t < look || this.roofAt(this.pos.x + dx * 40, this.pos.z + dz * 40, 8) > this.pos.y - 6) {
        this.warn = 1.2;
        this.pitch = damp(this.pitch, 0.6, 5, dt);
        this.yaw += (tl > t ? -1 : 1) * dt * 0.8;
        this.roll = damp(this.roll, tl > t ? 0.6 : -0.6, 4, dt);
      }
    }
    const cp = Math.cos(this.pitch);
    this.pos.x += this.fx * cp * this.speed * dt; this.pos.z += this.fz * cp * this.speed * dt;
    if (!this.onGround) this.pos.y += Math.sin(this.pitch) * this.speed * dt;
    // hard rule: the jet sits above every roof it passes
    if (this.onGround) { if (resolveCircle(this.pos, 6.5)) { this.speed = Math.min(this.speed, 2); if (!this.bumpT || G.t - this.bumpT > 1) { this.bumpT = G.t; Sound.thud(); } } }
    else {
      const roof = this.roofAt(this.pos.x, this.pos.z, 9);
      if (roof > 0 && this.pos.y < roof + 5) { this.pos.y = roof + 5; this.warn = 1.2; this.pitch = Math.max(this.pitch, 0.35); }
    }
    // the ground
    if (!this.onGround && this.pos.y <= 0) {
      this.pos.y = 0; this.onGround = true;
      const hard = this.pitch < -0.2 || this.speed > 70;
      this.pitch = 0;
      if (hard) { this.speed *= 0.45; G.player.shake = 1; Sound.crash(24); HUD.toast('Rough landing! The jet bounces and rattles to a stop.', 'bad'); if (G.fx) G.fx.emit('dust', this.pos.x, 0.5, this.pos.z, 14, 4); }
      else { G.player.shake = 0.3; Sound.thud(); HUD.toast('Touchdown. Smooth.', 'good'); }
    }
    if (this.onGround) this.pos.y = 0;
    this.pos.y = Math.min(this.pos.y, 650);
    // stay in the world
    const LIM = HALF + 1580, r = Math.hypot(this.pos.x, this.pos.z);
    if (r > LIM) { const want = Math.atan2(-this.pos.x, -this.pos.z); this.yaw += clamp(angDiff(this.yaw, want), -1, 1) * dt * 1.2; if (this.onGround) { this.pos.x *= LIM / r; this.pos.z *= LIM / r; } if (!this.edgeT || G.t - this.edgeT > 6) { this.edgeT = G.t; HUD.toast('Air traffic control: turn back towards Haram City.', 'calm'); } }
    if (this.onGround && G.fx && this.speed > 25 && Math.random() < 0.3) G.fx.emit('dust', this.pos.x - this.fx * 6, 0.4, this.pos.z - this.fz * 6, 1, 1);
    this.sync(dt);
  },
  sync(dt) {
    const g = this.mesh;
    g.position.copy(this.pos);
    g.rotation.order = 'YXZ'; g.rotation.set(-this.pitch, this.yaw, -this.roll);
    this.gearT = damp(this.gearT, this.onGround || this.pos.y < 25 ? 1 : 0, 2, dt || 1);
    for (const p of this.gear) p.visible = this.gearT > 0.5;
    this.y = this.pos.y;
  },
  camera(cam, dt) {
    const P = G.player;
    if (G.t - P.lastLook > 1.2) this.camYaw = dampAngle(this.camYaw, this.yaw + Math.PI, 2.4, dt);
    else this.camYaw = P.camYaw;
    P.camYaw = this.camYaw;
    const dist = 26 + this.speed * 0.08, h = 7 + Math.max(0, -this.pitch) * 8;
    const tx = this.pos.x, ty = this.pos.y + 3, tz = this.pos.z;
    let px = tx + Math.sin(this.camYaw) * dist, pz = tz + Math.cos(this.camYaw) * dist, py = ty + h + P.camPitch * 10;
    py = Math.max(py, this.roofAt(px, pz, 2) + 2, 1.5);
    if (!this.camP) this.camP = new THREE.Vector3(px, py, pz);
    this.camP.set(damp(this.camP.x, px, 8, dt), damp(this.camP.y, py, 6, dt), damp(this.camP.z, pz, 8, dt));
    cam.position.copy(this.camP);
    if (P.shake > 0) { cam.position.x += (Math.random() - 0.5) * P.shake * 0.6; cam.position.y += (Math.random() - 0.5) * P.shake * 0.6; P.shake = Math.max(0, P.shake - dt * 2); }
    cam.lookAt(tx + this.fx * 10, ty + Math.sin(this.pitch) * 10, tz + this.fz * 10);
    cam.rotateZ(-this.roll * 0.25);
    P.setFov(62 + this.speed * 0.15, dt);
  },
};
