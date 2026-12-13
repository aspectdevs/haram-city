import { G, THREE, hyp, sleep, rng, clamp, angDiff, mat } from './core.js';
import { LM, curbO as curb, doorO as door, bc, roadX, roadZ, setPhase, Env, makeMarker, N, LANE, onBlock, district, OX, OZ } from './world.js';
import { Vehicle, spawnNPC, Actors, toTraffic, nearestNode } from './actors.js';
import { Settings, keyName } from './settings.js';
import { STORES } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { cutscene } from './cutscene.js';

const S = G.state;
const KEY = 'haramcity.save.v1';
let cur = null, marker, marker2, scene;
const NAMES = { mom: 'Mom', imam: 'Imam Hamza', rami: 'Rami', rayyan: 'Rayyan', muhammad: 'Muhammad', jinx: 'Jinx', viper: 'Viper', karim: 'Karim', fatima: 'Fatima', omar: 'Omar', tariq: 'Tariq', leila: 'Leila', goon: 'Bodyguard', cop: 'Officer Noor', ron: 'Pastor Ron', faris: 'Faris', zaid: 'Zaid' };
const CAR = { van: ['van', '#e9e9e4'], hatch: ['hatch', '#d8c9a3'], comet: ['sports', '#c3162b'], phantom: ['phantom', '#15171b'] };

// ---------- Mission helpers ----------
function fail(reason) {
  if (!cur || cur.failed) return;
  cur.failed = reason;
  G.waiters.splice(0).forEach((w) => w.rej({ fail: true, reason }));
  HUD.cancelDialog();
}
function check() { if (cur && cur.failed) throw { fail: true, reason: cur.failed }; }
function waitUntil(fn) { check(); return new Promise((res, rej) => G.waiters.push({ fn, res, rej })); }
async function say(lines, n) {
  check();
  if (n && !Player.car) {
    G.dialogCam = { a: Player.pos.clone(), b: n.pos.clone() };
    Player.heading = Math.atan2(n.pos.x - Player.pos.x, n.pos.z - Player.pos.z); Player.root.rotation.y = Player.heading;
    n.heading = Math.atan2(Player.pos.x - n.pos.x, Player.pos.z - n.pos.z);
  }
  await HUD.say(lines);
  G.dialogCam = null; check();
}
const narrate = (lines) => say(lines.map((t) => ['', t]));
const think = (t) => say([['Yusuf*', t]]);
async function call(name, lines, o) { check(); await HUD.phone(name, lines, o); check(); }
function npc(key, p, name) { Actors.clearNear(p.x, p.z, 5); const n = spawnNPC(key, p, name || NAMES[key]); cur.npcs.push(n); return n; }
function storyCar(type, color, spot) { Actors.clearNear(spot.x, spot.z, 9); const v = new Vehicle(type, color); v.place(spot.x, spot.z, spot.h); v.story = true; v.kind = 'parked'; cur.cars.push(v); return v; }
const mColor = () => (S.soul > 55 ? '#ff4a5a' : '#ffd23f');
function earn(n, msg) { S.money += n; if (n > 0) Sound.coin(); HUD.toast(msg || (n >= 0 ? `+$${n.toLocaleString('en-US')}` : `-$${(-n).toLocaleString('en-US')}`), n >= 0 ? 'good' : ''); }
function addSoul(d) { S.soul = clamp(S.soul + d, 0, 100); if (d > 0) { HUD.soulPulse(); Sound.sting(); } else if (d < 0) Sound.chime(); }
function setSoul(v) { const d = v - S.soul; S.soul = clamp(v, 0, 100); if (d > 0) HUD.soulPulse(); }
async function fadeSwap(fn, text, ms = 2200) {
  G.lock = true; await HUD.fade(1, 450); fn();
  if (text) { HUD.fadeText(text); await sleep(ms); HUD.fadeText(''); } else await sleep(250);
  await HUD.fade(0, 550); G.lock = false; check();
}
async function prayer(text) { Sound.chime(); await fadeSwap(() => {}, text, 2800); HUD.toast('Prayer complete', 'calm'); }
async function goTo(p, label, o = {}) {
  check();
  const r = o.r || 4;
  marker.set(p.x, p.z, r, o.color || mColor()); G.objective = p; HUD.setObjective(label);
  try {
    await waitUntil(() => {
      if (o.tick) o.tick();
      if (o.carIs && Player.car !== o.carIs) { HUD.setObjective(o.carIsMsg || 'Get back in the car'); if (G.objective !== o.carIs.pos) { G.objective = o.carIs.pos; } marker.set(o.carIs.pos.x, o.carIs.pos.z, 3, mColor()); return false; }
      if (o.car && !Player.car) { HUD.setObjective(o.carMsg || 'Get in a car'); return false; }
      if (o.noWanted && G.wanted > 0) { HUD.setObjective('Lose the police first'); G.objective = null; marker.hide(); return false; }
      if (G.objective !== p) { G.objective = p; marker.set(p.x, p.z, r, o.color || mColor()); }
      HUD.setObjective(label);
      const q = Player.car ? Player.car.pos : Player.pos;
      return hyp(q.x, q.z, p.x, p.z) < r * (Player.car ? 1.8 : 1);
    });
  } finally { marker.hide(); G.objective = null; }
}
async function talk(n, label) {
  check();
  let done = false;
  const it = { getPos: () => n.pos, r: 2.8, carR: 3, label: 'Talk to ' + n.name, act: () => { done = true; } };
  G.interactables.push(it);
  marker.set(n.pos.x, n.pos.z, 1.5, mColor()); G.objective = n.pos; HUD.setObjective(label);
  try { await waitUntil(() => done); }
  finally { marker.hide(); G.objective = null; const i = G.interactables.indexOf(it); if (i >= 0) G.interactables.splice(i, 1); }
}
function giveCar(key, spot) {
  const [type, color] = CAR[key], old = G.ownedCar; Actors.clearNear(spot.x, spot.z, 9);
  if (old && old.alive) { old.owned = false; old.story = false; if (Player.car !== old) old.remove(); }
  const v = new Vehicle(type, color); v.place(spot.x, spot.z, spot.h); v.owned = true; v.story = true; v.kind = 'parked';
  G.ownedCar = v; return v;
}
function claimCar(v) {
  const old = G.ownedCar;
  if (old && old.alive && old !== v) { old.owned = false; old.story = false; if (Player.car !== old) old.remove(); }
  v.owned = true; v.story = true; const i = cur.cars.indexOf(v); if (i >= 0) cur.cars.splice(i, 1);
  G.ownedCar = v;
}
const P = (i, j) => ({ x: roadX(i), z: roadZ(j) });
const off = (p, dx, dz) => ({ x: p.x + dx, z: p.z + dz, h: p.h });

// ---------- Race ----------
async function race(car, rivals, names) {
  const cps = [P(9, 11), P(12, 11), P(12, 7), P(9, 7), P(9, 3), P(5, 3), P(5, 11), P(6, 11)];
  const cum = [0]; let last = { x: LM.raceStart.x, z: LM.raceStart.z };
  for (const c of cps) { cum.push(cum[cum.length - 1] + hyp(last.x, last.z, c.x, c.z)); last = c; }
  const prog = (cp, pos) => cum[cp + 1] - hyp(pos.x, pos.z, cps[Math.min(cp, cps.length - 1)].x, cps[Math.min(cp, cps.length - 1)].z);
  const rs = rivals.map((v, i) => ({ v, cp: 0, done: false, name: names[i], base: v.spec.max, skill: [1.0, 0.95][i], rev: 0, stuck: 0 }));
  rs.forEach((r) => (r.v.kind = 'racer'));
  G.racers = rivals;
  Actors.clearNear(LM.raceStart.x, LM.raceStart.z, 90);
  G.lock = true;
  for (const n of ['3', '2', '1']) { HUD.banner(n, 'Get ready', false, 900); Sound.beep(false); await sleep(1000); check(); }
  HUD.banner('GO!', '', false, 900); Sound.beep(true); G.lock = false;
  let pcp = 0; const order = [];
  try {
    await waitUntil(() => {
      const dt = G.dt;
      const pp = Player.car ? Player.car.pos : Player.pos;
      if (Player.car === car && hyp(pp.x, pp.z, cps[pcp].x, cps[pcp].z) < 15) { pcp++; Sound.blip(); if (pcp >= cps.length) { order.push('you'); return true; } }
      marker.set(cps[pcp].x, cps[pcp].z, 7, '#ffd23f'); G.objective = cps[pcp];
      if (pcp + 1 < cps.length) { marker2.set(cps[pcp + 1].x, cps[pcp + 1].z, 4, '#ff9a3d'); G.objective2 = cps[pcp + 1]; } else { marker2.hide(); G.objective2 = null; }
      const mine = prog(pcp, pp);
      for (const r of rs) {
        if (r.done) { r.v.drive(dt, 0, 0, true); continue; }
        const v = r.v, t = cps[r.cp], dcp = hyp(v.pos.x, v.pos.z, t.x, t.z);
        const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
        const lead = prog(r.cp, v.pos) - mine;
        v.spec.max = r.base * clamp(r.skill - lead / 2600, 0.78, 1.1);
        if (r.rev > 0) { r.rev -= dt; v.drive(dt, -1, -Math.sign(diff), false); }
        else {
          const sp = Math.abs(v.speed), corner = r.cp + 1 < cps.length && dcp < sp * 1.4 && sp > 17;
          const brake = corner || (Math.abs(diff) > 0.55 && sp > 15);
          v.drive(dt, brake ? -0.6 : 1, clamp(diff * 2.6, -1, 1), Math.abs(diff) > 1.0 && sp > 10);
          if (sp < 1.5) { r.stuck += dt; if (r.stuck > 1.4) { r.rev = 1.1; r.stuck = 0; } } else r.stuck = 0;
        }
        if (dcp < 15) { r.cp++; if (r.cp >= cps.length) { r.done = true; order.push(r.name); } }
      }
      if (order.length && order[0] !== 'you') fail(`${order[0]} won the race. Rami just lost two thousand dollars.`);
      if (Player.car !== car) { HUD.setObjective('Get back in the Comet!'); return false; }
      const place = 1 + rs.filter((r) => r.done || prog(r.cp, r.v.pos) > mine).length;
      HUD.setObjective(`Street race · checkpoint ${pcp + 1}/${cps.length} · ${['1st', '2nd', '3rd'][place - 1]} place`);
      return false;
    });
  } finally { marker.hide(); marker2.hide(); G.objective = G.objective2 = null; G.racers = []; rs.forEach((r) => (r.v.kind = 'parked')); }
}

