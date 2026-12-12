import { G, THREE, hyp, clamp, damp, dampAngle, angDiff, hit, sleep } from './core.js';
import { makeHuman, LOOKS, Vehicle, spawnNPC, Actors } from './actors.js';
import { LM, curbO as curb, roadX, roadZ, setPhase, makeMarker } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Fight } from './fight.js';
import { buildJet } from './plane.js';
import { Net, cleanText } from './net.js';

// ---------- Crew mode: the online co-op story "The Velvet Ledger" ----------
// One player (the host) runs the mission; everyone else follows the host's messages.
// Ambient traffic and pedestrians stay local to each player; players, mission cars and enemies are shared.
let scene;
const P = (i, j) => ({ x: roadX(i), z: roadZ(j) });
const off = (p, dx, dz) => ({ x: p.x + dx, z: p.z + dz, h: p.h || 0 });
export const CREW_LOOKS = ['yusuf1', 'muhammad', 'zaid', 'tariq', 'leila'];
export const LOOK_NAMES = { yusuf1: 'Street', muhammad: 'Baker', zaid: 'Medic', tariq: 'Mechanic', leila: 'Driver' };
const lineMs = (t) => 1400 + t.length * 48;
const talkMs = (lines) => (lines || []).reduce((a, [, t]) => a + lineMs(t), 0);
const QUICK = ['Follow me!', 'Need help here!', 'On my way.', 'Nice one!'];

// ---- remote players ----
const remotes = {};
function remote(id) {
  let r = remotes[id];
  if (r) return r;
  const p = Net.players[id] || {};
  const h = makeHuman(LOOKS[p.look] || LOOKS.yusuf1); scene.add(h.root);
  const tag = document.createElement('div'); tag.className = 'ntag'; document.getElementById('bubbles').appendChild(tag);
  r = remotes[id] = { id, h, tag, pos: new THREE.Vector3(), tgt: null, heading: 0, th: 0, sp: 0, car: null, carKey: '', jet: null, lastT: 0, look: p.look };
  return r;
}
function dropRemote(id) {
  const r = remotes[id]; if (!r) return;
  scene.remove(r.h.root); r.tag.remove(); if (r.car) r.car.remove(); if (r.jet) scene.remove(r.jet.g);
  delete remotes[id];
}

// ---- mission steps (run by the host) ----
const VAN_ROUTE = () => [P(12, 6), P(12, 9), P(9, 9), P(9, 11), P(12, 11), P(12, 12), P(7, 12), P(7, 9), P(5, 9), P(5, 6), P(8, 6), P(8, 3), P(12, 3)];
const SUV_ROUTE = () => [P(9, 9), P(6, 9), P(6, 12), P(3, 12), P(3, 6), P(6, 6), P(6, 3), P(10, 3), P(10, 7), P(12, 7), P(12, 11), P(9, 11)];
const STEPS = [
  {
    title: 'Roll Call', phase: 'dusk',
    obj: () => ({ text: 'Meet Officer Noor outside the mosque', mark: { ...off(LM.mosque, 5, 0), r: 7 }, all: true }),
    radio: [['Officer Noor', 'Thank you for coming. Rayyan is gone, but his ledger is not.'], ['Officer Noor', 'What is left of the Velvet family is moving the last of the product tonight. Jinx is running it.'], ['Muhammad', "I'll be on the radio. Karim's van has a scanner. Bread AND justice, tonight only."]],
  },
  {
    title: 'Pier Four', phase: 'night',
    obj: (n) => ({ text: 'Ram the Velvet van before it gets away', chase: { type: 'van', color: '#e9e9e4', spot: curb(11, 4, 'e', 10), route: 'van', need: 3 + n, speed: 32 }, timer: 180 }),
    radio: [['Muhammad', 'White van leaving Pier Four, heading into the city. That is the shipment!'], ['Officer Noor', 'Box it in. Everybody hit it. It is heavy, so it will not stop for one bump.']],
    after: [['Officer Noor', 'Van is down. The driver says the rest is in a cold store in the Yards.']],
  },
  {
    title: 'The Cold Store', phase: 'night',
    obj: () => ({ text: 'Get to the cold store in the Yards', mark: { ...curb(9, 10, 'n', 0), r: 9 }, fight: true }),
    radio: [['Muhammad', 'Cold store, north side of the Yards. Careful. Jinx keeps muscle there.']],
    after: [['Officer Noor', 'Building is clear. No Jinx. Somebody tipped him off.'], ['Muhammad', 'Black SUV just pulled out of the back! That is him!']],
  },
  {
    title: 'Jinx Runs', phase: 'midnight',
    obj: (n) => ({ text: "Stop Jinx's black SUV", chase: { type: 'suv', color: '#111317', spot: curb(9, 10, 'e', 20), route: 'suv', need: 4 + 2 * n, speed: 35 }, timer: 170 }),
    radio: [['Officer Noor', 'He is heading for the old airfield. Do NOT let him reach the runway.'], ['Muhammad', 'Fun fact: Hangar 3 is empty. Somebody already took the jet. Was it one of you? Be honest.']],
    after: [['Jinx', 'Okay! I give up! Rayyan never paid me enough for this.'], ['Officer Noor', 'Jinx is in cuffs. The ledger is ours.']],
  },
  {
    title: 'Sunrise', phase: 'dawn',
    obj: () => ({ text: "Meet at Karim's bakery", mark: { ...LM.karim, r: 8 }, all: true }),
    radio: [['Muhammad', 'Karak chai for the whole crew. Baba already put the bread in.'], ['Officer Noor', 'The Velvet family is finished. The Old Quarter sleeps easy tonight. Because of you.'], ['Muhammad', 'Same time next week? I am kidding. Please, never again.']],
  },
];

