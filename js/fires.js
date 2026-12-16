// ---------- Fires: the infected knock over lamps, grills and gas cans, and the city burns ----------
// Burning barrels, market stalls and rubbish piles across the city, plus new ones the infected start
// while you play (the host picks where and tells everyone). Flames are one instanced mesh; smoke,
// embers and light only come from the fires near you. Standing in one hurts.
import { G, THREE, rng, hyp, rand, pick, mat, pointBlocked } from './core.js';
import { roadPos, surfY, N, LM } from './world.js';
import { Interiors } from './interiors.js';
import { Net } from './net.js';

let scene;
const MAX = 90, FLAMES = 3;
const coneGeo = new THREE.ConeGeometry(0.5, 1.6, 7, 1, true).translate(0, 0.8, 0);
const flameMat = new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const coreMat = new THREE.MeshBasicMaterial({ color: '#ffd36a', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

export const Fires = {
  list: [], lights: [],
  init(sc) {
    scene = sc; G.fires = this;
    this.outer = new THREE.InstancedMesh(coneGeo, flameMat, MAX * FLAMES); this.inner = new THREE.InstancedMesh(coneGeo, coreMat, MAX * FLAMES);
    for (const im of [this.outer, this.inner]) { im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im); }
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight('#ff7a2a', 0, 18, 1.6); scene.add(l); this.lights.push(l); }
  },
  // the fires already burning when the night starts (never at the masjid: its lights are still on)
  seed() {
    if (this.seeded) return; this.seeded = true;
    const r = rng(4242), M = LM.mosque;
    for (let k = 0; k < 400 && this.list.length < 48; k++) {
      const i = 1 + Math.floor(r() * (N - 2)), j = 1 + Math.floor(r() * (N - 2)), along = (r() - 0.5) * 50;
      const x = r() < 0.5 ? roadPos(i) + (r() < 0.5 ? -1 : 1) * (9.5 + r() * 2) : roadPos(i) + 40 + along, z = r() < 0.5 ? roadPos(j) + 40 + along : roadPos(j) + (r() < 0.5 ? -1 : 1) * (9.5 + r() * 2);
      if (M && hyp(x, z, M.x, M.z) < 90) continue;
      if (pointBlocked(x, z, 1.2) || Interiors.siteAt(x, z) || this.list.some((f) => hyp(f.x, f.z, x, z) < 30)) continue;
      this.add(x, z, 0.7 + r() * 0.9, pick(['barrel', 'stall', 'pile', 'pile', 'car']), true);
    }
  },
  add(x, z, size = 1, kind = 'pile', quiet) {
    if (this.list.length >= MAX) { const old = this.list.findIndex((f) => !f.fixed); if (old < 0) return; const f = this.list[old]; if (f.prop) scene.remove(f.prop); this.list.splice(old, 1); }
    const y = surfY(x, z), prop = this.prop(kind, size); prop.position.set(x, y, z); prop.rotation.y = Math.random() * 6.28; scene.add(prop);
    const f = { x, z, y, size, kind, prop, seed: Math.random() * 100, fixed: !!quiet, t: 0 };
    this.list.push(f);
    if (!quiet && G.fx) { G.fx.emit('fireball', x, y + 0.6, z, 10, 1.4); G.fx.emit('ember', x, y + 0.6, z, 14, 4); }
    return f;
  },
  // what is burning: a barrel, a market stall, a pile of rubbish, or a burnt-out car shell
  prop(kind, s) {
    const g = new THREE.Group(), charred = mat('#1d1a17', { roughness: 1 }), rust = mat('#5a3424', { roughness: 0.9 });
    const b = (w, h, d, m, x = 0, y = 0, z = 0, ry = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); o.rotation.y = ry; o.castShadow = true; g.add(o); };
    if (kind === 'barrel') { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.3, 0.9, 12, 1, true), rust); c.position.y = 0.45; g.add(c); }
    else if (kind === 'stall') { b(2.2, 0.08, 1.2, charred, 0, 0.9); for (const x of [-1, 1]) for (const z of [-0.5, 0.5]) b(0.08, 0.9, 0.08, charred, x, 0, z); b(2.3, 0.05, 1.4, mat('#3a2018'), 0, 2.0, 0, 0.1); b(0.6, 0.4, 0.5, charred, -0.5, 0.98); }
    else if (kind === 'car') { b(1.9, 0.7, 4.2, charred, 0, 0.3); b(1.6, 0.55, 2.1, charred, 0, 1.0, -0.2); }
    else { for (let i = 0; i < 5; i++) b(0.3 + Math.random() * 0.6, 0.2 + Math.random() * 0.4, 0.3 + Math.random() * 0.6, i % 2 ? charred : mat('#3b3a36'), (Math.random() - 0.5) * 1.2, 0, (Math.random() - 0.5) * 1.2, Math.random() * 3); }
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(1.6 * s + 0.6, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.55, depthWrite: false }));
    scorch.position.y = 0.03; g.add(scorch);
    g.userData.top = kind === 'stall' ? 1.0 : kind === 'car' ? 1.3 : kind === 'barrel' ? 0.9 : 0.4;
    return g;
  },
  update(dt) {
    if (!this.outer) return;
    const cam = G.camera ? G.camera.position : { x: 0, z: 0 }, t = G.t, me = G.player ? G.player.pos : cam;
    let n = 0;
    const near = [];
    for (const f of this.list) {
      const d = hyp(f.x, f.z, cam.x, cam.z); f.d = d;
      if (d > 420) continue;
      const top = f.prop.userData.top, base = f.y + top;
      for (let k = 0; k < FLAMES; k++) {
        const w = Math.sin(t * (7 + k * 2.3) + f.seed + k) * 0.5 + 0.5, h = f.size * (0.8 + 0.55 * w) * (k === 0 ? 1.3 : 0.85);
        const ox = k === 0 ? 0 : Math.cos(f.seed + k * 2.1) * 0.45 * f.size, oz = k === 0 ? 0 : Math.sin(f.seed + k * 2.1) * 0.45 * f.size;
        _p.set(f.x + ox, base - 0.1, f.z + oz); _e.set(Math.sin(t * 5 + k) * 0.08, t * 0.7 + k, Math.cos(t * 4 + k) * 0.08); _q.setFromEuler(_e);
        _s.set(f.size * (0.9 - k * 0.15), h, f.size * (0.9 - k * 0.15)); this.outer.setMatrixAt(n, _m.compose(_p, _q, _s));
        _s.set(f.size * 0.5 * (0.9 - k * 0.15), h * 0.6, f.size * 0.5 * (0.9 - k * 0.15)); this.inner.setMatrixAt(n, _m.compose(_p, _q, _s));
        n++;
      }
      if (d < 110) {
        near.push(f);
        f.t -= dt;
        if (f.t <= 0 && G.fx) { f.t = 0.09 + d / 900; G.fx.emit('fire', f.x, base + 0.3, f.z, 1, 0.35 * f.size); if (Math.random() < 0.35) G.fx.emit('smoke', f.x, base + 1.4 * f.size, f.z, 1, 0.5); if (Math.random() < 0.2) G.fx.emit('ember', f.x, base + 0.5, f.z, 2, 1.5); }
      }
      // standing in it hurts
      if (me && G.outbreak && !G.player.car && !G.player.cargo && hyp(f.x, f.z, me.x, me.z) < 0.9 + 0.5 * f.size && Math.abs(me.y - f.y) < 1.5 && !G.cutCam) {
        this.burnT = (this.burnT || 0) - dt;
        if (this.burnT <= 0) { this.burnT = 0.45; if (G.outbreakApi && !G.outbreakApi.downed) G.outbreakApi.hurtMe(6, { x: f.x, z: f.z }); }
      }
    }
    this.outer.count = this.inner.count = n; this.outer.instanceMatrix.needsUpdate = this.inner.instanceMatrix.needsUpdate = true;
    near.sort((a, b) => a.d - b.d);
    this.lights.forEach((l, i) => { const f = near[i]; if (!f || f.d > 70) { l.intensity = 0; return; } l.position.set(f.x, f.y + 1.6, f.z); l.intensity = (14 + Math.sin(t * 17 + f.seed) * 4 + Math.sin(t * 31) * 2) * f.size; });
    // the infected start new ones: the host picks a spot near one of them and tells everyone
    if (G.outbreak && Net.isHost() && G.crewMode && !G.cutCam) {
      this.newT = (this.newT === undefined ? 50 : this.newT) - dt;
      if (this.newT <= 0) {
        this.newT = rand(55, 95);
        const ents = [...(G.outbreakApi ? G.outbreakApi.ents.values() : [])].filter((e) => e.st < 2 && !e.site && hyp(e.pos.x, e.pos.z, me.x, me.z) > 25 && hyp(e.pos.x, e.pos.z, me.x, me.z) < 90);
        const e = ents.length ? pick(ents) : null;
        if (e && !pointBlocked(e.pos.x, e.pos.z, 1)) {
          const m = { x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1), s: +(0.8 + Math.random() * 0.8).toFixed(2), k: pick(['barrel', 'pile', 'stall']) };
          Net.send('fire', m); this.onPacket(m);
        }
      }
    }
  },
  onPacket(m) {
    this.add(m.x, m.z, m.s, m.k);
    if (G.crew && G.crew.addChat && hyp(m.x, m.z, G.player.pos.x, G.player.pos.z) < 120) G.crew.addChat('', 'The infected knocked something over. Fire!', 'sys');
  },
};
