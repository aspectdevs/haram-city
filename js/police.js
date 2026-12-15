import { Voice } from './voice.js';
import { G, THREE, clamp, damp, dampAngle, angDiff, hyp, rand, pick, rayHit, resolveCircle, pointBlocked } from './core.js';
import { Actors, Vehicle, makeHuman, LOOKS, nearestNode } from './actors.js';
import { groundY, roadPos, district, blockOf, HALF, CELL, N } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Radio } from './radio.js';
import { People } from './people.js';
import { gunMesh, arm, disarm, recoil, muzzlePos } from './gear.js';

// ---------- The police: a wanted level that works like a real response ----------
// A crime is reported, dispatch sends a unit after a delay, cops look for you where you were
// last seen, and you get away by breaking line of sight long enough. One star is one car with a
// cop or two who try to arrest you; more stars bring more cars, faster drivers and drawn guns.
const CARS = [0, 1, 2, 3, 4, 6]; // cars on the job at each star
const DELAY = [0, 10, 6, 4, 2.5, 1.5]; // seconds before the first unit is sent
const TOPSPD = [0, 27, 31, 36, 40, 44]; // cruiser top speed (m/s)
const SIGHT_CAR = 55, SIGHT_FOOT = 38;
let scene;

// ---------- describing the suspect, for the radio ----------
const COLS = [['white', '#ececec'], ['black', '#18181a'], ['silver', '#a9b0b6'], ['dark red', '#7a1f24'], ['red', '#b02828'], ['blue', '#1f3f73'], ['beige', '#d8c9a3'],
  ['green', '#2d5a3d'], ['orange', '#c76b1e'], ['grey', '#3b3f46'], ['steel blue', '#4a6a8a'], ['yellow', '#f2c230'], ['purple', '#6b3fa0'], ['gold', '#c9a24a']];
function colorName(hex) {
  const c = new THREE.Color(hex || '#888'); let best = 'grey', bd = 9;
  for (const [n, h] of COLS) { const k = new THREE.Color(h), d = (c.r - k.r) ** 2 + (c.g - k.g) ** 2 + (c.b - k.b) ** 2; if (d < bd) { bd = d; best = n; } }
  return best;
}
const TYPES = { sedan: 'sedan', hatch: 'hatchback', sports: 'sports car', suv: 'SUV', van: 'van', taxi: 'taxi cab', police: 'police cruiser', gt: 'GT sports car', phantom: 'supercar', ev: 'electric vehicle', moto: 'gas vehicle', scooter: 'electric vehicle' };
// short, like a real call: colour, type and at most one thing that stands out
// returns the words and the recorded radio phrases they are made of
function carDesc(v) {
  const extra = v.fireT !== null && v.fireT !== undefined ? ', on fire' : v.smashed ? ', smashed window' : v.hp < 45 ? ', badly damaged' : '';
  const col = `${/^[aeiou]/.test(colorName(v.color)) ? 'an' : 'a'} ${colorName(v.color)}`, ty = TYPES[v.type] || 'car';
  const say = Voice.has('Dispatch', ty) ? ty : 'car'; // a vehicle word with no recorded clip is called a car on the radio
  return { text: `${col} ${ty}${extra}`, parts: extra ? [col, say, extra] : [col, say] };
}
const AREA = { old: 'the Old Quarter', downtown: 'downtown', strip: 'the Strip', docks: 'the docks', industrial: 'the industrial zone', suburb: 'the suburbs', mid: 'midtown', park: 'the park' };
function areaOf(x, z) { const b = blockOf(x, z); return AREA[district(clamp(b.bx, 0, N - 1), clamp(b.bz, 0, N - 1))] || 'the city'; }
function compass(h) { // the city's north is -z
  const a = Math.atan2(Math.sin(h), -Math.cos(h)); // 0 = north, clockwise
  return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}
function suspect() {
  const c = Player.car;
  if (c) return { key: c, ...carDesc(c) };
  return { key: 'foot', text: 'a male on foot, in a thobe', parts: ['a male on foot, in a thobe'] };
}

