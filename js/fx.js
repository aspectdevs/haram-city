import { G, THREE, rand } from './core.js';

// ---------- Particles: sparks, smoke, fire, glass and dust from one pooled point cloud ----------
const MAX = 900;
const KINDS = {
  spark: { col: [1, 0.72, 0.3], size: 0.22, life: [0.25, 0.6], grav: 14, drag: 1.5, add: 1, grow: -0.3 },
  glass: { col: [0.75, 0.9, 1], size: 0.12, life: [0.6, 1.1], grav: 16, drag: 0.6, add: 0.6, grow: 0 },
  smoke: { col: [0.32, 0.31, 0.32], size: 1.1, life: [1.6, 2.6], grav: -1.6, drag: 0.9, add: 0, grow: 1.6 },
  dark: { col: [0.12, 0.11, 0.11], size: 1.4, life: [1.8, 3.0], grav: -2.4, drag: 0.8, add: 0, grow: 2.2 },
  fire: { col: [1, 0.42, 0.1], size: 1.6, life: [0.4, 0.8], grav: -4.5, drag: 1.2, add: 1, grow: 0.3 },
  velvet: { col: [0.72, 0.3, 1], size: 0.32, life: [0.3, 0.7], grav: 3, drag: 2, add: 1, grow: 0.6 },
  mist: { col: [0.86, 0.97, 0.9], size: 9, life: [4, 7], grav: -0.25, drag: 0.35, add: 0, grow: 2.2 },
  dust: { col: [0.78, 0.68, 0.52], size: 0.8, life: [0.6, 1.1], grav: -0.4, drag: 2.5, add: 0, grow: 1.4 },
  flash: { col: [1, 0.85, 0.5], size: 5, life: [0.12, 0.18], grav: 0, drag: 0, add: 1, grow: 8 },
  fireball: { col: [1, 0.5, 0.14], size: 2.4, life: [0.45, 1.0], grav: -5, drag: 2.6, add: 1, grow: 0.9 },
  plume: { col: [0.09, 0.085, 0.08], size: 2.6, life: [3.2, 5.5], grav: -2.6, drag: 0.7, add: 0, grow: 2.6 },
  ember: { col: [1, 0.55, 0.2], size: 0.12, life: [0.8, 1.8], grav: 9, drag: 0.4, add: 1, grow: 0 },
};
const vs = `attribute float aSize; attribute float aAlpha; attribute vec3 aCol; attribute float aAdd; varying float vA; varying vec3 vC; varying float vAdd;
  void main(){ vA = aAlpha; vC = aCol; vAdd = aAdd; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * 520.0 / max(-mv.z, 0.5); }`;
const fs = `varying float vA; varying vec3 vC; varying float vAdd;
  void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; float s = smoothstep(0.5, 0.0, r);
    vec3 c = vC * (1.0 + vAdd * 1.5); gl_FragColor = vAdd > 0.5 ? vec4(c * s, vA * s) : vec4(c, vA * s * 0.9); }`;

class Pool {
  constructor(scene, max, additive) {
    const g = new THREE.BufferGeometry();
    this.max = max; this.pos = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3); this.add = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1)); g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3)); g.setAttribute('aAdd', new THREE.BufferAttribute(this.add, 1));
    const m = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = additive ? 6 : 5; scene.add(this.points);
    this.p = []; for (let i = 0; i < max; i++) this.p.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, k: null, s: 1 });
    this.cursor = 0; this.geo = g; this.live = 0;
  }
  next() { const p = this.p[this.cursor]; this.cursor = (this.cursor + 1) % this.max; return p; }
  update(dt) {
    const P = this.p; let live = 0;
    for (let i = 0; i < this.max; i++) {
      const p = P[i];
      if (!p.on) { this.alpha[i] = 0; continue; }
      p.t += dt; if (p.t >= p.life) { p.on = false; this.alpha[i] = 0; continue; }
      live++;
      const K = p.k, f = Math.exp(-K.drag * dt);
      p.vx *= f; p.vz *= f; p.vy = p.vy * f - K.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05 && K.grav > 0) { p.y = 0.05; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const a = p.t / p.life;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.size[i] = Math.max(0.02, p.s * (1 + K.grow * a));
      this.alpha[i] = K.add ? (1 - a) * (1 - a) : Math.min(1, a * 6) * (1 - a) * 0.8;
      this.col[i * 3] = K.col[0] * (1 - a * 0.3); this.col[i * 3 + 1] = K.col[1] * (1 - a * 0.6); this.col[i * 3 + 2] = K.col[2] * (1 - a * 0.5);
      this.add[i] = K.add;
    }
    this.live = live;
    if (live || this._was) for (const n of ['position', 'aSize', 'aAlpha', 'aCol', 'aAdd']) this.geo.attributes[n].needsUpdate = true;
    this._was = live > 0;
  }
}