// ---------- Chase: ram the target car until it stops ----------
async function chase(target, route, o = {}) {
  const need = o.hits || 3; let hits = 0, wp = 0, lost = 0, cool = 0, stuck = 0, rev = 0;
  target.kind = 'racer'; G.racers = [target];
  HUD.setTimer(o.time || 150, o.timerLabel || 'Chase');
  G.onTimerOut = () => fail(o.timeoutMsg || 'They got away.');
  try {
    await waitUntil(() => {
      const dt = G.dt, v = target, me = Player.car;
      const pp = me ? me.pos : Player.pos, dist = hyp(pp.x, pp.z, v.pos.x, v.pos.z);
      // target drives the route in a loop, faster when you are close
      const t = route[wp % route.length];
      if (hyp(v.pos.x, v.pos.z, t.x, t.z) < 14) wp++;
      const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
      v.spec.max = clamp(o.speed || 33, 20, 40) * (v.stun > 0 ? 0.35 : 1) * clamp(0.75 + 40 / Math.max(dist, 20) * 0.25, 0.8, 1.05);
      if (v.stun > 0) v.stun -= dt;
      if (rev > 0) { rev -= dt; v.drive(dt, -1, -Math.sign(diff), false); }
      else {
        const sp = Math.abs(v.speed), dt2 = hyp(v.pos.x, v.pos.z, t.x, t.z), corner = dt2 < sp * 1.3 && sp > 15;
        v.drive(dt, corner || (Math.abs(diff) > 0.55 && sp > 13) ? -0.6 : 1, clamp(diff * 2.6, -1, 1), Math.abs(diff) > 1.0 && sp > 10);
        if (sp < 1.5) { stuck += dt; if (stuck > 1.2) { rev = 1; stuck = 0; } } else stuck = 0;
      }
      // a ram counts when the two cars collide hard
      cool -= dt;
      if (me && cool <= 0 && v.impact > 3.5 && dist < 8) {
        hits++; cool = 1.2; v.stun = 1.4; Sound.crash(12); HUD.banner(hits >= need ? 'STOPPED!' : `HIT ${hits}/${need}`, o.name || '', false, 1200);
      }
      v.impact = 0;
      if (hits >= need) return true;
      if (!me) { HUD.setObjective('Get back in a car!'); }
      else HUD.setObjective(`${o.label || 'Ram the van'} · ${hits}/${need} · ${Math.round(dist)} m`);
      marker.set(v.pos.x, v.pos.z, 3, '#ff4a5a'); G.objective = v.pos;
      if (dist > (o.lose || 260)) { lost += dt; if (lost > 3) fail(o.lostMsg || 'You lost them.'); } else lost = 0;
      return false;
    });
  } finally { marker.hide(); G.objective = null; G.racers = []; target.kind = 'parked'; HUD.setTimer(null); G.onTimerOut = null; }
  for (let i = 0; i < 40; i++) { target.drive(1 / 30, 0, 0, true); }
  target.vx = target.vz = target.speed = 0;
}

// ---------- The story ----------
// Rayyan's big moments flash an AURA banner. Positive for him on the way up, very negative at the end.
async function aura(n, who) {
  HUD.banner(`${n > 0 ? '+' : '-'}${Math.abs(n).toLocaleString('en-US')} AURA`, who, n < 0, 2600);
  if (n > 0) Sound.sting(); else Sound.fail();
  await sleep(1900); check();
}
// camera positions relative to a spot: forward (along h), right, up
function rel(p, h, f, r, y) { const fx = Math.sin(h), fz = Math.cos(h); return [p.x + fx * f + fz * r, y, p.z + fz * f - fx * r]; }
async function cine(shots) { check(); await cutscene(shots); check(); }
function guards(p) { return [npc('goon', off(p, -2.2, -1.5)), npc('goon', off(p, 2.2, -1.5))]; }