// ---------- the scanner: text on screen, a voice on the car radio ----------
const Scanner = {
  q: [], t: 0, el: null,
  // routine updates are rate-limited so the radio talks now and then, not nonstop
  last: -99,
  // parts: the recorded radio phrases that make up the message, in order
  say(text, pri = 1, parts = [text]) {
    if (pri < 2 && (G.t - this.last < 14 || this.q.length)) return;
    if (pri < 2) this.last = G.t;
    this.q.push({ text, pri, parts }); if (this.q.length > 2) this.q.shift();
  },
  update(dt) {
    this.t -= dt;
    if (!this.el) this.el = document.getElementById('scanner');
    if (this.t <= 0 && this.q.length) {
      const m = this.q.shift(); this.t = Math.max(3 + m.text.length * 0.03, Voice.radioDur(m.parts) + 0.8);
      if (this.el) { this.el.querySelector('b').textContent = m.text; this.el.classList.remove('hide'); this.el.classList.remove('pop'); void this.el.offsetWidth; this.el.classList.add('pop'); }
      Sound.ctx && Sound.radioChirp && Sound.radioChirp();
      // in a car the scanner comes through the car radio, over the music
      if (Player.car && Sound.ctx && !G.muted && Voice.radioDur(m.parts)) {
        Voice.radio(m.parts); Radio.duckUntil = Sound.ctx.currentTime + this.t;
      } else if (Player.car && Sound.ctx && !G.muted && window.speechSynthesis) {
        try {
          speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(m.text.replace(/\bHC\b/g, 'H C'));
          u.rate = 1.2; u.pitch = 0.75; u.volume = 0.9; speechSynthesis.speak(u);
          Radio.duckUntil = Sound.ctx.currentTime + this.t;
        } catch (e) { /* no voices */ }
      }
    }
    if (this.t <= 0 && this.el && !this.el.classList.contains('hide')) this.el.classList.add('hide');
  },
  clear() { this.q = []; this.t = 0; if (this.el) this.el.classList.add('hide'); },
};

// ---------- cops on foot ----------
const SHOUT_STOP = ['POLICE! Stop right there!', 'Hands where I can see them!', 'Get on the ground!', 'Don\'t move!'];
const SHOUT_GUN = ['Drop it! Now!', 'Shots fired, shots fired!', 'Suspect is hostile!', 'Get down, NOW!'];
const SHOUT_RUN = ['Suspect is running!', 'He\'s getting away!', 'Stop! Police!'];
function makeCop(car, side) {
  const h = makeHuman(LOOKS.cop); scene.add(h.root);
  const lx = Math.cos(car.heading), lz = -Math.sin(car.heading);
  const b = {
    h, cop: true, car, side, hp: 3, mode: 'exit', t: 0, alive: true,
    pos: new THREE.Vector3(car.pos.x + lx * 0.6 * side, 0, car.pos.z + lz * 0.6 * side), heading: car.heading,
    door: { x: car.pos.x + lx * 1.5 * side, z: car.pos.z + lz * 1.5 * side },
    fireCd: rand(1.1, 1.8), mag: 6, seeT: 0, sees: false, atkCd: 1, shoutT: 0,
  };
  b.pos.y = groundY(b.pos.x, b.pos.z); h.root.position.copy(b.pos); h.root.rotation.y = b.heading;
  b.remove = () => { if (!b.alive) return; b.alive = false; disarm(h); scene.remove(h.root); People.release && People.release(h); };
  b.onHit = (killed) => {
    b.sees = true; G.crime && G.crime(killed ? 'copDown' : 'copHit');
    if (killed) Police.officerDown(b);
  };
  return b;
}
function hasGun(b) { return !!b.h.gunHeld; }
function giveGun(b) { if (hasGun(b)) return; const g = gunMesh('pistol'); arm(b.h, g); b.h.aimWant = 0; b.gun = g; }

// ---------- tracers for police shots ----------
const tracers = [];
function tracer(a, b2) {
  let t = tracers.find((x) => x.t <= 0);
  if (!t) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0.9, depthWrite: false }));
    l.frustumCulled = false; scene.add(l); t = { l, t: 0 }; tracers.push(t);
  }
  const p = t.l.geometry.attributes.position; p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b2.x, b2.y, b2.z); p.needsUpdate = true;
  t.l.visible = true; t.t = 0.07;
}

