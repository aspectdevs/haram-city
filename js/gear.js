// Guns, how people hold them, and the loot crates.
// Guns are built from rounded, bevelled profiles instead of boxes. Every gun has its grip at the
// origin and its muzzle along +z, plus three marked points: where the right hand grips, where the
// left hand supports it, and the muzzle. Holding a gun solves both arms onto those points every
// frame (two-bone IK), so the hands are always on the gun whatever the body is doing.
import { G, THREE, clamp, damp, canvasTex } from './core.js';

const metal = new THREE.MeshStandardMaterial({ color: '#25282c', roughness: 0.38, metalness: 0.75 });
const poly = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.7, metalness: 0.1 });
const wood = new THREE.MeshStandardMaterial({ color: '#7a4a26', roughness: 0.62, metalness: 0 });
const tan = new THREE.MeshStandardMaterial({ color: '#8f8064', roughness: 0.7, metalness: 0.05 });

// a side profile (points are [z, y], forward and up) with rounded corners, extruded to a width
function profile(pts, w, r = 0.008) {
  const s = new THREE.Shape(), n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(r, la / 2, lb / 2);
    const p0 = [p[0] + (a[0] - p[0]) / la * k, p[1] + (a[1] - p[1]) / la * k], p1 = [p[0] + (b[0] - p[0]) / lb * k, p[1] + (b[1] - p[1]) / lb * k];
    if (i === 0) s.moveTo(p0[0], p0[1]); else s.lineTo(p0[0], p0[1]);
    s.quadraticCurveTo(p[0], p[1], p1[0], p1[1]);
  }
  s.closePath();
  const bev = Math.min(0.006, w * 0.25);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, w - bev * 2), bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 3 });
  g.rotateY(-Math.PI / 2); g.translate(w / 2 - bev, 0, 0);
  return g;
}
const tube = (r, z0, z1, y = 0, seg = 12) => new THREE.CylinderGeometry(r, r, z1 - z0, seg).rotateX(Math.PI / 2).translate(0, y, (z0 + z1) / 2);

