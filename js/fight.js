import { G, THREE, clamp, damp, dampAngle, angDiff, hit, hyp, resolveCircle, pointBlocked } from './core.js';
import { makeHuman, LOOKS, randomLook } from './actors.js';
import { groundY } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';

// ---------- Fighting and carjacking ----------
// Anything that can be punched is a "body": { h, pos, heading, hp, ko, mode }.
// Pedestrians become bodies when you hit them; story thugs are bodies from the start.
let scene;
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

function swingArm(h, t, side = 'armR') {
  // t runs 0..1 over one punch
  const k = Math.sin(Math.PI * clamp(t, 0, 1));
  h[side].rotation.x = -1.65 * k; h[side].rotation.z = (side === 'armR' ? -1 : 1) * (0.08 + 0.25 * k);
  h.body.rotation.y = (side === 'armR' ? 0.35 : -0.35) * k;
}
function layDown(b, dt) {
  b.h.root.rotation.x = damp(b.h.root.rotation.x, -Math.PI / 2, 9, dt);
  b.h.root.position.set(b.pos.x, groundY(b.pos.x, b.pos.z) + 0.18, b.pos.z);
}
function standUp(b) { b.h.root.rotation.x = 0; b.h.body.rotation.y = 0; }

export const Fight = {
  hp: 100, punchT: 0, cd: 0, hurtT: 9, thugs: [], runners: [], jack: null,
  init(sc) {
    scene = sc;
    G.fightUpdate = (ped, dt) => this.updateBody(ped, dt, false);
    G.fight = this;
  },
  // ---- player ----
  update(dt) {
    const P = Player;
    if (this.jack) this.updateJack(dt);
    this.cd -= dt; this.hurtT += dt;
    if (this.hurtT > 4 && this.hp < 100) this.hp = Math.min(100, this.hp + 12 * dt);
    G.hp = this.hp;
    const want = hit('KeyF') || G.pressed.Punch || (G.pressed.Click && document.pointerLockElement);
    if (want && !P.car && !G.lock && !this.jack && this.cd <= 0 && G.mode === 'play') this.punch();
    if (this.punchT > 0) { this.punchT -= dt; swingArm(P.human, 1 - this.punchT / 0.32, this.side); if (this.punchT <= 0) P.human.body.rotation.y = 0; }
    for (const b of this.thugs) if (b.alive) this.updateBody(b, dt, true);
    for (const r of this.runners.slice()) {
      if (!this.updateBody(r, dt, true) || r.life <= 0) { scene.remove(r.h.root); this.runners.splice(this.runners.indexOf(r), 1); }
      r.life -= dt;
    }
  },
  punch() {
    const P = Player;
    this.cd = 0.42; this.punchT = 0.32; this.side = this.side === 'armR' ? 'armL' : 'armR';
    Sound.whoosh();
    const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    let best = null, bd = 1.9;
    const cand = [...G.peds.filter((p) => p.h.root.visible), ...this.thugs.filter((t) => t.alive), ...this.runners];
    for (const b of cand) {
      if (b.ko > 0) continue;
      const dx = b.pos.x - P.pos.x, dz = b.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d > bd || d < 1e-3) continue;
      if ((dx * fx + dz * fz) / d < 0.35) continue;
      best = b; bd = d;
    }
    // auto-face the nearest target so punches feel fair
    if (!best) return;
    P.heading = Math.atan2(best.pos.x - P.pos.x, best.pos.z - P.pos.z);
    setTimeout(() => this.land(best), 110);
  },
  land(b) {
    if (b.ko > 0) return;
    const P = Player;
    if (hyp(b.pos.x, b.pos.z, P.pos.x, P.pos.z) > 2.3) return;
    Sound.punch();
    if (b.hp === undefined) b.hp = 2;
    b.hp--; b.stagger = 0.3;
    const dx = b.pos.x - P.pos.x, dz = b.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1;
    b.pos.x += (dx / d) * 0.45; b.pos.z += (dz / d) * 0.45;
    if (b.hp <= 0) { b.ko = b.thug ? 1e9 : 5.5; b.mode = 'down'; Sound.thud(); G.crime && G.crime('ko'); }
    else { if (!b.thug && !b.mode) b.mode = Math.random() < 0.38 ? 'fight' : 'flee'; b.fightT = 14; G.crime && G.crime('punch'); }
    if (b.mode === 'fight' || b.thug) b.atkCd = Math.max(b.atkCd || 0, 0.7);
  },
  hurt(n, from) {
    if (this.jack) return;
    this.hp -= n; this.hurtT = 0; Player.shake = Math.max(Player.shake, 0.5); Sound.punch(); G.pulse = Math.max(G.pulse || 0, 0.6);
    if (from && !Player.car) { const dx = Player.pos.x - from.x, dz = Player.pos.z - from.z, d = Math.hypot(dx, dz) || 1; Player.pos.x += (dx / d) * 0.5; Player.pos.z += (dz / d) * 0.5; }
    if (this.hp <= 0) { this.hp = 100; this.calm(); G.onKO && G.onKO(); }
  },
  calm() { for (const p of G.peds) if (p.mode) { p.mode = null; p.ko = 0; p.hp = 2; standUp(p); } for (const r of this.runners) scene.remove(r.h.root); this.runners = []; },
  // ---- one body: pedestrian, runner or story thug. Returns false when it should go back to normal life ----
  updateBody(b, dt, own) {
    if (!b.mode && !b.thug) return false;
    const P = Player, pp = P.car ? P.car.pos : P.pos;
    const dx = pp.x - b.pos.x, dz = pp.z - b.pos.z, d = Math.hypot(dx, dz) || 1;
    if (b.mode === 'down') {
      layDown(b, dt); b.h.anim(0, dt);
      b.ko -= dt;
      if (b.ko <= 0) { standUp(b); b.mode = 'flee'; b.hp = 1; b.fightT = 6; }
      return true;
    }
    if (b.mode === 'thrown') { // a driver pulled from a car, tumbling to the ground
      b.tt += dt; const k = clamp(b.tt / 0.45, 0, 1);
      b.pos.x = lerp(b.from.x, b.to.x, ease(k)); b.pos.z = lerp(b.from.z, b.to.z, ease(k));
      b.h.root.rotation.x = -Math.PI / 2 * ease(k);
      b.h.root.position.set(b.pos.x, groundY(b.pos.x, b.pos.z) + 0.6 * Math.sin(Math.PI * k) * 0.5 + 0.18 * k, b.pos.z);
      b.h.root.rotation.y = b.heading;
      if (b.tt > 1.6) { standUp(b); b.mode = Math.random() < 0.3 ? 'fight' : 'flee'; b.fightT = 10; b.hp = 2; }
      return true;
    }
    let vx = 0, vz = 0, sp = 0;
    b.fightT = (b.fightT ?? 10) - dt;
    if (b.stagger > 0) { b.stagger -= dt; }
    else if (b.mode === 'flee') {
      sp = 5.2; vx = -dx / d * sp; vz = -dz / d * sp;
      if (b.fightT <= 0 && !own) { b.mode = null; return false; }
    } else if (b.mode === 'fight') {
      if ((b.fightT <= 0 && !b.thug) || d > 30 || P.car) { if (b.thug) { b.h.anim(0, dt); b.h.root.position.copy(b.pos); return true; } b.mode = 'flee'; b.fightT = 5; }
      else if (d > 1.15) { sp = b.thug ? 4.6 : 4.2; vx = dx / d * sp; vz = dz / d * sp; }
      b.atkCd = (b.atkCd ?? 0.6) - dt;
      if (d < 1.5 && b.atkCd <= 0 && !G.lock) { b.atkCd = b.thug ? 1.05 : 1.3; b.swing = 0.32; setTimeout(() => { if (b.mode === 'fight' && hyp(b.pos.x, b.pos.z, P.pos.x, P.pos.z) < 1.9 && !P.car) this.hurt(b.thug ? 11 : 8, b.pos); }, 140); }
    }
    b.pos.x += vx * dt; b.pos.z += vz * dt;
    resolveCircle(b.pos, 0.3);
    if (sp > 0.1) b.heading = dampAngle(b.heading, Math.atan2(vx, vz), 10, dt);
    else if (b.mode === 'fight') b.heading = dampAngle(b.heading, Math.atan2(dx, dz), 10, dt);
    b.pos.y = damp(b.pos.y, groundY(b.pos.x, b.pos.z), 15, dt);
    b.h.root.position.copy(b.pos); b.h.root.rotation.y = b.heading;
    b.h.anim(sp, dt);
    if (b.swing > 0) { b.swing -= dt; swingArm(b.h, 1 - b.swing / 0.32); }
    return true;
  },
  // ---- story thugs ----
  spawnThug(key, p, hp = 3) {
    const h = makeHuman(LOOKS[key] || LOOKS.goon); scene.add(h.root);
    const b = { h, pos: new THREE.Vector3(p.x, groundY(p.x, p.z), p.z), heading: p.h || 0, hp, thug: true, mode: 'fight', alive: true, atkCd: 1.2 };
    b.remove = () => { if (!b.alive) return; b.alive = false; scene.remove(h.root); const i = this.thugs.indexOf(b); if (i >= 0) this.thugs.splice(i, 1); };
    this.thugs.push(b); h.root.position.copy(b.pos);
    return b;
  },
  clearThugs() { for (const t of this.thugs.slice()) t.remove(); },
  // ---- carjacking ----
  startJack(v) {
    const P = Player;
    const occupied = v.kind === 'traffic';
    v.kind = 'parked'; v.ai = null; v.speed = 0; v.vx = v.vz = 0;
    const lx = Math.cos(v.heading), lz = -Math.sin(v.heading);
    let side = 1;
    if (pointBlocked(v.pos.x + lx * 1.7, v.pos.z + lz * 1.7, 0.35)) side = -1;
    const door = { x: v.pos.x + lx * 1.55 * side + v.fx * 0.35, z: v.pos.z + lz * 1.55 * side + v.fz * 0.35 };
    const j = this.jack = { v, t: 0, occupied, side, door, from: P.pos.clone(), lx, lz, done: false };
    if (occupied) {
      const h = makeHuman(randomLook()); scene.add(h.root);
      j.driver = { h, pos: new THREE.Vector3(v.pos.x, 0, v.pos.z), heading: v.heading, hp: 2, life: 12 };
      h.root.visible = false;
    }
    G.jack = true; HUD.prompt(null);
  },
  updateJack(dt) {
    const j = this.jack, P = Player, v = j.v, h = P.human;
    if (!v.alive) { this.jack = null; G.jack = false; return; }
    j.t += dt;
    const face = Math.atan2(v.pos.x - j.door.x, v.pos.z - j.door.z);
    // 1. walk to the driver's door
    if (j.t < 0.4) {
      const k = ease(j.t / 0.4);
      P.pos.x = lerp(j.from.x, j.door.x, k); P.pos.z = lerp(j.from.z, j.door.z, k);
      P.heading = dampAngle(P.heading, face, 14, dt); h.anim(3, dt);
    } else if (j.occupied) {
      // 2. yank the door and drag the driver out
      P.heading = face; h.anim(0, dt);
      const t = j.t - 0.4;
      h.armR.rotation.x = t < 0.25 ? -1.3 * (t / 0.25) : -1.3 + Math.min(1, (t - 0.25) / 0.5) * 0.9;
      h.armL.rotation.x = t > 0.25 ? -1.1 * Math.sin(Math.PI * clamp((t - 0.25) / 0.6, 0, 1)) : 0;
      h.body.rotation.y = t > 0.3 ? -0.45 * Math.sin(Math.PI * clamp((t - 0.3) / 0.6, 0, 1)) : 0;
      if (t > 0.18 && !j.click) { j.click = true; Sound.door(); }
      const dr = j.driver;
      if (t > 0.3 && !j.thrown) {
        j.thrown = true; dr.h.root.visible = true; Sound.thud();
        dr.from = { x: v.pos.x + j.lx * 0.5 * j.side, z: v.pos.z + j.lz * 0.5 * j.side };
        const away = j.side * 2.6; dr.to = { x: j.door.x + j.lx * away * 0.6 - v.fx * 1.1, z: j.door.z + j.lz * away * 0.6 - v.fz * 1.1 };
        if (pointBlocked(dr.to.x, dr.to.z, 0.3)) dr.to = { x: j.door.x - v.fx * 1.6, z: j.door.z - v.fz * 1.6 };
        dr.heading = face + Math.PI; dr.mode = 'thrown'; dr.tt = 0; this.runners.push(dr);
        HUD.toast(['"HEY! That\'s my car!"', '"Are you serious, bro?!"', '"My groceries are in there!"', '"I\'m calling the police!"'][Math.floor(Math.random() * 4)], 'bad');
      }
      if (t > 1.05) this.enterJacked(t - 1.05, 0.35);
    } else {
      // 2. no driver: smash the window with an elbow
      P.heading = face; h.anim(0, dt);
      const t = j.t - 0.4;
      if (t < 0.7) { const k = (t % 0.35) / 0.35; h.armR.rotation.x = -1.2 * Math.sin(Math.PI * k); h.body.rotation.y = 0.4 * Math.sin(Math.PI * k); if (t > 0.17 && !j.s1) { j.s1 = true; Sound.thud(); } if (t > 0.52 && !j.s2) { j.s2 = true; Sound.glass(); } }
      else this.enterJacked(t - 0.7, 0.35);
    }
    P.root.position.copy(P.pos); P.root.rotation.y = P.heading;
  },
  enterJacked(t, dur) {
    const j = this.jack, P = Player, v = j.v, k = clamp(t / dur, 0, 1);
    P.pos.x = lerp(j.door.x, v.pos.x, ease(k)); P.pos.z = lerp(j.door.z, v.pos.z, ease(k));
    P.human.root.scale.setScalar(1 - 0.25 * k);
    if (k >= 1 && !j.done) {
      j.done = true; P.human.root.scale.setScalar(1); P.human.armR.rotation.x = P.human.armL.rotation.x = 0; P.human.body.rotation.y = 0;
      this.jack = null; G.jack = false;
      P.enterCar(v); Sound.engineStart();
    }
  },
};