// ---------- Action set pieces ----------
const K = (id) => keyName(Settings.bind(id)); // the key the player has for an action, as they set it
// a how-to-play step: the tip stays up until the player has done the thing (for `hold` seconds)
async function learn(tip, objective, test, hold = 0) {
  check(); HUD.tip(tip); if (objective) HUD.setObjective(objective);
  let t = 0;
  try { await waitUntil(() => { t = test() ? t + G.dt : 0; return t > 0 && t >= hold; }); }
  finally { HUD.tip(null); }
  Sound.blip(); check();
}
function thug(look, p, o = {}) { const b = G.fight.spawnThug(look, p, o.hp || 3); Object.assign(b, o); return b; }
// a fight. In self-defence (the default) it is not a crime and the police stay out of it
async function brawl(thugs, label, o = {}) {
  check();
  for (const t of thugs) { t.defense = o.defense !== false; t.passive = false; t.hp = o.hp || 3; t.atkCd = 0.8 + Math.random(); t.mode = 'fight'; }
  HUD.banner('FIGHT', label, false, 1300);
  if (o.tip) HUD.tip(o.tip);
  try {
    await waitUntil(() => {
      const up = thugs.filter((t) => t.alive && !(t.ko > 0));
      if (up[0]) { marker.set(up[0].pos.x, up[0].pos.z, 1.2, '#ff4a5a'); G.objective = up[0].pos; }
      HUD.setObjective(`${label} · ${thugs.length - up.length}/${thugs.length} down`);
      return !up.length;
    });
  } finally { marker.hide(); G.objective = null; HUD.tip(null); }
  Sound.win(); check();
}
// a foot chase: they run, you catch up and they give in
async function catchRunner(b, label, o = {}) {
  check();
  Object.assign(b, { defense: true, passive: true, hp: 99, mode: 'flee', fightT: 1e9 });
  HUD.banner('CHASE', o.sub || '', false, 1200);
  let lost = 0;
  try {
    await waitUntil(() => {
      const d = hyp(b.pos.x, b.pos.z, Player.pos.x, Player.pos.z);
      marker.set(b.pos.x, b.pos.z, 1.2, '#ff4a5a'); G.objective = b.pos;
      HUD.setObjective(`${label} · ${Math.round(d)} m`);
      if (d < (Player.car ? 4.5 : 1.9)) return true;
      if (d > (o.lose || 95)) { lost += G.dt; if (lost > 4) fail(o.lostMsg || 'They got away.'); } else lost = 0;
      return false;
    });
  } finally { marker.hide(); G.objective = null; }
  b.mode = 'caught'; b.fightT = 0; Sound.thud(); HUD.banner('CAUGHT', o.caughtSub || '', false, 1300);
  if (Player.car) Player.leaveCar(true);
  check();
}
// one AI car driving to a point: brakes for corners, backs out when stuck
function aiDrive(v, t, dt, st, max) {
  const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
  if (max < 1) { st.stuck = 0; v.drive(dt, 0, 0, true); return; } // waiting: handbrake on
  v.spec.max = max;
  if (st.rev > 0) { st.rev -= dt; v.drive(dt, -1, -Math.sign(diff), false); return; }
  const sp = Math.abs(v.speed), d = hyp(v.pos.x, v.pos.z, t.x, t.z), corner = d < sp * 1.3 && sp > 13;
  v.drive(dt, corner || (Math.abs(diff) > 0.55 && sp > 12) ? -0.6 : 1, clamp(diff * 2.6, -1, 1), Math.abs(diff) > 1.0 && sp > 10);
  // stuck = not actually getting anywhere (pressed into a wall can still read as speed)
  st.chk = (st.chk || 0) + dt;
  if (st.chk > 1.2) { st.chk = 0; const moved = st.lx === undefined ? 9 : hyp(v.pos.x, v.pos.z, st.lx, st.lz); st.lx = v.pos.x; st.lz = v.pos.z; if (moved < 2.5) st.rev = 1.1; }
}
// follow a car across town on the street grid; it waits if you fall behind
async function follow(v, dest, label, o = {}) {
  check();
  // nearestNode counts roads across the whole map; the story's P() counts from the city's corner (OX, OZ)
  const a = nearestNode(v.pos.x, v.pos.z), b = nearestNode(dest.x, dest.z), ai = a.i - OX, aj = a.j - OZ, bi = b.i - OX, bj = b.j - OZ;
  const R = [P(ai, aj), P(bi, aj), P(bi, bj), dest].filter((q, i, A) => !i || hyp(q.x, q.z, A[i - 1].x, A[i - 1].z) > 3);
  v.kind = 'racer'; G.racers = [v];
  const st = {}; let wp = 0, lost = 0;
  try {
    await waitUntil(() => {
      const dt = G.dt, me = Player.car ? Player.car.pos : Player.pos, d = hyp(me.x, me.z, v.pos.x, v.pos.z);
      const last = wp >= R.length - 1, t = R[Math.min(wp, R.length - 1)];
      if (hyp(v.pos.x, v.pos.z, t.x, t.z) < (last ? 6 : 12)) wp++;
      const arrived = wp >= R.length, wait = !Player.car || d > 70 || arrived;
      aiDrive(v, t, dt, st, wait ? 0 : d > 40 ? 15 : o.speed || 24);
      // on foot: point at YOUR car, not the one you're following
      const oc = !Player.car && G.ownedCar && G.ownedCar.alive ? G.ownedCar : null, mk = oc ? oc.pos : v.pos;
      marker.set(mk.x, mk.z, 3, oc ? mColor() : '#4aa3ff'); G.objective = mk;
      HUD.setObjective(!Player.car ? 'Get in your car' : `${label} · ${Math.round(d)} m`);
      if (o.tick) o.tick(d);
      if (Player.car && d > 160) { lost += dt; if (lost > 5) fail(o.lostMsg || 'You lost them.'); } else lost = 0;
      return arrived && d < 22;
    });
  } finally { marker.hide(); G.objective = null; G.racers = []; v.kind = 'parked'; }
  for (let i = 0; i < 30; i++) v.drive(1 / 30, 0, 0, true);
  v.vx = v.vz = v.speed = 0;
}
const MISSIONS = [
  {
    ch: 1, title: 'Groceries for the Neighbours', phase: 'noon', outfit: 0, car: 'hatch', start: () => LM.home, carSpot: () => LM.homeCar,
    card: ['CHAPTER ONE', 'The Good Son', 'The Old Quarter · 12:40'],
    async run() {
      { const h = LM.home, hh = h.h || 0;
        await cine([
          { from: [h.x + 420, 210, h.z - 380], to: [h.x + 260, 150, h.z - 240], look: [0, 30, 0], lookTo: [h.x + 60, 10, h.z - 40], dur: 5, text: 'Haram City. Towers, casinos, the docks, the Strip.', fov: 55 },
          { from: rel(h, hh, 70, 40, 45), to: rel(h, hh, 13, 5, 3.2), look: [h.x, 6, h.z], lookTo: [h.x, 1.6, h.z], dur: 5, text: 'And in the Old Quarter, the adhan still carries over the rooftops.' },
        ]); }
      await narrate(["Yusuf Paracha was the most halal man in the Old Quarter.", "This is the story of how he lost all of it."]);
      // ---- how to play, part one: on foot ----
      await learn(`Move with [${K('fwd')}] [${K('left')}] [${K('back')}] [${K('right')}]. Move the mouse to look around.`, 'Take a walk', () => Player.speed > 1 && !Player.car, 1);
      await learn(`Hold [${K('run')}] while moving to run.`, 'Run', () => Player.speed > 5, 0.8);
      await learn(`Press [${K('jump')}] to jump.`, 'Jump', () => Player.jy > 0.35);
      const mom = npc('mom', LM.shop);
      const faris = npc('faris', off(LM.shop, 1.3, 0.4)); faris.noTurn = true;
      HUD.tip(`Follow the marker. Press [${K('use')}] to talk to people. [${K('map')}] opens the map.`);
      await talk(mom, "Walk to Mom's grocery shop (follow the marker)");
      HUD.tip(null);
      await say([["Mom", "Say salaam to your baby brother."], ["Faris", "Yuyu! Yuyu!"], ["Yusuf", "Nobody will ever hurt you, little man. Not while I am here."]], faris);
      await say([["Mom", "Three deliveries today, habibi. Take your father's car."], ["Mom", "Auntie Fatima first. Some boys are bothering her."]], mom);
      // ---- part two: driving ----
      const car = G.ownedCar;
      HUD.tip(`Your car is blue on the map. Walk up to it and press [${K('use')}] to get in.`);
      await goTo(car.pos, "Get in Dad's car", { r: 3, carIs: car, carIsMsg: "Get in Dad's car" });
      const fatima = npc('fatima', LM.fatima);
      const fp = LM.fatima, fh = fp.h || 0;
      const b1 = thug('bully', { x: fp.x + Math.sin(fh) * 2.4 + Math.cos(fh) * 1.2, z: fp.z + Math.cos(fh) * 2.4 - Math.sin(fh) * 1.2, h: fh + Math.PI }, { passive: true, hp: 99, defense: true });
      const b2 = thug('bully2', { x: fp.x + Math.sin(fh) * 2.6 - Math.cos(fh) * 1.4, z: fp.z + Math.cos(fh) * 2.6 + Math.sin(fh) * 1.4, h: fh + Math.PI }, { passive: true, hp: 99, defense: true });
      const tips = [`[${K('fwd')}] to drive, [${K('back')}] to brake and reverse, [${K('left')}] [${K('right')}] to steer. [${K('jump')}] is the handbrake.`, `Press [${K('horn')}] to honk the horn.`, `Press [${K('camera')}] to change the camera. Keep pressing for the driver's seat: first-person driving.`];
      let step = 0, t0 = G.t, view0 = Player.viewI.car;
      HUD.tip(tips[0]);
      await goTo(fp, "Drive to Auntie Fatima's house", { r: 9, tick: () => {
        if (step === 0 && G.t - t0 > 9 && Player.car) { step = 1; HUD.tip(tips[1]); }
        else if (step === 1 && G.fight.hornCd > 0.4) { step = 2; Sound.blip(); HUD.tip(tips[2]); }
        else if (step === 2 && Player.viewI.car !== view0) { step = 3; Sound.blip(); setTimeout(() => step === 3 && HUD.tip(null), 4000); }
      } });
      HUD.tip(null);
      for (const b of [b1, b2]) b.mode = 'fight';
      await say([["Fatima", "Yusuf! These boys took my shopping!"], ["Bully", "Keep driving, mosque boy."], ["Yusuf", "Give her the bag. Now."]], fatima);
      // ---- part three: fighting, to protect someone ----
      if (Player.car) await learn(`Press [${K('use')}] to get out of the car.`, 'Get out', () => !Player.car);
      await learn(`Hold [${K('block')}] (or the right mouse button) to block.`, 'Block', () => G.fight.blocking, 0.7);
      let n = 0, lastAtk = G.fight.lastAtk;
      await learn(`Press [${K('punch')}] or left-click to punch. Press it again quickly for a combo.`, 'Punch three times', () => { if (G.fight.lastAtk !== lastAtk) { lastAtk = G.fight.lastAtk; if (G.fight.move && G.fight.move.type !== 'kick') n++; } return n >= 3; });
      await learn(`Press [${K('kick')}] to kick. Kicks are slower, but they knock people down.`, 'Kick', () => G.fight.move && /kick/.test(G.fight.move.type));
      await learn(`Press [${K('roll')}] to dodge-roll out of the way.`, 'Dodge roll', () => !!G.fight.roll);
      await brawl([b1, b2], 'Protect Auntie Fatima', { tip: `They hit back now. Block when they swing, then punch and kick. Self-defence is never a crime.` });
      await say([["Bully", "Okay, OKAY! Take the bag!"], ["Fatima", "JazakAllah khair, habibi. Your father would be proud."]], fatima);
      b1.remove(); b2.remove();
      G.deed(-4, 'Protected Auntie Fatima');
      HUD.tip(`Your soul meter (top right) goes green for good deeds and red for haram ones. Protecting people is always halal.`);
      setTimeout(() => HUD.tip(null), 7000);
      const karim = npc('karim', LM.karim);
      const muhammad = npc('muhammad', off(LM.karim, 1.8, 0));
      await talk(karim, "Deliver flour to Uncle Karim's bakery");
      HUD.tip(null);
      await say([["Karim", "The flour! Your family keeps this bakery alive."], ["Muhammad", "Yusuf! The whole street heard about Auntie Fatima. Race you to Dhuhr. Loser buys karak."]], muhammad);
      HUD.tip(`Walked away from your car? Press [${K('call')}] and it drives to you.`);
      setTimeout(() => HUD.tip(null), 6000);
      const omar = npc('omar', LM.omar);
      await talk(omar, 'Deliver vegetables to Brother Omar');
      HUD.tip(null);
      await say([["Omar", "Rami's back in town. Drives a car worth more than this whole street."], ["Omar", "He works for Rayyan now. Be careful."]], omar);
      earn(40, 'Mom pays you $40. Honest money.');
    },
  },
  {
    ch: 1, title: 'The Call to Prayer', phase: 'noon', outfit: 0, car: 'hatch', start: () => LM.omar, carSpot: () => curb(2, 11, 'n', -6),
    async run() {
      Sound.chime(); HUD.toast("It's time for Dhuhr. The adhan carries over the rooftops.", 'calm');
      const imam = npc('imam', LM.mosque);
      npc('muhammad', off(LM.mosque, 0, 1.9));
      const ron = npc('ron', off(LM.mosque, 0.2, -1.9));
      await goTo(off(LM.mosque, 0, 0), 'Go to Masjid an-Noor for Dhuhr', { r: 16 });
      // a pickpocket hits Pastor Ron outside the masjid
      const sn = thug('snatcher', off(ron.pos, 1.2, -0.8), { passive: true, defense: true });
      await say([["Pastor Ron", "My wallet! That boy took my wallet!"]], ron);
      HUD.tip(`Hold [${K('run')}] to sprint after him. Get close and he will give up.`);
      await catchRunner(sn, 'Catch the pickpocket', { sub: "Pastor Ron's wallet", caughtSub: 'He gives up', lostMsg: 'The pickpocket got away with Pastor Ron\'s wallet.' });
      HUD.tip(null);
      await say([["Pickpocket", "Okay! Take it! I haven't eaten since yesterday, man."], ["Yusuf", "Here. Ten dollars. Go eat. And never steal again."]], sn);
      earn(-10, 'You gave the pickpocket $10 for food.'); G.deed(-3, 'Fed a hungry man');
      sn.mode = 'flee'; sn.fightT = 1e9; setTimeout(() => sn.remove(), 6000);
      await talk(ron, "Give Pastor Ron his wallet back");
      await say([["Pastor Ron", "You gave that boy money after he robbed me? Son, that beats my Sunday sermon."], ["Imam Hamza", "Come, Yusuf. Dhuhr is starting."]], ron);
      await talk(imam, 'Talk to Imam Hamza');
      await say([["Imam Hamza", "Remember, Yusuf. The haram never knocks loudly."], ["Imam Hamza", "It whispers three words: just this once."]], imam);
      await prayer('Yusuf and Muhammad pray Dhuhr side by side.');
    },
  },
  {
    ch: 1, title: 'An Old Friend', phase: 'noon', outfit: 0, car: 'hatch', start: () => LM.mosque, carSpot: () => curb(1, 7, 'e', 14),
    async run() {
      const rc = storyCar('sports', '#c3162b', curb(1, 7, 'e', -8));
      const rami = npc('rami', off(LM.mosque, 0.4, -6));
      Sound.tone(392, 0.25, 'square', 0.06); Sound.tone(494, 0.25, 'square', 0.06);
      await talk(rami, 'Someone is honking outside the mosque');
      await say([["Rami", "Yusuf! Akhi! You like the car? Paid cash."], ["Rami", "Come see my garage at the docks. Looking isn't haram, right?"]], rami);
      await say([['Rami', "Keep up, mosque boy. If that old thing can still do sixty."]], rami);
      rami.remove(); rc.storyAllow = false;
      await think("Just to look. What's the harm?");
      let jeer = false;
      await follow(rc, curb(11, 2, 'w', -10), "Follow Rami's red Comet to the docks", { speed: 25, lostMsg: 'You lost Rami somewhere in the city.', tick: (d) => {
        if (!jeer && d < 18 && Player.car) { jeer = true; Sound.tone(392, 0.2, 'square', 0.06); HUD.toast('Rami: "Ha! Not bad for a grocery car!"', 'calm'); }
      } });
      HUD.toast('Rami: "Welcome to the docks, akhi."', 'calm');
      await goTo(LM.garage, "Park at Rami's garage", { r: 7 });
      toTraffic(rc);
    },
  },
  {
    ch: 2, title: 'Just This Once', phase: 'afternoon', outfit: 0, car: 'hatch', start: () => LM.garage, carSpot: () => curb(11, 2, 'w', 14),
    card: ['CHAPTER TWO', 'Just This Once', 'The Docks · 16:10'],
    async run() {
      const rami = npc('rami', off(LM.garage, -0.3, 2));
      await talk(rami, 'Talk to Rami');
      await say([["Rami", "Five hundred dollars. One package, across town. No questions."], ["Yusuf*", "Mom's rent is due Friday... Just this once."]], rami);
      addSoul(12);
      await say([["Rami", "Good man. And lose the thobe. Take my hoodie."]], rami);
      await fadeSwap(() => Player.setOutfit(1), 'Yusuf folds his thobe and puts it in the car.', 1800);
      addSoul(4); rami.remove();
      HUD.toast('You picked up an unmarked package.', 'bad');
      const jinx = npc('jinx', LM.drop);
      HUD.setTimer(130, 'Delivery');
      G.onTimerOut = () => fail('Too slow. The package was late.');
      const t0 = G.t; let rang = false, adhan = false, bro = false;
      await goTo(LM.drop, 'Deliver the package to the Strip', {
        r: 5, car: true, carMsg: 'Get in your car', tick: () => {
          if (!rang && G.t - t0 > 12) { rang = true; HUD.phone('Mom', [], { decline: true }).then(() => { HUD.toast("You declined Mom's call.", 'bad'); addSoul(4); }); }
          if (!adhan && G.t - t0 > 34) { adhan = true; Sound.chime(); HUD.toast('The adhan for Asr echoes across the city. Yusuf keeps driving.', 'bad'); addSoul(6); }
          if (!bro && G.t - t0 > 50) { bro = true; HUD.phone('Muhammad', [["Muhammad", "Bro, where are you? You missed Asr. You NEVER miss Asr."]]); }
        },
      });
      HUD.setTimer(null); G.onTimerOut = null;
      await talk(jinx, 'Hand over the package');
      await say([["Jinx", "Rami's new guy? Hand it over."], ["", "Inside the package: rows of small purple pills."], ["Jinx", "Velvet. Here's your five hundred, mosque boy."]], jinx);
      addSoul(6);
      earn(500, '+$500. It was that easy.');
      // Viper's crew wants that corner
      jinx.remove();
      const yp = Player.pos, w1 = thug('bully2', { x: yp.x + 6, z: yp.z + 3, h: 0 }), w2 = thug('snatcher', { x: yp.x - 5, z: yp.z + 4, h: 0 }), w3 = thug('bully', { x: yp.x + 1, z: yp.z - 7, h: 0 });
      for (const w of [w1, w2, w3]) w.passive = true;
      await say([["Viper's boy", "Rami's runner, on Viper's corner? Empty your pockets."]], w1);
      await brawl([w1, w2, w3], "Fight off Viper's crew", { tip: 'Three of them. Keep moving, block when they swing, and use kicks to knock them down.' });
      addSoul(3); HUD.toast("A street fight on a dealer's corner. This isn't who you were this morning.", 'bad');
      await call('Rami', [["Yusuf", "You had me carry drugs, Rami."], ["Rami", "Easiest money of your life. Street race tonight, south side. Be there."]]);
    },
  },
  {
    ch: 3, title: 'Fast Money', phase: 'sunset', outfit: 1, car: 'hatch', start: () => LM.drop, carSpot: () => curb(8, 8, 'e', 6),
    card: ['CHAPTER THREE', 'Fast Money', 'The South Side · 18:25'],
    async run() {
      const st = LM.raceStart, side = roadZ(11) - 9.8;
      const comet = storyCar('sports', '#c3162b', st); comet.storyAllow = true;
      const viperCar = storyCar('sports', '#1f9a5a', { x: st.x, z: st.z - 2 * LANE, h: st.h });
      const dukeCar = storyCar('sports', '#6a3fb5', { x: st.x - 9, z: roadZ(11), h: st.h });
      const rami = npc('rami', { x: st.x + 2, z: side, h: 0 });
      const viper = npc('viper', { x: st.x - 1.5, z: side, h: 0 });
      const muhammad = npc('muhammad', { x: st.x + 6, z: side, h: 0 });
      await talk(rami, 'Meet Rami at the race start');
      await say([["Rami", "I put two thousand on you. Don't embarrass me."], ["Viper", "The mosque boy? First to the finish takes the pot."]], rami);
      await say([["Muhammad", "Racing for money is gambling, bro. You taught ME that."], ["Yusuf", "I'm not betting. Rami is."]], muhammad);
      await think("Gambling is haram. But I'm not the one betting. Rami is. Right?");
      addSoul(8); rami.remove(); viper.remove();
      await goTo(comet.pos, "Get in Rami's red Comet", { r: 3, carIs: comet, carIsMsg: "Get in Rami's red Comet" });
      Player.car.place(st.x, st.z, st.h);
      await race(comet, [viperCar, dukeCar], ['Viper', 'Duke']);
      HUD.banner('YOU WIN!', 'First place', false, 2600); Sound.win();
      muhammad.remove();
      const rami2 = npc('rami', { x: roadX(6) - 4, z: side, h: 0 });
      await goTo(off(rami2.pos, 0, 6), 'Pull over next to Rami', { r: 6 });
      await say([["Rami", "Four thousand, bro! Keep the Comet. And Rayyan wants to meet you."], ["Rami", "But see your mom first. She's been calling everyone."]], rami2);
      earn(2000); addSoul(6); claimCar(comet);
    },
  },
  {
    ch: 4, title: 'The Lie', phase: 'dusk', outfit: 1, car: 'comet', start: () => door(6, 10, 's', -4), carSpot: () => curb(6, 10, 's', 4),
    card: ['CHAPTER FOUR', 'The Lie', 'The Old Quarter · 19:50'],
    async run() {
      await call('Mom', [["Mom", "Faris has a fever! Get his medicine from the Quick Mart before it closes!"]]);
      const qm = STORES.find((x) => /QUICK/i.test(x.name)) || STORES[0];
      HUD.setTimer(120, 'Store closes'); G.onTimerOut = () => fail('The pharmacy counter closed. Faris had no medicine all night.');
      await goTo(qm.door, 'Get to the Quick Mart pharmacy before it closes', { r: 4 });
      HUD.setTimer(null); G.onTimerOut = null;
      earn(-12, "Children's fever medicine: $12. Paid for, not stolen.");
      await think('Paid for. Not everything I do is haram. Not yet.');
      const mom = npc('mom', off(LM.home, 0.6, 0));
      await talk(mom, 'Bring the medicine home. Mom is waiting outside');
      await say([["Mom", "You missed Asr and Maghrib. Where were you?"], ["Yusuf", "I got a job, Mama. At a bank. Here, for the rent."], ["Mom", "A bank... Your hands smell of engine oil, Yusuf."]], mom);
      earn(-1000, 'You gave Mom $1,000 for the rent.');
      addSoul(10);
      await call('Muhammad', [["Muhammad", "A BANK, bro? I won't tell her. But you have to."], ["Muhammad", "Come to Fajr. I'll save your spot."]]);
    },
  },
  {
    ch: 4, title: 'The Sultan GT', phase: 'dusk', outfit: 1, car: 'comet', start: () => LM.home, carSpot: () => LM.homeCar,
    async run() {
      await call('Rami', [["Rami", "Rayyan wants to see you. Velvet Casino. Do NOT keep him waiting."]]);
      const ray = npc('rayyan', LM.casino); guards(LM.casino);
      await talk(ray, 'Meet Rayyan at the Velvet Casino');
      { const rp = ray.pos, rh = ray.heading;
        await cine([
          { from: rel(rp, rh, 9, -4, 0.5), to: rel(rp, rh, 3.2, -0.8, 0.7), look: [rp.x, 1.9, rp.z], dur: 3.6, text: 'Rayyan. He owns the Velvet Casino, the Strip, and half the police.', fov: 42 },
          { from: rel(rp, rh, 2.6, 0.8, 1.85), to: rel(rp, rh, 2.1, 0.4, 1.8), look: [rp.x, 1.72, rp.z], dur: 2.6, text: 'He has never had to raise his voice.', fov: 36 },
        ]); }
      await say([["", "Rayyan rolls a gold coin across his knuckles."], ["Rayyan", "So this is the mosque boy who beat Viper."]], ray);
      await aura(1000, 'Rayyan');
      await say([["Rayyan", "A gold Sultan GT is parked downtown. Its owner owes me."], ["Yusuf", "You want me to steal a car."], ["Rayyan", "Collect a debt. Words matter, Yusuf."]], ray);
      addSoul(6);
      const gt = storyCar('gt', '#d4a537', LM.gt); gt.storyAllow = true;
      const guard = thug('goon', off(LM.gt, 2.5, 3), { passive: true });
      await goTo(LM.gt, 'Find the gold Sultan GT downtown', { r: 18 });
      await say([["Bodyguard", "Step away from the car."], ["Yusuf*", "He's not letting me just drive away."]], guard);
      await brawl([guard], "Take down the owner's bodyguard", { defense: false, hp: 5, tip: 'He is big and he blocks jabs. Kicks get through his guard.' });
      await goTo(gt.pos, 'Steal the gold Sultan GT', { r: 3, carIs: gt, carIsMsg: 'Steal the gold Sultan GT' });
      G.wanted = 2; addSoul(8); HUD.toast('Car theft reported! The police are coming.', 'bad');
      const drop = curb(11, 2, 'w', 0);
      await goTo(drop, "Lose the police, then deliver the GT to Rami's garage", { r: 6, carIs: gt, noWanted: true });
      const rami = npc('rami', LM.garage);
      Player.leaveCar(); gt.storyAllow = false;
      await say([["Rami", "You actually did it. In a stolen car."]], rami);
      await call('Rayyan', [["Rayyan", "Five thousand is on its way. And dress like you work for me now."]]);
      earn(5000);
      await fadeSwap(() => Player.setOutfit(2), 'Yusuf buys a leather jacket, a gold chain and a pair of sunglasses.', 2200);
      addSoul(6);
    },
  },
  {
    ch: 5, title: 'The Shipment', phase: 'night', outfit: 2, car: 'comet', start: () => LM.garage, carSpot: () => curb(11, 2, 'w', 14),
    card: ['CHAPTER FIVE', 'The Velvet Family', 'The Docks · 22:40'],
    async run() {
      await call('Rayyan', [["Rayyan", "A van of Velvet just landed at Pier Four. Drive it to my warehouse in the Yards."]]);
      const pier = curb(11, 4, 'e', -4), vanSpot = curb(11, 4, 'e', 10);
      const van = storyCar('van', '#e9e9e4', vanSpot);
      const rami = npc('rami', off(pier, -2.5, 0));
      await goTo(pier, 'Drive to Pier Four at the docks', { r: 5, car: true, carMsg: 'Get in your car' });
      await say([["Rami", "Van's right there. Don't stop for anything."]]);
      van.storyAllow = false;
      await say([["Viper", "Thanks for the delivery, mosque boy!"], ["Rami", "Viper's stealing the shipment! GO!"]]);
      rami.remove();
      if (!Player.car) await goTo(G.ownedCar.pos, 'Get in your car!', { r: 3, carIs: G.ownedCar, carIsMsg: 'Get in your car!' });
      Sound.beep(true);
      const R = [P(12, 6), P(12, 9), P(9, 9), P(9, 11), P(12, 11), P(12, 12), P(7, 12), P(7, 9), P(5, 9), P(5, 6), P(8, 6), P(8, 3), P(12, 3)];
      await chase(van, R, { hits: 3, name: 'Viper', label: "Ram Viper's van", time: 160, timeoutMsg: 'Viper got away with the shipment.', lostMsg: 'Viper lost you in the city.' });
      Sound.win();
      const vp = { x: van.pos.x + van.fz * 2.6, z: van.pos.z - van.fx * 2.6, h: 0 };
      const viper = npc('viper', vp);
      if (Player.car) Player.leaveCar(true);
      await say([["Viper", "Okay! It was a joke!"], ["Viper", "Rayyan isn't your friend. He'll eat you like everyone else."]], viper);
      viper.remove(); van.storyAllow = true;
      G.wanted = 3; addSoul(8); HUD.toast('All that noise brought the police!', 'bad');
      await goTo(van.pos, 'Get in the Velvet van', { r: 3, carIs: van, carIsMsg: 'Get in the Velvet van' });
      const stash = curb(9, 10, 'n', 0);
      await goTo(stash, "Lose the police, then take the van to Rayyan's warehouse", { r: 6, carIs: van, noWanted: true });
      Player.leaveCar(true); van.storyAllow = false;
      const ray = npc('rayyan', off(stash, 2, -4)); npc('goon', off(stash, 0, -6)); npc('goon', off(stash, 4, -6)); const r2 = npc('rami', off(stash, -2, -4));
      await say([["Rayyan", "Forty kilos. By Friday the whole city will be buying."]], ray);
      await aura(2500, 'Rayyan');
      await say([["Rayyan", "Welcome to the family, Yusuf."], ["Yusuf*", "Every one of those pills goes to somebody's brother."]], ray);
      earn(4000, 'Rayyan pays you $4,000');
      if (G.ownedCar && G.ownedCar.alive && Player.car !== G.ownedCar) { const cs = curb(9, 10, 'n', 14); Actors.clearNear(cs.x, cs.z, 9); G.ownedCar.place(cs.x, cs.z, cs.h); }
      addSoul(6);
    },
  },
  {
    ch: 6, title: 'Collections', phase: 'night', outfit: 2, car: 'comet', start: () => LM.garage, carSpot: () => curb(11, 2, 'w', 14),
    card: ['CHAPTER SIX', 'The Deep End', 'The Strip · 23:15'],
    async run() {
      await call('Rayyan', [["Rayyan", "Three people owe me. Collect tonight."]]);
      const debts = [
        [LM.tariq, 'tariq', 'Collect from Tariq in the suburbs', 1000, 5, [["Tariq", "Please! Tell Rayyan I'll have the rest next week!"], ["Yusuf", "Tonight, Tariq."]]],
        [LM.leila, 'leila', "Collect from Leila's salon", 800, 6, [["Leila", "I borrowed for my daughter's hospital bill. The interest doubled!"], ["Leila", "You look like a good boy. What happened to you?"]]],
      ];
      for (const [p, key, label, amt, ds, lines] of debts) {
        let n;
        if (key === 'tariq') {
          // Tariq sees the car and runs for it
          n = thug('tariq', p, { passive: true, defense: true }); n.mode = 'stand';
          await goTo(p, label, { r: 15 });
          await say([['Tariq', "That's Rayyan's car... No. No, no, no!"]], n);
          await catchRunner(n, 'Tariq is running! Catch him', { sub: 'Tariq', caughtSub: 'Out of breath', lostMsg: 'Tariq got away. Rayyan will not like that.' });
        } else { n = npc(key, p); await talk(n, label); }
        await say(lines, n);
        earn(amt, `Collected $${amt} for Rayyan`); addSoul(ds); n.remove();
      }
      const karim = npc('karim', LM.karim);
      const muhammad = npc('muhammad', off(LM.karim, 1.8, 0));
      await talk(karim, 'Collect from the last name on the list');
      await say([["Karim", "Yusuf? You brought me flour last week..."], ["Karim", "The bakery was failing. Rayyan said the loan was a favour."]], karim);
      await say([["Muhammad", "Bro. Tell me you're not here for Rayyan's money."], ["Yusuf", "...Business is business."], ["Muhammad", "Take it. But don't call yourself my brother."]], muhammad);
      earn(600, 'Collected $600 for Rayyan'); addSoul(12); karim.remove(); muhammad.remove();
      await call('Omar', [["Omar", "Somebody sold my little brother Velvet. He is fifteen, Yusuf. He will not wake up."]]);
      const imam = npc('imam', LM.imamStreet);
      await talk(imam, 'Someone is calling your name');
      await say([["Imam Hamza", "Zaid opened his eyes an hour ago. Alhamdulillah."], ["Imam Hamza", "The door is still open, son. It is never too late."], ["Yusuf", "Some doors close, Imam."]], imam);
      addSoul(4); imam.remove();
      const ray = npc('rayyan', LM.casino); guards(LM.casino);
      await talk(ray, 'Bring the money to Rayyan');
      await say([["Rayyan", "Every last dollar. Tonight you picked a side."]], ray);
      await aura(5000, 'Rayyan');
      await say([["Rayyan", "Take the Phantom. One last job tomorrow."], ["Rayyan", "How is your little brother? Faris, right?"], ["Yusuf*", "How does he know his name?"]], ray);
      earn(-2400, 'You handed $2,400 to Rayyan.');
      earn(3000, 'Your cut: $3,000');
      await fadeSwap(() => { Player.setOutfit(3); giveCar('phantom', curb(9, 7, 's', 14)); }, 'A black suit. A black car. Yusuf barely recognises himself.', 2400);
      addSoul(5);
    },
  },
  {
    ch: 7, title: 'The Deed', phase: 'midnight', outfit: 3, car: 'phantom', start: () => off(LM.casino, 3, 0), carSpot: () => curb(9, 7, 's', 14),
    card: ['CHAPTER SEVEN', 'Haram City', 'Everywhere · 03:05'],
    async run() {
      const ray = npc('rayyan', LM.casino); guards(LM.casino);
      await talk(ray, 'Talk to Rayyan');
      await say([["", "Rain hammers the Strip."]], ray);
      await aura(10000, 'Rayyan');
      await say([["Rayyan", "The Old Quarter is the last street that won't buy Velvet. So I'll knock it down."], ["Rayyan", "Everyone sold me their shop except your mother. Bring me the deed by sunrise."], ["Rayyan", "Do it, and my ledger is yours. Every route. Every name."]], ray);
      HUD.toast("You have Rayyan's ledger.", 'bad');
      addSoul(4);
      await goTo(LM.shop, "Go to Mom's shop", { r: 3 });
      const mom = npc('mom', off(LM.shop, 2.4, 1.2));
      const muhammad = npc('muhammad', off(LM.shop, -2.4, 1.2));
      { const sp = LM.shop, sh = sp.h || 0;
        await cine([
          { from: rel(sp, sh, 22, -10, 9), to: rel(sp, sh, 9, -3, 3), look: [sp.x, 1.5, sp.z], dur: 4, text: 'Rain on the Old Quarter. The lights in Paracha Grocery are still on.' },
          { from: rel(sp, sh, 4, 3.5, 1.2), to: rel(sp, sh, 3, 2.2, 1.0), look: [mom.pos.x, 0.9, mom.pos.z], dur: 3, text: "Faris's cot is empty." },
        ]); }
      await say([["Mom", "YUSUF! Two men took Faris from his cot!"]], mom);
      Sound.ring();
      await call('Rayyan', [["Rayyan", "Your brother is safe. Until sunrise. Bring me the deed."], ["Yusuf", "He is a BABY!"], ["Rayyan", "And you are a businessman. So do business."]]);
      await say([["Mom", "Give him the shop. Just bring Faris home."], ["Muhammad", "Or we go get him. Rayyan's boys took the black SUV. I'm with you, bro."]], muhammad);
      const c = await HUD.choose('Rayyan has Faris. What does Yusuf do?', ['Give Rayyan the deed', 'Get Faris back yourself'], ['', 'halal']);
      check();
      if (c === 0) {
        await say([["Yusuf", "Rayyan gets the shop. We get Faris."], ["Mom", "Your father's shop..."]], mom);
        setSoul(100); Sound.sting();
        G.wanted = 3; HUD.toast("The police are raiding Rayyan's people tonight!", 'bad');
        HUD.setTimer(170, 'Sunrise'); G.onTimerOut = () => fail('The sun came up. Rayyan found someone else.');
        await goTo(LM.casino, 'Bring the deed to Rayyan before sunrise', { r: 5 });
        HUD.setTimer(null); G.onTimerOut = null; Actors.clearPolice();
        const r2 = npc('rayyan', LM.casino); guards(LM.casino);
        const fr = npc('faris', off(LM.casino, 2.6, -1)); fr.noTurn = true;
        await say([["Faris", "Yuyu!"], ["Rayyan", "A deal is a deal."]], fr);
        await say([["Rayyan", "Welcome to the top, Yusuf. Let me shake your—"], ["", "Rayyan slips on the wet marble and lands flat in a puddle."]], r2);
        await aura(-1000000, 'Rayyan');
        await say([["Rayyan", "...Nobody saw that."], ["Yusuf*", "I traded my father's shop for this guy?"]], r2);
        earn(50000, '+$50,000');
        await HUD.phone('Muhammad', [], { decline: true });
        await say([["Mom", "You will never hold him again."]]);
        await ending('A');
      } else {
        await say([["Yusuf", "No more deals. I am bringing my brother home."], ["Muhammad", "Took you long enough. GO."]], mom);
        setSoul(70); Sound.chime();
        mom.remove(); muhammad.remove();
        const suvSpot = curb(3, 8, 'n', 6), suv = storyCar('suv', '#111214', suvSpot);
        if (!Player.car) {
          const mc = storyCar('hatch', '#1f8a70', curb(2, 8, 'n', 14)); mc.storyAllow = true;
          await goTo(mc.pos, "Take Muhammad's car", { r: 3, carIs: mc, carIsMsg: "Take Muhammad's car" });
        }
        HUD.toast("That's the SUV! Faris is in the back seat!", 'bad');
        const R2 = [P(4, 8), P(4, 11), P(1, 11), P(1, 6), P(4, 6), P(6, 6), P(6, 9), P(4, 9), P(4, 8)];
        await chase(suv, R2, { hits: 3, name: "Rayyan's men", label: 'Ram the black SUV', speed: 30, time: 170, timeoutMsg: 'The SUV got away with Faris.', lostMsg: 'You lost the SUV. And Faris.' });
        Sound.win();
        const sp = { x: suv.pos.x + suv.fz * 3, z: suv.pos.z - suv.fx * 3 };
        const thugs = [G.fight.spawnThug('goon', off(sp, -1.2, 0.6)), G.fight.spawnThug('goon', off(sp, 1.2, -0.6))];
        if (Player.car) Player.leaveCar(true);
        HUD.banner('FIGHT', "Rayyan's men", false, 1400);
        await waitUntil(() => {
          const left = thugs.filter((t) => !(t.ko > 0)).length;
          const tgt = thugs.find((t) => !(t.ko > 0));
          if (tgt) { marker.set(tgt.pos.x, tgt.pos.z, 1.5, '#ff4a5a'); G.objective = tgt.pos; }
          HUD.setObjective(`Fight Rayyan's men · ${2 - left}/2 down · F or click to punch`);
          return left === 0;
        });
        marker.hide(); G.objective = null;
        const fr = npc('faris', { x: suv.pos.x - suv.fz * 2.4, z: suv.pos.z + suv.fx * 2.4, h: suv.heading }); fr.noTurn = true;
        await talk(fr, 'Get Faris out of the SUV');
        await say([["Faris", "Yuyu!"], ["Yusuf", "I have got you, little man. I will not forget again."]], fr);
        thugs.forEach((t) => t.remove()); fr.remove();
        setSoul(55);
        setPhase('dawn');
        call('Rayyan', [['Rayyan', 'You took him back. You think that ends anything? I am coming to collect. Personally.'], ['Yusuf', 'Then come to the masjid.']]);
        const imam = npc('imam', LM.mosque);
        await talk(imam, 'Go to Masjid an-Noor for Fajr');
        await say([["Imam Hamza", "The door was always open, son. Come. Make wudu."], ["Yusuf", "Imam, I have Rayyan's ledger. Every name."], ["Imam Hamza", "Then after Fajr, we make a call."]], imam);
        await prayer('Yusuf prays Fajr next to Muhammad. Like before.');
        imam.remove();
        const M = LM.mosque;
        const ray3 = npc('rayyan', off(M, 0, -7)); npc('goon', off(M, -1.6, -9)); npc('goon', off(M, 1.6, -9));
        npc('imam', off(M, -0.6, 0.4));
        await say([["Rayyan", "Nobody walks away from me, Yusuf."]], ray3);
        await aura(10000, 'Rayyan');
        await say([['Rayyan', 'The deed. Now.']], ray3);
        const bro = npc('muhammad', off(M, 0.9, 1.6));
        await say([['Muhammad', 'Nah.']], bro);
        npc('karim', off(M, 1.8, 3.2)); npc('omar', off(M, 0.3, 4.2)); npc('fatima', off(M, 1.5, 5.4)); npc('mom', off(M, 0.4, 6.4)); const ron2 = npc('ron', off(M, -1.2, 3.6));
        await say([["", "Muhammad steps out beside Yusuf. Then Karim, Omar, Auntie Fatima, Mom... and Pastor Ron."]], bro);
        await say([["Pastor Ron", "Church and masjid, we stand with him. You want him, you go through all of us."]], ron2);
        await aura(1000000, 'Muhammad');
        await say([["Bodyguard", "Boss... that is Uncle Karim. He gives me free bread."], ["Bodyguard", "We are going to go."], ["", "Rayyan takes out his phone and books a taxi."]], ray3);
        Sound.beep(true);
        storyCar('police', '#14161a', off(M, 5, -12));
        const cop = npc('cop', off(M, 2.6, -9));
        await say([["Officer Noor", "Rayyan? We read a very interesting ledger this morning. You are under arrest."], ["Rayyan", "...I booked a TAXI."]], cop);
        await aura(-1000000, 'Rayyan');
        const fb = npc('faris', off(M, -0.6, 6.6)); fb.noTurn = true;
        await say([["Faris", "Yuyu! Mu-mad!"], ["Muhammad", "His second word is MY NAME!"], ["Mom", "Come home, habibi. Both of you."]], fb);
        setSoul(20);
        await ending('B');
      }
    },
  },
];