export function gunMesh(kind, s = 1) {
  const g = new THREE.Group(), add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; g.add(o); return o; };
  let grip, fore, muzzle;
  if (kind === 'pistol') {
    add(profile([[-0.075, 0.0], [0.12, 0.0], [0.12, 0.058], [-0.07, 0.062]], 0.032, 0.01), metal); // slide
    add(profile([[-0.06, 0.0], [-0.005, 0.0], [-0.03, -0.115], [-0.078, -0.108]], 0.034, 0.012), poly); // grip
    add(profile([[-0.005, -0.004], [0.08, -0.004], [0.08, -0.02], [0.0, -0.02]], 0.028), poly); // frame
    add(new THREE.TorusGeometry(0.022, 0.004, 6, 12, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI).translate(0, -0.012, 0.022), poly); // trigger guard
    add(tube(0.008, 0.12, 0.128, 0.034), metal);
    grip = [0, -0.055, -0.04]; fore = [-0.012, -0.07, -0.03]; muzzle = [0, 0.034, 0.13];
  } else if (kind === 'shotgun') {
    add(profile([[-0.1, -0.03], [0.1, -0.03], [0.1, 0.035], [-0.1, 0.04]], 0.046, 0.012), metal); // receiver
    add(tube(0.017, 0.1, 0.64, 0.018), metal); // barrel
    add(tube(0.015, 0.1, 0.56, -0.016), metal); // magazine tube
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.17, 12).rotateX(Math.PI / 2).translate(0, -0.012, 0.3), wood); // pump
    for (let i = 0; i < 4; i++) add(new THREE.TorusGeometry(0.0305, 0.004, 4, 12).translate(0, -0.012, 0.24 + i * 0.04), wood);
    add(profile([[-0.1, 0.03], [-0.1, -0.03], [-0.16, -0.075], [-0.42, -0.1], [-0.43, 0.025], [-0.2, 0.04]], 0.04, 0.02), wood); // stock
    add(new THREE.TorusGeometry(0.022, 0.004, 6, 12, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI).translate(0, -0.035, -0.02), metal);
    add(new THREE.SphereGeometry(0.006, 6, 4).translate(0, 0.04, 0.62), metal); // bead sight
    grip = [0, -0.05, -0.12]; fore = [0, -0.035, 0.3]; muzzle = [0, 0.018, 0.65];
  } else {
    add(profile([[-0.13, -0.025], [0.17, -0.025], [0.17, 0.045], [-0.13, 0.05]], 0.05, 0.01), tan); // receiver
    add(profile([[-0.1, 0.05], [0.16, 0.05], [0.16, 0.068], [-0.1, 0.068]], 0.024, 0.003), metal); // top rail
    add(new THREE.CylinderGeometry(0.032, 0.03, 0.26, 10).rotateX(Math.PI / 2).translate(0, 0.01, 0.3), poly); // handguard
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.066, 0.008, 0.02).translate(0, 0.01, 0.2 + i * 0.05), poly);
    add(tube(0.011, 0.43, 0.56, 0.012), metal); add(tube(0.017, 0.54, 0.6, 0.012), metal); // barrel, muzzle brake
    add(profile([[0.04, -0.02], [0.1, -0.02], [0.13, -0.18], [0.075, -0.195]], 0.03, 0.01), metal); // curved magazine
    add(profile([[-0.06, -0.02], [-0.015, -0.02], [-0.04, -0.13], [-0.088, -0.122]], 0.036, 0.012), poly); // pistol grip
    add(profile([[-0.13, 0.04], [-0.13, -0.02], [-0.4, -0.06], [-0.41, 0.055], [-0.3, 0.055]], 0.04, 0.015), tan); // stock
    if (kind === 'sniper') { add(tube(0.026, -0.06, 0.24, 0.115), metal); add(tube(0.032, -0.08, -0.04, 0.115), metal); add(tube(0.032, 0.2, 0.25, 0.115), metal); add(tube(0.012, 0.56, 0.86, 0.012), metal); } // scope and a long barrel
    else add(profile([[0.02, 0.068], [0.08, 0.068], [0.07, 0.11], [0.03, 0.11]], 0.03, 0.006), metal); // sight
    add(new THREE.TorusGeometry(0.02, 0.004, 6, 12, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI).translate(0, -0.03, 0.0), metal);
    grip = [0, -0.06, -0.05]; fore = [0, -0.02, 0.32]; muzzle = [0, 0.012, 0.61];
  }
  g.scale.setScalar(s);
  const pt = (p) => { const o = new THREE.Object3D(); o.position.set(...p); g.add(o); return o; };
  g.userData = { kind, grip: new THREE.Vector3(...grip), fore: new THREE.Vector3(...fore), muzzle: pt(muzzle) };
  return g;
}

// ---- two-bone arm IK ----
const UP_LEN = 0.28, FORE_LEN = 0.275;
const _d = new THREE.Vector3(), _h = new THREE.Vector3(), _e = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _n = new THREE.Vector3(), _ax = new THREE.Vector3();
// Put the hand at T (body space), with the elbow bending toward the pole direction.
function ikArm(arm, elbow, T, pole) {
  _d.subVectors(T, arm.position);
  const L = clamp(_d.length(), 0.1, UP_LEN + FORE_LEN - 0.003);
  _d.normalize();
  const cosG = clamp((UP_LEN * UP_LEN + FORE_LEN * FORE_LEN - L * L) / (2 * UP_LEN * FORE_LEN), -1, 1), beta = -(Math.PI - Math.acos(cosG));
  elbow.rotation.set(beta, 0, 0);
  _h.set(0, -UP_LEN - FORE_LEN * Math.cos(beta), -FORE_LEN * Math.sin(beta)).normalize();
  _q.setFromUnitVectors(_h, _d);
  // twist around the shoulder-to-hand line so the elbow points at the pole
  _e.set(0, -UP_LEN, 0).applyQuaternion(_q);
  _e.addScaledVector(_d, -_e.dot(_d)); _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_e.lengthSq() > 1e-8 && _p.lengthSq() > 1e-8) {
    _e.normalize(); _p.normalize();
    let ang = Math.acos(clamp(_e.dot(_p), -1, 1)); _ax.crossVectors(_e, _p); if (_ax.dot(_d) < 0) ang = -ang;
    _q2.setFromAxisAngle(_d, ang); _q.premultiply(_q2);
  }
  arm.quaternion.copy(_q);
}

