import { G, THREE, hyp, clamp, damp, dampAngle, angDiff, hit, key, rand, pick, rng, resolveCircle, pointBlocked, rayHit, mat, canvasTex } from './core.js';
import { makeHuman, LOOKS, lieDown, getUp } from './actors.js';
import { bc, groundY, surfY, roadPos, N, HALF } from './world.js';
import { Interiors, SITE } from './interiors.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Fight } from './fight.js';
import { Net } from './net.js';
import { gunMesh, crateMesh, lootIcon, lootBeam, arm, disarm, recoil, muzzlePos } from './gear.js';

// ---------- Velvet Outbreak: zombies, guns, pickups, prayer mats and the water tower ----------
// The host simulates every infected person and sends their positions ~10 times a second.
// Everyone renders them, shoots them locally and tells the host about hits.
// Infected are still people: they get knocked down, never killed, and the mist cures them at the end.
let scene;
const $ = (id) => document.getElementById(id);
export const TOWER = { x: -40, z: -200 };

// ---- looks ----
const sick = (base, o = {}) => ({ ...base, skin: o.skin || pick(['#8a9a78', '#7d8f6e', '#97a083', '#86917a']), eye: '#c04dff', sclera: '#d6cf9e', angry: true, glasses: false, pack: null, ...o });
const ZLOOKS = [
  sick(LOOKS.tariq), sick(LOOKS.omar, { kufi: '#8c877c' }), sick(LOOKS.fatima), sick(LOOKS.goon, { top: '#3b3f45' }),
  sick(LOOKS.zaid, { top: '#9a9a94' }), sick(LOOKS.leila), sick(LOOKS.karim, { skin: '#8f9c7c' }),
];
export const KIND = { GOON: 7, RAYYAN: 8, KARIM: 6 };
export const lookFor = (k) => (k === KIND.GOON ? LOOKS.goon : k === KIND.RAYYAN ? { ...LOOKS.rayyan, eye: '#c04dff' } : ZLOOKS[k % ZLOOKS.length]);
const CURED = ['tariq', 'omar', 'fatima', 'zaid', 'leila', 'imam', 'karim'];