const ENDINGS = {
  A: ['ENDING A', 'King of Haram City', "The Old Quarter was bulldozed by spring, and a casino rose where Paracha Grocery used to stand. Yusuf had the money, the cars and the whole Strip, and the Velvet family ran every corner of the Old Quarter in his name. Rayyan never lived down the night he slipped on his own front steps. Mom took Faris and moved away, and never called. Faris grew up knowing his big brother's name and nothing else. Every morning Muhammad still saves him a spot at Fajr, and every Sunday Pastor Ron asks the Imam if there is news. The spot stays empty. Yusuf got everything he wanted, and lost everything he had."],
  B: ['ENDING B', 'The Way Back', "Yusuf sold the Phantom and paid back Uncle Karim, Tariq and Leila, every dollar. He worked off the rest at Karim's bakery beside Muhammad, before dawn, every day for a year. Rayyan's ledger brought down the whole Velvet family in a month, and the Strip still talks about the morning he booked a taxi and got a police car. Zaid came home in the spring, and Yusuf drives him to school. Faris rides along in the back, shouting Yuyu at every red light. On Fridays Yusuf helps Pastor Ron and Imam Hamza run the neighbourhood food bank, and the two of them still argue about whose people show up earlier. Some nights the Strip still calls Yusuf's name. He doesn't answer. Haram City almost had him. Almost."],
};

