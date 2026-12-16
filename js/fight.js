import { G, THREE, clamp, damp, dampAngle, hit, key, hyp, rand, pick, resolveCircle, pointBlocked } from './core.js';
import { makeHuman, LOOKS, randomLook, lieDown, getUp } from './actors.js';
import { groundY } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { People } from './people.js';

// ---------- Fighting, carjacking and how people on the street react ----------
// Anything that can be hit is a "body": { h, pos, heading, hp, mode }.
// Pedestrians become bodies when something happens to them; story thugs are bodies from the start.
let scene;
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const S1 = (k) => Math.sin(Math.PI * clamp(k, 0, 1));

const MOVES = {
  jab: { dur: 0.27, hitAt: 0.42, dmg: 1, range: 1.9, push: 0.45 },
  cross: { dur: 0.3, hitAt: 0.45, dmg: 1, range: 1.9, push: 0.55 },
  upper: { dur: 0.44, hitAt: 0.5, dmg: 2, range: 1.8, push: 0.9, launch: true },
  kick: { dur: 0.5, hitAt: 0.45, dmg: 2, range: 2.25, push: 1.3, launch: true },
  flykick: { dur: 0.5, hitAt: 0.35, dmg: 3, range: 2.6, push: 1.8, launch: true },
};
// how each move poses the body, k = 0..1 through the move
function poseMove(h, type, k) {
  const s = S1(k);
  if (type === 'jab') { h.armL.rotation.x = -1.7 * s; h.armL.rotation.z = 0.25 * s; h.body.rotation.y = -0.32 * s; h.armR.rotation.x = -0.9; h.armR.rotation.z = -0.35; }
  else if (type === 'cross') { h.armR.rotation.x = -1.7 * s; h.armR.rotation.z = -0.25 * s; h.body.rotation.y = 0.45 * s; h.armL.rotation.x = -0.9; h.armL.rotation.z = 0.35; }
  else if (type === 'upper') { const c = k < 0.35 ? k / 0.35 : 1; h.armR.rotation.x = k < 0.35 ? 0.3 * c : -2.7 * S1((k - 0.35) / 0.65); h.body.rotation.x = k < 0.35 ? 0.22 * c : -0.25 * S1((k - 0.35) / 0.65); h.body.position.y = k < 0.35 ? -0.12 * c : 0.06 * S1((k - 0.35) / 0.65); h.body.rotation.y = 0.3 * s; }
  else if (type === 'kick' || type === 'flykick') { h.legR.rotation.x = -1.55 * s; h.body.rotation.x = -0.25 * s; h.armL.rotation.x = -0.7 * s; h.armR.rotation.x = 0.5 * s; h.armL.rotation.z = 0.6 * s; h.armR.rotation.z = -0.6 * s; }
}
function guardPose(h) { h.armL.rotation.x = -1.95; h.armR.rotation.x = -1.95; h.armL.rotation.z = -0.55; h.armR.rotation.z = 0.55; }
function layDown(b, dt) { lieDown(b.h, b.h.root, dt, b.pos.x, groundY(b.pos.x, b.pos.z), b.pos.z, b.heading); }
function standUp(b) { getUp(b.h, b.h.root); b.h.root.rotation.x = 0; b.h.root.rotation.z = 0; b.h.body.rotation.set(0, 0, 0); b.h.body.position.y = 0; b.h.armL.rotation.z = 0.08; b.h.armR.rotation.z = -0.08; }

const GREET_OK = ['Wa alaikum assalam!', 'Salaam, brother!', 'Wa alaikum salaam. Lovely day.', "Is that Yusuf Paracha? Your mum's shop is the best.", 'Salaam! Tell Karim his bread is too good.', 'Peace be with you too, young man.', 'Salaam! Have you seen my cat? Orange. Judgemental.'];
const GREET_SCARED = ['Please... I don\'t want any trouble.', 'Stay away from me!', 'I saw what you did. Just... keep walking.', 'Astaghfirullah. Look at you.', 'Are you one of Rayyan\'s people?'];
const THANKS = ['JazakAllah khair!', 'May God bless you, son.', 'Barakallahu feek!', 'You are a good man. Don\'t let anyone tell you different.', 'For my kids\' lunch. Thank you.'];
const FILM = ['"I\'m posting this!"', '"Are you seeing this?!"', '"Bro is going VIRAL."', '"Somebody call the police!"'];

