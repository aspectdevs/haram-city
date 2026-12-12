import { G, THREE, hyp, clamp, damp, dampAngle, hit, key, sleep, pointBlocked } from './core.js';
import { makeHuman, LOOKS, Vehicle, spawnNPC, Actors } from './actors.js';
import { LM, curbO as curb, setPhase, makeMarker, groundY } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Fight } from './fight.js';
import { buildJet } from './plane.js';
import { Net, cleanText } from './net.js';
import { cutscene } from './cutscene.js';
import { Outbreak, GUNS, TOWER, lookFor, KIND } from './outbreak.js';

// ---------- Crew mode: the online co-op story "Velvet Outbreak" ----------
// The host runs the story and the infected; everyone else follows the host's messages.
let scene;
const off = (p, dx, dz) => ({ x: p.x + dx, z: p.z + dz, h: p.h || 0 });
export const CREW_LOOKS = ['yusuf1', 'muhammad', 'zaid', 'tariq', 'leila', 'runner', 'shadow', 'desert'];
export const LOOK_NAMES = { yusuf1: 'Street', muhammad: 'Baker', zaid: 'Medic', tariq: 'Mechanic', leila: 'Driver', runner: 'Runner', shadow: 'Shadow', desert: 'Desert' };
const lineMs = (t) => 1400 + t.length * 48;
const talkMs = (lines) => (lines || []).reduce((a, [, t]) => a + lineMs(t), 0);
const QUICK = ['Follow me!', 'Need help here!', 'On my way.', 'Nice one!'];
const VAN_COL = '#f1e3c4';
// passenger seats relative to the car: [right, forward]
const SEATS = [[0.42, -0.05], [-0.42, -1.05], [0.42, -1.05], [0, -1.05]];

// ---- places ----
const PL = {};
function places() {
  PL.mosque = off(LM.mosque, 6, 0);
  PL.clinic = { ...LM.omar };
  PL.yard = curb(9, 10, 'n', 0);
  PL.boss = off(PL.yard, 0, 12);
  PL.tower = { x: TOWER.x, z: TOWER.z };
  G.mosqueSpot = off(LM.mosque, 3, 4);
}

// ---- the story ----
const STEPS = [
  {
    title: 'Last Light', phase: 'plague', cut: 'intro', type: 'horde', where: 'mosque', need: (n) => 12 + 5 * n,
    text: 'Hold the masjid · knock down the infected', dir: { max: 14, rate: 1.4, runners: 0.08, at: 'mosque', rMin: 30, rMax: 55 },
    radio: [['Muhammad', "Salaam, can anyone hear me? It's Muhammad. I'm locked in the bakery."], ['Muhammad', "The masjid is the last safe place in the city and they're coming for it. Hold the doors!"], ['Muhammad', "And remember, they're not monsters. They're our neighbours. Knock them down. Don't give up on them."]],
    after: [['Muhammad', 'You did it! Okay, listen. Dr. Saba at the Old Quarter clinic was working on a cure. A mist.'], ['Muhammad', "If anyone can fix this, it's her. Go! Grab whatever you find on the way. There's stuff all over the streets."]],
  },
  {
    title: 'House Call', phase: 'plague', type: 'reach', where: 'clinic', text: "Fight your way to Dr. Saba's clinic", r: 9,
    dir: { max: 16, rate: 1.1, runners: 0.18 }, endCut: 'clinic',
    after: [['Dr. Saba (recording)', "If you're watching this, Rayyan has taken the cure. And me with it."], ['Dr. Saba (recording)', 'There is only one mist bomb. He wants to sell it to whoever pays the most.'], ['Dr. Saba (recording)', 'It has to go off from the water tower in the central park. The highest point in the city. Only then does the mist reach everyone.'], ['Dr. Saba (recording)', "And Muhammad... I'm so sorry. Your father was my first patient. Karim is out there. He's one of them."], ['Muhammad', '...Baba?'], ['Muhammad', "Okay. Okay. Rayyan's compound is in the Yards. I'm bringing the van. Don't you dare start without me."]],
  },
  {
    title: 'The Yards', phase: 'plague2', type: 'reach', where: 'yard', text: "Get to Rayyan's compound in the Yards", r: 14,
    dir: { max: 18, rate: 1, runners: 0.25 }, endCut: 'gate',
  },
  {
    title: 'The Gate', phase: 'plague2', type: 'hold', where: 'yard', r: 26, time: 45, text: 'Hold them off while Muhammad cuts the lock',
    dir: { max: 26, rate: 0.55, runners: 0.32, at: 'yard', rMin: 28, rMax: 52 },
    radio: [['Muhammad', 'Bolt cutters! Give me forty-five seconds. Keep them off me!']],
    after: [['Muhammad', "We're in! Rayyan's in the yard. Be careful."]],
  },
  {
    title: 'The King of Nothing', phase: 'plague2', cut: 'rayyan', type: 'boss', where: 'boss', text: 'Take down Rayyan and his men',
    dir: { max: 8, rate: 2.6, runners: 0.2 }, endCut: 'fall',
    after: [['Rayyan', 'You think I wanted money? I took Velvet X first. I wanted to feel like a king.'], ['Rayyan', 'The bomb was never for sale. It was for me. I was too scared to share it.'], ['Rayyan', 'Take it. Get it to the tower. ...Tell my mother I tried.'], ['Dr. Saba', "Go! I'll stay with him. If you make it, the mist will reach us here too."]],
  },
  {
    title: 'Five Seats', phase: 'plague2', type: 'carry', where: 'tower', r: 16, text: "Grab the mist bomb and get it to the water tower · Muhammad's van seats five",
    dir: { max: 22, rate: 0.75, runners: 0.38 }, endCut: 'bitten',
    radio: [['Muhammad', "Take the van, it seats five! I'll catch up. Go, go, go!"]],
    after: [['Muhammad', "Don't look at me like that. It happened at the gate."], ['Muhammad', "Arm the bomb. I'll keep them busy. If the mist works, I'm fine."], ['Muhammad', "If it doesn't... tell Baba the bread was always his recipe."]],
  },
  {
    title: 'Mist', phase: 'dawn', type: 'arm', where: 'tower', r: 3.2, time: 10, text: 'Hold E at the tower to arm the mist bomb · everyone else, hold the line',
    dir: { max: 30, rate: 0.45, runners: 0.42, at: 'tower', rMin: 30, rMax: 56 }, endCut: 'mist',
    after: [['Muhammad', 'Baba?'], ['Karim', 'Why is the bakery closed? Who is making the bread?'], ['Muhammad', "...I'll make it. Today, I'll make it."]],
  },
];