// the road grid gives cars a way around blocks instead of straight through them
function roadTarget(v, px, pz, near = 40) {
  const d = hyp(v.pos.x, v.pos.z, px, pz);
  if (d < near) return { x: px, z: pz };
  const node = (x) => roadPos(clamp(Math.round((x + HALF) / CELL), 0, N));
  const rx = node(v.pos.x), rz = node(v.pos.z), tx = node(px), tz = node(pz);
  const onV = Math.abs(v.pos.x - rx) < Math.abs(v.pos.z - rz);
  if (onV) return Math.abs(v.pos.z - tz) > 10 ? { x: rx, z: tz } : { x: tx, z: tz };
  return Math.abs(v.pos.x - tx) > 10 ? { x: tx, z: rz } : { x: tx, z: tz };
}
function los(ax, az, bx, bz, d) {
  const dx = (bx - ax) / d, dz = (bz - az) / d;
  return rayHit(ax, 1.5, az, dx, -0.01, dz, d) >= d - 1.2;
}

export const Police = {
  foot: [], spawnCD: 0, dispatchT: 0, seen: false, unseenT: 0, lastSeen: null, prev: 0, descKey: null, sayT: 0, unitN: 1,
  init(sc) {
    scene = sc;
    G.policeAI = (dt) => this.update(dt);
    G.policeClear = () => this.clear();
    G.extraBodies = G.extraBodies || [];
  },
  get cars() { return Actors.police; },
  clear() {
    for (const b of this.foot) b.remove(); this.foot = [];
    G.extraBodies = (G.extraBodies || []).filter((b) => !b.cop);
    this.prev = 0; this.seen = false; this.unseenT = 0; this.dispatchT = 0; this.lastSeen = null; this.descKey = null;
    G.copSearch = false; Scanner.clear();
  },
  officerDown(b) { { const a = areaOf(b.pos.x, b.pos.z); Scanner.say(`Officer down in ${a}!`, 2, ['Officer down in', a]); } },
  update(dt) {
    if (G.hideouts) G.hideouts.update();
    const P = Player, pp = P.car ? P.car.pos : P.pos, W = G.wanted;
    Scanner.update(dt);
    for (const t of tracers) if (t.t > 0) { t.t -= dt; t.l.material.opacity = Math.max(0, t.t / 0.07) * 0.9; if (t.t <= 0) t.l.visible = false; }
    Actors.police = Actors.police.filter((v) => v.alive && v !== P.car && (v.kind === 'police' || v.copParked));
    // ---- stars changed ----
    if (W > this.prev) {
      if (this.prev === 0) {
        this.lastSeen = { x: pp.x, z: pp.z }; this.seen = false; this.unseenT = 0; this.descKey = null; this.swept = false;
        this.dispatchT = DELAY[W] + rand(0, 2);
        const s = suspect(); this.desc = s;
        { const cr = G.lastCrime || 'a disturbance', a = areaOf(pp.x, pp.z); Scanner.say(`All units: ${cr} in ${a}. Suspect is ${s.text}.`, 2, ['All units:', cr, 'in', a, 'Suspect is', ...s.parts]); } Scanner.last = G.t;
      } else {
        this.dispatchT = Math.min(this.dispatchT, DELAY[W]);
        if (W === 3) Scanner.say('Backup requested. Suspect is dangerous.', 2);
        if (W === 5) Scanner.say('All units, box him in.', 2);
      }
      for (const b of this.foot) if (W >= 2 && b.alive) giveGun(b);
      this.unseenT = 0;
    }
    if (W === 0 && this.prev > 0) this.standDown();
    this.prev = W;
    if (!W) { this.updateCalm(dt, pp); return; }
    // ---- spotting: does any officer see the suspect? ----
    let seeNow = false, nd = 1e9;
    this.losT = (this.losT || 0) - dt;
    const check = this.losT <= 0; if (check) this.losT = 0.2;
    for (const v of Actors.police) {
      const d = hyp(v.pos.x, v.pos.z, pp.x, pp.z); nd = Math.min(nd, d);
      if (check) v.sees = !v.copParked && d < (G.hidden ? 7 : SIGHT_CAR + W * 6) && los(v.pos.x, v.pos.z, pp.x, pp.z, d);
      if (v.sees) seeNow = true;
    }
    for (const b of this.foot) {
      if (!b.alive) continue;
      const d = hyp(b.pos.x, b.pos.z, pp.x, pp.z); nd = Math.min(nd, d);
      if (check) b.sees = b.mode !== 'down' && b.mode !== 'flung' && d < (G.hidden ? 3.5 : SIGHT_FOOT + W * 4) && los(b.pos.x, b.pos.z, pp.x, pp.z, d);
      if (b.sees) seeNow = true;
    }
    G.nearestCop = nd;
    const s = seeNow ? suspect() : null;
    if (seeNow) {
      if (!this.seen || (s.key !== this.descKey)) {
        const heading = P.car ? P.car.heading : P.heading;
        const u = (Actors.police.find((v) => v.sees) || { unit: 1 }).unit;
        if (!this.seen && this.descKey === null) { const d = compass(heading); Scanner.say(P.car ? `Unit ${u} in pursuit, heading ${d}.` : `Unit ${u}, suspect on foot, heading ${d}.`, 1, ['Unit ' + u, P.car ? 'in pursuit, heading' : 'suspect on foot, heading', d]); }
        else if (s.key !== this.descKey) Scanner.say(P.car ? `He switched cars. Now ${s.text}.` : 'He bailed out. Suspect on foot!', 2, P.car ? ['He switched cars. Now', ...s.parts] : undefined);
        else if (this.lostSaid) Scanner.say('Eyes on him again.', 1);
        this.lostSaid = false;
        this.descKey = s.key; this.desc = s;
      }
      this.seen = true; this.unseenT = 0; this.swept = false; this.lastSeen = { x: pp.x, z: pp.z };
    } else {
      if (this.seen) this.seen = false;
      // only call it lost once they really have been out of sight a while (not every blink behind a pole)
      if (!this.lostSaid && this.unseenT > 5) { this.lostSaid = true; { const a = areaOf(this.lastSeen.x, this.lastSeen.z); Scanner.say(`Lost him near ${a}.`, 1, ['Lost him near', a]); } }
      // losing them takes longer at higher stars; a new car they never saw you get into helps a lot
      const swapped = this.descKey !== null && suspect().key !== this.descKey;
      const far = nd > 120 ? 1.5 : 1;
      // standing at the scene isn't escaping: the clock runs once you've left the area or they've swept it
      const ls = this.lastSeen || pp, left = hyp(pp.x, pp.z, ls.x, ls.z) > 30 + W * 8;
      if (Actors.police.some((v) => hyp(v.pos.x, v.pos.z, ls.x, ls.z) < 25)) this.swept = true;
      if (G.hidden) this.unseenT += dt * 1.6;
      else if (left || this.swept) this.unseenT += dt * (swapped ? 1.8 : 1) * far;
      if (this.unseenT > 10 + W * 5) { this.evaded(); return; }
    }
    G.copSearch = !this.seen; G.copSeen = this.seen; G.copLose = this.seen ? 0 : this.unseenT / (10 + W * 5);
    // ---- dispatching units ----
    this.dispatchT -= dt; this.spawnCD -= dt;
    if (this.dispatchT <= 0 && this.spawnCD <= 0 && Actors.police.filter((v) => !v.leaving).length < CARS[W]) {
      const v = this.spawnCar(this.lastSeen || pp);
      if (v) this.spawnCD = W <= 2 ? 7 : 3.5;
    }
    for (const v of Actors.police) this.driveCar(v, dt, pp, W);
    for (const b of this.foot.slice()) this.updateCop(b, dt, pp, W);
    this.foot = this.foot.filter((b) => b.alive);
    G.extraBodies = (G.extraBodies || []).filter((b) => !b.cop || b.alive);
    // ---- busted: a cop has hold of you and you're not fighting free ----
    const grab = this.foot.find((b) => b.grab);
    const box = Actors.police.some((v) => !v.copParked && hyp(v.pos.x, v.pos.z, pp.x, pp.z) < 6.5) && P.car && Math.abs(P.car.speed) < 2;
    if (grab || box) { G.bustT = (G.bustT || 0) + dt; if (G.bustT > 2.6) { G.bustT = 0; Scanner.say('Suspect in custody.', 2); G.onBusted && G.onBusted(); } }
    else G.bustT = Math.max(0, (G.bustT || 0) - dt * 1.5);
  },
  // calm streets: units drive off and cops on foot walk back to their cars
  updateCalm(dt, pp) {
    G.nearestCop = 1e9; G.copSearch = false; G.copSeen = false;
    for (const v of Actors.police) this.driveCar(v, dt, pp, 0);
    for (const b of this.foot.slice()) this.updateCop(b, dt, pp, 0);
    this.foot = this.foot.filter((b) => b.alive);
  },
  standDown() {
    for (const v of Actors.police) { v.leaving = true; v.leaveT = 0; }
    for (const b of this.foot) { b.grab = false; if (hasGun(b)) disarm(b.h); }
    this.seen = false; this.descKey = null;
  },
  evaded() {
    Scanner.say('Suspect is gone. Code 4.', 2);
    G.wanted = 0; G.escapeT = 0; HUD.toast('You lost the police.', 'good');
    this.standDown(); this.prev = 0;
  },
  spawnCar(at) {
    const cam = G.camera, fx = -Math.sin(Player.camYaw), fz = -Math.cos(Player.camYaw);
    const P = Player.car ? Player.car.pos : Player.pos;
    for (let t = 0; t < 18; t++) {
      const a = Math.random() * Math.PI * 2, r = rand(95, 150);
      const n = nearestNode(at.x + Math.cos(a) * r, at.z + Math.sin(a) * r);
      const x = roadPos(n.i) + rand(-20, 20) * (Math.random() < 0.5 ? 1 : 0), z = roadPos(n.j);
      const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz);
      if (d < 80) continue;
      if ((dx * fx + dz * fz) / d > 0.4 && t < 14) continue; // spawn out of view
      if (pointBlocked(x, z, 2)) continue;
      const v = new Vehicle('police', '#14161a'); v.kind = 'police'; v.copCar = true;
      v.spec.max = TOPSPD[G.wanted] || 27; v.spec.acc = 11 + G.wanted * 1.2;
      v.place(x, z, Math.atan2(at.x - x, at.z - z)); Actors.police.push(v);
      v.crewN = G.wanted <= 1 ? (Math.random() < 0.5 ? 1 : 2) : 2; v.crew = [];
      v.unit = ((this.unitN++ - 1) % 12) + 1; v.searchPt = null;
      return v;
    }
    return null;
  },
  // ---- one police car ----
  driveCar(v, dt, pp, W) {
    if (!v.alive) return;
    if (v.wreck) { for (const b of v.crew || []) if (b.mode === 'in') b.remove(); return; }
    const P = Player, d = hyp(v.pos.x, v.pos.z, pp.x, pp.z);
    // pulled over with the crew out: wait for them
    if (v.copParked) {
      v.drive(dt, 0, 0, true);
      const crewOut = (v.crew || []).filter((b) => b.alive && b.mode !== 'in');
      if (!crewOut.length) { v.copParked = false; v.kind = 'police'; }
      return;
    }
    if (v.leaving) {
      v.leaveT += dt;
      // collect anyone still out on foot, then drive off and vanish out of sight
      const t = roadTarget(v, v.pos.x + v.fx * 60, v.pos.z + v.fz * 60);
      this.steer(v, dt, t, 0.55, 14);
      if ((d > 90 || v.leaveT > 30) && !(v.crew || []).some((b) => b.alive && b.mode !== 'in')) { for (const b of v.crew || []) b.remove(); v.remove(); }
      return;
    }
    // where to go: the suspect when seen; otherwise the last place they were seen, then a sweep around it
    let tgt, fast;
    if (v.sees || (this.seen && d < 70)) { tgt = roadTarget(v, pp.x, pp.z, 45); fast = true; v.searchPt = null; }
    else {
      const ls = this.lastSeen || pp;
      if (!v.searchPt || hyp(v.pos.x, v.pos.z, v.searchPt.x, v.searchPt.z) < 12) {
        const near = hyp(v.pos.x, v.pos.z, ls.x, ls.z) < 25;
        // after the first sweep, every other unit goes to look inside the nearest hiding spots
        const hs = G.hideouts && this.swept && v.unit % 2 === 0 ? G.hideouts.spots.filter((s) => hyp(s.x, s.z, ls.x, ls.z) < 200 && !(v.checked || []).includes(s)) : [];
        if (hs.length) { const s = hs.reduce((a, b) => (hyp(a.x, a.z, ls.x, ls.z) < hyp(b.x, b.z, ls.x, ls.z) ? a : b)); (v.checked = v.checked || []).push(s); v.searchPt = { x: s.x, z: s.z }; }
        else v.searchPt = near ? { x: ls.x + rand(-60, 60), z: ls.z + rand(-60, 60) } : { x: ls.x, z: ls.z };
      }
      tgt = roadTarget(v, v.searchPt.x, v.searchPt.z, 30); fast = false;
    }
    // at one star they follow and try to pull you over; at three or more they ram
    if (fast && d < 26 && W < 3 && P.car) {
      const side = (v.unit % 2 ? 1 : -1) * 3.2, pc = P.car;
      tgt = { x: pc.pos.x - pc.fx * 7 + Math.cos(pc.heading) * side, z: pc.pos.z - pc.fz * 7 - Math.sin(pc.heading) * side };
    }
    const pspeed = P.car ? Math.abs(P.car.speed) : P.speed || 0;
    // stopping beside a suspect who is on foot or has stopped: everyone out
    if (v.sees && d < 17 && (!P.car || pspeed < 4)) {
      v.drive(dt, 0, 0, true);
      if (Math.abs(v.speed) < 2.5) this.deploy(v);
      return;
    }
    this.steer(v, dt, tgt, fast ? 1 : 0.6, fast ? 0 : 15);
    if (fast && Math.random() < dt * 0.15 && d < 40) HUD.bubble(pick(['Pull over! NOW!', 'Stop the vehicle!', 'Unit in pursuit!']), { pos: v.pos }, 1.8);
  },
  steer(v, dt, t, thr, limit) {
    const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
    v.stuckT = v.stuckT || 0;
    if (v.reverseT > 0) { v.reverseT -= dt; v.drive(dt, -1, -Math.sign(diff), false); return; }
    const tooFast = limit && Math.abs(v.speed) > limit;
    const sharp = Math.abs(v.speed) > 16 && Math.abs(diff) > 0.9;
    v.drive(dt, sharp || tooFast ? 0.15 : thr, clamp(diff * 2.4, -1, 1), sharp);
    if (Math.abs(v.speed) < 1.5) { v.stuckT += dt; if (v.stuckT > 1.4) { v.reverseT = 1.1; v.stuckT = 0; } } else v.stuckT = 0;
  },
  deploy(v) {
    if (v.copParked) return;
    v.copParked = true; v.kind = 'parked'; v.vx = v.vz = 0;
    if (!v.crew.length) for (let i = 0; i < v.crewN; i++) { const b = makeCop(v, i ? 1 : -1); v.crew.push(b); }
    const lx = Math.cos(v.heading), lz = -Math.sin(v.heading);
    for (const b of v.crew) {
      if (!b.alive || (b.mode !== 'in' && b.mode !== 'exit')) continue;
      b.pos.set(v.pos.x + lx * 0.6 * b.side, groundY(v.pos.x, v.pos.z), v.pos.z + lz * 0.6 * b.side);
      b.door = { x: v.pos.x + lx * 1.6 * b.side, z: v.pos.z + lz * 1.6 * b.side };
      b.mode = 'exit'; b.t = 0; b.h.root.visible = true; b.heading = v.heading;
      if (!this.foot.includes(b)) { this.foot.push(b); G.extraBodies.push(b); }
    }
    Sound.door && Sound.door();
    if (G.wanted >= 2) for (const b of v.crew) giveGun(b);
  },
  // ---- one cop on foot ----
  updateCop(b, dt, pp, W) {
    const P = Player, h = b.h;
    if (!b.alive) return;
    // knocked down or run over: the normal body physics, then back on duty
    if (b.mode === 'down' || b.mode === 'flung' || b.mode === 'thrown') {
      b.grab = false; h.holdOff = true; G.fight.updateBody(b, dt, true);
      if (b.mode === 'flee') { b.mode = 'chase'; b.hp = 2; h.holdOff = false; }
      return;
    }
    if (b.mode === 'flee' || b.mode === 'fight') b.mode = 'chase';
    h.holdOff = false;
    const dx = pp.x - b.pos.x, dz = pp.z - b.pos.z, d = Math.hypot(dx, dz) || 1;
    let vx = 0, vz = 0, sp = 0, face = null;
    b.t += dt;
    if (b.mode === 'exit') { // stepping out of the car
      const k = clamp(b.t / 0.6, 0, 1);
      b.pos.x += (b.door.x - b.pos.x) * Math.min(1, dt * 8); b.pos.z += (b.door.z - b.pos.z) * Math.min(1, dt * 8);
      face = Math.atan2(dx, dz); sp = 1.5;
      if (k >= 1) { b.mode = W ? 'chase' : 'return'; if (W && b.sees) HUD.bubble(pick(SHOUT_STOP), b, 2); }
    } else if (b.mode === 'return' || !W || b.car.leaving) { // back to the car
      b.grab = false;
      if (hasGun(b)) disarm(h);
      const c = b.car;
      if (!c || !c.alive || c.wreck) { if (d > 50) b.remove(); else { sp = 1.4; vx = -dx / d * sp; vz = -dz / d * sp; } }
      else {
        const lx = Math.cos(c.heading), lz = -Math.sin(c.heading), tx = c.pos.x + lx * 1.5 * b.side, tz = c.pos.z + lz * 1.5 * b.side;
        const e = hyp(b.pos.x, b.pos.z, tx, tz);
        if (e < 0.6) { b.mode = 'in'; h.root.visible = false; this.foot.splice(this.foot.indexOf(b), 1); G.extraBodies.splice(G.extraBodies.indexOf(b), 1); Sound.door && Sound.door(); return; }
        sp = W ? 5 : 2.2; vx = (tx - b.pos.x) / e * sp; vz = (tz - b.pos.z) / e * sp;
      }
    } else {
      // chasing: back to the car if you drive off, guns at two stars and up, hands-on arrest at one
      const armed = hasGun(b);
      const runBack = P.car && Math.abs(P.car.speed) > 8 && b.car && b.car.alive && !b.car.wreck && hyp(b.pos.x, b.pos.z, b.car.pos.x, b.car.pos.z) < 40;
      if (runBack) { b.mode = 'return'; if (Math.random() < 0.5) HUD.bubble(pick(SHOUT_RUN), b, 1.6); }
      else if (!b.sees && this.lastSeen) {
        const lx = this.lastSeen.x - b.pos.x, lz = this.lastSeen.z - b.pos.z, ld = Math.hypot(lx, lz);
        if (ld > 2) { sp = 4.2; vx = lx / ld * sp; vz = lz / ld * sp; }
        if (d > 80) b.remove();
      } else if (armed) {
        // hold a firing distance, shoot from a standstill, reload behind the car door
        b.grab = false;
        const want = P.car ? 9 : 8;
        if (d > want + 5) { sp = 5.4; vx = dx / d * sp; vz = dz / d * sp; h.aimWant = 0; }
        else if (d < want - 4) { sp = 2.2; vx = -dx / d * sp; vz = -dz / d * sp; h.aimWant = 1; }
        else { h.aimWant = 1; face = Math.atan2(dx, dz); }
        h.aimPitch = 0;
        b.fireCd -= dt;
        if (b.reload > 0) { b.reload -= dt; h.holdOff = true; if (b.reload <= 0) { b.mag = 6; } }
        else if (b.fireCd <= 0 && h._aim > 0.8 && b.sees) this.shoot(b, d, W);
        face = Math.atan2(dx, dz);
      } else {
        // one star: run you down and put the cuffs on; swing if you fight back
        if (d > 1.3) { sp = d > 4 ? 5.6 : 3; vx = dx / d * sp; vz = dz / d * sp; b.grab = false; }
        else {
          face = Math.atan2(dx, dz);
          const pspeed = P.car ? Math.abs(P.car.speed) : P.speed || 0;
          b.grab = pspeed < 3 && !G.fight.roll;
          b.atkCd -= dt;
          if (G.t - (G.fight.lastAtk || -9) < 1.5 && b.atkCd <= 0 && !P.car) {
            b.atkCd = 1.2; b.swing = 0.32; b.swType = pick(['jab', 'cross']); People.act(b.h, b.swType === 'jab' ? 'Punch_Jab' : 'Punch_Cross', { speed: 2.4 });
            setTimeout(() => { if (b.alive && b.mode === 'chase' && hyp(b.pos.x, b.pos.z, P.pos.x, P.pos.z) < 1.9 && !P.car) G.fight.hurt(7, b.pos); }, 150);
          }
        }
        b.shoutT -= dt;
        if (b.shoutT <= 0 && d < 12) { b.shoutT = rand(3, 5); HUD.bubble(pick(SHOUT_STOP), b, 1.8); }
      }
    }
    b.pos.x += vx * dt; b.pos.z += vz * dt;
    resolveCircle(b.pos, 0.3);
    if (sp > 0.3 && face === null) b.heading = dampAngle(b.heading, Math.atan2(vx, vz), 10, dt);
    else if (face !== null) b.heading = dampAngle(b.heading, face, 10, dt);
    b.pos.y = damp(b.pos.y, groundY(b.pos.x, b.pos.z), 15, dt);
    h.root.position.copy(b.pos); h.root.rotation.y = b.heading;
    h.anim(sp, dt);
    if (b.swing > 0) { b.swing -= dt; G.fight.pose(h, b.swType, 1 - b.swing / 0.32); }
    else if (b.grab) { h.armL.rotation.x = h.armR.rotation.x = -1.45; h.armL.rotation.z = 0.25; h.armR.rotation.z = -0.25; h.elbowL.rotation.x = h.elbowR.rotation.x = -0.4; }
    if (b.stagger > 0) { b.stagger -= dt; h.body.rotation.x = -0.45 * (b.stagger / 0.35); }
  },
  shoot(b, d, W) {
    const P = Player, h = b.h, pp = P.car ? P.car.pos : P.pos;
    b.fireCd = rand(0.9, 1.6) - W * 0.08; b.mag--;
    if (b.mag <= 0) { b.reload = 1.8; People.act(h, 'Pistol_Reload'); }
    recoil(h, 0.8);
    const mz = new THREE.Vector3(); muzzlePos(b.gun, mz);
    G.fx && G.fx.emit('flash', mz.x, mz.y, mz.z, 1, 0.05, 0);
    Sound.copShot ? Sound.copShot(d) : Sound.shot('pistol');
    if (!b.shotYet) { b.shotYet = true; HUD.bubble(pick(SHOUT_GUN), b, 1.8); }
    // moving targets, distance and cars all spoil the aim
    const pspeed = P.car ? Math.abs(P.car.speed) : P.speed || 0;
    const chance = clamp(0.62 - d * 0.014 - pspeed * 0.035 + W * 0.04 - (G.fight.roll ? 0.4 : 0), 0.08, 0.75);
    const hitIt = Math.random() < chance;
    const end = new THREE.Vector3(pp.x + (hitIt ? 0 : rand(-1.5, 1.5)), (P.car ? 1 : 1.2) + (hitIt ? 0 : rand(-0.4, 1.2)), pp.z + (hitIt ? 0 : rand(-1.5, 1.5)));
    tracer(mz, end);
    if (!hitIt) { G.fx && G.fx.emit('spark', end.x, end.y, end.z, 3, 1.5); return; }
    if (P.car) { const nx = (pp.x - b.pos.x) / d, nz = (pp.z - b.pos.z) / d; P.car.damage(3 + W, pp.x - nx, pp.z - nz, nx, nz); G.fx && G.fx.emit('spark', end.x, end.y, end.z, 4, 2); }
    else G.fight.hurt(4 + W, b.pos);
  },
};