// ---- weapons ----
export const GUNS = {
  pistol: { name: 'Pistol', mag: 12, dmg: 1, rate: 0.24, spread: 0.01, range: 75, pellets: 1, max: 96, reload: 1.1, slot: 1 },
  shotgun: { name: 'Shotgun', mag: 6, dmg: 0.7, rate: 0.85, spread: 0.075, range: 26, pellets: 7, max: 36, reload: 1.9, slot: 2 },
  rifle: { name: 'Carbine', mag: 30, dmg: 0.75, rate: 0.1, spread: 0.022, range: 95, pellets: 1, max: 180, reload: 1.6, slot: 3, auto: true },
  sniper: { name: 'Hunting rifle', mag: 5, dmg: 4, rate: 1.05, spread: 0.0015, range: 240, pellets: 1, max: 40, reload: 2.4, slot: 5, scope: true },
};
const ORDER = ['pistol', 'shotgun', 'rifle', 'sniper'];
export const NADE_MAX = 4;
// a cricket bat: swings hit harder and reach further than fists
export function batMesh(s = 1) {
  const g = new THREE.Group(), wood = mat('#d9b47a', { roughness: 0.6 }), grip = mat('#2b2b2b', { roughness: 0.9 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11 * s, 0.55 * s, 0.04 * s), wood); blade.position.y = -0.42 * s; g.add(blade);
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.018 * s, 0.02 * s, 0.3 * s, 8), grip); h.position.y = -0.05 * s; g.add(h);
  g.traverse((o) => { o.castShadow = true; }); return g;
}
export function nadeMesh(s = 1) {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s, 10, 8), mat('#3d4a2c', { roughness: 0.55, metalness: 0.3 }));
  body.scale.y = 1.2; g.add(body);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.025 * s, 0.03 * s, 0.05 * s, 8), mat('#9a9a94', { metalness: 0.7, roughness: 0.3 })); top.position.y = 0.09 * s; g.add(top);
  const pin = new THREE.Mesh(new THREE.TorusGeometry(0.025 * s, 0.006 * s, 4, 10), mat('#c9ccd1', { metalness: 0.8 })); pin.position.set(0.03 * s, 0.1 * s, 0); g.add(pin);
  return g;
}
export const Outbreak = {
  on: false, ents: new Map(), nextId: 1, inv: {}, cur: null, cd: 0, reloadT: 0, downed: false, spawnT: 0, dir: null, kills: 0,
  pickups: [], mats: [], bomb: null, sendT: 0, lastPacket: 0, nades: 1, bat: false, flying: [],
  init(sc) {
    scene = sc; G.outbreakApi = this;
    // tracers
    this.tracers = [];
    const tm = new THREE.LineBasicMaterial({ color: '#ffe7a8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 8; i++) { const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]); const l = new THREE.Line(geo, tm.clone()); l.frustumCulled = false; l.visible = false; scene.add(l); this.tracers.push({ l, t: 0 }); }
    this.ti = 0;
    this.heldGun = null;
  },
  gunFor(k) { return gunMesh(k); },
  // ================= setup =================
  start() {
    this.on = true; G.outbreak = true; G.noRegen = true; document.body.classList.add('outbreak');
    this.buildTower(); this.buildPickups();
    this.give('pistol', 36);
    ['wpn', 'hpBar', 'xhair'].forEach((id) => $(id).classList.remove('hide'));
    this.updateWeaponHud();
  },
  // the water tower in the central park
  buildTower() {
    if (this.tower) return;
    const g = new THREE.Group(), steel = mat('#8f969b', { roughness: 0.55, metalness: 0.5 }), tank = mat('#d9dcd6', { roughness: 0.5, metalness: 0.3 });
    const y0 = groundY(TOWER.x, TOWER.z);
    for (const [x, z] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 30, 8), steel); leg.position.set(x * 0.85, 15, z * 0.85); leg.rotation.set(z * 0.012, 0, -x * 0.012); leg.castShadow = true; g.add(leg);
    }
    for (const h of [8, 16, 24]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(6.1, 0.15, 6, 4), steel); ring.rotation.set(Math.PI / 2, 0, Math.PI / 4); ring.position.y = h; g.add(ring); }
    const body = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 9, 28), tank); body.position.y = 34.5; body.castShadow = true; g.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.6, 4, 28), mat('#a43a32', { roughness: 0.6 })); roof.position.y = 41; g.add(roof);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(8.05, 8.05, 2.4, 28, 1, true), new THREE.MeshStandardMaterial({ map: canvasTex(1024, 64, (c, w, h) => { c.fillStyle = '#c41d31'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 44px Anton, Impact, sans-serif'; c.textBaseline = 'middle'; for (let i = 0; i < 2; i++) c.fillText('HARAM CITY', i * 512 + 120, h / 2 + 2); }) }));
    band.position.y = 35; g.add(band);
    const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.6, 30, 0.1), steel); ladder.position.set(0, 15, 5.2); g.add(ladder);
    g.position.set(TOWER.x, y0, TOWER.z); scene.add(g); this.tower = g;
    // a glowing pad where the bomb gets armed
    const pad = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.6, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#7dffb0', transparent: true, opacity: 0.0, depthWrite: false }));
    pad.position.set(TOWER.x, y0 + 0.06, TOWER.z); scene.add(pad); this.pad = pad;
  },
  // weapons, ammo, medkits and prayer mats in the same places for everyone
  buildPickups() {
    if (this.pickups.length) return;
    const r = rng(786), icons = [];
    const ringMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    const rings = {};
    const make = (type, x, z, y = groundY(x, z)) => {
      const g = new THREE.Group(), gun = !(type === 'med' || type === 'ammo');
      const col = type === 'med' ? '#5dff8f' : type === 'ammo' ? '#ffd23f' : type === 'nade' ? '#ff5d3d' : type === 'bat' ? '#e0c080' : '#ff8a3d';
      // ammo cans and med kits sit on the pavement; guns float over an open case
      const base = crateMesh(gun ? 'case' : type); base.rotation.y = r() * Math.PI * 2; g.add(base);
      let item = base;
      if (gun) { item = type === 'nade' ? nadeMesh(2.4) : type === 'bat' ? batMesh(1.3) : gunMesh(type, 1.6); item.position.y = type === 'bat' ? 1.15 : 0.75; g.add(item); }
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 40).rotateX(-Math.PI / 2), rings[col] || (rings[col] = ringMat(col))); ring.position.y = 0.04; g.add(ring);
      g.add(lootBeam(col, 4.5));
      const icon = lootIcon(type, col); icon.position.y = 2.1; g.add(icon);
      g.position.set(x, y, z); scene.add(g);
      const p = { type, x, z, y, g, item, gun, iconS: icon, back: 0, icon: { x, z, c: col, r: 2.6 } };
      this.pickups.push(p); icons.push(p.icon);
    };
    const types = ['pistol', 'shotgun', 'shotgun', 'rifle', 'rifle', 'ammo', 'ammo', 'ammo', 'ammo', 'med', 'med', 'med', 'nade', 'nade', 'bat'];
    for (let i = 3; i <= N - 3; i++) for (let j = 3; j <= N - 3; j++) {
      if (r() > 0.42) continue;
      const sx = r() < 0.5 ? -1 : 1, sz = r() < 0.5 ? -1 : 1, x = roadPos(i) + sx * 10.6, z = roadPos(j) + sz * 10.6;
      if (pointBlocked(x, z, 0.6)) continue;
      make(types[Math.floor(r() * types.length)], x, z);
    }
    // inside the buildings: something on every floor, so going in is worth it
    for (const st of Interiors.list) for (let f = 0; f < st.floors; f++) {
      const sp = st.spawns[f] || []; if (!sp.length) continue;
      const a = sp[Math.floor(r() * sp.length)], b = sp[Math.floor(r() * sp.length)];
      make(pick(['ammo', 'med', 'nade', 'ammo', 'shotgun', 'rifle']), a.x, a.z, a.y);
      if (b !== a && hyp(a.x, a.z, b.x, b.z) > 4) make(pick(['ammo', 'med', 'nade']), b.x, b.z, b.y);
    }
    // prayer mats: one at the masjid, one at the tower, the rest spread across the city
    const rugTex = canvasTex(128, 256, (c, w, h) => {
      c.fillStyle = '#7a1424'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e2b14a'; c.lineWidth = 8; c.strokeRect(8, 8, w - 16, h - 16);
      c.lineWidth = 4; c.beginPath(); c.moveTo(28, 96); c.quadraticCurveTo(64, 20, 100, 96); c.lineTo(100, 220); c.lineTo(28, 220); c.closePath(); c.stroke();
      c.fillStyle = '#1f5c4a'; c.fillRect(40, 110, 48, 98); c.fillStyle = '#e2b14a'; for (let i = 0; i < 6; i++) c.fillRect(20 + i * 18, 236, 6, 12);
    });
    const matSpots = [G.mosqueSpot, { x: TOWER.x + 12, z: TOWER.z - 12 }];
    for (let k = 0; k < 40 && matSpots.length < 11; k++) {
      const i = 2 + Math.floor(r() * (N - 4)), j = 2 + Math.floor(r() * (N - 4)), x = roadPos(i) + (r() < 0.5 ? -1 : 1) * 10.5, z = roadPos(j) + (r() < 0.5 ? -1 : 1) * 14;
      if (!pointBlocked(x, z, 0.8) && matSpots.every((m) => m && hyp(m.x, m.z, x, z) > 160)) matSpots.push({ x, z });
    }
    for (const s of matSpots) {
      if (!s) continue;
      const y = groundY(s.x, s.z), g = new THREE.Group();
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 })); rug.position.y = 0.03; g.add(rug);
      const glow = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.75, 40).rotateX(-Math.PI / 2), ringMat('#3fe0c8')); glow.position.y = 0.05; g.add(glow);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 7, 6), ringMat('#3fe0c8')); beam.position.y = 3.5; g.add(beam);
      g.position.set(s.x, y, s.z); scene.add(g);
      const m = { x: s.x, z: s.z, g, glow, icon: { x: s.x, z: s.z, c: '#e8262f', r: 4.5, edge: true, plus: true } };
      this.mats.push(m); icons.push(m.icon);
    }
    G.mapIcons = icons;
  },
  // ================= inventory =================
  give(kind, ammo) {
    const d = GUNS[kind];
    if (!this.inv[kind]) { this.inv[kind] = { mag: d.mag, res: Math.min(d.max, ammo) }; this.equip(kind); return true; }
    const s = this.inv[kind]; if (s.res >= d.max) return false;
    s.res = Math.min(d.max, s.res + ammo);
    if (!this.cur && !this.fistsByChoice) this.equip(kind); // fists only because the guns ran dry: pick the gun back up
    return true;
  },
  equip(kind) {
    if (!this.inv[kind]) return;
    this.cur = kind; this.reloadT = 0; G.armed = true; Sound.tone(500, 0.05, 'square', 0.05);
    const h = Player.human;
    if (this.heldOn && this.heldOn !== h) disarm(this.heldOn);
    this.heldGun = gunMesh(kind); arm(h, this.heldGun); this.heldOn = h;
    this.updateWeaponHud();
  },
  dropAll() {
    this.inv = {}; this.cur = null; G.armed = false;
    if (this.heldOn) disarm(this.heldOn);
    this.heldGun = null; this.updateWeaponHud();
  },
  updateWeaponHud() {
    const el = $('wpn'); if (!el) return;
    const c = this.cur && this.inv[this.cur];
    $('wName').textContent = this.cur ? GUNS[this.cur].name : this.bat ? 'Cricket bat' : 'Fists';
    $('wAmmo').textContent = c ? `${c.mag} / ${c.res}` : this.bat ? 'Click swing · V kick · saves ammo' : 'Click punch · V kick · saves ammo';
    $('wSlots').innerHTML = ORDER.map((k) => `<span class="${this.inv[k] ? (k === this.cur ? 'on' : 'has') : ''}">${GUNS[k].slot}</span>`).join('')
      + `<span class="${this.cur ? 'has' : 'on'}" title="Fists">4</span><span class="nade ${this.nades ? 'has' : ''}" title="Grenades">G×${this.nades}</span>`;
    $('wReload').classList.toggle('hide', !(this.reloadT > 0));
  },
  // ================= every frame =================
  update(dt) {
    if (!this.on) return;
    const busy = G.lock || G.cutCam || G.typing || G.paused;
    // keep the gun in the current body's hand (outfits can swap the model)
    if (this.heldGun && this.heldOn !== Player.human) this.equip(this.cur);
    if (this.heldGun) {
      // hands off the gun (slung) while praying, downed, driving or mid-punch
      const h = this.heldOn, shooting = G.t - (this.lastShot || -9) < 1.2;
      h.holdOff = !!(Player.car || this.downed || G.praying || Fight.move || Fight.roll);
      this.heldGun.visible = !h.holdOff;
      // shouldered when walking, standing or shooting; low ready when sprinting
      h.aimWant = G.aiming || shooting ? 1 : 0; // low ready, shouldered when aiming
      h.aimPitch = clamp(-Player.camPitch * 0.9 + 0.12, -0.7, 0.7);
    }
    G.armed = !!this.cur && !Player.car && !Player.plane && !this.downed && !G.praying;
    G.aiming = G.armed && !busy && !Fight.move && !Fight.roll && !!G.mouse.rdown;
    this.updateShooting(dt, busy);
    this.updateMelee();
    this.updatePickups(dt);
    this.updateTracers(dt);
    this.updateNades(dt);
    this.updateEnts(dt);
    if (Net.isHost() && !this.paused) this.simulate(dt);
    this.poseGuide(dt);
    // hp bar
    const hp = Math.max(0, Fight.hp), bar = $('hpFill'); bar.style.width = hp + '%'; bar.classList.toggle('low', hp < 30);
    $('xhair').classList.toggle('hide', !G.armed || busy || (Player.car && !Player.rideCar));
    $('xhair').classList.toggle('aim', !!G.aiming);
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) $('xhair').classList.remove('hit'); }
    if (this.pad) this.pad.material.opacity = this.padOn ? 0.5 + Math.sin(G.t * 5) * 0.3 : 0;
  },
  // ---- guns ----
  updateShooting(dt, busy) {
    this.cd -= dt;
    // number keys work with fists up too: take a gun out, or press the held gun's key again to put it away
    if (!busy) for (const k of ORDER) if (hit('Digit' + GUNS[k].slot) && this.inv[k]) { if (k === this.cur) { this.holster(true); return; } this.equip(k); this.fistsByChoice = false; }
    if (!busy && (hit('Digit4') || G.pressed.Melee)) { if (this.cur) { this.holster(true); HUD.toast(this.bat ? 'Cricket bat out. Saving ammo.' : 'Fists up. Saving ammo.', ''); } else this.fistsByChoice = true; }
    if (!busy && !Player.car && !this.downed && (hit('KeyG') || G.pressed.Nade)) this.throwNade();
    if (!this.cur) return;
    const d = GUNS[this.cur], s = this.inv[this.cur];
    if (!busy) {
      if (hit('KeyQ') && Player.rideCar) this.cycleGun();
      if (G.pressed.Swap) this.cycleGun();
      if ((hit('KeyR') && !Player.car) || G.pressed.Reload) this.startReload();
    }
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { const need = d.mag - s.mag, take = Math.min(need, s.res); s.mag += take; s.res -= take; Sound.tone(700, 0.05, 'square', 0.05); this.updateWeaponHud(); }
      return;
    }
    if (!G.armed || busy) return;
    const trig = d.auto ? (G.mouse.down && document.pointerLockElement) || G.tbtn.shoot : G.pressed.Click && document.pointerLockElement || G.pressed.Shoot || (G.tbtn.shoot && d.auto);
    if (!trig || this.cd > 0) return;
    if (s.mag <= 0) { if (s.res > 0) this.startReload(); else { Sound.tone(220, 0.05, 'square', 0.05); this.cd = 0.3; this.outOfAmmo(); } return; }
    this.cd = d.rate; s.mag--; this.fire(d); this.updateWeaponHud();
    if (s.mag === 0 && s.res > 0) setTimeout(() => this.startReload(), 250);
    else if (s.mag === 0) { const k = this.cur; setTimeout(() => { if (this.cur === k && !this.loaded(k)) this.outOfAmmo(); }, 350); }
  },
  loaded(k) { const s = this.inv[k]; return !!s && (s.mag > 0 || s.res > 0); },
  // the gun is empty: switch to another gun that has bullets, or put it away and fight with fists
  outOfAmmo() {
    const next = ORDER.find((k) => k !== this.cur && this.loaded(k));
    if (next) { this.equip(next); HUD.toast(`Out of ammo. Switched to the ${GUNS[next].name.toLowerCase()}.`, ''); return; }
    this.holster(false); HUD.toast('Out of ammo. Fists up! Click to punch, V to kick. Grab an ammo box to reload.', '');
  },
  // put the gun away (kept in the inventory) and fight with fists
  holster(byChoice) {
    if (!this.cur) return;
    this.cur = null; this.reloadT = 0; G.armed = G.aiming = false; this.fistsByChoice = !!byChoice;
    if (this.heldOn) disarm(this.heldOn);
    this.heldGun = null; this.heldOn = null; Sound.tone(380, 0.05, 'square', 0.05);
    this.updateWeaponHud();
  },
  cycleGun() { const owned = ORDER.filter((k) => this.inv[k]); if (owned.length > 1) this.equip(owned[(owned.indexOf(this.cur) + 1) % owned.length]); },
  startReload() { const d = GUNS[this.cur], s = this.cur && this.inv[this.cur]; if (!s || this.reloadT > 0 || s.mag >= d.mag || s.res <= 0) return; this.reloadT = d.reload; Sound.tone(300, 0.08, 'square', 0.04); this.updateWeaponHud(); },
  fire(d) {
    const cam = G.camera, o = cam.position.clone(), dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    Sound.shot(this.cur); Player.shake = Math.max(Player.shake, this.cur === 'shotgun' ? 0.5 : 0.18);
    // muzzle
    const mz = new THREE.Vector3(); if (this.heldGun) muzzlePos(this.heldGun, mz); else mz.copy(Player.pos).setY(1.4).addScaledVector(dir, 0.45);
    this.lastShot = G.lastShotT = G.t; if (this.heldOn) recoil(this.heldOn, this.cur === 'shotgun' ? 1.4 : this.cur === 'rifle' ? 0.45 : 0.8);
    G.fx && G.fx.emit('flash', mz.x, mz.y, mz.z, 1, 0.05, 0);
    // aim assist toward the nearest infected in a small cone (bigger on touch screens)
    const cone = G.touch ? 0.12 : 0.045; let best = null, bd = cone;
    for (const e of this.ents.values()) {
      if (e.st >= 2 || !e.alive) continue;
      const tx = e.pos.x - o.x, ty = e.pos.y + 1.2 - o.y, tz = e.pos.z - o.z, l = Math.hypot(tx, ty, tz);
      if (l > d.range) continue;
      const a = Math.acos(clamp((tx * dir.x + ty * dir.y + tz * dir.z) / l, -1, 1));
      if (a < bd) { bd = a; best = { tx: tx / l, ty: ty / l, tz: tz / l }; }
    }
    if (best) dir.set(dir.x * 0.4 + best.tx * 0.6, dir.y * 0.4 + best.ty * 0.6, dir.z * 0.4 + best.tz * 0.6).normalize();
    for (let p = 0; p < d.pellets; p++) {
      const v = dir.clone(); v.x += (Math.random() - 0.5) * d.spread * 2; v.y += (Math.random() - 0.5) * d.spread * 2; v.z += (Math.random() - 0.5) * d.spread * 2; v.normalize();
      const wall = Math.min(d.range, rayHit(o.x, o.y, o.z, v.x, v.y, v.z, d.range), G.truck && Player.cargo ? G.truck.shotLimit(o, v, d.range) : d.range);
      let hitE = null, ht = wall;
      for (const e of this.ents.values()) {
        if (e.st >= 2 || !e.alive) continue;
        // closest point of the ray to the person's vertical axis
        const ex = e.pos.x - o.x, ez = e.pos.z - o.z, hl = v.x * v.x + v.z * v.z || 1e-6;
        const t = (ex * v.x + ez * v.z) / hl * 1; if (t < 0 || t > ht) continue;
        const cx = o.x + v.x * t - e.pos.x, cz = o.z + v.z * t - e.pos.z, y = o.y + v.y * t - e.pos.y;
        if (cx * cx + cz * cz < (e.kind === KIND.RAYYAN ? 0.36 : 0.25) && y > 0 && y < 1.95) { ht = t; hitE = e; }
      }
      const end = o.clone().addScaledVector(v, ht);
      if (p < 3) this.tracer(mz, end);
      if (hitE) {
        G.fx && G.fx.emit('velvet', end.x, end.y, end.z, 6, 0.2, 2.5);
        this.damage(hitE, d.dmg, v.x, v.z);
        $('xhair').classList.add('hit'); this.hitT = 0.12; Sound.tone(1400, 0.03, 'square', 0.03);
      } else if (wall < d.range) G.fx && G.fx.emit('spark', end.x, end.y, end.z, 4, 0.1, 3);
    }
  },
  tracer(a, b) {
    const t = this.tracers[this.ti = (this.ti + 1) % this.tracers.length];
    const pos = t.l.geometry.attributes.position; pos.setXYZ(0, a.x, a.y, a.z); pos.setXYZ(1, b.x, b.y, b.z); pos.needsUpdate = true;
    t.l.visible = true; t.t = 0.07; t.l.material.opacity = 0.9;
  },
  // ---- grenades: thrown along the camera, bounce, and knock down everything close ----
  throwNade(net) {
    if (!net) {
      if (this.nades <= 0) { HUD.toast('No grenades. Red markers on the map have them.', ''); return; }
      this.nades--; this.updateWeaponHud();
      const dir = new THREE.Vector3(); G.camera.getWorldDirection(dir);
      const o = { x: Player.pos.x + dir.x * 0.6, y: Player.pos.y + 1.6, z: Player.pos.z + dir.z * 0.6 };
      const v = { x: dir.x * 15, y: dir.y * 15 + 4.5, z: dir.z * 15 };
      if (Player.cargo) { v.x += Player.cargo.vx || 0; v.z += Player.cargo.vz || 0; }
      net = { ...o, vx: v.x, vy: v.y, vz: v.z, mine: true };
      Net.send('nade', { x: +o.x.toFixed(2), y: +o.y.toFixed(2), z: +o.z.toFixed(2), vx: +v.x.toFixed(2), vy: +v.y.toFixed(2), vz: +v.z.toFixed(2) });
      Sound.whoosh(); if (Player.human) { Player.human.armR.rotation.x = -2.6; }
    }
    const m = nadeMesh(1.3); scene.add(m);
    this.flying.push({ m, p: new THREE.Vector3(net.x, net.y, net.z), v: new THREE.Vector3(net.vx, net.vy, net.vz), t: 1.9, mine: !!net.mine });
  },
  updateNades(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const n = this.flying[i]; n.t -= dt;
      n.v.y -= 16 * dt; n.p.addScaledVector(n.v, dt);
      const fy = surfY(n.p.x, n.p.z, n.p.y + 0.3);
      if (n.p.y < fy + 0.08) { n.p.y = fy + 0.08; n.v.y = Math.abs(n.v.y) * 0.35; n.v.x *= 0.6; n.v.z *= 0.6; }
      const hit = rayHit(n.p.x, n.p.y, n.p.z, Math.sign(n.v.x) || 1, 0, 0, 0.15) < 0.15 || rayHit(n.p.x, n.p.y, n.p.z, 0, 0, Math.sign(n.v.z) || 1, 0.15) < 0.15;
      if (hit) { n.v.x *= -0.4; n.v.z *= -0.4; }
      n.m.position.copy(n.p); n.m.rotation.x += dt * 9;
      if (n.t > 0) continue;
      scene.remove(n.m); this.flying.splice(i, 1);
      if (G.fx) { G.fx.blast ? G.fx.blast(n.p.x, n.p.y + 0.3, n.p.z) : G.fx.emit('flash', n.p.x, n.p.y, n.p.z, 2, 0.5); }
      if (hyp(n.p.x, n.p.z, Player.pos.x, Player.pos.z) < 60) { Sound.explode(); Player.shake = Math.max(Player.shake, 0.6); }
      if (!n.mine) continue; // the thrower's screen decides who it hits
      for (const e of this.ents.values()) {
        if (e.st >= 2 || !e.alive) continue;
        const d = hyp(e.pos.x, e.pos.z, n.p.x, n.p.z); if (d > 7 || Math.abs(e.pos.y - n.p.y) > 2.5) continue;
        const kx = (e.pos.x - n.p.x) / (d || 1), kz = (e.pos.z - n.p.z) / (d || 1);
        this.damage(e, e.kind === KIND.RAYYAN ? 6 : 9, kx, kz, 1.5);
      }
    }
  },
  updateTracers(dt) { for (const t of this.tracers) if (t.t > 0) { t.t -= dt; t.l.material.opacity = Math.max(0, t.t / 0.07) * 0.9; if (t.t <= 0) t.l.visible = false; } },
  // punches and kicks also knock the infected back
  updateMelee(force) {
    // the bat in the right hand whenever the guns are away
    const want = this.bat && !this.cur && !this.downed && !Player.car ? Player.human : null;
    if (force || (this.batOn || null) !== want) {
      if (this.batMeshH && this.batMeshH.parent) this.batMeshH.parent.remove(this.batMeshH);
      if (want) { this.batMeshH = this.batMeshH || batMesh(1); this.batMeshH.position.set(0, -0.3, 0.05); this.batMeshH.rotation.set(-1.2, 0, 0); (want.elbowR || want.armR).add(this.batMeshH); }
      this.batOn = want;
    }
    const m = Fight.move; if (!m || !m.landed || m._z) return; m._z = true;
    const bat = this.bat && !this.cur && m.type !== 'kick' && m.type !== 'flykick';
    const fx = Math.sin(Player.heading), fz = Math.cos(Player.heading), dmg = bat ? 2.4 : m.type === 'kick' || m.type === 'flykick' ? 1.7 : m.type === 'upper' ? 1.4 : 1.1, reach = bat ? 2.5 : 1.9;
    for (const e of this.ents.values()) {
      if (e.st >= 2 || !e.alive) continue;
      const dx = e.pos.x - Player.pos.x, dz = e.pos.z - Player.pos.z, d = Math.hypot(dx, dz);
      if (d < reach && Math.abs(e.pos.y - Player.pos.y) < 1.4 && (dx * fx + dz * fz) / (d || 1) > 0.2) { this.damage(e, dmg, fx, fz, bat ? 1.8 : 1.2); Sound.punch && Sound.punch(); if (bat) Sound.thud(); }
    }
  },
  damage(e, d, kx, kz, push = 0.35) {
    e.flinch = 0.18; e.pos.x += kx * push; e.pos.z += kz * push;
    if (Net.isHost()) this.hurtEnt(e, d, kx, kz, Net.id);
    else Net.send('zd', { id: e.id, d: +d.toFixed(2), kx: +kx.toFixed(2), kz: +kz.toFixed(2) });
  },
  // ---- pickups ----
  updatePickups(dt) {
    const me = Player.pos, t = G.t;
    for (const p of this.pickups) {
      if (p.back > 0) { if (t > p.back) { p.back = 0; p.icon.r = 2.6; } else { if (p.g.visible) p.g.visible = false; continue; } }
      // far loot is not drawn (keeps the draw calls down); the map still shows it
      const d = hyp(me.x, me.z, p.x, p.z) + Math.abs((p.y || 0) - me.y) * 2, show = d < 120;
      if (p.g.visible !== show) p.g.visible = show;
      if (!show) continue;
      if (p.gun) { p.item.rotation.y += dt * 1.6; p.item.position.y = 0.75 + Math.sin(t * 2.4 + p.x) * 0.08; }
      p.iconS.position.y = 2.1 + Math.sin(t * 2 + p.z) * 0.12;
      if (this.downed || Player.car || d > 1.8) continue;
      let ok = false, msg = '';
      if (p.type === 'med') { if (Fight.hp < 100) { Fight.hp = Math.min(100, Fight.hp + 45); ok = true; msg = '+45 health'; } }
      else if (p.type === 'nade') { if (this.nades < NADE_MAX) { this.nades = Math.min(NADE_MAX, this.nades + 2); ok = true; msg = `Grenades ×${this.nades} · G to throw`; } }
      else if (p.type === 'bat') { if (!this.bat) { this.bat = true; ok = true; msg = 'Cricket bat · press 4 to fight hand to hand'; this.updateMelee(true); } }
      else if (p.type === 'ammo') { for (const k of ORDER) if (this.inv[k]) ok = this.give(k, GUNS[k].mag * 2) || ok; msg = 'Ammo'; if (!Object.keys(this.inv).length) ok = false; }
      else { const had = !!this.inv[p.type]; ok = this.give(p.type, GUNS[p.type].mag * 2); msg = had ? `${GUNS[p.type].name} ammo` : `Picked up the ${GUNS[p.type].name.toLowerCase()} · ${GUNS[p.type].slot} to equip`; if (!had) this.equip(p.type); }
      if (ok) { p.g.visible = false; p.back = t + 45; p.icon.r = 0; Sound.coin(); HUD.toast(msg, 'good'); this.updateWeaponHud(); }
    }
  },
  nearestMat(x, z) { let b = null, bd = 1e9; for (const m of this.mats) { const d = hyp(x, z, m.x, m.z); if (d < bd) { bd = d; b = m; } } return { m: b, d: bd }; },
  // ================= the infected (rendering, everyone) =================
  makeEnt(id, kind) {
    const h = makeHuman(lookFor(kind)); scene.add(h.root);
    if (kind === KIND.RAYYAN) h.root.scale.setScalar(1.12);
    const e = { id, kind, h, pos: new THREE.Vector3(), tpos: null, heading: 0, th: 0, st: 0, alive: true, downT: 0, flinch: 0, atk: 0, speed: 0, sp: 0 };
    this.ents.set(id, e); return e;
  },
  dropEnt(e) { scene.remove(e.h.root); this.ents.delete(e.id); },
  // packets from the host
  onPacket(m) {
    if (Net.isHost()) return;
    this.lastPacket = G.t; const seen = new Set();
    for (const [id, x, z, h, st, kind, y10] of m.l) {
      seen.add(id);
      let e = this.ents.get(id); const fresh = !e;
      if (!e) e = this.makeEnt(id, kind);
      e.tpos = { x: x / 10, z: z / 10, y: y10 !== undefined ? y10 / 10 : groundY(x / 10, z / 10) }; e.th = h / 100; e.st = st;
      if (fresh) { e.pos.set(e.tpos.x, e.tpos.y, e.tpos.z); e.heading = e.th; }
    }
    for (const e of [...this.ents.values()]) if (!seen.has(e.id)) this.dropEnt(e);
    this.setBoss(m.b);
    // Muhammad, as the host sees him
    if (m.g) {
      const [x, z, h, sp, shotN, shotId, lx, lz] = m.g;
      if (!this.guide) this.spawnGuide(x / 10, z / 10);
      const g = this.guide;
      if (lx !== undefined && g.mode !== 'leave') { g.mode = 'leave'; g.leaveTo = { x: lx, z: lz }; g.leaveT = 0; } g.tpos = { x: x / 10, z: z / 10 }; g.th = h / 100; g.speed = sp / 10;
      if (shotN !== g.shotN) { g.shotN = shotN; const e = this.ents.get(shotId); if (e) this.guideShot(e); }
    } else if (this.guide && !this.guide.local) this.removeGuide();
  },
  setBoss(b) {
    const el = $('bossBar');
    if (!b) { el.classList.add('hide'); return; }
    el.classList.remove('hide'); $('bossFill').style.width = Math.max(0, (b[0] / b[1]) * 100) + '%';
  },
  updateEnts(dt) {
    const host = Net.isHost();
    for (const e of this.ents.values()) {
      if (!host && e.tpos) {
        e.sp = hyp(e.pos.x, e.pos.z, e.tpos.x, e.tpos.z) / Math.max(dt, 1e-3);
        e.pos.x = damp(e.pos.x, e.tpos.x, 9, dt); e.pos.z = damp(e.pos.z, e.tpos.z, 9, dt); e.pos.y = damp(e.pos.y, e.tpos.y, 12, dt);
        e.heading = dampAngle(e.heading, e.th, 10, dt);
      }
      this.pose(e, dt, host ? e.speed : Math.min(e.sp, 6));
    }
  },
  pose(e, dt, speed) {
    const h = e.h, r = h.root;
    r.position.copy(e.pos); r.rotation.y = e.heading;
    if (e.st === 2) { // knocked down: a real fall, then still (sinks away after 8 s)
      e.downT += dt; lieDown(h, r, dt, e.pos.x, e.pos.y - Math.max(0, e.downT - 8) * 0.25, e.pos.z, e.heading);
      return;
    }
    if (e.st === 3) { getUp(h); r.rotation.x = damp(r.rotation.x, 0, 3, dt); h.anim(0, dt); return; } // cured, standing up
    if (h._down) getUp(h, r);
    r.rotation.x = 0; e.downT = 0;
    h.anim(speed, dt);
    if (e.kind === KIND.GOON) return;
    // arms out, head forward, a lurching walk
    const w = Math.sin(G.t * 3 + e.id) * 0.12;
    h.armL.rotation.x = -1.4 + w; h.armR.rotation.x = -1.3 - w; h.body.rotation.x = 0.2 + (e.flinch > 0 ? -0.35 : 0);
    if (e.st === 1) { const k = Math.sin(G.t * 9 + e.id) ; h.armL.rotation.x = -1.9 + k * 0.6; h.armR.rotation.x = -1.9 - k * 0.6; }
    e.flinch = Math.max(0, e.flinch - dt);
  },
  // ================= host simulation =================
  setDirector(d) { this.dir = d; this.spawnT = 0; },
  clearEnts() { for (const e of [...this.ents.values()]) this.dropEnt(e); this.setBoss(null); },
  crewTargets() {
    const out = [];
    if (!this.downed && !G.cutCam) out.push({ id: Net.id, pos: Player.car ? Player.car.pos : Player.pos, car: Player.car || Player.rideCar, cargo: !!Player.cargo });
    for (const r of Object.values(G.remotes || {})) if (r.tgt && !r.tgt.dn && !r.tgt.ct) out.push({ id: r.id, pos: r.pos, car: r.car, remote: r, cargo: !!r.tgt.cg });
    return out;
  },
  spawnOne(kind, x, z, y) {
    const e = this.makeEnt(this.nextId++, kind);
    e.pos.set(x, y === undefined ? groundY(x, z) : y, z); e.hp = kind === KIND.RAYYAN ? this.bossHp : kind === KIND.GOON ? 4 : rand(2, 3.2);
    e.maxHp = e.hp; e.run = kind !== KIND.RAYYAN && Math.random() < (this.dir ? this.dir.runners : 0.2);
    e.vmax = kind === KIND.RAYYAN ? 4.2 : kind === KIND.GOON ? 4.6 : e.run ? rand(3.6, 4.6) : rand(1.3, 2.1);
    e.groanT = rand(2, 9);
    return e;
  },
  spawnAround(cx, cz, rMin, rMax) {
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2, d = rand(rMin, rMax), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!pointBlocked(x, z, 0.6) && Math.abs(x) < HALF + 100 && Math.abs(z) < HALF + 100) return this.spawnOne(Math.floor(Math.random() * 6), x, z);
    }
  },
  // spawn inside a building, on a floor away from the crew (they come up the stairs and through the doors)
  spawnInside(id, targets, kind, floor) {
    const s = SITE[id]; if (!s) return null;
    for (let k = 0; k < 12; k++) {
      const f = floor !== undefined ? floor : Math.floor(Math.random() * s.floors), list = s.spawns[f]; if (!list || !list.length) continue;
      const p = list[Math.floor(Math.random() * list.length)];
      if (floor === undefined && targets.some((t) => hyp(t.pos.x, t.pos.z, p.x, p.z) < 9 && Math.abs(t.pos.y - p.y) < 2)) continue;
      const e = this.spawnOne(kind !== undefined ? kind : Math.floor(Math.random() * 6), p.x + (Math.random() - 0.5), p.z + (Math.random() - 0.5), p.y);
      e.site = id; return e;
    }
    return null;
  },
  // fill every floor of a building (a "clear the building" objective); goons mixed in if asked
  fillSite(id, perFloor, goons = 0) {
    const s = SITE[id]; let n = 0;
    for (let f = 0; f < s.floors; f++) for (let i = 0; i < perFloor; i++) {
      const e = this.spawnInside(id, [], i < goons ? KIND.GOON : undefined, f);
      if (e) { e.clear = id; e.run = false; e.vmax = e.kind === KIND.GOON ? 3.8 : rand(1.4, 2.4); n++; }
    }
    return n;
  },
  leftIn(id) { let n = 0; for (const e of this.ents.values()) if (e.clear === id && e.st < 2) n++; return n; },
  simulate(dt) {
    const targets = this.crewTargets(), n = Net.list().length || 1;
    this.simGuide(dt, targets);
    // spawn director
    const D = this.dir;
    if (D && targets.length) {
      const live = [...this.ents.values()].filter((e) => e.st < 2 && e.kind < 7).length;
      const max = Math.min(42, Math.round(D.max * (0.75 + 0.3 * n)));
      this.spawnT -= dt;
      if (live < max && this.spawnT <= 0) {
        this.spawnT = D.rate / (0.8 + 0.25 * n);
        if (D.site) this.spawnInside(D.site, targets);
        else { const c = D.at ? D.at : pick(targets).pos; this.spawnAround(c.x, c.z, D.rMin || 34, D.rMax || 62); }
      }
    }
    // move, attack, get hit by cars
    const cars = [];
    if (Player.car) cars.push(Player.car);
    for (const r of Object.values(G.remotes || {})) if (r.car) cars.push(r.car);
    const list = [...this.ents.values()];
    for (const e of list) {
      if (e.st === 2) { if (e.downT > 10) this.dropEnt(e); continue; }
      if (e.st === 3) { e.curedT = (e.curedT || 0) + dt; if (e.curedT > 16) this.dropEnt(e); continue; }
      if (e.passive) { e.speed = 0; e.st = 0; continue; } // Rayyan's men at the checkpoint, not looking
      let best = null, bd = 1e9, bs = 1e9;
      for (const t of targets) { const d = hyp(t.pos.x, t.pos.z, e.pos.x, e.pos.z), sc = d + Math.abs((t.pos.y || 0) - e.pos.y) * 4; if (sc < bs) { bs = sc; bd = d; best = t; } }
      if (!best) { e.speed = 0; continue; }
      if (bd > 160 && !D?.at && !D?.site && !e.site && e.kind < 7) { this.dropEnt(e); continue; }
      // the ones waiting in a building stay put until someone comes onto their floor or close
      if (e.clear && !e.woke) { if (bs < 16 || (bd < 22 && Math.abs(best.pos.y - e.pos.y) < 2)) e.woke = true; else { e.speed = 0; continue; } }
      const same = Math.abs((best.pos.y || 0) - e.pos.y) < 1.6;
      const goal = Interiors.list.length ? Interiors.nav(e.pos, best.pos) : best.pos;
      const gx = e.unstick > 0 ? e.ux : goal.x, gz = e.unstick > 0 ? e.uz : goal.z;
      const dx = gx - e.pos.x, dz = gz - e.pos.z, want = Math.atan2(dx, dz);
      e.heading = dampAngle(e.heading, want, 6, dt);
      const reach = e.kind === KIND.RAYYAN ? 1.6 : 1.15;
      if (e.atk > 0) {
        e.atk -= dt; e.speed = 0; e.st = 1;
        if (e.atk <= 0) {
          e.st = 0;
          if (bd < reach + 0.4 && same && !(best.car && Math.abs(best.car.speed) > 3) && !(best.cargo && G.truck && !G.truck.canReach(e.pos))) {
            const dmg = e.kind === KIND.RAYYAN ? 18 : e.kind === KIND.GOON ? 11 : e.run ? 7 : 9;
            if (best.id === Net.id) this.hurtMe(dmg, e.pos); else Net.send('zhit', { to: best.id, d: dmg, x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1) });
          }
        }
      } else if (bd < reach && same && !(best.cargo && G.truck && !G.truck.canReach(e.pos))) { e.atk = e.kind === KIND.RAYYAN ? 0.65 : 0.5; }
      else {
        const sp = e.vmax * (e.flinch > 0 ? 0.2 : 1); e.speed = sp; e.st = 0;
        const hx = Math.sin(want), hz = Math.cos(want), ox = e.pos.x, oz = e.pos.z;
        e.pos.x += hx * sp * dt; e.pos.z += hz * sp * dt;
        // stuck on a wall or furniture: walk sideways for a moment
        e.wantMove = sp * dt; e.ox = ox; e.oz = oz;
        if (e.unstick > 0) e.unstick -= dt;
      }
      e.groanT -= dt; if (e.groanT <= 0) { e.groanT = rand(4, 12); if (hyp(e.pos.x, e.pos.z, Player.pos.x, Player.pos.z) < 25) Sound.groan(); }
      // cars plough through them
      for (const c of cars) {
        const sp = Math.abs(c.speed); if (sp < 6) continue;
        if (hyp(c.pos.x, c.pos.z, e.pos.x, e.pos.z) < 2.1) { this.hurtEnt(e, e.kind === KIND.RAYYAN ? 3 : 99, Math.sin(c.heading), Math.cos(c.heading), 'car'); G.fx && G.fx.emit('velvet', e.pos.x, 1, e.pos.z, 10, 0.4, 4); Sound.thud(); break; }
      }
    }
    // keep them apart and out of walls
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a.st === 2 || !this.ents.has(a.id)) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (b.st === 2) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.56 && d2 > 1e-6) { const d = Math.sqrt(d2), p = (0.75 - d) / 2; a.pos.x -= (dx / d) * p; a.pos.z -= (dz / d) * p; b.pos.x += (dx / d) * p; b.pos.z += (dz / d) * p; }
      }
      resolveCircle(a.pos, 0.35);
      if (G.truck && G.truck.on) G.truck.pushOut(a.pos, 0.4);
      a.pos.y = surfY(a.pos.x, a.pos.z, a.pos.y);
      if (a.wantMove > 0.01) {
        const moved = hyp(a.pos.x, a.pos.z, a.ox, a.oz);
        a.stuckT = moved < a.wantMove * 0.3 ? (a.stuckT || 0) + dt : 0;
        if (a.stuckT > 0.7 && !(a.unstick > 0)) { const s = Math.random() < 0.5 ? 1 : -1, h = a.heading + s * 1.4; a.ux = a.pos.x + Math.sin(h) * 4; a.uz = a.pos.z + Math.cos(h) * 4; a.unstick = 0.9; a.stuckT = 0; }
        a.wantMove = 0;
      }
    }
    // broadcast
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 0.1;
      const l = []; for (const e of this.ents.values()) l.push([e.id, Math.round(e.pos.x * 10), Math.round(e.pos.z * 10), Math.round(e.heading * 100), e.st, e.kind, Math.round(e.pos.y * 10)]);
      const boss = this.boss && this.ents.has(this.boss.id) ? [Math.max(0, Math.round(this.boss.hp)), Math.round(this.boss.maxHp)] : null;
      const g = this.guide, gp = g ? [Math.round(g.pos.x * 10), Math.round(g.pos.z * 10), Math.round(g.heading * 100), Math.round(g.speed * 10), g.shotN, g.shotId, ...(g.mode === 'leave' ? [Math.round(g.leaveTo.x), Math.round(g.leaveTo.z)] : [])] : null;
      Net.send('z', { l, b: boss, g: gp }); this.setBoss(boss);
    }
  },
  hurtEnt(e, d, kx, kz, by) {
    if (!e || e.st === 2 || e.st === 3) return;
    e.hp -= d; e.flinch = 0.2;
    if (e.kind === KIND.RAYYAN && e.hp <= 0) { e.hp = 0; e.st = 2; e.speed = 0; this.onBossDown && this.onBossDown(); return; }
    if (e.hp <= 0) {
      e.st = 2; e.speed = 0; e.downT = 0; this.kills++;
      e.pos.x += kx * (by === 'car' ? 3 : 0.6); e.pos.z += kz * (by === 'car' ? 3 : 0.6);
      this.onKill && this.onKill(e);
    }
  },
  hurtMe(d, from) {
    if (this.downed || G.cutCam || G.praying && false) return;
    Fight.hurt(d, from);
  },
  // ================= Muhammad, the guide =================
  // He fights next to the crew at the start, teaches them, then leaves to find his father.
  spawnGuide(x, z, local) {
    if (this.guide) return this.guide;
    const h = makeHuman(LOOKS.muhammad); scene.add(h.root);
    const gun = gunMesh('rifle'); arm(h, gun);
    const g = this.guide = { h, gun, pos: new THREE.Vector3(x, groundY(x, z), z), heading: 0, th: 0, tpos: null, speed: 0, shotN: 0, shotId: 0, shotT: 1, aimT: 0, mode: 'follow', local: !!local, leaveT: 0 };
    h.root.position.copy(g.pos);
    return g;
  },
  removeGuide() { const g = this.guide; if (!g) return; scene.remove(g.h.root); if (g.tag) g.tag.remove(); this.guide = null; },
  guideLeave(to) { const g = this.guide; if (g) { g.mode = 'leave'; g.leaveTo = to; g.leaveT = 0; } },
  guideShot(e) {
    const g = this.guide; if (!g) return;
    const a = new THREE.Vector3(); muzzlePos(g.gun, a); recoil(g.h, 0.5);
    this.tracer(a, new THREE.Vector3(e.pos.x, e.pos.y + 1.2, e.pos.z));
    g.aimT = 0.9; g.heading = Math.atan2(e.pos.x - g.pos.x, e.pos.z - g.pos.z);
    if (hyp(g.pos.x, g.pos.z, Player.pos.x, Player.pos.z) < 60) Sound.shot && Sound.shot('rifle');
  },
  // host only: follow the crew, keep up when they drive off, shoot the infected near them
  simGuide(dt, targets) {
    const g = this.guide; if (!g) return;
    g.local = true;
    let gx = null, gz = null, run = 4.6;
    if (g.mode === 'leave') {
      g.leaveT += dt; gx = g.leaveTo.x; gz = g.leaveTo.z; run = 4.2;
      if (hyp(g.pos.x, g.pos.z, gx, gz) < 4 || g.leaveT > 40) { this.removeGuide(); return; }
    } else if (targets.length) {
      let best = targets[0], bd = 1e9;
      for (const t of targets) { const d = hyp(t.pos.x, t.pos.z, g.pos.x, g.pos.z); if (d < bd) { bd = d; best = t; } }
      if (bd > 75) {
        // the crew drove off: he catches up (out of sight behind them)
        for (let k = 0; k < 8; k++) { const a = Math.random() * 6.28, x = best.pos.x + Math.cos(a) * 9, z = best.pos.z + Math.sin(a) * 9; if (!pointBlocked(x, z, 0.5)) { g.pos.set(x, groundY(x, z), z); break; } }
      } else if (bd > 4.5) { const w = Interiors.list.length ? Interiors.nav(g.pos, best.pos) : best.pos; gx = w.x; gz = w.z; run = bd > 14 ? 6.8 : 4.4; }
    }
    if (gx !== null) {
      const want = Math.atan2(gx - g.pos.x, gz - g.pos.z);
      if (g.aimT <= 0) g.heading = dampAngle(g.heading, want, 8, dt);
      g.speed = run; g.pos.x += Math.sin(want) * run * dt; g.pos.z += Math.cos(want) * run * dt;
    } else g.speed = 0;
    resolveCircle(g.pos, 0.35); g.pos.y = surfY(g.pos.x, g.pos.z, g.pos.y);
    // shoot the nearest infected within range (never the boss: that fight is the crew's)
    g.shotT -= dt;
    if (g.shotT <= 0 && g.mode !== 'leave') {
      let best = null, bd = 26;
      for (const e of this.ents.values()) { if (e.st >= 2 || e.kind === KIND.RAYYAN) continue; const d = hyp(e.pos.x, e.pos.z, g.pos.x, g.pos.z); if (d < bd) { bd = d; best = e; } }
      g.shotT = 0.3;
      if (best) {
        const dx = best.pos.x - g.pos.x, dz = best.pos.z - g.pos.z, l = Math.hypot(dx, dz) || 1;
        if (rayHit(g.pos.x, 1.4, g.pos.z, dx / l, 0, dz / l, l) >= l - 0.5) {
          g.shotT = 1.15; g.shotN = (g.shotN + 1) % 1000; g.shotId = best.id;
          this.guideShot(best); this.hurtEnt(best, 0.8, dx / l, dz / l, 'guide');
        }
      }
    }
  },
  poseGuide(dt) {
    const g = this.guide; if (!g) return;
    if (!Net.isHost() && g.tpos) { g.pos.x = damp(g.pos.x, g.tpos.x, 9, dt); g.pos.z = damp(g.pos.z, g.tpos.z, 9, dt); g.pos.y = groundY(g.pos.x, g.pos.z); if (g.aimT <= 0) g.heading = dampAngle(g.heading, g.th, 10, dt); }
    g.aimT -= dt;
    const h = g.h; h.root.position.copy(g.pos); h.root.rotation.y = g.heading;
    h.aimWant = g.aimT > 0 || g.speed < 3.5 ? 1 : 0; h.aimPitch = g.aimT > 0 ? -0.05 : 0;
    h.anim(g.speed, dt);
    // his name over his head, like the crew's
    if (!g.tag) { g.tag = document.createElement('div'); g.tag.className = 'ntag guide'; g.tag.textContent = 'Muhammad'; document.getElementById('bubbles').appendChild(g.tag); }
    const v = this._tv || (this._tv = new THREE.Vector3()), cam = G.camera;
    v.set(g.pos.x, g.pos.y + 2.3, g.pos.z).project(cam);
    const far = hyp(g.pos.x, g.pos.z, cam.position.x, cam.position.z) > 140;
    const vis = h.root.visible && !far && !G.cutCam && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    g.tag.style.display = vis ? '' : 'none';
    if (vis) { g.tag.style.left = ((v.x + 1) / 2 * innerWidth).toFixed(0) + 'px'; g.tag.style.top = ((1 - v.y) / 2 * innerHeight).toFixed(0) + 'px'; }
    G.guidePos = g.pos;
  },
  // ---- boss ----
  spawnBoss(at, goons) {
    const n = Net.list().length || 1;
    this.bossHp = Math.round(26 * (0.7 + 0.45 * n));
    this.boss = this.spawnOne(KIND.RAYYAN, at.x, at.z, at.y); if (at.site) this.boss.site = at.site;
    for (let i = 0; i < goons; i++) { const a = (i / goons) * Math.PI * 2, r = at.site ? 3.5 : 6, g = this.spawnOne(KIND.GOON, at.x + Math.cos(a) * r, at.z + Math.sin(a) * r, at.y); if (at.site) g.site = at.site; }
  },
  // ---- Muhammad's canister: every infected near the crew wakes up as themselves ----
  cureNear(x, z, r) {
    for (const e of this.ents.values()) {
      if (e.kind === KIND.RAYYAN || hyp(e.pos.x, e.pos.z, x, z) > r) continue;
      const look = e.kind === KIND.GOON ? LOOKS.goon : LOOKS[pick(CURED)];
      const p = e.h.root.position.clone(), ry = e.h.root.rotation.y; scene.remove(e.h.root);
      e.h = makeHuman(look); scene.add(e.h.root); e.h.root.position.copy(p); e.h.root.rotation.set(-Math.PI / 2, ry, 0); e.st = 3;
    }
  },
  // ---- the cure: everyone in view becomes themselves again ----
  cure() {
    for (const e of this.ents.values()) {
      const look = e.kind === KIND.RAYYAN ? LOOKS.rayyan : e.kind === KIND.GOON ? LOOKS.goon : LOOKS[pick(CURED)];
      const p = e.h.root.position.clone(), ry = e.h.root.rotation.y; scene.remove(e.h.root);
      e.h = makeHuman(look); scene.add(e.h.root); e.h.root.position.copy(p); e.h.root.rotation.set(-Math.PI / 2, ry, 0); e.st = 3;
    }
    this.dir = null;
  },
};