// Hold a gun in both hands. aim: 0 = low ready (pointed down and across), 1 = shouldered.
// pitch: how far up (+) or down (-) the shot goes. Call after anim() every frame.
const POLE_R = new THREE.Vector3(0.7, -1, -0.35), POLE_L = new THREE.Vector3(-0.35, -1, 0.15);
const _g = new THREE.Vector3(), _f = new THREE.Vector3(), _m = new THREE.Matrix4();
export function holdGun(h, gun, aim = 1, pitch = 0) {
  if (gun.parent !== h.body) h.body.add(gun);
  const k = gun.userData.kind, pistol = k === 'pistol';
  // turn the shoulders a little, gun side back, like a real shooting stance
  const tw = (pistol ? 0.12 : 0.42) * (0.5 + 0.5 * aim);
  h.body.rotation.y = tw;
  // where the grip sits, in a frame that faces straight ahead
  const hi = pistol ? [0.03, 1.42, 0.47] : [0.12, 1.38, 0.3], lo = pistol ? [0.1, 1.08, 0.28] : [0.1, 1.13, 0.27];
  const gx = lo[0] + (hi[0] - lo[0]) * aim, gy = lo[1] + (hi[1] - lo[1]) * aim;
  let gz = lo[2] + (hi[2] - lo[2]) * aim;
  const kick = h.kick || 0;
  const down = (pistol ? -0.95 : -0.6) * (1 - aim) + pitch * aim + kick * (pistol ? 0.35 : 0.12), across = (pistol ? 0 : -0.35) * (1 - aim);
  gz -= kick * (pistol ? 0.05 : 0.07);
  // the frame is turned back by the shoulder twist, so the gun still points where the body faces
  const c = Math.cos(-tw), s = Math.sin(-tw);
  gun.position.set(gx * c + gz * s, gy, -gx * s + gz * c);
  gun.rotation.order = 'YXZ'; gun.rotation.set(-down, -tw + across, 0);
  gun.updateMatrix(); _m.copy(gun.matrix);
  _g.copy(gun.userData.grip).applyMatrix4(_m); _f.copy(gun.userData.fore).applyMatrix4(_m);
  ikArm(h.armR, h.elbowR, _g, POLE_R); ikArm(h.armL, h.elbowL, _f, POLE_L);
}
// let go of a gun: arms go back to the walk cycle
export function dropHold(h) { h.body.rotation.y = 0; h.armL.rotation.set(h.armL.rotation.x, 0, 0.1); h.armR.rotation.set(h.armR.rotation.x, 0, -0.1); }

// Give a person a gun. Every frame, right after their walk cycle, both hands are put on it.
// h.aimWant (0..1) chooses low ready or shouldered, h.aimPitch tilts the shot up or down,
// recoil(h) kicks it back.
export function arm(h, gun) {
  disarm(h);
  h.gunHeld = gun; h.body.add(gun); h._aim = h.aimWant === undefined ? 1 : h.aimWant;
  h.post = (dt) => {
    if (h.holdOff) return;
    const want = h.aimWant === undefined ? 1 : h.aimWant;
    h._aim = damp(h._aim, want, 7, dt); h.kick = damp(h.kick || 0, 0, 14, dt);
    h._pitch = damp(h._pitch || 0, h.aimPitch || 0, 12, dt);
    holdGun(h, gun, h._aim, h._pitch);
  };
}
export function disarm(h) {
  if (!h.gunHeld) return;
  if (h.gunHeld.parent) h.gunHeld.parent.remove(h.gunHeld);
  h.gunHeld = null; h.post = null; dropHold(h);
}
export function recoil(h, k = 1) { h.kick = Math.min(1.6, (h.kick || 0) + k); }
export function muzzlePos(gun, out) { return (gun.userData.muzzle || gun).getWorldPosition(out); }