export const Fight = {
  hp: 100, cd: 0, hurtT: 9, thugs: [], runners: [], jack: null, move: null, combo: 0, lastAtk: -9, roll: null, blocking: false, hurtJolt: 0,
  init(sc) {
    scene = sc;
    G.fightUpdate = (ped, dt) => this.updateBody(ped, dt, false);
    G.fight = this;
    G.onExplode = (v) => this.explosion(v);
  },
  busy() { return !!(this.roll || this.jack); },
  pose(h, type, k) { poseMove(h, type, k); },
  // ---- player ----
  update(dt) {
    const P = Player, h = P.human;
    if (this.jack) this.updateJack(dt);
    this.cd -= dt; this.hurtT += dt;
    if (!G.noRegen && this.hurtT > 4 && this.hp < 100) this.hp = Math.min(100, this.hp + 12 * dt);
    G.hp = this.hp;
    const onFoot = !P.car && !P.plane && !P.rideCar && !G.lock && !this.jack && G.mode === 'play' && !G.cutCam && !G.downed && !G.praying;
    this.blocking = onFoot && !this.roll && !this.move && (key('KeyB') || (G.mouse.rdown && !G.armed)); // with a gun, right button aims instead
    if (onFoot && !this.roll) {
      if ((hit('KeyF') || G.pressed.Punch || (G.pressed.Click && document.pointerLockElement && !G.armed)) && this.cd <= 0 && !G.downed) {
        const chain = G.t - this.lastAtk < 0.75; this.combo = chain ? (this.combo + 1) % 3 : 0;
        this.attack(P.jy > 0.3 ? 'flykick' : ['jab', 'cross', 'upper'][this.combo]);
      } else if (hit('KeyV') && this.cd <= 0) this.attack(P.jy > 0.3 ? 'flykick' : 'kick');
      else if ((hit('KeyQ') || hit('ControlLeft')) && this.cd <= 0 && P.jy < 0.05) this.startRoll();
    }
    // animate the player's current move on top of the walk cycle
    if (this.roll) this.updateRoll(dt);
    else if (this.move) {
      const m = this.move; m.t += dt; const k = m.t / m.def.dur;
      if (!m.landed && k >= m.def.hitAt) { m.landed = true; this.land(m); }
      if (k >= 1) { this.move = null; standUp({ h }); } else poseMove(h, m.type, k);
    } else if (this.blocking) guardPose(h);
    else if (P.jy > 0.05 && !P.car && !h.skinOn) { h.legL.rotation.x = -0.7; h.legR.rotation.x = 0.35; h.armL.rotation.x = -0.6; h.armR.rotation.x = -0.6; }
    if (P.wave > 0 && !this.move && !this.roll) { P.wave -= dt; h.armR.rotation.x = -2.6; h.armR.rotation.z = -0.4 + 0.35 * Math.sin(G.t * 14); }
    // the horn makes people jump out of the way
    this.hornCd = (this.hornCd || 0) - dt;
    if (P.car && (key('KeyH') || G.tbtn.horn) && this.hornCd <= 0 && !G.lock) {
      this.hornCd = 0.8; const c = P.car;
      for (const q of G.peds) {
        if (!q.h.root.visible || (q.mode && !['phone', 'chat', 'talk'].includes(q.mode))) continue;
        const dx = q.pos.x - c.pos.x, dz = q.pos.z - c.pos.z, d = Math.hypot(dx, dz);
        if (d > 16 || (dx * c.fx + dz * c.fz) < -2) continue;
        if (Math.random() < 0.6) { q.mode = 'cower'; q.fightT = 1.2; } else { q.mode = 'flee'; q.fightT = 2.5; }
        if (Math.random() < 0.35) HUD.bubble(pick(['Watch it!', 'Relax, bro!', 'Ya Allah, my heart!', 'I\'m WALKING here!', 'Okay okay okay!']), q, 1.8);
      }
    }
    if (this.hurtJolt > 0) { this.hurtJolt = Math.max(0, this.hurtJolt - dt * 3); h.body.rotation.x = -0.4 * this.hurtJolt; }
    for (const b of this.thugs) if (b.alive) this.updateBody(b, dt, true);
    for (const r of this.runners.slice()) {
      r.life -= dt;
      if (!this.updateBody(r, dt, true) || r.life <= 0) { scene.remove(r.h.root); this.runners.splice(this.runners.indexOf(r), 1); }
    }
    // people on the street sometimes stop to check their phones
    this.idleT = (this.idleT || 0) - dt;
    if (this.idleT <= 0) {
      this.idleT = 0.6;
      const p = pick(G.peds);
      if (p && !p.mode && p.h.root.visible && Math.random() < 0.35) { p.mode = Math.random() < 0.7 ? 'phone' : 'chat'; p.fightT = rand(2.5, 6); if (p.mode === 'chat') People.act(p.h, 'Idle_Talking_Loop', { loop: true }); }
    }
  },
  attack(type) {
    const P = Player, def = MOVES[type];
    this.move = { type, def, t: 0, landed: false }; this.cd = def.dur * 0.85; this.lastAtk = G.t;
    // real punches from motion capture (the hand-posed version is the fallback for low detail)
    if (type === 'jab' || type === 'cross') People.act(P.human, type === 'jab' ? 'Punch_Jab' : 'Punch_Cross', { speed: 2.6 });
    Sound.whoosh();
    const tgt = this.nearestTarget(def.range + 0.6, 0.2);
    if (tgt) P.heading = Math.atan2(tgt.pos.x - P.pos.x, tgt.pos.z - P.pos.z);
    if (type === 'flykick') { const fx = Math.sin(P.heading), fz = Math.cos(P.heading); P.vx = fx * 6; P.vz = fz * 6; }
  },
  nearestTarget(range, cone) {
    const P = Player, fx = Math.sin(P.heading), fz = Math.cos(P.heading);
    let best = null, bd = range;
    const cand = [...G.peds.filter((p) => p.h.root.visible), ...this.thugs.filter((t) => t.alive), ...this.runners, ...(G.extraBodies || []).filter((b) => b.alive && b.h.root.visible)];
    for (const b of cand) {
      if (b.mode === 'down' || b.mode === 'flung' || b.mode === 'thrown') continue;
      const dx = b.pos.x - P.pos.x, dz = b.pos.z - P.pos.z, d = Math.hypot(dx, dz);
      if (d > bd || d < 1e-3) continue;
      if ((dx * fx + dz * fz) / d < cone) continue;
      best = b; bd = d;
    }
    return best;
  },
  land(m) {
    const P = Player, def = m.def;
    const b = this.nearestTarget(def.range, 0.35);
    if (!b) return;
    Sound.punch(); P.shake = Math.max(P.shake, def.dmg > 1 ? 0.25 : 0.12);
    if (b.hp === undefined) b.hp = 2;
    if (b.thug && b.mode === 'fight' && b.guard > 0 && def.dmg < 2) { b.guard--; Sound.block(); b.stagger = 0.15; return; }
    b.hp -= def.dmg; b.stagger = 0.35; b.hitDir = Math.atan2(b.pos.x - P.pos.x, b.pos.z - P.pos.z);
    const dx = b.pos.x - P.pos.x, dz = b.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1;
    if (G.fx) G.fx.emit('dust', b.pos.x, 1.3, b.pos.z, 2, 0.6);
    if (b.onHit) b.onHit(b.hp <= 0);
    if (b.hp <= 0) {
      if (def.launch) this.fling(b, { vx: (dx / d) * 6, vz: (dz / d) * 6, speed: 4 }, 3.2, false);
      else { b.pos.x += (dx / d) * def.push; b.pos.z += (dz / d) * def.push; b.ko = b.thug ? 1e9 : 6; b.mode = 'down'; Sound.thud(); }
      if (b.thug) b.ko = 1e9;
      if (!b.cop && !b.defense) G.crime && G.crime('ko', b.pos);
    } else {
      b.pos.x += (dx / d) * def.push; b.pos.z += (dz / d) * def.push;
      if (!b.thug && !b.cop && !b.clerk && (!b.mode || ['phone', 'chat', 'talk', 'film'].includes(b.mode))) b.mode = Math.random() < 0.38 ? 'fight' : 'flee';
      b.fightT = 14; if (b.mode === 'fight' || b.thug) b.atkCd = Math.max(b.atkCd || 0, 0.7);
      if (!b.cop && !b.defense) G.crime && G.crime('punch', b.pos);
    }
    this.alarm(b.pos, 18);
  },
  // throw a body through the air: hit by a car, an uppercut or an explosion
  fling(b, v, up = 4, byCar = true) {
    const sp = Math.abs(v.speed || 6);
    b.mode = 'flung'; b.hp = 0; b.fy = 0.1; b.ko = b.thug ? 1e9 : 7;
    b.vel = { x: v.vx * (byCar ? 0.85 : 1) + rand(-1.5, 1.5), y: up + sp * 0.13, z: v.vz * (byCar ? 0.85 : 1) + rand(-1.5, 1.5) };
    b.spinV = rand(6, 11) * (Math.random() < 0.5 ? -1 : 1);
    Sound.thud();
    if (byCar) {
      if (v.vx !== undefined && v.alive) { v.vx *= 0.9; v.vz *= 0.9; v.impact = Math.max(v.impact, 3); }
      Player.shake = Math.max(Player.shake, 0.35);
      if (G.fx) G.fx.emit('dust', b.pos.x, 0.6, b.pos.z, 4, 1.2);
      G.crime && G.crime('runover', b.pos);
      if (b.onHit) b.onHit(true);
      this.alarm(b.pos, 25);
    }
  },
  explosion(v) {
    const P = Player, p = v.pos;
    Sound.explode(); P.shake = Math.max(P.shake, hyp(p.x, p.z, P.pos.x, P.pos.z) < 40 ? 1 : 0.3);
    if (P.car === v) { P.leaveCar(); this.hurt(45, p); }
    else if (!P.car && hyp(p.x, p.z, P.pos.x, P.pos.z) < 8) { const d = hyp(p.x, p.z, P.pos.x, P.pos.z); this.hurt(40 * (1 - d / 8) + 8, p); const nx = (P.pos.x - p.x) / (d || 1), nz = (P.pos.z - p.z) / (d || 1); P.vx += nx * 11 * (1 - d / 8); P.vz += nz * 11 * (1 - d / 8); if (P.jy <= 0) P.jv = 4.5 * (1 - d / 8) + 1; }
    const bodies = [...G.peds.filter((q) => q.h.root.visible), ...this.thugs, ...this.runners, ...(G.extraBodies || []).filter((q) => q.alive)];
    for (const b of bodies) {
      const dx = b.pos.x - p.x, dz = b.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d < 9 && b.mode !== 'flung') this.fling(b, { vx: (dx / (d || 1)) * (13 - d), vz: (dz / (d || 1)) * (13 - d), speed: 8 }, 8 - d * 0.5, false);
    }
    // the blast shoves, lifts and dents every car nearby (a damaged one may go up too)
    for (const o of G.vehicles) {
      if (o === v || !o.alive) continue;
      const dx = o.pos.x - p.x, dz = o.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
      if (d > 10) continue;
      const k = 1 - d / 10, nx = dx / d, nz = dz / d;
      o.vx += nx * 10 * k; o.vz += nz * 10 * k; o.yawV += rand(-2.5, 2.5) * k;
      if (o.air <= 0 && k > 0.25) { o.air = 0.01; o.vy = 2 + 4 * k; o.tilt.vz += rand(-1, 1) * k; o.tilt.vx += rand(-0.5, 0.5) * k; }
      o.damage(6 + 22 * k, o.pos.x - nx * o.r, o.pos.z - nz * o.r, nx, nz);
    }
    if (v.byPlayer && G.onExplodeCrime) G.onExplodeCrime(v);
    this.alarm(p, 45);
  },
  // nearby people react to violence: run, film it, or duck
  alarm(p, r) {
    for (const q of G.peds) {
      if (!q.h.root.visible || (q.mode && !['phone', 'chat', 'talk'].includes(q.mode))) continue;
      if (hyp(q.pos.x, q.pos.z, p.x, p.z) > r) continue;
      const x = Math.random();
      q.mode = x < 0.45 ? 'flee' : x < 0.75 ? 'film' : 'cower'; q.fightT = q.mode === 'film' ? rand(5, 8) : q.mode === 'cower' ? rand(2.5, 4) : 7;
      if (q.mode === 'film' && Math.random() < 0.5) HUD.bubble(pick(FILM), q);
    }
  },
  hurt(n, from) {
    if (this.jack || this.roll) return;
    if (this.blocking) { n *= 0.2; Sound.block(); } else { Sound.punch(); if (!Player.car) People.act(Player.human, Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head', { speed: 1.3 }); }
    this.hp -= n; this.hurtT = 0; this.hurtJolt = 1; Player.shake = Math.max(Player.shake, 0.5); G.pulse = Math.max(G.pulse || 0, this.blocking ? 0.15 : 0.6);
    if (from && !Player.car) { const dx = Player.pos.x - from.x, dz = Player.pos.z - from.z, d = Math.hypot(dx, dz) || 1; Player.pos.x += (dx / d) * (this.blocking ? 0.15 : 0.5); Player.pos.z += (dz / d) * (this.blocking ? 0.15 : 0.5); }
    if (this.hp <= 0) { this.hp = 100; this.calm(); G.onKO && G.onKO(); }
  },
  calm() { for (const p of G.peds) if (p.mode) { p.mode = null; p.ko = 0; p.hp = 2; standUp(p); } for (const r of this.runners) scene.remove(r.h.root); this.runners = []; },
  // ---- dodge roll ----
  startRoll() {
    const P = Player, ax = G.lastAxis || { x: 0, y: 0 };
    let dir = P.heading;
    if (Math.hypot(ax.x, ax.y) > 0.2) { const cy = P.camYaw, mx = -Math.sin(cy) * ax.y + Math.cos(cy) * ax.x, mz = -Math.cos(cy) * ax.y - Math.sin(cy) * ax.x; dir = Math.atan2(mx, mz); }
    P.heading = dir; this.roll = { t: 0, dir }; this.cd = 0.55; this.move = null; Sound.whoosh();
  },
  updateRoll(dt) {
    const P = Player, h = P.human, r = this.roll, D = 0.5;
    r.t += dt; const k = clamp(r.t / D, 0, 1), sp = 7.5 * (1 - k * 0.6);
    P.pos.x += Math.sin(r.dir) * sp * dt; P.pos.z += Math.cos(r.dir) * sp * dt; resolveCircle(P.pos, 0.35);
    P.root.position.set(P.pos.x, P.pos.y, P.pos.z);
    const th = Math.PI * 2 * ease(k), c = 0.55;
    h.body.rotation.x = th; h.body.position.y = c - c * Math.cos(th) - 0.3 * S1(k); h.body.position.z = -c * Math.sin(th);
    h.legL.rotation.x = h.legR.rotation.x = -1.2 * S1(k); h.armL.rotation.x = h.armR.rotation.x = -1.4 * S1(k);
    if (k >= 1) { this.roll = null; h.body.rotation.x = 0; h.body.position.set(0, 0, 0); }
  },
  // ---- talking to people ----
  nearestPed(r = 2.3) {
    let best = null, bd = r;
    for (const p of G.peds) {
      if (!p.h.root.visible || (p.mode && !['phone', 'chat', 'talk'].includes(p.mode))) continue;
      const d = hyp(p.pos.x, p.pos.z, Player.pos.x, Player.pos.z); if (d < bd) { bd = d; best = p; }
    }
    return best;
  },
  greet(p) {
    const scared = G.wanted >= 2 || G.state.soul > 75;
    p.mode = scared ? 'flee' : 'talk'; p.fightT = scared ? 5 : 3.5; p.wave = 1.2;
    if (!scared) People.act(p.h, 'Idle_Talking_Loop', { loop: true });
    HUD.bubble(pick(scared ? GREET_SCARED : GREET_OK), p);
    Player.wave = 0.9;
    if (!p.greeted && !scared) { p.greeted = true; G.deed && G.deed(-0.5, 'salaam'); }
  },
  give(p) {
    const S = G.state;
    if (S.money < 10) { HUD.toast("You don't have $10 to give."); return; }
    S.money -= 10; p.mode = 'talk'; p.fightT = 3.5; p.wave = 1.2;
    HUD.bubble(pick(THANKS), p); Sound.coin(); Player.wave = 0.9;
    G.deed && G.deed(p.gave ? -0.5 : -2, 'sadaqah'); p.gave = true; p.greeted = true;
  },
  // ---- one body. Returns false when it should go back to normal life ----
  updateBody(b, dt, own) {
    if (!b.mode && !b.thug) return false;
    if (b.h.clipReq && b.h.clipReq.loop && b.mode !== 'chat' && b.mode !== 'talk') People.stop(b.h);
    const P = Player, pp = P.car ? P.car.pos : P.pos, h = b.h;
    const dx = pp.x - b.pos.x, dz = pp.z - b.pos.z, d = Math.hypot(dx, dz) || 1;
    b.fightT = (b.fightT ?? 10) - dt;
    const place = (sp) => { b.pos.y = damp(b.pos.y, groundY(b.pos.x, b.pos.z), 15, dt); h.root.position.copy(b.pos); h.root.rotation.y = b.heading; h.anim(sp, dt); };
    const done = () => { standUp(b); b.mode = null; People.stop(b.h); return false; };
    switch (b.mode) {
      case 'down':
        layDown(b, dt); b.ko -= dt;
        if (b.ko <= 0) { standUp(b); b.mode = 'flee'; b.hp = 1; b.fightT = 6; }
        return true;
      case 'flung': {
        b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt; b.vel.y -= 20 * dt; b.fy += b.vel.y * dt;
        const hitW = resolveCircle(b.pos, 0.3); if (hitW) { b.vel.x *= -0.25; b.vel.z *= -0.25; }
        h.root.rotation.x += b.spinV * dt; h.root.rotation.z += b.spinV * 0.3 * dt;
        if (b.fy <= 0 && b.vel.y < 0) {
          b.fy = 0;
          if (b.vel.y < -5) { b.vel.y *= -0.28; b.vel.x *= 0.45; b.vel.z *= 0.45; b.spinV *= 0.4; Sound.thud(); if (G.fx) G.fx.emit('dust', b.pos.x, 0.3, b.pos.z, 3, 1); }
          else { b.mode = 'down'; h.root.rotation.set(0, b.heading, 0); h._down = null; }
        }
        h.root.position.set(b.pos.x, groundY(b.pos.x, b.pos.z) + 0.2 + b.fy, b.pos.z); h.anim(0, dt);
        h.legL.rotation.x = -0.6; h.legR.rotation.x = 0.4; h.armL.rotation.x = -2.2; h.armR.rotation.x = -1.6;
        return true;
      }
      case 'thrown': { // a driver pulled out of a car, tumbling to the ground
        b.tt += dt; const k = clamp(b.tt / 0.45, 0, 1);
        b.pos.x = lerp(b.from.x, b.to.x, ease(k)); b.pos.z = lerp(b.from.z, b.to.z, ease(k));
        h.root.rotation.x = -Math.PI / 2 * ease(k);
        h.root.position.set(b.pos.x, groundY(b.pos.x, b.pos.z) + 0.3 * Math.sin(Math.PI * k) + 0.18 * k, b.pos.z);
        h.root.rotation.y = b.heading;
        if (b.tt > 1.6) { standUp(b); b.mode = Math.random() < 0.3 ? 'fight' : 'flee'; b.fightT = 10; b.hp = 2; }
        return true;
      }
      case 'stand': // waiting, minding their own business
        place(0); return true;
      case 'caught': // gives up: faces you with both hands raised
        b.heading = dampAngle(b.heading, Math.atan2(dx, dz), 8, dt); place(0);
        h.armL.rotation.x = h.armR.rotation.x = -2.85; h.armL.rotation.z = -0.3; h.armR.rotation.z = 0.3;
        return true;
      case 'phone': case 'film': case 'chat': case 'talk': case 'cower': {
        if (b.fightT <= 0) { if (b.mode === 'cower' || b.mode === 'film') { b.mode = 'flee'; b.fightT = 5; standUp(b); return true; } return done(); }
        if (b.mode !== 'phone' && b.mode !== 'chat') b.heading = dampAngle(b.heading, Math.atan2(dx, dz), 8, dt);
        place(0);
        if (b.mode === 'phone' || b.mode === 'film') { h.armR.rotation.x = b.mode === 'film' ? -1.75 : -1.25; h.armR.rotation.z = -0.35; if (b.mode === 'film') { h.armL.rotation.x = -1.6; h.armL.rotation.z = 0.35; } }
        else if (b.mode === 'cower') { h.body.position.y = -0.32; h.body.rotation.x = 0.35; h.armL.rotation.x = h.armR.rotation.x = -2.7; h.armL.rotation.z = -0.4; h.armR.rotation.z = 0.4; }
        else if (b.mode === 'chat') { h.armR.rotation.x = -0.5 - 0.3 * Math.sin(G.t * 4 + b.pos.x); }
        if (b.wave > 0) { b.wave -= dt; h.armR.rotation.x = -2.6; h.armR.rotation.z = -0.4 + 0.35 * Math.sin(G.t * 14); }
        return true;
      }
    }
    // flee / fight
    let vx = 0, vz = 0, sp = 0;
    if (b.stagger > 0) {
      b.stagger -= dt; h.body.rotation.x = -0.45 * (b.stagger / 0.35);
      const hd = b.hitDir || 0; vx = Math.sin(hd) * 1.5 * (b.stagger / 0.35); vz = Math.cos(hd) * 1.5 * (b.stagger / 0.35);
    } else if (b.mode === 'flee') {
      h.body.rotation.x = 0;
      sp = 5.2; vx = -dx / d * sp; vz = -dz / d * sp;
      if (b.fightT <= 0 && !own) return done();
    } else if (b.mode === 'fight') {
      h.body.rotation.x = 0;
      if ((b.fightT <= 0 && !b.thug) || d > 30 || P.car) { if (b.thug) { place(0); return true; } b.mode = 'flee'; b.fightT = 5; }
      else if (d > 1.15) {
        // thugs circle in instead of walking straight at you
        const side = b.thug ? Math.sin(G.t * 1.3 + b.pos.x) * 0.6 : 0;
        sp = b.thug ? 4.4 : 4.2; vx = (dx / d + (-dz / d) * side) * sp; vz = (dz / d + (dx / d) * side) * sp;
      }
      b.atkCd = (b.atkCd ?? 0.6) - dt;
      if (d < 1.5 && b.atkCd <= 0 && !G.lock && !P.car && !b.passive) {
        b.atkCd = b.thug ? rand(0.9, 1.3) : 1.3; b.swing = 0.32; b.swType = Math.random() < 0.5 ? 'jab' : 'cross'; People.act(b.h, b.swType === 'jab' ? 'Punch_Jab' : 'Punch_Cross', { speed: 2.4 });
        setTimeout(() => { if (b.mode === 'fight' && hyp(b.pos.x, b.pos.z, P.pos.x, P.pos.z) < 1.9 && !P.car && !(b.stagger > 0)) this.hurt(b.thug ? 11 : 8, b.pos); }, 150);
      }
      if (b.thug && d < 1.6 && b.guard === undefined) b.guard = 1;
    }
    b.pos.x += vx * dt; b.pos.z += vz * dt;
    resolveCircle(b.pos, 0.3);
    if (sp > 0.1) b.heading = dampAngle(b.heading, Math.atan2(vx, vz), 10, dt);
    else if (b.mode === 'fight') b.heading = dampAngle(b.heading, Math.atan2(dx, dz), 10, dt);
    place(sp);
    if (b.stagger > 0) h.body.rotation.x = -0.45 * (b.stagger / 0.35);
    if (b.swing > 0) { b.swing -= dt; poseMove(h, b.swType || 'cross', 1 - b.swing / 0.32); } else if (b.mode === 'fight' && d < 3) { h.armL.rotation.x = h.armR.rotation.x = -1.1; h.armL.rotation.z = 0.3; h.armR.rotation.z = -0.3; }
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
    let side = -1; // the driver's door
    if (pointBlocked(v.pos.x - lx * 1.7, v.pos.z - lz * 1.7, 0.35)) side = 1;
    const door = { x: v.pos.x + lx * 1.55 * side + v.fx * 0.35, z: v.pos.z + lz * 1.55 * side + v.fz * 0.35 };
    const j = this.jack = { v, t: 0, occupied, side, door, from: P.pos.clone(), lx, lz, done: false, skip: v.bike ? 0.75 : 0 };
    if (occupied) {
      const h = makeHuman(randomLook()); scene.add(h.root);
      j.driver = { h, pos: new THREE.Vector3(v.pos.x, 0, v.pos.z), heading: v.heading, hp: 2, life: 12 };
      h.root.visible = false;
    }
    this.move = null; this.roll = null;
    G.jack = true; HUD.prompt(null);
  },
  updateJack(dt) {
    const j = this.jack, P = Player, v = j.v, h = P.human;
    if (!v.alive) { this.jack = null; G.jack = false; return; }
    j.t += dt;
    const face = Math.atan2(v.pos.x - j.door.x, v.pos.z - j.door.z);
    if (j.t < 0.4) {
      const k = ease(j.t / 0.4);
      P.pos.x = lerp(j.from.x, j.door.x, k); P.pos.z = lerp(j.from.z, j.door.z, k);
      P.heading = dampAngle(P.heading, face, 14, dt); h.anim(3, dt);
    } else if (j.occupied) {
      // smash the driver's window with two elbows, reach in, drag the driver out, climb in
      P.heading = face; h.anim(0, dt);
      const t = j.t - 0.4 + j.skip, dr = j.driver;
      if (t < 0.75) this.smashWindow(j, h, t, v);
      else if (t < 1.55) {
        const u = (t - 0.75) / 0.8, reach = clamp(u / 0.3, 0, 1), pull = clamp((u - 0.3) / 0.7, 0, 1);
        // arms into the cab, a grab, then a hard pull back with the whole body
        h.armL.rotation.x = h.armR.rotation.x = -1.5 * reach + 0.75 * ease(pull);
        h.armL.rotation.z = 0.15; h.armR.rotation.z = -0.15;
        h.elbowL.rotation.x = h.elbowR.rotation.x = -0.25 - 0.9 * S1(pull);
        h.body.rotation.x = 0.3 * reach - 0.45 * S1(pull);
        h.body.rotation.y = -0.5 * j.side * S1(pull);
        h.legL.rotation.x = -0.35 * S1(pull); h.legR.rotation.x = 0.3 * S1(pull); h.kneeR && (h.kneeR.rotation.x = 0.4 * S1(pull));
        if (u > 0.3 && !j.grabbed) { j.grabbed = true; HUD.bubble(pick(['Get OUT!', 'Out of the car!', 'Move!']), { pos: P.pos, h: P.human }, 1.4); }
        if (u > 0.45 && !j.thrown) {
          j.thrown = true; dr.h.root.visible = true; Sound.thud(); v.driverOut = true; v.openDoor(j.side, 1.2);
          dr.from = { x: v.pos.x + j.lx * 0.5 * j.side, z: v.pos.z + j.lz * 0.5 * j.side };
          const away = j.side * 2.6; dr.to = { x: j.door.x + j.lx * away * 0.6 - v.fx * 1.1, z: j.door.z + j.lz * away * 0.6 - v.fz * 1.1 };
          if (pointBlocked(dr.to.x, dr.to.z, 0.3)) dr.to = { x: j.door.x - v.fx * 1.6, z: j.door.z - v.fz * 1.6 };
          dr.heading = face + Math.PI; dr.mode = 'thrown'; dr.tt = 0; this.runners.push(dr);
          HUD.bubble(pick(['HEY! That\'s my car!', 'Are you serious, bro?!', 'My groceries are in there!', 'I\'m calling the police!']), dr);
          this.alarm(v.pos, 20);
        }
      } else this.enterJacked(t - 1.55, 0.5);
    } else {
      P.heading = face; h.anim(0, dt);
      const t = j.t - 0.4 + j.skip, wire = v.super ? 4.25 : 0; // supercars: smash the glass, then hot-wire it (5 s)
      if (t < 0.75) this.smashWindow(j, h, t, v);
      else if (t < 0.75 + wire) this.hotwire(j, h, (t - 0.75) / wire, v, dt);
      else { if (j.wired !== true && wire) { j.wired = true; HUD.prompt(null); HUD.toast('Engine started.', 'good'); } this.enterJacked(t - 0.75 - wire, 0.5); }
    }
    P.root.position.copy(P.pos); P.root.rotation.y = P.heading;
  },
  // lean in through the broken window and work the wires under the dash: sparks, a few tries, then it catches
  hotwire(j, h, k, v, dt) {
    const w = Math.sin(j.t * 15) * 0.18, lean = Math.min(1, k * 5);
    h.body.rotation.x = 0.55 * lean; h.body.position.y = -0.12 * lean; h.body.rotation.y = -0.3 * j.side;
    h.armL.rotation.x = -1.35 * lean + w; h.armR.rotation.x = -1.25 * lean - w; h.armL.rotation.z = 0.25; h.armR.rotation.z = -0.25;
    h.elbowL.rotation.x = -0.7 + w * 0.6; h.elbowR.rotation.x = -0.8 - w * 0.6;
    h.legL.rotation.x = -0.15; h.legR.rotation.x = 0.25; h.kneeR && (h.kneeR.rotation.x = 0.3);
    const ix = j.door.x - j.lx * j.side * 1.1 + v.fx * 0.4, iz = j.door.z - j.lz * j.side * 1.1 + v.fz * 0.4;
    j.sp = (j.sp || 0) - dt; if (j.sp <= 0) { j.sp = 0.25 + Math.random() * 0.45; if (G.fx) G.fx.emit('spark', ix, 0.85, iz, 6, 1.2); Sound.tone && Sound.tone(2200 + Math.random() * 900, 0.04, 'square', 0.03); }
    if (k > 0.55 && !j.crank) { j.crank = true; Sound.tone && Sound.tone(90, 0.5, 'sawtooth', 0.06); }
    HUD.prompt('Hot-wiring the ' + (v.type === 'gt' ? 'GT' : 'Phantom') + '… ' + Math.round(k * 100) + '%');
  },
  // two elbow strikes on the side window: a crack, then it shatters
  smashWindow(j, h, t, v) {
    const k = (t % 0.375) / 0.375, hitK = S1(k);
    h.armR.rotation.x = -1.1 - 0.5 * hitK; h.armR.rotation.z = -0.9 * hitK; h.elbowR.rotation.x = -2.1;
    h.armL.rotation.x = -0.6; h.elbowL.rotation.x = -1.2;
    h.body.rotation.y = 0.55 * j.side * hitK - 0.2 * j.side; h.body.rotation.x = 0.12;
    const wx = j.door.x - j.lx * j.side * 0.9, wz = j.door.z - j.lz * j.side * 0.9;
    if (t > 0.2 && !j.s1) { j.s1 = true; Sound.thud(); Player.shake = Math.max(Player.shake, 0.12); if (G.fx) G.fx.emit('glass', wx, 1.3, wz, 3, 0.6); }
    if (t > 0.58 && !j.s2) { j.s2 = true; Sound.glass(); Player.shake = Math.max(Player.shake, 0.22); if (G.fx) G.fx.emit('glass', wx, 1.25, wz, 26, 2.4); v.smashed = true; }
  },
  enterJacked(t, dur) {
    const j = this.jack, P = Player, v = j.v, k = clamp(t / dur, 0, 1), h = P.human;
    v.openDoor(j.side, 0.35); // held open while he climbs in, then it swings shut
    // duck and slide in through the door, then the door slams
    h.body.rotation.x = 0.5 * S1(Math.min(1, k * 1.3)); h.body.position.y = -0.25 * S1(k);
    h.legL.rotation.x = -0.9 * S1(k); h.kneeL && (h.kneeL.rotation.x = 1.1 * S1(k));
    h.armL.rotation.x = -0.8 * S1(k); h.armR.rotation.x = -0.5 * S1(k);
    if (k > 0.85 && !j.slam) { j.slam = true; Sound.door(); }
    P.pos.x = lerp(j.door.x, v.pos.x, ease(k)); P.pos.z = lerp(j.door.z, v.pos.z, ease(k));
    P.human.root.scale.setScalar(1 - 0.2 * k);
    if (k >= 1 && !j.done) {
      j.done = true; P.human.root.scale.setScalar(1); standUp({ h: P.human });
      this.jack = null; G.jack = false;
      P.enterCar(v); Sound.engineStart();
    }
  },
};