async function rollCredits() {
  const cr = document.getElementById('credits'), roll = document.getElementById('crRoll');
  const fin = document.getElementById('crFinal');
  cr.classList.remove('hide'); for (const el of [roll, fin]) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
  await new Promise((res) => {
    const done = () => { clearTimeout(tm); cr.removeEventListener('click', done); removeEventListener('keydown', done); res(); };
    const tm = setTimeout(done, 34000);
    setTimeout(() => { cr.addEventListener('click', done); addEventListener('keydown', done); }, 800);
  });
  cr.classList.add('hide');
}
async function ending(kind) {
  G.lock = true;
  await HUD.fade(1, 1400);
  const [sm, title, text] = ENDINGS[kind];
  document.getElementById('eSmall').textContent = sm; document.getElementById('eTitle').textContent = title; document.getElementById('eText').textContent = text;
  const box = document.getElementById('ending'); box.classList.remove('hide');
  if (document.pointerLockElement) document.exitPointerLock();
  S.ending = kind; S.roam = true; S.mission = MISSIONS.length; save();
  const choice = await new Promise((res) => {
    document.getElementById('eRoam').onclick = () => res('roam');
    document.getElementById('eAgain').onclick = () => res('again');
  });
  box.classList.add('hide');
  await rollCredits();
  if (choice === 'again') { try { localStorage.removeItem(KEY); sessionStorage.setItem('haramcity.back', '1'); } catch (e) {} location.reload(); return; }
  Player.teleport(LM.home.x, LM.home.z, LM.home.h); Player.setOutfit(kind === 'B' ? 0 : 3); setPhase('afternoon');
  if (kind === 'B') giveCar('hatch', LM.homeCar); else if (G.ownedCar && G.ownedCar.alive && Player.car !== G.ownedCar) G.ownedCar.place(LM.homeCar.x, LM.homeCar.z, LM.homeCar.h);
  await HUD.fade(0, 900); G.lock = false;
}