// ---- cutscenes (each player plays them locally) ----
const props = [];
function prop(look, x, z, h, o = {}) {
  const hm = makeHuman(look); scene.add(hm.root); hm.root.position.set(x, groundY(x, z), z); hm.root.rotation.y = h || 0;
  if (o.zombie) { hm.armL.rotation.x = -1.4; hm.armR.rotation.x = -1.3; hm.body.rotation.x = 0.2; }
  if (o.lie) hm.root.rotation.x = -Math.PI / 2, hm.root.position.y += 0.25;
  props.push(hm); return hm;
}
function clearProps() { for (const p of props) scene.remove(p.root); props.length = 0; }
const at = (p, dx, y, dz) => [p.x + dx, y, p.z + dz];
const CUTS = {
  intro() {
    const Y = PL.yard, M = PL.mosque, me = Player.pos;
    return [
      { from: at(Y, 70, 75, 60), to: at(Y, 25, 45, 30), look: at(Y, 0, 0, 0), dur: 5.5, text: 'Rayyan always wanted more. More money. More power. A stronger Velvet.' },
      { from: at(M, -62, 5, -8), to: at(M, -30, 3.5, -3), look: at(M, 0, 2, 0), dur: 6, text: 'He called it Velvet X. One taste and you never stop wanting. Three days later, Haram City stopped sleeping.',
        onStart: () => { for (let i = 0; i < 7; i++) prop(lookFor(i), M.x - 40 + i * 3.2, M.z - 4 + (i % 3) * 3, Math.PI / 2, { zombie: true }); } },
      { from: at(M, 34, 26, 30), to: at(M, 14, 10, 9), look: at(M, -6, 6, 0), dur: 5, text: "The only lights still on are at the masjid. That's where you found each other." },
      { from: [me.x + 4.5, me.y + 2.2, me.z + 4.5], to: [me.x + 2.6, me.y + 1.8, me.z + 2.6], look: [me.x, me.y + 1.5, me.z], dur: 4, fov: 44, text: 'One night. One crew. One city left to save.' },
    ];
  },
  clinic() {
    const C = PL.clinic;
    return [
      { from: at(C, 9, 3.2, -9), to: at(C, 5, 2.4, -5), look: at(C, 0, 1.4, 0), dur: 4.5, text: 'The clinic doors hang off their hinges. Dr. Saba is gone.' },
      { from: at(C, 1.8, 1.3, -1.8), to: at(C, 1.2, 1.0, -1.2), look: at(C, 0, 0.4, 0), dur: 4, fov: 38, text: 'A phone on the floor is still recording.' },
    ];
  },
  gate() {
    const Y = PL.yard;
    return [{ from: at(Y, -24, 4, 12), to: at(Y, -12, 3, 6), look: at(Y, 0, 1.5, 0), dur: 5, text: "Headlights cut through the dark. Muhammad pulls up in his dad's bakery van, flour still on his sleeves.",
      onStart: () => { prop(LOOKS.muhammad, Y.x + 2, Y.z - 1, -Math.PI / 2); } }];
  },
  rayyan() {
    const B = PL.boss;
    return [
      { from: at(B, 16, 6, 16), to: at(B, 8, 3, 9), look: at(B, 0, 1.5, 0), dur: 5, text: 'Rayyan waits in the yard. The mist bomb is chained to his wrist.',
        onStart: () => { prop({ ...LOOKS.rayyan, eye: '#c04dff' }, B.x, B.z, Math.PI / 4); for (let i = 0; i < 4; i++) prop(LOOKS.goon, B.x + Math.cos(i * 1.6) * 4, B.z + Math.sin(i * 1.6) * 4, Math.PI / 4); } },
      { from: at(B, 2.6, 1.9, 2.6), to: at(B, 1.9, 1.85, 1.9), look: at(B, 0, 1.75, 0), dur: 4.5, fov: 36, text: '"Look at you. The little crew from the masjid. Whoever owns the cure owns the city."' },
      { from: at(B, 1.9, 1.85, 1.9), to: at(B, 1.6, 1.8, 1.6), look: at(B, 0, 1.75, 0), dur: 3, fov: 32, text: '"Come and take it."' },
    ];
  },
  fall() {
    const B = Outbreak.boss ? Outbreak.boss.pos : PL.boss;
    return [{ from: [B.x + 3, 1.4, B.z + 3], to: [B.x + 2, 1.1, B.z + 2], look: [B.x, 0.6, B.z], dur: 5, fov: 40, text: 'Rayyan falls to his knees. His eyes flicker purple.',
      onStart: () => { prop(LOOKS.saba, B.x - 2.5, B.z + 1, Math.PI / 2); } }];
  },
  bitten() {
    const T = PL.tower;
    return [{ from: at(T, 14, 2.5, 18), to: at(T, 9, 2, 12), look: at(T, 4, 1.4, 6), dur: 5.5, text: "Muhammad catches up on foot, holding his arm. There's a bite under his sleeve.",
      onStart: () => { const m = prop(LOOKS.muhammad, T.x + 4, T.z + 6, Math.PI); m.armL.rotation.x = -0.8; } }];
  },
  mist() {
    const T = PL.tower;
    return [
      { from: at(T, 0, 3, 16), to: at(T, 0, 22, 14), look: at(T, 0, 30, 0), dur: 5, text: 'The mist bomb starts to hum. Muhammad climbs the ladder with it, one rung at a time.' },
      { from: at(T, 120, 90, 120), to: at(T, 80, 70, 70), look: at(T, 0, 20, 0), dur: 6.5, text: 'A wave of white mist rolls off the water tower and over every street in Haram City.',
        onStart: () => { setPhase('dawn'); for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, d = Math.random() * 40; G.fx && G.fx.emit('mist', T.x + Math.cos(a) * d, 30 + Math.random() * 10, T.z + Math.sin(a) * d, 1, 2, 6); } Sound.explode(); Sound.chime(); } },
      { from: at(T, 30, 3, 30), to: at(T, 22, 2.2, 22), look: at(T, 8, 1, 8), dur: 6, text: 'One by one, the infected fall... and stand back up as themselves.', onStart: () => Outbreak.cure() },
      { from: at(T, 4, 1.2, 9), to: at(T, 3, 1, 7.5), look: at(T, 2, 0.3, 6), dur: 4.5, fov: 40, text: 'Muhammad opens his eyes. The bite is just a bruise now.', onStart: () => { prop(LOOKS.muhammad, T.x + 2, T.z + 6, 0, { lie: true }); } },
      { from: at(T, -6, 1.8, 16), to: at(T, -4, 1.7, 12), look: at(T, 0, 1.5, 8), dur: 5, text: 'Across the park, an old baker is walking home.', onStart: () => { prop(LOOKS.karim, T.x - 1, T.z + 10, Math.PI); } },
    ];
  },
};