export const Crew = {
  active: false, step: -1, cur: null, startT: 0, marker: null, pings: [], chatLog: [], typing: false, sendT: 0, proxy: null, thugIds: [], koSet: new Set(),
  init(sc) {
    scene = sc;
    this.marker = makeMarker(); this.pingMarkers = [makeMarker(), makeMarker(), makeMarker()];
    G.crew = this;
    // messages from other players
    const inp = document.getElementById('chatIn');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.closeChat(true); } else if (e.key === 'Escape') { e.preventDefault(); this.closeChat(false); } });
    const q = document.getElementById('quick');
    QUICK.forEach((t, k) => { const b = document.createElement('button'); b.textContent = `${k + 1} · ${t}`; b.onclick = () => { this.say(t, true); this.closeChat(false); }; q.appendChild(b); });
    const ping = document.createElement('button'); ping.textContent = 'X · Ping the map'; ping.onclick = () => { this.closeChat(false); this.pingAhead(); }; q.appendChild(ping);
    const tc = document.getElementById('tC'); if (tc) tc.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.typing) this.closeChat(false); else this.openChat(); });
    Net.on('s', (m) => { const r = remote(m.f); r.tgt = m; r.lastT = G.t; });
    Net.on('chat', (m) => {
      const text = cleanText(m.text); if (!text) return;
      if (!this.active) { G.lobbyChat && G.lobbyChat(this.nameOf(m.f), text); return; }
      this.addChat(this.nameOf(m.f), text, m.quick ? 'quick' : '');
      const r = remotes[m.f]; if (r && r.tgt) { HUD.bubble(text, r, 4); r.bubT = 4; }
    });
    Net.on('ping', (m) => this.showPing(m.x, m.z, this.nameOf(m.f)));
    Net.on('obj', (m) => this.applyObj(m));
    Net.on('radio', (m) => this.radio(m.lines));
    Net.on('tgt', (m) => this.updateProxy(m));
    Net.on('prog', (m) => { HUD.banner(m.n >= m.need ? 'STOPPED!' : `HIT ${m.n}/${m.need}`, m.who || '', false, 1100); Sound.crash(10); this.prog = m; });
    Net.on('ram', (m) => { if (Net.isHost()) this.countRam(this.nameOf(m.f), m.f); });
    Net.on('thugs', (m) => this.spawnThugs(m));
    Net.on('ko', (m) => this.koThug(m.id, true));
    Net.on('fail', (m) => this.showFail(m.reason));
    Net.on('end', (m) => this.finish(m.secs));
    Net.on('here', (m) => { if (Net.isHost() && this.cur) this.cur.hereIds.add(m.f); });
  },
  nameOf(id) { const p = Net.players[id]; return p ? p.name : 'Someone'; },
  // ---- start ----
  begin(slot) {
    this.active = true; this.startT = Date.now(); G.crewMode = true;
    const n = Math.max(0, slot);
    // spawn around the mosque, each player with their own car at the curb
    const s = off(LM.mosque, 4 + (n % 3) * 1.5, -3 + n * 1.5);
    Player.setOutfit(Net.look); Player.teleport(s.x, s.z, Math.PI / 2);
    const spot = curb(1, 7, 'e', -16 + n * 8), v = new Vehicle(['sedan', 'hatch', 'sports', 'suv', 'van'][n % 5], ['#2f5d8a', '#c3162b', '#e0a526', '#2f7a4a', '#6b3fa0'][n % 5]);
    Actors.clearNear(spot.x, spot.z, 6); v.place(spot.x, spot.z, spot.h); v.owned = true; v.kind = 'parked'; G.ownedCar = v;
    HUD.setChapter('CREW · The Velvet Ledger');
    this.crewPanel = document.getElementById('crewPanel'); this.crewPanel.classList.remove('hide');
    document.getElementById('chatBox').classList.remove('hide');
    G.onKO = () => this.respawn('You got knocked out. The crew dragged you back up.');
    G.onBusted = () => { Actors.clearPolice(); this.respawn('Officer Noor vouched for you. Back to work.'); };
    this.addChat('', 'Press T or Enter to chat · 1-4 quick messages · X to ping the map', 'sys');
    if (Net.isHost()) setTimeout(() => this.runStep(0), 2500);
  },
  respawn(msg) {
    const list = Object.values(remotes).filter((r) => r.tgt);
    const r = list[0];
    const p = r ? { x: r.pos.x + 2, z: r.pos.z + 2 } : off(LM.mosque, 4, 0);
    Fight.hp = 100; Player.teleport(p.x, p.z, 0); HUD.banner('BACK ON YOUR FEET', msg, false, 2200);
  },
  // ---- host: run a step ----
  runStep(i) {
    if (!Net.isHost()) return;
    if (i >= STEPS.length) { const secs = Math.round((Date.now() - this.startT) / 1000); Net.send('end', { secs }); this.finish(secs); return; }
    const st = STEPS[i], n = Net.list().length, o = st.obj(n);
    const msg = { force: true, i, title: st.title, phase: st.phase, text: o.text, mark: o.mark || null, timer: o.timer || null, all: !!o.all, fight: !!o.fight, chase: o.chase || null, need: o.chase ? o.chase.need : 0 };
    Net.send('obj', msg); this.applyObj(msg);
    if (st.radio) setTimeout(() => { if (this.step === i) { Net.send('radio', { lines: st.radio }); this.radio(st.radio); } }, 1200);
  },
  // everyone (host included) sets up the step locally
  applyObj(m) {
    if (this.cur && m.i === this.step && !m.force) return;
    this.lastObj = m;
    this.cleanupStep();
    this.step = m.i;
    this.cur = { ...m, t: 0, hereIds: new Set(), hits: 0, cool: 0, lost: 0, fought: false, done: false, failed: false };
    setPhase(m.phase);
    HUD.setChapter(`CREW · ${m.i + 1}/${STEPS.length} · ${m.title}`); HUD.card(`CREW · MISSION ${m.i + 1}`, m.title, '');
    HUD.setObjective(m.text);
    if (m.mark) { this.marker.set(m.mark.x, m.mark.z, m.mark.r, '#ffd23f'); G.objective = m.mark; }
    if (m.timer) { HUD.setTimer(m.timer, m.title); G.onTimerOut = () => { if (Net.isHost()) this.hostFail('Time ran out.'); }; }
    if (m.i === 0 && !this.noor) this.noor = spawnNPC('cop', off(LM.mosque, 6.5, 0), 'Officer Noor');
    if (m.chase && Net.isHost()) {
      const c = m.chase; const v = new Vehicle(c.type, c.color); Actors.clearNear(c.spot.x, c.spot.z, 12); v.place(c.spot.x, c.spot.z, c.spot.h); v.kind = 'racer'; v.story = true;
      this.target = v; this.route = c.route === 'van' ? VAN_ROUTE() : SUV_ROUTE(); this.wp = 0; this.stuck = 0; this.rev = 0; this.tgtSend = 0; G.racers = [v];
    }
  },
  cleanupStep() {
    this.marker.hide(); G.objective = null; HUD.setTimer(null); G.onTimerOut = null; G.racers = [];
    if (this.target) { this.target.remove(); this.target = null; }
    if (this.proxy) { this.proxy.remove(); this.proxy = null; }
  },
  hostFail(reason) {
    if (!this.cur || this.cur.failed || this.cur.done) return;
    this.cur.failed = true; Net.send('fail', { reason }); this.showFail(reason);
    const i = this.step; setTimeout(() => this.runStep(i), 4500);
  },
  showFail(reason) { HUD.banner('MISSION FAILED', reason + ' Restarting…', true, 3500); Sound.fail(); this.cleanupStep(); Fight.clearThugs(); },
  stepDone() {
    if (!this.cur || this.cur.done) return;
    this.cur.done = true; const st = STEPS[this.step], i = this.step;
    Sound.win(); HUD.banner('MISSION COMPLETE', st.title, false, 2400); Net.send('radio', { lines: st.after || [] });
    if (st.after) this.radio(st.after);
    setTimeout(() => this.runStep(i + 1), 2600 + talkMs(st.after));
  },
  // ---- chase: host drives the target, everyone can ram it ----
  countRam(who, id) {
    const c = this.cur; if (!c || c.done || !c.chase) return;
    const rc = this.ramCool || (this.ramCool = {}), k = id || who;
    if ((rc[k] || 0) > G.t) return;
    rc[k] = G.t + 1.1; c.hits++;
    if (this.target) this.target.stun = 1.4;
    const m = { n: c.hits, need: c.need, who }; Net.send('prog', m); HUD.banner(c.hits >= c.need ? 'STOPPED!' : `HIT ${c.hits}/${c.need}`, who, false, 1100); Sound.crash(10);
    if (c.hits >= c.need) this.stepDone();
  },
  driveTarget(dt) {
    const v = this.target, route = this.route; if (!v) return;
    const pts = [Player.car ? Player.car.pos : Player.pos, ...Object.values(remotes).filter((r) => r.tgt).map((r) => r.pos)];
    const near = Math.min(...pts.map((p) => hyp(p.x, p.z, v.pos.x, v.pos.z)));
    // the target waits until someone from the crew shows up, then runs
    if (!this.cur.engaged) {
      v.drive(dt, 0, 0, true); v.vx = v.vz = v.speed = 0;
      this.marker.set(v.pos.x, v.pos.z, 3, '#ff4a5a'); G.objective = v.pos;
      this.tgtSend -= dt;
      if (this.tgtSend <= 0) { this.tgtSend = 0.25; Net.send('tgt', { x: +v.pos.x.toFixed(2), z: +v.pos.z.toFixed(2), h: +v.heading.toFixed(3), s: 0, ty: v.type, co: v.color }); }
      if (near < 70) {
        this.cur.engaged = true; Sound.beep(true);
        const l = [['Muhammad', this.cur.chase.type === 'van' ? 'He saw you! The van is moving!' : 'Jinx is flooring it! Go, go, go!']];
        Net.send('radio', { lines: l }); this.radio(l);
      }
      return;
    }
    const t = route[this.wp % route.length];
    if (hyp(v.pos.x, v.pos.z, t.x, t.z) < 14) this.wp++;
    const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
    v.spec.max = this.cur.chase.speed * (v.stun > 0 ? 0.35 : 1);
    if (v.stun > 0) v.stun -= dt;
    if (this.rev > 0) { this.rev -= dt; v.drive(dt, -1, -Math.sign(diff), false); }
    else {
      const sp = Math.abs(v.speed), d2 = hyp(v.pos.x, v.pos.z, t.x, t.z);
      v.drive(dt, (d2 < sp * 1.3 && sp > 15) || (Math.abs(diff) > 0.55 && sp > 13) ? -0.6 : 1, clamp(diff * 2.6, -1, 1), Math.abs(diff) > 1.0 && sp > 10);
      if (sp < 1.5) { this.stuck += dt; if (this.stuck > 1.2) { this.rev = 1; this.stuck = 0; } } else this.stuck = 0;
    }
    // the host counts its own rams here; everyone else's arrive as 'ram' messages
    if (v.impact > 3.5 && Player.car && hyp(Player.car.pos.x, Player.car.pos.z, v.pos.x, v.pos.z) < 8) this.countRam(Net.name, Net.id);
    v.impact = 0;
    this.tgtSend -= dt;
    if (this.tgtSend <= 0) { this.tgtSend = 0.08; Net.send('tgt', { x: +v.pos.x.toFixed(2), z: +v.pos.z.toFixed(2), h: +v.heading.toFixed(3), s: +v.speed.toFixed(1), ty: v.type, co: v.color }); }
    this.marker.set(v.pos.x, v.pos.z, 3, '#ff4a5a'); G.objective = v.pos;
    // lost: every player is far away
    if (near > 320) { this.cur.lost += dt; if (this.cur.lost > 5) this.hostFail('The crew lost them.'); } else this.cur.lost = 0;
  },
  updateProxy(m) {
    if (Net.isHost()) return;
    if (!this.proxy) { this.proxy = new Vehicle(m.ty, m.co); this.proxy.kind = 'racer'; this.proxy.story = true; this.proxy.place(m.x, m.z, m.h); G.racers = [this.proxy]; }
    this.proxy.tgt = m;
  },
  // ---- the cold store fight ----
  spawnThugs(m) {
    Fight.clearThugs(); this.thugIds = [];
    m.list.forEach((t) => { const b = Fight.spawnThug(t.k, t, 3); b.netId = t.id; b.sent = false; this.thugIds.push(b); });
    HUD.setObjective(`Take down Jinx's crew · 0/${m.list.length}`); this.thugTotal = m.list.length;
  },
  koThug(id, remoteKo) {
    const b = this.thugIds.find((t) => t.netId === id);
    if (b && remoteKo && b.alive && !(b.ko > 0)) { b.hp = 0; b.mode = 'down'; b.ko = 1e9; b.sent = true; }
    if (Net.isHost() && this.cur && this.cur.fight) { this.koSet.add(id); this.checkFight(); }
  },
  checkFight() {
    const n = this.koSet.size;
    if (n >= this.thugTotal && !this.cur.done) { setTimeout(() => Fight.clearThugs(), 4000); this.stepDone(); }
  },
  // ---- every frame ----
  update(dt) {
    if (!this.active) return;
    this.cool = Math.max(0, (this.cool || 0) - dt);
    this.sendState(dt);
    this.updateRemotes(dt);
    this.marker.update && this.marker.update();
    for (const pm of this.pingMarkers) { if (pm.until && G.t > pm.until) { pm.hide(); pm.until = 0; } else if (pm.until) pm.update && pm.update(); }
    this.updateChatInput();
    this.updateCrewPanel(dt);
    const c = this.cur; if (!c || c.done || c.failed) return;
    c.t += dt;
    const me = Player.car ? Player.car.pos : Player.pos;
    // reach the marker
    if (c.mark && !c.fight) {
      const inside = hyp(me.x, me.z, c.mark.x, c.mark.z) < c.mark.r * (Player.car ? 1.6 : 1);
      if (inside && !c.sentHere) { c.sentHere = true; Net.send('here', {}); if (Net.isHost()) c.hereIds.add(Net.id); }
      if (!inside && c.sentHere && c.all) { c.sentHere = false; }
      if (Net.isHost()) {
        const n = Net.list().length; if (inside) c.hereIds.add(Net.id); else c.hereIds.delete(Net.id);
        HUD.setObjective(`${c.text} · ${c.hereIds.size}/${n} here`);
        if (c.all ? c.hereIds.size >= n : c.hereIds.size > 0) this.stepDone();
      } else HUD.setObjective(c.text + (inside ? ' · waiting for the crew' : ''));
    }
    if (c.mark && c.fight && !c.fought) {
      const inside = hyp(me.x, me.z, c.mark.x, c.mark.z) < c.mark.r * (Player.car ? 1.6 : 1);
      if (inside && !c.sentHere) { c.sentHere = true; Net.send('here', {}); if (Net.isHost()) c.hereIds.add(Net.id); }
      if (Net.isHost() && c.hereIds.size > 0) {
        c.fought = true; this.koSet = new Set();
        const n = Net.list().length, cnt = 3 + 2 * n, list = [];
        for (let k = 0; k < cnt; k++) { const a = (k / cnt) * Math.PI * 2; list.push({ id: 't' + k, k: k % 3 === 0 ? 'jinx' : 'goon', x: c.mark.x + Math.cos(a) * 7, z: c.mark.z + Math.sin(a) * 7, h: a + Math.PI }); }
        Net.send('thugs', { list }); this.spawnThugs({ list }); this.marker.hide();
      }
    }
    // local knockouts get shared
    if (this.thugIds.length) {
      let down = 0;
      for (const b of this.thugIds) {
        const out = !b.alive || b.ko > 0;
        if (out) down++;
        if (out && !b.sent) { b.sent = true; Net.send('ko', { id: b.netId }); this.koThug(b.netId, false); }
      }
      if (this.cur.fight) HUD.setObjective(`Take down Jinx's crew · ${Math.max(down, Net.isHost() ? this.koSet.size : 0)}/${this.thugTotal}`);
    }
    // chase
    if (c.chase) {
      if (Net.isHost()) this.driveTarget(dt);
      else if (this.proxy && this.proxy.tgt) {
        const v = this.proxy, m = v.tgt;
        v.pos.x = damp(v.pos.x, m.x, 12, dt); v.pos.z = damp(v.pos.z, m.z, 12, dt); v.heading = dampAngle(v.heading, m.h, 12, dt); v.speed = m.s;
        v.vx = Math.sin(v.heading) * m.s; v.vz = Math.cos(v.heading) * m.s; v.sync(dt);
        this.marker.set(v.pos.x, v.pos.z, 3, '#ff4a5a'); G.objective = v.pos;
        if (Player.car && v.impact > 3.5 && hyp(Player.car.pos.x, Player.car.pos.z, v.pos.x, v.pos.z) < 8 && this.cool <= 0) { this.cool = 1.1; Net.send('ram', {}); }
        v.impact = 0;
        const pr = this.prog; HUD.setObjective(`${c.text} · ${pr ? pr.n : 0}/${c.need} · ${Math.round(hyp(me.x, me.z, v.pos.x, v.pos.z))} m`);
      }
      if (Net.isHost() && this.target) HUD.setObjective(`${c.text} · ${c.hits}/${c.need} · ${Math.round(hyp(me.x, me.z, this.target.pos.x, this.target.pos.z))} m`);
    }
  },
  sendState(dt) {
    this.sendT -= dt; if (this.sendT > 0) return; this.sendT = 0.1;
    const Pl = Player, c = Pl.car, j = Pl.plane, src = j ? j.pos : c ? c.pos : Pl.pos, m = { x: +src.x.toFixed(2), y: +(j || c ? 0 : Pl.pos.y).toFixed(2), z: +src.z.toFixed(2), h: +Pl.heading.toFixed(3), sp: +Pl.speed.toFixed(1), jy: +Pl.jy.toFixed(2), mv: Fight.move ? Fight.move.type : Fight.roll ? 'roll' : '' };
    if (c) m.c = { ty: c.type, co: c.color, h: +c.heading.toFixed(3), s: +c.speed.toFixed(1), w: c.wreck ? 1 : 0 };
    if (j) m.j = { y: +j.yaw.toFixed(3), p: +j.pitch.toFixed(3), r: +j.roll.toFixed(3), py: +j.pos.y.toFixed(1) };
    Net.send('s', m);
  },
  updateRemotes(dt) {
    const cam = G.camera, v = this._v || (this._v = new THREE.Vector3()), W = innerWidth, H = innerHeight;
    for (const id of Object.keys(remotes)) if (!Net.players[id]) dropRemote(id);
    G.crewDots = Object.values(remotes).filter((r) => r.tgt).map((r) => r.pos);
    for (const r of Object.values(remotes)) {
      const m = r.tgt; if (!m) continue;
      const first = r.pos.lengthSq() === 0;
      r.pos.set(first ? m.x : damp(r.pos.x, m.x, 12, dt), first ? m.y : damp(r.pos.y, m.y, 12, dt), first ? m.z : damp(r.pos.z, m.z, 12, dt));
      // car
      const key = m.c ? m.c.ty + m.c.co : '';
      if (key !== r.carKey) { if (r.car) { r.car.remove(); r.car = null; } if (m.c) { r.car = new Vehicle(m.c.ty, m.c.co); r.car.kind = 'racer'; r.car.story = true; r.car.remote = true; r.car.place(m.x, m.z, m.c.h); } r.carKey = key; }
      if (r.car) { const cv = r.car; cv.pos.x = r.pos.x; cv.pos.z = r.pos.z; cv.heading = dampAngle(cv.heading, m.c.h, 12, dt); cv.speed = m.c.s; cv.vx = Math.sin(cv.heading) * m.c.s; cv.vz = Math.cos(cv.heading) * m.c.s; cv.sync(dt); }
      // jet
      if (m.j && !r.jet) { r.jet = buildJet(); scene.add(r.jet.g); }
      if (!m.j && r.jet) { scene.remove(r.jet.g); r.jet = null; }
      if (r.jet) { const g = r.jet.g; g.position.set(r.pos.x, m.j.py, r.pos.z); g.rotation.order = 'YXZ'; g.rotation.set(-m.j.p, m.j.y, -m.j.r); }
      // body
      r.h.root.visible = !m.c && !m.j;
      if (r.h.root.visible) {
        r.heading = dampAngle(r.heading, m.h, 14, dt);
        r.h.root.position.set(r.pos.x, r.pos.y + (m.jy || 0), r.pos.z); r.h.root.rotation.y = r.heading;
        r.h.anim(m.jy > 0 ? 0 : m.sp, dt);
        if (m.mv === 'jab' || m.mv === 'cross' || m.mv === 'upper') { r.h.armR.rotation.x = -1.6; r.h.armL.rotation.x = -0.9; }
        else if (m.mv === 'kick' || m.mv === 'flykick') r.h.legR.rotation.x = -1.4;
        else if (m.mv === 'roll') r.h.body.rotation.x = (G.t * 12) % (Math.PI * 2);
        else r.h.body.rotation.x = 0;
      }
      // name tag
      const p = Net.players[r.id] || {}; const ty = (m.j ? m.j.py + 5 : r.pos.y + (m.c ? 2.6 : 2.3));
      v.set(r.pos.x, ty, r.pos.z).project(cam);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      r.bubT = Math.max(0, (r.bubT || 0) - dt);
      r.tag.style.display = vis && !(r.bubT > 0) ? '' : 'none';
      if (vis) { r.tag.style.left = ((v.x + 1) / 2 * W).toFixed(0) + 'px'; r.tag.style.top = ((1 - v.y) / 2 * H).toFixed(0) + 'px'; }
      const label = (p.name || '?') + (p.id === Net.hostId() ? ' ★' : '');
      if (r.tag.textContent !== label) r.tag.textContent = label;
    }
  },
  onPlayersChanged() {
    if (!this.active) return;
    // a new host picks the mission up where it was
    const wasHost = this._wasHost, nowHost = Net.isHost();
    if (nowHost && wasHost === false) { this.addChat('', 'You are now the host.', 'sys'); this.runStep(Math.max(0, this.step)); }
    this._wasHost = nowHost;
    // tell newcomers to jump in, then catch them up on the current objective
    const ids = Net.list().map((p) => p.id), seen = this.seen || (this.seen = new Set(ids));
    for (const id of ids) if (!seen.has(id)) {
      seen.add(id); this.addChat('', `${this.nameOf(id)} joined the crew`, 'sys');
      if (nowHost) { Net.send('start', { to: id, slot: ids.indexOf(id) }); setTimeout(() => { if (this.lastObj) Net.send('obj', { ...this.lastObj, force: false }); }, 2500); }
    }
    for (const id of [...seen]) if (!ids.includes(id)) { seen.delete(id); this.addChat('', 'A crewmate left', 'sys'); }
  },
  // ---- crew radio: subtitles in the phone panel, no ringing ----
  async radio(lines) {
    if (!lines || !lines.length) return;
    const tok = (this.radioTok = {}), el = HUD.el;
    HUD.ph = null; el.phName.textContent = 'Crew radio'; el.phSub.textContent = 'Channel 7';
    el.phone.classList.remove('decl'); el.phone.classList.remove('hide');
    Sound.tone(1300, 0.06, 'square', 0.03); Sound.tone(1700, 0.06, 'square', 0.03, 0.07);
    for (const [sp, text] of lines) {
      if (this.radioTok !== tok) return;
      el.subs.textContent = '';
      if (sp) { const b = document.createElement('b'); b.textContent = sp + ': '; el.subs.appendChild(b); }
      el.subs.appendChild(document.createTextNode(text));
      await sleep(lineMs(text));
    }
    if (this.radioTok === tok) { el.phone.classList.add('hide'); el.subs.textContent = ''; }
  },
  // ---- crew panel ----
  updateCrewPanel(dt) {
    this.panelT = (this.panelT || 0) - dt; if (this.panelT > 0) return; this.panelT = 0.5;
    const me = Player.pos, rows = Net.list().map((p) => {
      const r = remotes[p.id], d = p.id === Net.id ? 0 : r && r.tgt ? Math.round(hyp(r.pos.x, r.pos.z, me.x, me.z)) : null;
      const what = p.id === Net.id ? 'you' : r && r.tgt ? (r.tgt.j ? 'flying' : r.tgt.c ? 'driving' : 'on foot') + ` · ${d} m` : 'connecting…';
      return `<div class="cr"><i style="background:${lookColor(p.look)}"></i><b>${esc(p.name)}${p.id === Net.hostId() ? ' ★' : ''}</b><span>${what}</span></div>`;
    }).join('');
    if (rows !== this._rows) { this._rows = rows; this.crewPanel.innerHTML = rows; }
  },
  // ---- chat, quick messages and pings ----
  addChat(name, text, cls = '') {
    const box = document.getElementById('chatLog'); if (!box) return;
    const d = document.createElement('div'); d.className = 'cm ' + cls;
    if (name) { const b = document.createElement('b'); b.textContent = name + ': '; d.appendChild(b); }
    d.appendChild(document.createTextNode(text)); box.appendChild(d);
    while (box.children.length > 8) box.firstChild.remove();
    setTimeout(() => d.classList.add('old'), 12000);
    if (cls !== 'sys') Sound.tone(1100, 0.05, 'triangle', 0.04);
  },
  say(text, quick) {
    text = cleanText(text); if (!text) return;
    if (G.t - this.lastSay < 0.7) return; this.lastSay = G.t;
    Net.send('chat', { text, quick: !!quick }); this.addChat(Net.name, text, quick ? 'quick' : 'me');
  },
  updateChatInput() {
    const inp = document.getElementById('chatIn');
    if (!this.typing) {
      if (G.mode !== 'play' || G.paused || G.cutCam) return;
      if (hit('KeyT', 'Enter') && !G.lock) { this.openChat(); return; }
      if (!G.lock) for (let k = 0; k < 4; k++) if (hit('Digit' + (k + 1))) this.say(QUICK[k], true);
      if (hit('KeyX') && !G.lock) this.pingAhead();
    }
  },
  openChat() {
    const inp = document.getElementById('chatIn');
    this.typing = true; G.typing = true; G.keys = {};
    if (document.pointerLockElement) document.exitPointerLock();
    document.getElementById('chatRow').classList.remove('hide'); document.getElementById('chatBox').classList.add('open');
    inp.value = ''; setTimeout(() => inp.focus(), 0);
  },
  closeChat(send) {
    const inp = document.getElementById('chatIn');
    if (send) this.say(inp.value);
    this.typing = false; inp.blur();
    document.getElementById('chatRow').classList.add('hide'); document.getElementById('chatBox').classList.remove('open');
    document.getElementById('c').focus(); G.lockPointer && G.lockPointer();
    setTimeout(() => { G.typing = false; }, 250);
  },
  pingAhead() {
    const cam = G.camera, d = new THREE.Vector3(); cam.getWorldDirection(d);
    let x, z;
    if (d.y < -0.02) { const t = Math.min(250, cam.position.y / -d.y); x = cam.position.x + d.x * t; z = cam.position.z + d.z * t; }
    else { x = cam.position.x + d.x * 120; z = cam.position.z + d.z * 120; }
    Net.send('ping', { x: +x.toFixed(1), z: +z.toFixed(1) }); this.showPing(x, z, Net.name);
  },
  showPing(x, z, who) {
    const pm = this.pingMarkers[this.pingI = ((this.pingI || 0) + 1) % this.pingMarkers.length];
    pm.set(x, z, 2.2, '#3fd8ff'); pm.until = G.t + 8;
    this.pings.push({ x, z, until: G.t + 8 }); this.pings = this.pings.filter((p) => p.until > G.t);
    this.addChat('', `${who} pinged the map`, 'sys'); Sound.tone(1500, 0.12, 'sine', 0.05); Sound.tone(1900, 0.12, 'sine', 0.05, 0.1);
  },
  // ---- the end ----
  finish(secs) {
    this.cleanupStep(); this.cur = null;
    const names = Net.list().map((p) => p.name);
    const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const el = document.getElementById('crewEnd'); el.classList.remove('hide');
    document.getElementById('ceTime').textContent = mm;
    document.getElementById('ceCrew').textContent = names.join(' · ');
    if (document.pointerLockElement) document.exitPointerLock();
    G.lock = true;
    G.onCrewEnd && G.onCrewEnd({ names, secs, host: Net.isHost() });
  },
};
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function lookColor(k) { const L = LOOKS[k] || {}; return L.top || '#888'; }
export { esc };