// ---- loot ----
const stencil = (w, h, draw) => canvasTex(w, h, draw);
function roundBox(w, h, d, r, m) {
  const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
  s.moveTo(-x, -h / 2); s.lineTo(x, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -y); s.lineTo(w / 2, y); s.quadraticCurveTo(w / 2, h / 2, x, h / 2);
  s.lineTo(-x, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y); s.lineTo(-w / 2, -y); s.quadraticCurveTo(-w / 2, -h / 2, -x, -h / 2);
  const b = Math.min(r, d / 4), g = new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.9, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, h / 2, -d / 2 + b);
  const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; return o;
}
let TX = null;
function tex() {
  if (TX) return TX;
  TX = {
    ammo: stencil(256, 128, (x, w, h) => {
      x.fillStyle = '#4b5320'; x.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      x.fillStyle = '#e8d27a'; x.font = '900 46px Barlow, sans-serif'; x.textAlign = 'center'; x.fillText('AMMO', w / 2, 62);
      x.font = '700 18px Barlow, sans-serif'; x.fillText('5.56 · 12 GA · 9 MM', w / 2, 92);
      for (let i = 0; i < 5; i++) { x.fillStyle = '#d9a441'; x.fillRect(38 + i * 40, 104, 22, 8); x.fillStyle = '#b07a2a'; x.beginPath(); x.arc(60 + i * 40, 108, 4, 0, 6.28); x.fill(); }
    }),
    med: stencil(128, 128, (x, w, h) => {
      x.fillStyle = '#f2f2ee'; x.fillRect(0, 0, w, h); x.fillStyle = '#d62839'; x.fillRect(48, 22, 32, 84); x.fillRect(22, 48, 84, 32);
    }),
    wood: stencil(256, 256, (x, w, h) => {
      for (let i = 0; i < 5; i++) { const v = 120 + Math.random() * 30; x.fillStyle = `rgb(${v + 30},${v - 5},${v - 45})`; x.fillRect(0, i * 51, w, 51); x.fillStyle = 'rgba(40,25,10,.5)'; x.fillRect(0, i * 51, w, 3); }
      for (let i = 0; i < 160; i++) { x.strokeStyle = `rgba(60,35,15,${Math.random() * 0.25})`; x.beginPath(); const y = Math.random() * h; x.moveTo(0, y); x.bezierCurveTo(w / 3, y + 4, w * 2 / 3, y - 4, w, y + 2); x.stroke(); }
      x.fillStyle = 'rgba(25,20,15,.75)'; x.font = '900 52px Barlow, sans-serif'; x.textAlign = 'center'; x.fillText('SUPPLY', w / 2, 146);
      x.font = '700 22px Barlow, sans-serif'; x.fillText('FOOD · WATER · MEDS', w / 2, 180);
    }),
  };
  return TX;
}
// one model per type is built, then cloned (clones share geometry and materials)
const MODELS = {};
export function crateMesh(type) {
  if (!MODELS[type]) { MODELS[type] = buildCrate(type); MODELS[type].traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); }
  return MODELS[type].clone();
}
function buildCrate(type) {
  const g = new THREE.Group(), T = tex();
  if (type === 'ammo') {
    // two olive ammo cans, one stacked at an angle on the other
    const canMat = new THREE.MeshStandardMaterial({ color: '#4b5320', roughness: 0.55, metalness: 0.35 });
    const side = new THREE.MeshStandardMaterial({ map: T.ammo, roughness: 0.6, metalness: 0.3 });
    const can = (y, ry, x) => {
      const c = new THREE.Group();
      c.add(roundBox(0.62, 0.36, 0.3, 0.035, canMat));
      const lid = roundBox(0.64, 0.05, 0.32, 0.02, canMat); lid.position.y = 0.34; c.add(lid);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.013, 6, 14, Math.PI), metal); handle.position.y = 0.39; c.add(handle);
      for (const sz of [1, -1]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), side); pl.position.set(0, 0.18, sz * 0.152); if (sz < 0) pl.rotation.y = Math.PI; c.add(pl); }
      c.position.set(x, y, 0); c.rotation.y = ry; g.add(c);
    };
    can(0, 0, 0); can(0.395, 0.5, 0.04);
  } else if (type === 'med') {
    const white = new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.35, metalness: 0.05 }), cross = new THREE.MeshStandardMaterial({ map: T.med, roughness: 0.35 });
    const box = roundBox(0.6, 0.42, 0.2, 0.05, white); g.add(box);
    for (const sz of [1, -1]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), cross); pl.position.set(0, 0.21, sz * 0.102); if (sz < 0) pl.rotation.y = Math.PI; g.add(pl); }
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.016, 6, 14, Math.PI), poly); handle.position.y = 0.43; g.add(handle);
    for (const sx of [-0.18, 0.18]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.22), poly); l.position.set(sx, 0.36, 0); g.add(l); }
  } else if (type === 'case') {
    // an open hard case the gun pickups float over
    const shell = new THREE.MeshStandardMaterial({ color: '#2e3a2c', roughness: 0.55, metalness: 0.2 }), foam = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 1 });
    g.add(roundBox(1.05, 0.16, 0.42, 0.04, shell));
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.97, 0.02, 0.34), foam); f.position.y = 0.155; g.add(f);
    const lid = roundBox(1.05, 0.06, 0.42, 0.03, shell); lid.position.set(0, 0.02, -0.21); lid.rotation.x = -1.95; lid.position.y = 0.16; g.add(lid);
    for (const sx of [-0.35, 0.35]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.03), metal); l.position.set(sx, 0.1, 0.215); g.add(l); }
  } else {
    // wooden supply crate: slatted sides, a darker frame, a red strap
    const plank = new THREE.MeshStandardMaterial({ map: T.wood, roughness: 0.85 }), frame = new THREE.MeshStandardMaterial({ color: '#5a3a1e', roughness: 0.8 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.62, 0.62).translate(0, 0.31, 0), plank); g.add(b);
    for (const [w, h, d, x, y, z] of [[0.94, 0.06, 0.06, 0, 0.03, 0.29], [0.94, 0.06, 0.06, 0, 0.59, 0.29], [0.94, 0.06, 0.06, 0, 0.03, -0.29], [0.94, 0.06, 0.06, 0, 0.59, -0.29],
      [0.06, 0.62, 0.06, 0.44, 0.31, 0.29], [0.06, 0.62, 0.06, -0.44, 0.31, 0.29], [0.06, 0.62, 0.06, 0.44, 0.31, -0.29], [0.06, 0.62, 0.06, -0.44, 0.31, -0.29]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frame); m.position.set(x, y, z); g.add(m);
    }
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.635, 0.635).translate(0, 0.31, 0), new THREE.MeshStandardMaterial({ color: '#b3202a', roughness: 0.6 })); strap.position.x = 0.25; g.add(strap);
  }
  return g;
}