// ---- remote players ----
const remotes = {};
function remote(id) {
  let r = remotes[id];
  if (r) return r;
  const p = Net.players[id] || {};
  const h = makeHuman(LOOKS[p.look] || LOOKS.yusuf1); scene.add(h.root);
  const tag = document.createElement('div'); tag.className = 'ntag'; document.getElementById('bubbles').appendChild(tag);
  r = remotes[id] = { id, h, tag, pos: new THREE.Vector3(), tgt: null, heading: 0, car: null, carKey: '', jet: null, lastT: 0, look: p.look, gun: null, gunKind: '' };
  return r;
}
function dropRemote(id) {
  const r = remotes[id]; if (!r) return;
  scene.remove(r.h.root); r.tag.remove(); if (r.car) r.car.remove(); if (r.jet) scene.remove(r.jet.g); if (r.bombMesh) r.bombMesh.parent && r.bombMesh.parent.remove(r.bombMesh);
  delete remotes[id];
}
function bombMesh() {
  const g = new THREE.Group();
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 16), new THREE.MeshStandardMaterial({ color: '#e9efe9', metalness: 0.4, roughness: 0.35 }));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.12, 16), new THREE.MeshBasicMaterial({ color: '#7dffb0' }));
  g.add(c, band); return g;
}
// prayer poses, used for you and for teammates
function prayPose(h, p) {
  if (p < 0.25) { h.armL.rotation.x = h.armR.rotation.x = -0.9; h.armL.rotation.z = 0.35; h.armR.rotation.z = -0.35; h.body.rotation.x = 0; h.body.position.y = 0; }
  else if (p < 0.45) { h.armL.rotation.x = h.armR.rotation.x = -0.6; h.armL.rotation.z = h.armR.rotation.z = 0; h.body.rotation.x = 0.55; h.body.position.y = -0.1; }
  else if (p < 0.85) { h.body.rotation.x = 1.15; h.body.position.y = -0.62; h.legL.rotation.x = h.legR.rotation.x = 1.5; h.armL.rotation.x = h.armR.rotation.x = -1.2; }
  else { h.body.rotation.x = 0.1; h.body.position.y = -0.45; h.legL.rotation.x = h.legR.rotation.x = 1.5; h.armL.rotation.x = h.armR.rotation.x = -0.2; }
}