// ---------- Wallets (side activity) ----------
function initWallets() {
  const r = rng(77), list = [];
  const geo = new THREE.BoxGeometry(0.34, 0.07, 0.24), m = mat('#5a3a22', { roughness: 0.5 });
  const glow = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const gg = new THREE.RingGeometry(0.35, 0.5, 24).rotateX(-Math.PI / 2);
  let id = 0;
  while (list.length < 22) {
    const bx = Math.floor(r() * N), bz = Math.floor(r() * N), k = bc(bx, bz), d = district(bx, bz);
    if ((bx === 1 + OX && bz === 7 + OZ) || (bx === 9 + OX && bz === 7 + OZ)) continue;
    const side = Math.floor(r() * 4), o = (r() - 0.5) * 50;
    const p = side === 0 ? { x: k.x + o, z: k.z - 29.6 } : side === 1 ? { x: k.x + o, z: k.z + 29.6 } : side === 2 ? { x: k.x - 29.6, z: k.z + o } : { x: k.x + 29.6, z: k.z + o };
    const w = { id: id++, x: p.x, z: p.z, found: !!S.wallets[id - 1] };
    const g = new THREE.Group(); const b = new THREE.Mesh(geo, m); b.position.y = 0.9; b.castShadow = true; const ring = new THREE.Mesh(gg, glow); ring.position.y = 0.3;
    g.add(b, ring); g.position.set(p.x, 0.25, p.z); scene.add(g); w.g = g; w.b = b; g.visible = !w.found;
    list.push(w);
    G.interactables.push({ getPos: () => w, r: 1.8, carR: 0.01, label: 'Pick up the wallet', active: () => !w.found && !G.lock, act: () => pickWallet(w) });
  }
  G.wallets = list;
}
async function pickWallet(w) {
  Sound.blip();
  const c = await HUD.choose("Someone dropped a fat wallet. There's an ID card inside.", ['Return it to the owner', 'Keep the cash ($150)'], ['halal', '']);
  if (c < 0) return;
  w.found = true; w.g.visible = false; S.wallets[w.id] = c === 0 ? 'returned' : 'kept';
  if (c === 0) { addSoul(-3); HUD.toast('You dropped it at the address on the ID. The owner made dua for you.', 'calm'); }
  else { earn(150); addSoul(3); }
  const left = G.wallets.filter((x) => !x.found).length;
  HUD.toast(`${left} lost wallets left in the city.`);
  if (S.roam) HUD.setObjective(`Explore the city. ${left} lost wallets are still out there.`);
  save();
}