// A glowing icon that floats over loot so it can be spotted from down the street.
const ICON = {};
export function lootIcon(type, color) {
  if (!ICON[type]) {
    ICON[type] = canvasTex(128, 128, (x, w, h) => {
      const gr = x.createRadialGradient(64, 64, 10, 64, 64, 64); gr.addColorStop(0, color); gr.addColorStop(0.55, color + '66'); gr.addColorStop(1, color + '00');
      x.fillStyle = gr; x.fillRect(0, 0, w, h);
      x.fillStyle = '#ffffff'; x.strokeStyle = '#0008'; x.lineWidth = 6; x.font = '900 52px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      const t = type === 'med' ? '+' : type === 'ammo' ? '▮▮' : type === 'crate' ? '◆' : '✦';
      x.strokeText(t, 64, 66); x.fillText(t, 64, 66);
    });
  }
  if (!ICON[type + 'm']) ICON[type + 'm'] = new THREE.SpriteMaterial({ map: ICON[type], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const sp = new THREE.Sprite(ICON[type + 'm']);
  sp.scale.setScalar(0.9); sp.renderOrder = 5;
  return sp;
}

// a soft column of light over loot, brightest at the bottom, so it reads from far away at night
const BEAMS = {};
let beamTex = null;
export function lootBeam(color, h = 4) {
  if (!beamTex) beamTex = canvasTex(4, 64, (x, w, hh) => { const gr = x.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,.3)'); gr.addColorStop(0.9, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,.15)'); x.fillStyle = gr; x.fillRect(0, 0, w, hh); });
  if (!BEAMS[color]) BEAMS[color] = new THREE.MeshBasicMaterial({ color, map: beamTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0.26 });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.75, h, 16, 1, true), BEAMS[color]); m.position.y = h / 2; m.renderOrder = 4;
  return m;
}