export const Crew = {
  active: false, step: -1, cur: null, startT: 0, marker: null, pings: [], typing: false, sendT: 0,
  init(sc) {
    scene = sc; G.remotes = remotes;
    this.marker = makeMarker(); this.pingMarkers = [makeMarker(), makeMarker(), makeMarker()]; this.bombMarker = makeMarker();
    G.crew = this;
    const inp = document.getElementById('chatIn');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.closeChat(true); } else if (e.key === 'Escape') { e.preventDefault(); this.closeChat(false); } });
    const q = document.getElementById('quick');
    QUICK.forEach((t) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { this.say(t, true); this.closeChat(false); }; q.appendChild(b); });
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
    Net.on('cut', (m) => this.playCut(m.id));
    Net.on('prog', (m) => { this.prog = m; });
    Net.on('fail', (m) => this.showFail(m.reason));
    Net.on('end', (m) => this.finish(m.secs));
    Net.on('here', (m) => { if (Net.isHost() && this.cur) this.cur.hereIds.add(m.f); });
    Net.on('z', (m) => Outbreak.onPacket(m));
    Net.on('zd', (m) => { if (Net.isHost()) Outbreak.hurtEnt(Outbreak.ents.get(m.id), m.d, m.kx, m.kz, m.f); });
    Net.on('zhit', (m) => { if (m.to === Net.id) Outbreak.hurtMe(m.d, { x: m.x, z: m.z }); });
    Net.on('revive', (m) => { if (m.to === Net.id) this.revive(m.x, m.z, this.nameOf(m.f)); else this.addChat('', `${this.nameOf(m.f)} made dua for ${this.nameOf(m.to)}. They're back up!`, 'sys'); });
    Net.on('revall', (m) => this.reviveAll(m));
    Net.on('bomb', (m) => this.setBomb(m));
    Net.on('take', (m) => { if (Net.isHost() && this.bomb && this.bomb.st === 'item') this.hostBomb({ st: 'held', by: m.f }); });
    Net.on('drop', (m) => { if (Net.isHost() && this.bomb && this.bomb.by === m.f) this.hostBomb({ st: 'item', x: m.x, z: m.z }); });
    Net.on('armed', () => { if (Net.isHost() && this.cur && this.cur.type === 'arm') this.stepDone(); });
    Outbreak.onKill = () => {};
    Outbreak.onBossDown = () => { if (this.cur && this.cur.type === 'boss') this.stepDone(); };
  },
  nameOf(id) { const p = Net.players[id]; return id === Net.id ? Net.name : p ? p.name : 'Someone'; },
  // ---- start ----
  begin(slot) {
    places();
    this.active = true; this.startT = Date.now(); G.crewMode = true;
    const n = Math.max(0, slot);
    const s = off(LM.mosque, 4 + (n % 3) * 1.5, -3 + n * 1.5);
    Player.setOutfit(Net.look); Player.teleport(s.x, s.z, Math.PI / 2);
    // everyone gets a car outside; any car seats five (driver + four)
    const spot = curb(1, 7, 'e', -16 + n * 8), v = new Vehicle(['suv', 'van', 'sedan', 'suv', 'van'][n % 5], ['#2f5d8a', '#c3162b', '#e0a526', '#2f7a4a', '#6b3fa0'][n % 5]);
    Actors.clearNear(spot.x, spot.z, 6); v.place(spot.x, spot.z, spot.h); v.owned = true; v.kind = 'parked'; G.ownedCar = v;
    // abandoned traffic becomes parked cars
    for (const t of Actors.traffic) if (t.alive && t.kind === 'traffic') { t.kind = 'parked'; t.ai = null; t.vx = t.vz = t.speed = 0; }
    Outbreak.start();
    HUD.setChapter('CREW · Velvet Outbreak');
    this.crewPanel = document.getElementById('crewPanel'); this.crewPanel.classList.remove('hide');
    document.getElementById('chatBox').classList.remove('hide');
    G.onKO = () => this.goDown();
    G.onBusted = () => {};
    Player.rideUpdate = (dt) => this.rideUpdate(dt);
    this.addChat('', 'T or Enter to chat · X to ping · Tab to change camera · 1-3 weapons · R reload', 'sys');
    if (Net.isHost()) setTimeout(() => this.runStep(0), 1500);
  },
  // ================= host: story flow =================
  async runStep(i, o = {}) {
    if (!Net.isHost()) return;
    if (i >= STEPS.length) { const secs = Math.round((Date.now() - this.startT) / 1000); Net.send('end', { secs }); this.finish(secs); return; }
    const st = STEPS[i];
    this.step = i;
    if (st.cut && !o.noCut) { Net.send('cut', { id: st.cut }); await this.playCut(st.cut); }
    const n = Net.list().length || 1, where = PL[st.where];
    const msg = { force: true, i, title: st.title, phase: st.phase, text: st.text, type: st.type, mark: where && st.type !== 'horde' && st.type !== 'boss' ? { x: where.x, z: where.z, r: st.r || 8 } : null, need: st.need ? st.need(n) : 0, time: st.time || 0 };
    Net.send('obj', msg); this.applyObj(msg);
    const d = st.dir && { ...st.dir, at: st.dir.at ? PL[st.dir.at] : null };
    Outbreak.setDirector(d); Outbreak.paused = false;
    if (st.type === 'boss') Outbreak.spawnBoss(PL.boss, 2 + 2 * n);
    if (st.type === 'carry') this.hostBomb({ st: 'item', x: PL.boss.x + 2, z: PL.boss.z });
    if (st.radio) setTimeout(() => { if (this.step === i) { Net.send('radio', { lines: st.radio }); this.radio(st.radio); } }, 1200);
  },
  async stepDone() {
    if (!this.cur || this.cur.done) return;
    this.cur.done = true; const st = STEPS[this.step], i = this.step;
    Sound.win(); HUD.banner('MISSION COMPLETE', st.title, false, 2400);
    Outbreak.setDirector(null);
    await sleep(1800);
    if (st.endCut) { Net.send('cut', { id: st.endCut }); await this.playCut(st.endCut); }
    if (st.after) { Net.send('radio', { lines: st.after }); this.radio(st.after); await sleep(talkMs(st.after) + 600); }
    this.runStep(i + 1);
  },
  async playCut(id) {
    const f = CUTS[id]; if (!f) return;
    Outbreak.paused = true;
    if (Player.car && id !== 'mist') { /* stay in the car */ }
    try { await Promise.race([cutscene(f()), sleep(40000)]); } finally { clearProps(); Outbreak.paused = false; }
  },
  hostFail(reason) {
    if (!this.cur || this.cur.failed || this.cur.done) return;
    this.cur.failed = true; Net.send('fail', { reason }); this.showFail(reason);
    const i = this.step, st = STEPS[i], cp = PL[st.where] || PL.mosque;
    setTimeout(() => {
      Outbreak.clearEnts();
      const m = { x: cp.x + 6, z: cp.z + 6 };
      Net.send('revall', m); this.reviveAll(m);
      this.runStep(i, { noCut: true });
    }, 4000);
  },
  showFail(reason) { HUD.banner('THE CREW WENT DOWN', reason + ' Trying again…', true, 3500); Sound.fail(); },
  // ================= everyone: current objective =================
  applyObj(m) {
    if (this.cur && m.i === this.step && !m.force) return;
    this.lastObj = m;
    this.marker.hide(); G.objective = null; HUD.setTimer(null);
    this.step = m.i; this.prog = null;
    this.cur = { ...m, t: 0, hereIds: new Set(), k0: Outbreak.kills, held: 0, arm: 0, done: false, failed: false };
    setPhase(m.phase);
    HUD.setChapter(`CREW · ${m.i + 1}/${STEPS.length} · ${m.title}`); HUD.card(`VELVET OUTBREAK · PART ${m.i + 1}`, m.title, '');
    HUD.setObjective(m.text);
    if (m.mark) { this.marker.set(m.mark.x, m.mark.z, m.type === 'arm' ? 2.6 : m.mark.r, m.type === 'hold' ? '#ff4a5a' : '#ffd23f'); G.objective = m.mark; }
    Outbreak.padOn = m.type === 'arm';
    if (m.type === 'carry' && !this.van) {
      const s = off(PL.yard, -10, 0); Actors.clearNear(s.x, s.z, 8);
      const v = new Vehicle('van', VAN_COL); v.place(s.x, s.z, Math.PI / 2); v.kind = 'parked'; v.storyAllow = true; this.van = v;
    }
    if (m.type === 'hold' && !this.muhammad) { const p = off(PL.yard, 1.5, -2); this.muhammad = spawnNPC('muhammad', { ...p, h: Math.PI }, 'Muhammad'); this.muhammad.noTurn = true; }
    if (m.type !== 'hold' && this.muhammad && m.type !== 'boss') { this.muhammad.remove(); this.muhammad = null; }
  },
  // ================= bomb =================
  hostBomb(b) { this.bomb = b; Net.send('bomb', b); this.setBomb(b); },
  setBomb(b) {
    this.bomb = b;
    if (!this.bombItem) { this.bombItem = bombMesh(); this.bombItem.scale.setScalar(1.4); scene.add(this.bombItem); }
    this.bombItem.visible = b.st === 'item';
    if (b.st === 'item') { this.bombItem.position.set(b.x, groundY(b.x, b.z) + 0.6, b.z); this.bombMarker.set(b.x, b.z, 1.4, '#7dffb0'); }
    else this.bombMarker.hide();
    if (b.st === 'held') this.addChat('', `${this.nameOf(b.by)} has the mist bomb`, 'sys');
    // who wears it on their back
    if (!this.myBomb) { this.myBomb = bombMesh(); this.myBomb.position.set(0, 1.25, -0.28); this.myBomb.rotation.x = 0.15; }
    const holder = b.st === 'held' ? b.by : null;
    if (this.myBomb.parent) this.myBomb.parent.remove(this.myBomb);
    if (holder === Net.id) Player.human.body.add(this.myBomb);
    else if (holder && remotes[holder]) remotes[holder].h.body.add(this.myBomb);
  },
  carrying() { return this.bomb && this.bomb.st === 'held' && this.bomb.by === Net.id; },
  // ================= down, dua and revive =================
  goDown() {
    if (Outbreak.downed) return;
    if (Player.car) Player.leaveCar(); if (Player.rideCar) this.exitRide();
    Outbreak.downed = true; G.downed = true; Fight.hp = 0; Outbreak.dropAll();
    if (this.carrying()) { Net.send('drop', { x: Player.pos.x, z: Player.pos.z }); if (Net.isHost()) this.hostBomb({ st: 'item', x: Player.pos.x, z: Player.pos.z }); }
    Player.human.root.rotation.x = -Math.PI / 2; Player.human.root.position.y = 0.25;
    document.getElementById('downed').classList.remove('hide');
    Sound.fail(); HUD.toast("You're down. A teammate can make dua for you at a prayer mat.", 'bad');
  },
  revive(x, z, by) {
    Outbreak.downed = false; G.downed = false; Fight.hp = 60;
    Player.human.root.rotation.x = 0; Player.human.root.position.y = 0;
    if (x !== undefined && !pointBlocked(x, z, 0.4)) Player.teleport(x, z, Player.heading);
    Outbreak.give('pistol', 24); Outbreak.equip('pistol');
    document.getElementById('downed').classList.add('hide');
    HUD.banner('BACK ON YOUR FEET', by ? `${by} made dua for you` : 'The crew regroups', false, 2600); Sound.chime();
  },
  reviveAll(m) {
    if (Outbreak.downed) this.revive(m.x + Math.random() * 3, m.z + Math.random() * 3);
    else { Fight.hp = Math.max(Fight.hp, 60); }
    if (!Outbreak.inv.pistol) Outbreak.give('pistol', 24);
  },
  updatePrayer(dt) {
    G.praying = false;
    if (Outbreak.downed || Player.car || Player.rideCar || G.lock || G.cutCam) { this.prayT = 0; return; }
    const down = Object.values(remotes).filter((r) => r.tgt && r.tgt.dn);
    if (!down.length) { this.prayT = 0; return; }
    const { m, d } = Outbreak.nearestMat(Player.pos.x, Player.pos.z);
    if (!m || d > 1.9) { this.prayT = 0; return; }
    const who = down[0], name = this.nameOf(who.id);
    const holding = key('KeyE') || G.tbtn.use;
    if (!holding) { this.prayT = 0; HUD.prompt(`Hold E · Make dua for ${name}`); return; }
    this.prayT = (this.prayT || 0) + dt; G.praying = true;
    const p = Math.min(1, this.prayT / 5);
    HUD.prompt(`Making dua for ${name} · ${Math.round(p * 100)}%`);
    Player.heading = Math.atan2(m.x - Player.pos.x, m.z - Player.pos.z) + Math.PI; prayPose(Player.human, p);
    if (p >= 1) {
      this.prayT = 0; Sound.chime();
      Net.send('revive', { to: who.id, x: +(m.x + 1.4).toFixed(1), z: +(m.z + 0.8).toFixed(1) });
      this.addChat('', `You made dua for ${name}. They're back up!`, 'sys');
      who.tgt.dn = 0;
    }
  },
  // ================= riding as a passenger =================
  updateRideOffer() {
    if (Player.car || Player.rideCar || Outbreak.downed || G.lock) return false;
    for (const r of Object.values(remotes)) {
      if (!r.car || !r.tgt || r.tgt.rd) continue;
      if (hyp(r.car.pos.x, r.car.pos.z, Player.pos.x, Player.pos.z) < 3.8 && Math.abs(r.car.speed) < 4) {
        const riders = Object.values(remotes).filter((o) => o.tgt && o.tgt.rd === r.id).length;
        if (riders >= 4) { HUD.prompt(`${this.nameOf(r.id)}'s car is full`); return true; }
        HUD.prompt(`E · Ride with ${this.nameOf(r.id)}`);
        if (hit('KeyE')) { Player.rideCar = r.car; Player.rideId = r.id; Player.rideSeat = SEATS[riders]; Player.vx = Player.vz = 0; Sound.blip && Sound.blip(); }
        return true;
      }
    }
    return false;
  },
  rideUpdate(dt) {
    const r = remotes[Player.rideId];
    if (!r || !r.car || r.car !== Player.rideCar || Outbreak.downed) { this.exitRide(); return; }
    const c = r.car, s = Player.rideSeat || SEATS[0], rx = c.fz, rz = -c.fx;
    Player.pos.set(c.pos.x + rx * s[0] + c.fx * s[1], c.y, c.pos.z + rz * s[0] + c.fz * s[1]);
    Player.root.position.copy(Player.pos); Player.speed = Math.abs(c.speed);
    HUD.prompt(Math.abs(c.speed) < 3 ? 'E · Get out' : null);
    if (hit('KeyE') && Math.abs(c.speed) < 3 && !G.lock) this.exitRide();
  },
  exitRide() {
    const c = Player.rideCar; Player.rideCar = null; Player.rideId = null;
    if (c) { const lx = Math.cos(c.heading), lz = -Math.sin(c.heading); let x = c.pos.x + lx * 2.2, z = c.pos.z + lz * 2.2; if (pointBlocked(x, z, 0.4)) { x = c.pos.x - lx * 2.2; z = c.pos.z - lz * 2.2; } Player.teleport(x, z, c.heading); }
  },
  // ================= every frame =================
  update(dt) {
    if (!this.active) return;
    this.sendState(dt);
    this.updateRemotes(dt);
    this.marker.update && this.marker.update(); this.bombMarker.update && this.bombMarker.update();
    for (const pm of this.pingMarkers) { if (pm.until && G.t > pm.until) { pm.hide(); pm.until = 0; } else if (pm.until) pm.update && pm.update(); }
    if (this.bombItem && this.bombItem.visible) this.bombItem.rotation.y += dt * 2;
    this.updateChatInput();
    this.updateCrewPanel(dt);
    if (Outbreak.downed) { Player.human.root.rotation.x = -Math.PI / 2; Player.human.root.position.y = 0.25; }
    let prompted = false;
    if (!G.cutCam) { this.updatePrayer(dt); prompted = G.praying || this.prayT > 0; if (!prompted) prompted = this.updateRideOffer(); }
    const c = this.cur; if (!c || c.done || c.failed) return;
    c.t += dt;
    const host = Net.isHost(), n = Net.list().length || 1, me = Player.car ? Player.car.pos : Player.pos;
    const alive = (Outbreak.downed ? 0 : 1) + Object.values(remotes).filter((r) => r.tgt && !r.tgt.dn).length;
    // the whole crew down
    if (host) { if (alive === 0) { c.allDown = (c.allDown || 0) + dt; if (c.allDown > 2) this.hostFail('The whole crew is down.'); } else c.allDown = 0; }
    const sendProg = (p) => { this.progT = (this.progT || 0) - dt; if (this.progT <= 0 || p.done) { this.progT = 0.4; Net.send('prog', p); } this.prog = p; };
    if (c.type === 'horde') {
      if (host) { const k = Outbreak.kills - c.k0; sendProg({ n: k, need: c.need }); if (k >= c.need) this.stepDone(); }
      const p = this.prog; HUD.setObjective(`${c.text} · ${p ? Math.min(p.n, p.need) : 0}/${c.need}`);
    } else if (c.type === 'reach') {
      const inside = hyp(me.x, me.z, c.mark.x, c.mark.z) < c.mark.r * (Player.car ? 1.6 : 1) && !Outbreak.downed;
      if (inside && !c.sentHere) { c.sentHere = true; Net.send('here', {}); if (host) c.hereIds.add(Net.id); }
      if (host && c.hereIds.size > 0) this.stepDone();
      HUD.setObjective(`${c.text} · ${Math.round(hyp(me.x, me.z, c.mark.x, c.mark.z))} m`);
    } else if (c.type === 'hold') {
      if (host) {
        const inZone = (p) => hyp(p.x, p.z, c.mark.x, c.mark.z) < c.mark.r;
        const any = (!Outbreak.downed && inZone(me)) || Object.values(remotes).some((r) => r.tgt && !r.tgt.dn && inZone(r.pos));
        if (any) c.held += dt;
        sendProg({ n: Math.floor(c.held), need: c.time, away: !any });
        if (c.held >= c.time) this.stepDone();
      }
      const p = this.prog, left = p ? Math.max(0, p.need - p.n) : c.time;
      HUD.setObjective(`${c.text} · ${left}s${p && p.away ? ' · get back to the gate!' : ''}`);
    } else if (c.type === 'boss') {
      HUD.setObjective(c.text);
    } else if (c.type === 'carry') {
      const b = this.bomb;
      if (b && b.st === 'item' && !Outbreak.downed && !Player.car && !Player.rideCar && hyp(Player.pos.x, Player.pos.z, b.x, b.z) < 1.8) {
        if (!prompted) HUD.prompt('E · Pick up the mist bomb');
        if (hit('KeyE')) { if (host) this.hostBomb({ st: 'held', by: Net.id }); else Net.send('take', {}); }
      }
      if (host && b && b.st === 'held') {
        const hp = b.by === Net.id ? me : remotes[b.by] && remotes[b.by].pos;
        if (hp && hyp(hp.x, hp.z, c.mark.x, c.mark.z) < c.mark.r) this.stepDone();
      }
      const who = b && b.st === 'held' ? (b.by === Net.id ? 'You have the bomb' : `${this.nameOf(b.by)} has the bomb`) : 'The bomb is on the ground';
      HUD.setObjective(`${c.text} · ${who}`);
      G.objective = b && b.st === 'item' ? { x: b.x, z: b.z } : c.mark;
    } else if (c.type === 'arm') {
      const near = !Outbreak.downed && !Player.car && hyp(Player.pos.x, Player.pos.z, c.mark.x, c.mark.z) < c.mark.r;
      if (near && (key('KeyE') || G.tbtn.use) && !G.lock) {
        c.arm = Math.min(1, c.arm + dt / c.time); G.praying = false; HUD.prompt(`Arming the mist bomb · ${Math.round(c.arm * 100)}%`);
        Player.human.armL.rotation.x = Player.human.armR.rotation.x = -1.1; Player.human.body.rotation.x = 0.5;
        if (c.arm >= 1 && !c.sentArm) { c.sentArm = true; if (host) this.stepDone(); else Net.send('armed', {}); }
      } else if (near && !prompted) HUD.prompt('Hold E · Arm the mist bomb');
      const others = Object.values(remotes).filter((r) => r.tgt && r.tgt.ar > 0).map((r) => `${this.nameOf(r.id)} ${Math.round(r.tgt.ar * 100)}%`);
      HUD.setObjective(`${c.text}${c.arm > 0 ? ` · you ${Math.round(c.arm * 100)}%` : ''}${others.length ? ' · ' + others.join(', ') : ''}`);
    }
  },
  sendState(dt) {
    this.sendT -= dt; if (this.sendT > 0) return; this.sendT = 0.1;
    const Pl = Player, c = Pl.car, j = Pl.plane, src = j ? j.pos : c ? c.pos : Pl.pos, m = { x: +src.x.toFixed(2), y: +(j || c ? 0 : Pl.pos.y).toFixed(2), z: +src.z.toFixed(2), h: +Pl.heading.toFixed(3), sp: +Pl.speed.toFixed(1), jy: +Pl.jy.toFixed(2), mv: Fight.move ? Fight.move.type : Fight.roll ? 'roll' : '' };
    if (c) m.c = { ty: c.type, co: c.color, h: +c.heading.toFixed(3), s: +c.speed.toFixed(1), w: c.wreck ? 1 : 0 };
    if (j) m.j = { y: +j.yaw.toFixed(3), p: +j.pitch.toFixed(3), r: +j.roll.toFixed(3), py: +j.pos.y.toFixed(1) };
    m.hp = Math.max(0, Math.round(Fight.hp)); if (Outbreak.downed) m.dn = 1;
    if (G.armed && Outbreak.cur) m.wp = Outbreak.cur;
    if (Pl.rideCar) m.rd = Pl.rideId;
    if (G.praying) m.pr = +Math.min(1, (this.prayT || 0) / 5).toFixed(2);
    if (this.cur && this.cur.arm > 0 && !this.cur.done) m.ar = +this.cur.arm.toFixed(2);
    Net.send('s', m);
  },
  updateRemotes(dt) {
    const cam = G.camera, v = this._v || (this._v = new THREE.Vector3()), W = innerWidth, H = innerHeight;
    for (const id of Object.keys(remotes)) if (!Net.players[id]) dropRemote(id);
    G.crewDots = Object.values(remotes).filter((r) => r.tgt).map((r) => r.pos);
    for (const r of Object.values(remotes)) {
      const m = r.tgt; if (!m) continue;
      // a teammate changed skin: rebuild their model
      const pl = Net.players[r.id];
      if (pl && pl.look && pl.look !== r.look && LOOKS[pl.look]) {
        const old = r.h; scene.remove(old.root); old.root.traverse((o) => { if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose(); });
        r.h = makeHuman(LOOKS[pl.look]); scene.add(r.h.root); r.look = pl.look; r.gun = null; r.gunKind = '';
        if (this.myBomb && this.bomb && this.bomb.st === 'held' && this.bomb.by === r.id) this.setBomb(this.bomb);
      }
      const first = r.pos.lengthSq() === 0;
      r.pos.set(first ? m.x : damp(r.pos.x, m.x, 12, dt), first ? m.y : damp(r.pos.y, m.y, 12, dt), first ? m.z : damp(r.pos.z, m.z, 12, dt));
      // car
      const key = m.c ? m.c.ty + m.c.co : '';
      if (key !== r.carKey) { if (r.car) { r.car.remove(); r.car = null; } if (m.c) { r.car = new Vehicle(m.c.ty, m.c.co); r.car.kind = 'racer'; r.car.story = true; r.car.remote = true; r.car.place(m.x, m.z, m.c.h); } r.carKey = key; }
      if (r.car) { const cv = r.car; cv.pos.x = r.pos.x; cv.pos.z = r.pos.z; cv.heading = dampAngle(cv.heading, m.c.h, 12, dt); cv.speed = m.c.s; cv.vx = Math.sin(cv.heading) * m.c.s; cv.vz = Math.cos(cv.heading) * m.c.s; cv.sync(dt); }
      // someone is driving Muhammad's van: our parked copy goes away
      if (m.c && m.c.co === VAN_COL && this.van && Player.car !== this.van) { this.van.remove(); this.van = null; }
      // jet
      if (m.j && !r.jet) { r.jet = buildJet(); scene.add(r.jet.g); }
      if (!m.j && r.jet) { scene.remove(r.jet.g); r.jet = null; }
      if (r.jet) { const g = r.jet.g; g.position.set(r.pos.x, m.j.py, r.pos.z); g.rotation.order = 'YXZ'; g.rotation.set(-m.j.p, m.j.y, -m.j.r); }
      // their gun
      const wk = m.wp && !m.dn ? m.wp : '';
      if (wk !== r.gunKind) {
        if (r.gun) r.h.armR.remove(r.gun); r.gun = null; r.gunKind = wk;
        if (wk) { r.gun = Outbreak.gunFor ? Outbreak.gunFor(wk) : null; if (r.gun) { r.gun.position.set(0, -0.56, 0.08); r.gun.rotation.x = -Math.PI / 2; r.h.armR.add(r.gun); } }
      }
      // body
      r.h.root.visible = !m.c && !m.j && !m.rd;
      if (r.h.root.visible) {
        r.heading = dampAngle(r.heading, m.h, 14, dt);
        r.h.root.position.set(r.pos.x, r.pos.y + (m.jy || 0) + (m.dn ? 0.25 : 0), r.pos.z); r.h.root.rotation.y = r.heading;
        r.h.root.rotation.x = m.dn ? -Math.PI / 2 : 0;
        r.h.anim(m.jy > 0 || m.dn ? 0 : m.sp, dt);
        r.h.body.position.y = 0; r.h.armL.rotation.z = 0.08; r.h.armR.rotation.z = -0.08;
        if (m.pr) prayPose(r.h, m.pr);
        else if (m.mv === 'jab' || m.mv === 'cross' || m.mv === 'upper') { r.h.armR.rotation.x = -1.6; r.h.armL.rotation.x = -0.9; }
        else if (m.mv === 'kick' || m.mv === 'flykick') r.h.legR.rotation.x = -1.4;
        else if (m.mv === 'roll') r.h.body.rotation.x = (G.t * 12) % (Math.PI * 2);
        else { r.h.body.rotation.x = 0; if (wk) { r.h.armR.rotation.x = -1.45; r.h.armL.rotation.x = -1.2; } }
      }
      // name tag (with health, or DOWN)
      const p = Net.players[r.id] || {}; const ty = (m.j ? m.j.py + 5 : r.pos.y + (m.c || m.rd ? 2.6 : m.dn ? 1 : 2.3));
      v.set(r.pos.x, ty, r.pos.z).project(cam);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      r.bubT = Math.max(0, (r.bubT || 0) - dt);
      r.tag.style.display = vis && !(r.bubT > 0) ? '' : 'none';
      if (vis) { r.tag.style.left = ((v.x + 1) / 2 * W).toFixed(0) + 'px'; r.tag.style.top = ((1 - v.y) / 2 * H).toFixed(0) + 'px'; }
      const label = (p.name || '?') + (p.id === Net.hostId() ? ' ★' : '') + (m.dn ? ' · DOWN' : m.hp !== undefined ? ` · ${m.hp}` : '');
      if (r.tag.textContent !== label) { r.tag.textContent = label; r.tag.classList.toggle('dn', !!m.dn); }
    }
  },
  onPlayersChanged() {
    if (!this.active) return;
    const wasHost = this._wasHost, nowHost = Net.isHost();
    if (nowHost && wasHost === false) { this.addChat('', 'You are now the host.', 'sys'); Outbreak.clearEnts(); this.runStep(Math.max(0, this.step), { noCut: true }); }
    this._wasHost = nowHost;
    const ids = Net.list().map((p) => p.id), seen = this.seen || (this.seen = new Set(ids));
    for (const id of ids) if (!seen.has(id)) {
      seen.add(id); this.addChat('', `${this.nameOf(id)} joined the crew`, 'sys');
      if (nowHost) { Net.send('start', { to: id, slot: ids.indexOf(id) }); setTimeout(() => { if (this.lastObj) Net.send('obj', { ...this.lastObj, force: false }); if (this.bomb) Net.send('bomb', this.bomb); }, 2500); }
    }
    for (const id of [...seen]) if (!ids.includes(id)) { seen.delete(id); this.addChat('', 'A crewmate left', 'sys'); if (nowHost && this.bomb && this.bomb.by === id) { const r = remotes[id]; this.hostBomb({ st: 'item', x: r ? r.pos.x : PL.boss.x, z: r ? r.pos.z : PL.boss.z }); } }
  },
  // ---- crew radio ----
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
    this.panelT = (this.panelT || 0) - dt; if (this.panelT > 0) return; this.panelT = 0.4;
    const me = Player.car ? Player.car.pos : Player.pos, rows = Net.list().map((p) => {
      const r = remotes[p.id], mine = p.id === Net.id, t = r && r.tgt;
      const hp = mine ? Math.round(Fight.hp) : t ? t.hp : null, dn = mine ? Outbreak.downed : t && t.dn;
      const rp = r && (r.car ? r.car.pos : r.pos), what = dn ? 'DOWN' : mine ? 'you' : t ? (t.rd ? 'riding' : t.c ? 'driving' : 'on foot') + ` · ${Math.round(hyp(rp.x, rp.z, me.x, me.z))} m` : 'connecting…';
      return `<div class="cr${dn ? ' dn' : ''}"><i style="background:${lookColor(p.look)}"></i><b>${esc(p.name)}${p.id === Net.hostId() ? ' ★' : ''}</b><span>${what}</span>${hp !== null && !dn ? `<em><u style="width:${hp}%"></u></em>` : ''}</div>`;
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
    if (this.typing) return;
    if (G.mode !== 'play' || G.paused || G.cutCam) return;
    if (hit('KeyT', 'Enter') && !G.lock) { this.openChat(); return; }
    if (hit('KeyX') && !G.lock) this.pingAhead();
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
    this.addChat('', `${who} pinged the map`, 'sys'); Sound.tone(1500, 0.12, 'sine', 0.05); Sound.tone(1900, 0.12, 'sine', 0.05, 0.1);
  },
  // ---- the end ----
  finish(secs) {
    this.marker.hide(); G.objective = null; this.cur = null; Outbreak.setDirector(null);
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
export function lookColor(k) { const L = LOOKS[k] || {}; return L.jacket || L.hood || L.top || '#888'; }
export { esc };
