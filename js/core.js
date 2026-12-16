import * as THREE from 'three';
export { THREE };

// Shared game state
export const G = {
  t: 0, dt: 0, frame: 0, mode: 'loading', paused: false, lock: false,
  keys: {}, pressed: {}, mouse: { dx: 0, dy: 0, down: false },
  joy: { x: 0, y: 0, on: false }, look: { dx: 0, dy: 0 }, tbtn: {},
  vehicles: [], peds: [], npcs: [], interactables: [], waiters: [],
  state: { mission: 0, money: 0, soul: 0, ending: null, wallets: {}, roam: false },
  soulShown: 0, wanted: 0, timer: null, objective: null, ownedCar: null,
  quality: 'high', muted: false, dialogCam: null,
  uni: { uNight: { value: 0 }, uTime: { value: 0 }, uWet: { value: 0 }, uDetail: { value: 1 } },
  focus: null, scene: null, camera: null, renderer: null,
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
export function angDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export const dampAngle = (a, b, l, dt) => a + angDiff(a, b) * (1 - Math.exp(-l * dt));
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];
export const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

const matCache = new Map();
export function mat(color, o = {}) {
  const k = color + '|' + JSON.stringify(o);
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.78, metalness: 0 }, o)); matCache.set(k, m); }
  return m;
}

export function canvasTex(w, h, draw, opt = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  draw(x, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opt.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opt.repeat[0], opt.repeat[1]); }
  return t;
}

// Vertex-coloured geometry helpers (for merged meshes)
export function tint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// ---------- Spatial hash of axis-aligned boxes ----------
export class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); this.all = []; this.stamp = 0; this.out = []; }
  key(i, j) { return (i + 2000) * 8192 + (j + 2000); }
  add(b) {
    b._s = 0; this.all.push(b);
    const c = this.cell;
    for (let i = Math.floor(b.x0 / c); i <= Math.floor(b.x1 / c); i++)
      for (let j = Math.floor(b.z0 / c); j <= Math.floor(b.z1 / c); j++) {
        const k = this.key(i, j);
        let a = this.map.get(k);
        if (!a) { a = []; this.map.set(k, a); }
        a.push(b);
      }
    return b;
  }
  remove(b) {
    const c = this.cell, i = this.all.indexOf(b); if (i >= 0) this.all.splice(i, 1);
    for (let i = Math.floor(b.x0 / c); i <= Math.floor(b.x1 / c); i++)
      for (let j = Math.floor(b.z0 / c); j <= Math.floor(b.z1 / c); j++) { const a = this.map.get(this.key(i, j)); if (a) { const k = a.indexOf(b); if (k >= 0) a.splice(k, 1); } }
  }
  query(x, z, r) {
    const out = this.out; out.length = 0;
    const c = this.cell, st = ++this.stamp;
    const i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = this.map.get(this.key(i, j));
      if (!a) continue;
      for (const b of a) if (b._s !== st) { b._s = st; if (!b.off) out.push(b); }
    }
    return out;
  }
}
export const colliders = new Grid(24);

// Push a circle {x,z} out of boxes. Returns last hit normal or null.
export function resolveCircle(p, r) {
  const list = colliders.query(p.x, p.z, r + 1);
  let hit = null;
  const py = p.y || 0;
  for (const b of list) {
    if (b.y0 !== undefined && (b.ray || py + 1.6 < b.y0 || py > b.h - 0.35)) continue;
    const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
    let dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2); dx /= d; dz /= d;
      p.x += dx * (r - d); p.z += dz * (r - d);
      hit = { nx: dx, nz: dz };
    } else {
      const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bb = b.z1 - p.z, m = Math.min(l, rr, t, bb);
      if (m === l) { p.x = b.x0 - r; hit = { nx: -1, nz: 0 }; }
      else if (m === rr) { p.x = b.x1 + r; hit = { nx: 1, nz: 0 }; }
      else if (m === t) { p.z = b.z0 - r; hit = { nx: 0, nz: -1 }; }
      else { p.z = b.z1 + r; hit = { nx: 0, nz: 1 }; }
    }
  }
  return hit;
}
export function pointBlocked(x, z, pad = 0) {
  for (const b of colliders.query(x, z, pad + 0.5))
    if (!b.ray && x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad && !(b.y0 > 2)) return true;
  return false;
}
// Ray vs boxes (3D, boxes from y=0 to b.h). Returns nearest t (<= maxT)
// minW: skip colliders thinner than this (the camera ignores lamp posts and tree trunks)
export function rayHit(ox, oy, oz, dx, dy, dz, maxT, minW = 0) {
  let best = maxT;
  const list = colliders.query(ox + dx * maxT * 0.5, oz + dz * maxT * 0.5, maxT * 0.5 + 1);
  for (const b of list) {
    if (!(b.h > 0)) continue;
    if (minW && (b.x1 - b.x0 < minW || b.z1 - b.z0 < minW)) continue;
    let t0 = 0, t1 = best;
    const ax = [[ox, dx, b.x0, b.x1], [oy, dy, b.y0 || 0, b.h], [oz, dz, b.z0, b.z1]];
    let ok = true;
    for (const [o, d, lo, hi] of ax) {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { ok = false; break; } continue; }
      let ta = (lo - o) / d, tb = (hi - o) / d;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) { ok = false; break; }
    }
    if (ok && t0 < best) best = t0;
  }
  return best;
}

// ---------- Input ----------
const PREVENT = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];
addEventListener('keydown', (e) => {
  // typing in a text box (chat, name) is not game input
  const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  if (PREVENT.includes(e.code)) e.preventDefault();
  if (e.repeat || G.capturingKey) return;
  // custom key bindings: report a rebound key as the default key it stands in for
  const code = G.remap && e.code in G.remap ? G.remap[e.code] : e.code;
  if (!code) return;
  G.keys[code] = true; G.pressed[code] = true;
});
addEventListener('keyup', (e) => { const code = G.remap && e.code in G.remap ? G.remap[e.code] : e.code; if (code) G.keys[code] = false; });
addEventListener('blur', () => { G.keys = {}; });
export const key = (c) => !!G.keys[c];
export const hit = (...cs) => cs.some((c) => G.pressed[c]);
export function axis() {
  let x = 0, y = 0;
  if (key('KeyW') || key('ArrowUp')) y += 1;
  if (key('KeyS') || key('ArrowDown')) y -= 1;
  if (key('KeyD') || key('ArrowRight')) x += 1;
  if (key('KeyA') || key('ArrowLeft')) x -= 1;
  if (G.joy.on) { x += G.joy.x; y += G.joy.y; }
  return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
}
export const nextFrame = () => new Promise((r) => setTimeout(r, 0));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