// ---------- Runner ----------
// Saving keeps the start of the current mission (money and soul as they were when it began),
// so loading mid-mission restarts that mission without paying out twice.
let curSnap = null;
function save() {
  const data = Object.assign({}, S, curSnap && cur ? curSnap : {}, { savedAt: Date.now(), playT: Math.round(S.playT || 0) });
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
}
export function clearSave() { try { localStorage.removeItem(KEY); } catch (e) {} }

export function loadSave() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s.mission === 'number') return s; } catch (e) {} return null; }
function setup(m, teleport) {
  setPhase(m.phase, teleport);
  Player.setOutfit(m.outfit);
  G.clockText = null;
  if (teleport) { Actors.clearPolice(); const st = m.start(); Player.teleport(st.x, st.z, st.h ?? 0); }
  const [type, color] = CAR[m.car], spot = m.carSpot(), oc = G.ownedCar;
  if (!(oc && oc.alive && oc.type === type && oc.color === color)) giveCar(m.car, spot);
  else if (teleport && Player.car !== oc) oc.place(spot.x, spot.z, spot.h);
  if (teleport) Actors.respawnAll(Player.pos);
  HUD.setChapter(`Chapter ${m.ch} · ${m.title}`);
}
function cleanup() {
  G.waiters.length = 0;
  HUD.cancelDialog(); HUD.setTimer(null); G.onTimerOut = null; G.lock = false; G.dialogCam = null;
  marker.hide(); marker2.hide(); G.objective = G.objective2 = null; G.racers = [];
  if (G.fight) { G.fight.clearThugs(); G.fight.calm(); }
  if (cur) {
    for (const n of cur.npcs) n.remove();
    for (const v of cur.cars) if (v.alive && Player.car !== v && !v.owned) v.remove();
    for (const v of cur.cars) if (Player.car === v && !v.owned) { v.story = false; v.storyAllow = false; }
  }
}
const PHASE_CYCLE = ['noon', 'afternoon', 'sunset', 'dusk', 'night', 'midnight', 'dawn'];
export const Story = {
  total: MISSIONS.length,
  running: false,
  init(sc) {
    scene = sc; marker = makeMarker(); marker2 = makeMarker();
    G.canSteal = () => true;
    const TIERS = ['', 'SUS', 'HARAM', 'VERY HARAM', 'ASTAGHFIRULLAH', 'RAYYAN MODE'];
    // Haram level (the stars) comes from "heat"; the meter (soul) moves with every sin and every good deed.
    const HEAT = [0, 0.7, 2.5, 6, 12, 22]; // 5 stars takes a real rampage, not a few bumps
    const CRIMES = {
      punch: { soul: 0.6, heat: 0.35, label: 'Assault' },
      ko: { soul: 1.5, heat: 1, label: 'Knockout' },
      runover: { soul: 3, heat: 1.6, label: 'Hit and run' },
      steal: { soul: 2, heat: 1, label: 'Car theft' },
      carjack: { soul: 3, heat: 2, label: 'Carjacking' },
      copcar: { soul: 3, heat: 3.2, label: 'Stole a police car' },
      cop: { soul: 1, heat: 1.2, label: 'Rammed the police' },
      explode: { soul: 4, heat: 2.4, label: 'Blew up a car' },
      copwreck: { soul: 5, heat: 4, label: 'Wrecked a police car' },
      copHit: { soul: 2, heat: 1.6, label: 'Assaulted an officer' },
      copDown: { soul: 4, heat: 3, label: 'Officer down' },
      shoplift: { soul: 1.5, heat: 0.9, label: 'Shoplifting' },
      rob: { soul: 5, heat: 2.4, label: 'Armed robbery' },
      smash: { soul: 3, heat: 2.2, label: 'Smash and grab' },
      vandal: { soul: 1, heat: 0.5, label: 'Vandalism' },
    };
    let heat = 0, copCd = 0, popT = {};
    const levelOf = (h) => { let l = 0; for (let i = 1; i < HEAT.length; i++) if (h >= HEAT[i]) l = i; return l; };
    const raise = (n) => { const old = G.wanted; G.wanted = clamp(Math.max(G.wanted, n), 0, 5); if (G.wanted > old) { HUD.toast(`Haram level ${G.wanted}: ${TIERS[G.wanted]}`, 'bad'); Sound.beep(false); HUD.wantBump(); } };
    const soulChange = (d, label) => {
      const before = S.soul; S.soul = clamp(S.soul + d, 0, 100); const real = S.soul - before;
      if (Math.abs(real) < 0.05) return;
      // group quick repeats of the same thing into one popup
      const k = label; if (popT[k] && G.t - popT[k].t < 1.2) { popT[k].sum += real; popT[k].el && popT[k].el.remove(); } else popT[k] = { sum: real };
      popT[k].t = G.t;
      const v = popT[k].sum;
      HUD.soulPop(`${v > 0 ? '+' : '−'}${Math.abs(v) < 1 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))} HARAM · ${label}`, v > 0);
      popT[k].el = document.getElementById('soulPops').lastChild;
      if (real > 0) { HUD.soulPulse(); if (real >= 2.5) Sound.sting(); } else Sound.tone(880, 0.25, 'sine', 0.05);
    };
    G.crime = (type) => {
      const c = CRIMES[type]; if (!c) return;
      if (type === 'cop') { if (G.t < copCd) return; copCd = G.t + 3; }
      // street crimes push the meter less the further it has gone: the last stretch to 100% is a long road.
      // Only the story's big choices move it at full strength.
      soulChange(c.soul * 0.4 * (1 - S.soul / 100) ** 2, c.label);
      G.lastCrime = { runover: 'a hit and run', ko: 'an assault', punch: 'a fight', steal: 'a car theft', carjack: 'a carjacking', copcar: 'a stolen police car', explode: 'an explosion', copwreck: 'a wrecked police unit', copHit: 'an assault on an officer', copDown: 'an officer down', shoplift: 'a shoplifter', rob: 'a robbery', smash: 'a smash and grab', vandal: 'vandalism' }[type] || G.lastCrime;
      heat = Math.max(heat, HEAT[G.wanted]) + c.heat;
      raise(levelOf(heat));
    };
    G.deed = (d, kind) => soulChange(d, { salaam: 'Salaam', sadaqah: 'Sadaqah', prayer: 'Prayer', wallet: 'Returned a wallet' }[kind] || kind);
    G.heatSync = (dt) => { if (G.wanted < levelOf(heat)) heat = HEAT[G.wanted]; if (!G.wanted) heat = Math.max(0, heat - dt * 0.02); };
    G.onSteal = (v, type) => {
      G.crime(type === true ? 'carjack' : type === false ? 'steal' : type);
      if (type === 'carjack' || type === true) HUD.toast('Carjacking! Somebody is filming on their phone.', 'bad');
      else if (type === 'copcar') HUD.toast('You stole a POLICE car. Bold.', 'bad');
    };
    G.onExplodeCrime = (v) => G.crime(v.copWreck ? 'copwreck' : 'explode');
    let prayedT = -999;
    G.interactables.push({
      getPos: () => LM.mosque, r: 3.5, carR: 1, label: 'Pray (salah)',
      active: () => !G.lock && !Player.car && G.mode === 'play' && G.t - prayedT > 120 && !(cur && cur.noPray),
      act: async () => {
        prayedT = G.t; G.lock = true; Sound.chime(); await HUD.fade(1, 450);
        HUD.fadeText('Yusuf washes, steps inside, and prays. For a few minutes the city goes quiet.'); await sleep(2600); HUD.fadeText('');
        await HUD.fade(0, 550); G.lock = false; G.deed(-5, 'prayer'); HUD.toast('Prayer complete. You can pray again later.', 'calm');
      },
    });
    G.onKO = () => {
      if (cur && !cur.failed) { fail('You got knocked out cold.'); return; }
      const fine = Math.min(S.money, 100); S.money -= fine; Actors.clearPolice();
      HUD.banner('KNOCKED OUT', `Someone called an ambulance. -$${fine}`, true);
      Player.teleport(LM.home.x, LM.home.z, LM.home.h);
    };
    G.onBusted = () => this.busted();
  },
  // missions for the title screen's chapter list
  list() { return MISSIONS.map((m) => ({ ch: m.ch, title: m.title })); },
  saveNow() { return save(); },
  credits: () => rollCredits(),
  async start(fresh, data) {
    if (fresh) { Object.assign(S, { mission: 0, money: 0, soul: 0, ending: null, wallets: {}, roam: false, playT: 0 }); }
    else if (data) { Object.assign(S, data); }
    G.soulShown = S.soul; HUD.moneyShown = S.money;
    initWallets();
    this.running = true;
    let teleport = true;
    while (S.mission < MISSIONS.length) {
      const m = MISSIONS[S.mission], snap = { money: S.money, soul: S.soul }; curSnap = snap;
      save();
      cur = { failed: null, npcs: [], cars: [] };
      setup(m, teleport);
      if (m.card && teleport) await HUD.fade(0, 10);
      if (m.card) await HUD.card(...m.card);
      try {
        await m.run();
        cleanup(); cur = null; teleport = false;
        if (S.mission < MISSIONS.length) {
          const dm = S.money - snap.money, ds = Math.round(S.soul - snap.soul);
          HUD.banner('MISSION COMPLETE', `${m.title}  ·  ${dm >= 0 ? '+' : '-'}$${Math.abs(dm).toLocaleString('en-US')}  ·  Soul ${ds > 0 ? '+' + ds + ' toward haram' : ds < 0 ? ds + ' toward halal' : 'unchanged'}`);
          Sound.win(); S.mission++;
          await sleep(1200);
        }
      } catch (e) {
        if (!e || !e.fail) console.error(e);
        const reason = (e && e.reason) || 'Something went wrong.';
        cleanup(); cur = null;
        if (reason !== '__restart') await HUD.failScreen(reason);
        await HUD.fade(1, 400);
        Object.assign(S, snap); G.soulShown = S.soul; teleport = true;
        Actors.clearPolice();
        await HUD.fade(0, 400);
      }
    }
    this.freeRoam(teleport);
  },
  freeRoam(fresh) {
    S.roam = true; save();
    if (fresh) {
      setPhase('afternoon', true); Player.setOutfit(S.ending === 'B' ? 0 : 3);
      Player.teleport(LM.home.x, LM.home.z, LM.home.h); Actors.respawnAll(Player.pos);
    }
    HUD.setChapter('Free roam · Haram City'); HUD.setObjective(`Explore the city. ${G.wallets.filter((w) => !w.found).length} lost wallets are still out there.`);
    if (!G.ownedCar || !G.ownedCar.alive) giveCar(S.ending === 'B' ? 'hatch' : 'phantom', LM.homeCar);
    if (Env.phase === 'midnight') setPhase('night');
    this.roamT = 0;
    this.roamMuhammad(); this.roamRon();
  },
  roamRon() {
    if (this.ron) return;
    const n = this.ron = spawnNPC('ron', off(LM.mosque, 2.6, 2.2), 'Pastor Ron');
    const lines = S.ending === 'B'
      ? ['Food bank is Friday. Imam brings the rice, I bring the folding tables, Karim brings the bread.', 'Your father would be proud of you, son. I mean that.', 'The Imam beat me again this week. His people showed up at five in the morning. FIVE.', 'Rayyan writes to me from prison. Says the food is terrible. I told him to try forgiving people. Improves the taste.']
      : ['Son, my door is open. So is his.', 'Your mother asks about you. Every Sunday.', 'Money is a loud friend, Yusuf. It is never there when you need it.'];
    let i = 0;
    G.interactables.push({ getPos: () => n.pos, r: 2.8, carR: 3, label: 'Talk to Pastor Ron', active: () => S.roam && !G.lock && !cur, act: () => HUD.say([['Pastor Ron', lines[i++ % lines.length]]]) });
  },
  // Muhammad hangs out outside the bakery after the story, with something to say every time
  roamMuhammad() {
    if (this.bro) return;
    const n = this.bro = spawnNPC('muhammad', off(LM.karim, 1.8, 0), 'Muhammad');
    const lines = S.ending === 'B'
      ? ['Karak chai is on me. Like always.', 'Rayyan? Last I heard he is STILL waiting for that taxi.', 'You found any wallets? Give them back. My mom will know. Moms always know.', 'Baba says you knead dough like you are angry at it. Keep doing that, the bread is better.', 'You are the main character, bro. I am the fan favourite. Different job.']
      : ['I still save you a spot at Fajr. Every day.', 'Nice car. Does it come with a mom who talks to you?', 'Baba says you can have bread for free. He is a better man than both of us.', 'The door is still open, bro. The Imam said it. I am saying it too.'];
    let i = 0;
    lines.splice(1, 0, S.secretJet ? 'You took Rayyan\'s JET? Bro. BRO. Take me next time.' : 'People say Rayyan hid a private jet at the old airfield, south of the city. Hangar 3. Probably just a rumour.');
    G.interactables.push({ getPos: () => n.pos, r: 2.8, carR: 3, label: 'Talk to Muhammad', active: () => S.roam && !G.lock && !cur, act: () => HUD.say([['Muhammad', lines[i++ % lines.length]]]) });
  },
  restart() { if (cur) fail('__restart'); },
  busted() {
    if (cur && !cur.failed) { fail('Busted! The police caught you.'); return; }
    const fine = Math.min(S.money, Math.max(100, Math.round(S.money * 0.1)));
    S.money -= fine; Actors.clearPolice();
    HUD.banner('BUSTED', `You paid a $${fine.toLocaleString('en-US')} fine`, true);
    Player.teleport(LM.home.x, LM.home.z, LM.home.h);
  },
  update(dt) {
    G.heatSync && G.heatSync(dt);
    // play time, and an autosave every 45 seconds of story play
    if (this.running && !G.paused) {
      S.playT = (S.playT || 0) + dt; this.autoT = (this.autoT || 0) + dt;
      if (this.autoT > 45 && !G.lock) { this.autoT = 0; if (save()) HUD.saved && HUD.saved(true); }
    }
    for (const w of G.waiters.slice()) {
      if (!G.waiters.includes(w)) continue;
      let ok;
      try { ok = w.fn(dt); } catch (e) { G.waiters.splice(G.waiters.indexOf(w), 1); w.rej(e); continue; }
      if (ok) { G.waiters.splice(G.waiters.indexOf(w), 1); w.res(); }
    }
    marker.update(); marker2.update();
    if (G.wallets) for (const w of G.wallets) if (!w.found && hyp(w.x, w.z, Player.pos.x, Player.pos.z) < 90) { w.b.rotation.y += dt * 2; w.b.position.y = 0.9 + Math.sin(G.t * 3 + w.id) * 0.08; }
    if (S.roam) {
      this.roamT = (this.roamT || 0) + dt;
      if (this.roamT > 80) { this.roamT = 0; setPhase(PHASE_CYCLE[(PHASE_CYCLE.indexOf(Env.phase) + 1) % PHASE_CYCLE.length]); }
    }
  },
};