export const FX = {
  init(scene) {
    this.glow = new Pool(scene, 1100, true); this.soft = new Pool(scene, 800, false);
    // one flickering light follows the nearest fire
    this.light = new THREE.PointLight('#ff8a3a', 0, 18, 1.6); scene.add(this.light);
    G.fx = this;
  },
  get p() { return [...this.glow.p, ...this.soft.p]; },
  emit(kind, x, y, z, n = 1, spread = 3, vel) {
    const K = KINDS[kind], pool = K.add ? this.glow : this.soft;
    for (let i = 0; i < n; i++) {
      const p = pool.next();
      p.on = true; p.k = K; p.x = x + rand(-0.15, 0.15); p.y = y + rand(-0.1, 0.1); p.z = z + rand(-0.15, 0.15);
      p.vx = rand(-spread, spread) + (vel ? vel.x : 0); p.vy = rand(0.2, 1) * spread * (kind === 'spark' || kind === 'glass' ? 1.1 : 0.4) + (vel ? vel.y || 0 : 0); p.vz = rand(-spread, spread) + (vel ? vel.z : 0);
      p.t = 0; p.life = rand(K.life[0], K.life[1]); p.s = K.size * rand(0.7, 1.3);
    }
    if ((kind === 'fire' || kind === 'flash') && !(this.lightT > 0.15 && this.lightK > 60)) { this.lightAt = { x, y, z }; this.lightT = kind === 'flash' ? 0.25 : 0.12; this.lightK = kind === 'flash' ? 60 : 9; }
  },
  // a car going up: flash, a rolling fireball, embers, a column of black smoke
  blast(x, y, z) {
    this.emit('flash', x, y + 0.4, z, 3, 0.4);
    for (let i = 0; i < 46; i++) { const a = Math.random() * 6.28, e = Math.random() * 1.2, s = 3 + Math.random() * 6; this.emit('fireball', x, y, z, 1, 0.6, { x: Math.cos(a) * Math.cos(e) * s, y: Math.sin(e) * s + 2, z: Math.sin(a) * Math.cos(e) * s }); }
    this.emit('spark', x, y, z, 50, 10); this.emit('ember', x, y + 0.5, z, 36, 8);
    for (let i = 0; i < 18; i++) this.emit('plume', x, y + 0.6 + i * 0.12, z, 1, 1.6, { x: 0, y: 2 + Math.random() * 3, z: 0 });
    this.emit('dust', x, 0.4, z, 14, 5);
    this.lightAt = { x, y, z }; this.lightT = 0.6; this.lightK = 120;
  },
  update(dt) {
    if (!this.glow) return;
    this.glow.update(dt); this.soft.update(dt);
    this.lightT = (this.lightT || 0) - dt;
    if (this.lightT > 0 && this.lightAt) { this.light.position.set(this.lightAt.x, this.lightAt.y + 0.8, this.lightAt.z); this.light.intensity = this.lightK * (0.75 + Math.random() * 0.5) * Math.min(1, this.lightT * 4); this.light.distance = this.lightK > 60 ? 40 : 18; }
    else this.light.intensity = 0;
  },
};
