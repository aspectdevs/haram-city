import { G, THREE, mat, tint, clamp, damp, angDiff, dampAngle, pick, rand, resolveCircle, pointBlocked, hyp } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { N, CELL, HALF, LANE, roadPos, bc, groundY, onBlock, blockOf, district, curb } from './world.js';

let scene;
const humanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
// soft contact shadow under every person (keeps them grounded when shadow maps are off)
const footTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const footMat = new THREE.MeshBasicMaterial({ map: footTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
const footGeo = new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2);
footGeo.userData.shared = true;
// when the person is knocked over or lying down, the ground shadow would stand upright: collapse it
function footCheck() { const r = this.parent; if (r && (Math.abs(r.rotation.x) > 0.3 || Math.abs(r.rotation.z) > 0.3)) this.matrixWorld.makeScale(0, 0, 0); }

// ---------- Humans ----------
function part(geo, color, x = 0, y = 0, z = 0, o = {}) {
  const g = geo.clone();
  if (o.sx || o.sy || o.sz) g.scale(o.sx || 1, o.sy || 1, o.sz || 1);
  if (o.rx) g.rotateX(o.rx);
  if (o.rz) g.rotateZ(o.rz);
  g.translate(x, y, z);
  return tint(g, color);
}
const HG = {
  leg: new THREE.CapsuleGeometry(0.088, 0.6, 3, 8),
  arm: new THREE.CapsuleGeometry(0.064, 0.42, 3, 8),
  hand: new THREE.SphereGeometry(0.058, 8, 6),
  shoe: new THREE.CapsuleGeometry(0.068, 0.16, 3, 8).rotateX(Math.PI / 2),
  sole: new THREE.BoxGeometry(0.15, 0.04, 0.3),
  torso: new THREE.CapsuleGeometry(0.19, 0.36, 4, 12),
  shoulders: new THREE.CapsuleGeometry(0.1, 0.34, 3, 10).rotateZ(Math.PI / 2),
  hips: new THREE.CapsuleGeometry(0.14, 0.14, 3, 10).rotateZ(Math.PI / 2),
  belt: new THREE.CylinderGeometry(0.178, 0.178, 0.05, 16),
  buckle: new THREE.BoxGeometry(0.06, 0.04, 0.02),
  head: new THREE.SphereGeometry(0.13, 18, 14),
  jaw: new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
  hair: new THREE.SphereGeometry(0.138, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
  quiff: new THREE.SphereGeometry(0.1, 12, 8),
  curl: new THREE.SphereGeometry(0.05, 8, 6),
  sclera: new THREE.SphereGeometry(0.02, 10, 8),
  pupil: new THREE.SphereGeometry(0.0115, 8, 6),
  brow: new THREE.BoxGeometry(0.05, 0.011, 0.012),
  nose: new THREE.ConeGeometry(0.02, 0.05, 6).rotateX(Math.PI / 2),
  ear: new THREE.SphereGeometry(0.03, 8, 6),
  mouth: new THREE.BoxGeometry(0.046, 0.009, 0.01),
  skirt: new THREE.CylinderGeometry(0.2, 0.3, 0.86, 14),
  kufi: new THREE.CylinderGeometry(0.108, 0.116, 0.075, 16),
  beard: new THREE.SphereGeometry(0.137, 16, 8, -Math.PI * 0.08, Math.PI * 1.16, Math.PI * 0.56, Math.PI * 0.34),
  stache: new THREE.CapsuleGeometry(0.012, 0.05, 2, 6).rotateZ(Math.PI / 2),
  neck: new THREE.CylinderGeometry(0.056, 0.062, 0.12, 8),
  hijab: new THREE.SphereGeometry(0.162, 16, 12, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9),
  shawl: new THREE.CylinderGeometry(0.15, 0.27, 0.24, 14),
  lens: new THREE.BoxGeometry(0.075, 0.045, 0.012),
  bridge: new THREE.BoxGeometry(0.05, 0.012, 0.012),
  chain: new THREE.TorusGeometry(0.115, 0.013, 6, 20),
  tie: new THREE.BoxGeometry(0.05, 0.34, 0.02),
  shirt: new THREE.BoxGeometry(0.13, 0.32, 0.02),
  panel: new THREE.BoxGeometry(0.15, 0.44, 0.03),
  lapel: new THREE.BoxGeometry(0.05, 0.3, 0.025),
  brim: new THREE.BoxGeometry(0.17, 0.016, 0.13),
  apron: new THREE.BoxGeometry(0.3, 0.62, 0.02),
  chef: new THREE.CylinderGeometry(0.12, 0.105, 0.16, 12),
  collar: new THREE.TorusGeometry(0.15, 0.04, 6, 16),
  hood: new THREE.TorusGeometry(0.12, 0.055, 8, 16, Math.PI),
  pack: new THREE.BoxGeometry(0.3, 0.38, 0.14),
  stripe: new THREE.BoxGeometry(0.012, 0.62, 0.03),
  cuff: new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10),
  slick: new THREE.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
  knee: new THREE.BoxGeometry(0.12, 0.1, 0.05),
};
// shade a hex colour lighter (k > 0) or darker (k < 0)
function shade(hex, k) { const c = new THREE.Color(hex); if (k >= 0) c.lerp(new THREE.Color('#ffffff'), k); else c.multiplyScalar(1 + k); return '#' + c.getHexString(); }
export function makeHuman(o) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const skin = o.skin || '#c68a5e', top = o.top || '#dddddd', bot = o.bottom || '#333333', shoe = o.shoes || '#1d1d1d', hair = o.hair || '#1a120c';
  const outer = o.jacket || top, sleeve = o.sleeve || outer;
  const bp = [];
  // torso, rounded shoulders and hips
  bp.push(part(HG.torso, outer, 0, 1.27, 0, { sz: 0.68 }));
  bp.push(part(HG.shoulders, outer, 0, 1.44, -0.005, { sz: 0.72 }));
  if (!o.long) { bp.push(part(HG.hips, bot, 0, 0.98, 0, { sz: 0.75 })); bp.push(part(HG.belt, o.belt || '#141414', 0, 1.04, 0, { sz: 0.74 })); bp.push(part(HG.buckle, '#c9ccd1', 0, 1.04, 0.133)); }
  if (o.jacket) {
    // open jacket: the top shows through down the front, with lapels either side
    bp.push(part(HG.panel, top, 0, 1.25, 0.118));
    bp.push(part(HG.lapel, shade(o.jacket, -0.25), -0.075, 1.31, 0.122, { rz: -0.12 }), part(HG.lapel, shade(o.jacket, -0.25), 0.075, 1.31, 0.122, { rz: 0.12 }));
  }
  if (o.long) bp.push(part(HG.skirt, o.long, 0, 0.55, 0));
  if (o.hood) bp.push(part(HG.hood, o.hood, 0, 1.53, -0.09, { rx: -0.35 }));
  if (o.pack) bp.push(part(HG.pack, o.pack, 0, 1.25, -0.17));
  // head and face
  bp.push(part(HG.neck, skin, 0, 1.56, 0));
  bp.push(part(HG.head, skin, 0, 1.69, 0));
  bp.push(part(HG.jaw, skin, 0, 1.665, 0.012, { sx: 0.95 }));
  bp.push(part(HG.ear, skin, -0.128, 1.685, -0.005, { sx: 0.5 }), part(HG.ear, skin, 0.128, 1.685, -0.005, { sx: 0.5 }));
  bp.push(part(HG.nose, shade(skin, -0.12), 0, 1.675, 0.13));
  const sc = o.sclera || '#f4f1ea', eye = o.eye || '#1a1410';
  for (const sx of [-1, 1]) {
    bp.push(part(HG.sclera, sc, sx * 0.046, 1.706, 0.113, { sz: 0.45, sy: 0.85 }));
    bp.push(part(HG.pupil, eye, sx * 0.046, 1.705, 0.1215, { sz: 0.5 }));
    bp.push(part(HG.brow, o.browColor || hair, sx * 0.047, 1.736, 0.121, { rz: sx * (o.angry ? 0.25 : -0.08) }));
  }
  if (!o.beard) bp.push(part(HG.mouth, shade(skin, -0.35), 0, 1.632, 0.118));
  if (o.hijab) { bp.push(part(HG.hijab, o.hijab, 0, 1.70, -0.01, { sy: 1.08 })); bp.push(part(HG.shawl, o.hijab, 0, 1.51, 0)); }
  else if (o.slick) bp.push(part(HG.slick, hair, 0, 1.705, -0.012, { rx: -0.25 }));
  else if (!o.bald) {
    bp.push(part(HG.hair, hair, 0, 1.70, -0.012, { rx: -0.2 }));
    const style = o.hairStyle || 'quiff';
    if (style === 'quiff' && !o.kufi && !o.cap && !o.chef) bp.push(part(HG.quiff, hair, 0, 1.80, 0.035, { sy: 0.45, sz: 1.05 }));
    if (style === 'curly' && !o.kufi && !o.cap) for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; bp.push(part(HG.curl, hair, Math.cos(a) * 0.08, 1.81 + (i % 2) * 0.015, Math.sin(a) * 0.07)); }
    if (style === 'long') bp.push(part(HG.hair, hair, 0, 1.62, -0.04, { sy: 1.6, sz: 0.9 }));
  }
  if (o.beard) { const bc = o.beardColor || hair; bp.push(part(HG.beard, bc, 0, 1.69, 0.008)); bp.push(part(HG.stache, bc, 0, 1.655, 0.134)); bp.push(part(HG.mouth, shade(skin, -0.5), 0, 1.628, 0.139)); }
  if (o.kufi) bp.push(part(HG.kufi, o.kufi, 0, 1.80, -0.01));
  if (o.cap) { bp.push(part(HG.hair, o.cap, 0, 1.715, 0)); bp.push(part(HG.brim, o.cap, 0, 1.76, 0.125)); }
  if (o.chef) bp.push(part(HG.chef, '#f4f4f4', 0, 1.87, 0));
  if (o.glasses) { const gc = o.glasses === true ? '#0c0c0c' : o.glasses; bp.push(part(HG.lens, gc, -0.047, 1.708, 0.127), part(HG.lens, gc, 0.047, 1.708, 0.127), part(HG.bridge, '#0c0c0c', 0, 1.715, 0.128)); }
  if (o.chain) bp.push(part(HG.chain, '#e8b84a', 0, 1.47, 0.06, { rx: 1.2 }));
  if (o.shirt) bp.push(part(HG.shirt, o.shirt, 0, 1.33, 0.128));
  if (o.tie) bp.push(part(HG.tie, o.tie, 0, 1.31, 0.138));
  if (o.collar) bp.push(part(HG.collar, o.collar, 0, 1.52, 0, { rx: Math.PI / 2, sz: 0.7 }));
  if (o.apron) bp.push(part(HG.apron, '#f1efe8', 0, 1.1, 0.14));
  if (o.logo) bp.push(part(HG.buckle, o.logo, 0, 1.36, 0.13, { sx: 1.6, sy: 2 }));
  const bm = new THREE.Mesh(mergeGeometries(bp), humanMat); bm.castShadow = true; body.add(bm);
  const foot = new THREE.Mesh(footGeo, footMat); foot.position.y = 0.03; foot.renderOrder = -1; foot.onBeforeRender = footCheck; root.add(foot);
  // legs (left and right differ when the trousers have a side stripe) and two-tone sneakers
  const legGeo = (side) => {
    const lp = [part(HG.leg, bot, 0, -0.41, 0), part(HG.shoe, shoe, 0, -0.84, 0.045), part(HG.sole, o.sole || shade(shoe, 0.75), 0, -0.9, 0.045)];
    if (o.stripe) lp.push(part(HG.stripe, o.stripe, side * 0.088, -0.38, 0));
    if (o.knee) lp.push(part(HG.knee, o.knee, 0, -0.44, 0.07));
    return mergeGeometries(lp);
  };
  const armGeo = mergeGeometries([part(HG.arm, sleeve, 0, -0.27, 0), part(HG.cuff, o.cuff || shade(sleeve, -0.2), 0, -0.47, 0), part(HG.hand, skin, 0, -0.55, 0)]);
  const limb = (geo, x, y) => { const g = new THREE.Group(); g.position.set(x, y, 0); const m = new THREE.Mesh(geo, humanMat); m.castShadow = true; g.add(m); body.add(g); return g; };
  const legL = limb(o.stripe ? legGeo(-1) : legGeo(0), -0.1, 0.95), legR = limb(o.stripe ? legGeo(1) : legGeo(0), 0.1, 0.95);
  const armL = limb(armGeo, -0.27, 1.47), armR = limb(armGeo, 0.27, 1.47);
  armL.rotation.z = 0.1; armR.rotation.z = -0.1;
  return {
    root, body, legL, legR, armL, armR, phase: Math.random() * 6,
    anim(speed, dt) {
      const s = Math.min(speed / 1.4, 1), run = clamp((speed - 2.6) / 3, 0, 1);
      if (s < 0.05) {
        // idle: breathing and a slight weight shift
        const b = Math.sin(G.t * 1.7 + this.phase) * 0.03;
        this.legL.rotation.x = damp(this.legL.rotation.x, 0, 10, dt); this.legR.rotation.x = damp(this.legR.rotation.x, 0, 10, dt);
        this.armL.rotation.x = damp(this.armL.rotation.x, b, 8, dt); this.armR.rotation.x = damp(this.armR.rotation.x, -b, 8, dt);
        this.body.position.y = damp(this.body.position.y, Math.sin(G.t * 2.2 + this.phase) * 0.006, 10, dt); this.body.rotation.x = damp(this.body.rotation.x, 0, 8, dt);
        this.body.rotation.z = damp(this.body.rotation.z, Math.sin(G.t * 0.6 + this.phase) * 0.015, 4, dt);
        return;
      }
      this.phase += dt * (2.6 + speed * 1.15);
      const sw = s * (0.5 + run * 0.4), p = Math.sin(this.phase);
      this.legL.rotation.x = p * sw; this.legR.rotation.x = -p * sw;
      this.armL.rotation.x = -p * sw * (0.8 + run * 0.4); this.armR.rotation.x = p * sw * (0.8 + run * 0.4);
      this.body.position.y = Math.abs(Math.cos(this.phase)) * 0.045 * s;
      this.body.rotation.x = run * 0.14; this.body.rotation.z = p * 0.03 * s;
    },
  };
}
export const LOOKS = {
  // Yusuf's four stages: the good son, the drift, the dealer, the boss
  yusuf0: { skin: '#b9825a', top: '#f3f0e8', long: '#f3f0e8', kufi: '#ffffff', beard: true, hair: '#1b130e', shoes: '#6b4a2a' },
  yusuf1: { skin: '#b9825a', top: '#f2f2ee', jacket: '#3c5a7a', bottom: '#2c3b55', shoes: '#efefef', sole: '#ffffff', beard: true, hair: '#1b130e', belt: '#5a3a22' },
  yusuf2: { skin: '#b9825a', top: '#f2f2f2', jacket: '#18181a', bottom: '#222831', shoes: '#111', sole: '#e8e8e8', beard: true, hair: '#1b130e', chain: true, glasses: true, collar: '#18181a' },
  yusuf3: { skin: '#b9825a', top: '#141519', shirt: '#f2f2f2', tie: '#a3121f', jacket: '#141519', bottom: '#141519', shoes: '#0a0a0a', sole: '#0a0a0a', beard: true, hair: '#1b130e', slick: true, chain: true, glasses: true },
  mom: { skin: '#c28d64', top: '#3e4a61', long: '#3e4a61', hijab: '#7b2d43', shoes: '#2a2a2a' },
  imam: { skin: '#a8754e', top: '#ece4d2', long: '#ece4d2', kufi: '#ffffff', beard: true, beardColor: '#d8d4cc', hair: '#9a9590' },
  rami: { skin: '#c48c62', top: '#c0262f', hood: '#a01f27', bottom: '#1d1d1d', stripe: '#f4f4f4', shoes: '#f4f4f4', sole: '#c0262f', chain: true, hair: '#140d09', cap: '#111111' },
  rayyan: { skin: '#d5a27c', top: '#151515', jacket: '#efeee9', bottom: '#efeee9', shoes: '#efeee9', sole: '#c9a24a', glasses: true, chain: true, slick: true, beard: true, hair: '#1a120c', angry: true, belt: '#c9a24a' },
  muhammad: { skin: '#b07a52', top: '#1f8a70', hood: '#1a7560', bottom: '#2b2b2b', shoes: '#f2f2f2', sole: '#1f8a70', beard: true, hair: '#140d09', cap: '#f2f2f2', logo: '#f2f2f2' },
  jinx: { skin: '#9b6a45', top: '#202022', hood: '#2a2a2c', bottom: '#202022', stripe: '#c0262f', shoes: '#3a3a3a', cap: '#2a2a2a', angry: true },
  viper: { skin: '#c99a72', top: '#151515', jacket: '#1f6b45', bottom: '#151515', shoes: '#111', glasses: true, hair: '#0f0f0f', angry: true },
  karim: { skin: '#b07a52', top: '#8a6a4e', bottom: '#4a3a2e', apron: true, chef: true, beard: true, beardColor: '#b8b2aa', hair: '#7a746e' },
  fatima: { skin: '#c99872', top: '#556b2f', long: '#556b2f', hijab: '#c47f2c' },
  omar: { skin: '#a06a42', top: '#e9e4d8', jacket: '#2f5d8c', bottom: '#3a3a3a', beard: true, kufi: '#e8e4dc' },
  tariq: { skin: '#c79a74', top: '#7a7f86', jacket: '#4a4f56', bottom: '#2e2e2e', stripe: '#e67e22', knee: '#e67e22', shoes: '#3a2a1a', hair: '#241a12', hairStyle: 'curly', pack: '#2a2d32' },
  leila: { skin: '#d1a07a', top: '#2b2b2b', jacket: '#141414', long: '#2b2b2b', hijab: '#c2185b', glasses: '#2a1a24' },
  saba: { skin: '#c99a72', top: '#f4f4f4', long: '#f4f4f4', hijab: '#2a6f97' },
  ron: { skin: '#6e4a30', top: '#1b1c22', shirt: '#1b1c22', bottom: '#1b1c22', shoes: '#0a0a0a', collar: '#ffffff', glasses: true, beard: true, beardColor: '#cfcac2', hair: '#bdb8b0' },
  cop: { skin: '#a8754e', top: '#2c3e5e', jacket: '#1c2a44', bottom: '#1c2a44', shoes: '#0a0a0a', cap: '#1c2a44', hair: '#1a120c', belt: '#0a0a0a' },
  zaid: { skin: '#a06a42', top: '#2a4f7a', jacket: '#f2f2f2', bottom: '#2a4f7a', shoes: '#eee', sole: '#2a4f7a', hair: '#140d09', logo: '#d62839' },
  goon: { skin: '#a77650', top: '#2a2a2a', jacket: '#111214', bottom: '#111214', glasses: true, bald: true, angry: true },
  // extra crew skins
  runner: { skin: '#c68642', top: '#c0262f', hood: '#a01f27', bottom: '#1d1d1d', stripe: '#ffffff', shoes: '#ffffff', sole: '#c0262f', hair: '#120c08', cap: '#c0262f', logo: '#ffffff' },
  shadow: { skin: '#8d5524', top: '#111114', hood: '#17171b', bottom: '#111114', shoes: '#141418', sole: '#8a3cff', hair: '#0a0a0a', glasses: '#24124a', beard: true, logo: '#8a3cff' },
  desert: { skin: '#b9825a', top: '#d8cfb8', jacket: '#8a7350', bottom: '#5a5440', shoes: '#6b4a2a', sole: '#3a2a1a', beard: true, kufi: '#f2efe6', pack: '#5a4a32', knee: '#4a4434', hair: '#1b130e' },
};
const SKINS = ['#8d5524', '#c68642', '#e0ac69', '#b9825a', '#a86b42', '#6b4226', '#d1a07a'];
export function randomLook() {
  const skin = pick(SKINS), r = Math.random();
  if (r < 0.38) return { skin, hijab: pick(['#7b2d43', '#2f5d62', '#c47f2c', '#3a3a5a', '#e8e0d0', '#5a2a5a', '#1d1d1d', '#b8574a']), top: pick(['#3e4a61', '#2b2b2b', '#5a4a3a', '#6b2a3a', '#2f4a3a', '#8a7a6a']), get long() { return this.top; } };
  if (r < 0.55) return { skin, top: pick(['#f3f0e8', '#e2dccd', '#cfc8b8', '#9a9a9a']), get long() { return this.top; }, kufi: Math.random() < 0.6 ? '#ffffff' : null, beard: Math.random() < 0.7, hair: '#1a120c' };
  return { skin, top: pick(['#c0392b', '#2f5d8c', '#e8e8e8', '#3a3a3a', '#d4a537', '#5a7a3a', '#7a4a8a', '#e67e22', '#1abc9c']), bottom: pick(['#2c3b55', '#333', '#5a4a3a', '#1d1d1d', '#7a7064']), shoes: pick(['#111', '#eee', '#6b4a2a']), beard: Math.random() < 0.4, cap: Math.random() < 0.2 ? pick(['#111', '#c0392b', '#2f5d8c']) : null, hair: pick(['#1a120c', '#3a2a1a', '#0d0d0d']) };
}

// ---------- Cars ----------
const PROF = {
  sedan: { L: 4.5, W: 1.82, wb: 2.7, wr: 0.36, body: [[-2.25, 0.32], [2.25, 0.32], [2.3, 0.62], [2.18, 0.84], [0.95, 0.95], [-1.5, 1.0], [-2.2, 0.95], [-2.3, 0.62]], cab: [[0.95, 0.95], [0.2, 1.42], [-1.05, 1.44], [-1.6, 1.0]], max: 31, acc: 10, steer: 0.55, grip: 7, brake: 22 },
  hatch: { L: 3.9, W: 1.72, wb: 2.4, wr: 0.33, body: [[-1.95, 0.3], [1.95, 0.3], [2.0, 0.6], [1.88, 0.84], [0.9, 0.94], [-1.92, 1.0], [-2.0, 0.6]], cab: [[0.9, 0.94], [0.25, 1.45], [-1.72, 1.48], [-1.95, 1.0]], max: 27, acc: 8.5, steer: 0.6, grip: 6.5, brake: 18 },
  sports: { L: 4.4, W: 1.9, wb: 2.6, wr: 0.35, body: [[-2.2, 0.28], [2.2, 0.28], [2.28, 0.48], [2.1, 0.68], [0.55, 0.84], [-1.45, 0.9], [-2.2, 0.86], [-2.28, 0.55]], cab: [[0.55, 0.84], [-0.15, 1.17], [-0.95, 1.19], [-1.6, 0.89]], max: 42, acc: 16, steer: 0.5, grip: 8.5, brake: 28 },
  van: { L: 5.0, W: 2.0, wb: 3.1, wr: 0.4, ty: 1.0, body: [[-2.5, 0.42], [2.5, 0.42], [2.55, 0.85], [2.4, 1.15], [1.6, 1.3], [0.7, 1.3], [0.7, 2.3], [-2.5, 2.3], [-2.55, 0.85]], cab: [[1.6, 1.3], [0.95, 2.25], [0.7, 2.25], [0.7, 1.3]], max: 27, acc: 8.5, steer: 0.5, grip: 6, brake: 17 },
  suv: { L: 4.7, W: 1.95, wb: 2.85, wr: 0.42, body: [[-2.35, 0.42], [2.35, 0.42], [2.4, 0.75], [2.3, 1.05], [1.2, 1.15], [-2.3, 1.15], [-2.4, 0.8]], cab: [[1.2, 1.15], [0.6, 1.8], [-2.15, 1.82], [-2.3, 1.15]], max: 29, acc: 9.5, steer: 0.52, grip: 6.5, brake: 19 },
};
const BASE = { van: 'van', sedan: 'sedan', hatch: 'hatch', sports: 'sports', suv: 'suv', police: 'sedan', taxi: 'sedan', gt: 'sports', phantom: 'sports' };
const OVR = { police: { max: 39, acc: 15 }, gt: { max: 46, acc: 18, grip: 9 }, phantom: { max: 45, acc: 17, grip: 9 } };
const geoCache = {};
function extrude(points, width) {
  const s = new THREE.Shape(points.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 1 });
  g.translate(0, 0, -(width - 0.1) / 2); g.rotateY(-Math.PI / 2);
  return g;
}
function carGeos(type) {
  if (geoCache[type]) return geoCache[type];
  const P = PROF[BASE[type]], W = P.W, L = P.L, sporty = BASE[type] === 'sports';
  const body = extrude(P.body, W);
  const c1 = P.cab[1], c2 = P.cab[2], roofLen = c1[0] - c2[0], roofY = Math.max(c1[1], c2[1]);
  const parts = [body, new THREE.BoxGeometry(W - 0.3, 0.06, roofLen * 0.92).translate(0, roofY + 0.02, (c1[0] + c2[0]) / 2)];
  // side mirrors
  const mz = P.cab[0][0] - 0.12, my = P.cab[0][1] + 0.12;
  for (const sx of [-1, 1]) parts.push(new THREE.BoxGeometry(0.22, 0.13, 0.16).translate(sx * (W / 2 + 0.06), my, mz));
  if (type === 'gt' || type === 'phantom') parts.push(new THREE.BoxGeometry(W - 0.1, 0.06, 0.4).translate(0, 1.15, -L / 2 + 0.2), new THREE.BoxGeometry(0.08, 0.28, 0.12).translate(-0.6, 1.0, -L / 2 + 0.25), new THREE.BoxGeometry(0.08, 0.28, 0.12).translate(0.6, 1.0, -L / 2 + 0.25));
  const paint = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p));
  const cab = extrude(P.cab, W - 0.28);
  const D = '#121212', C = '#c9ccd1', bodyLow = P.body[0][1];
  const trimParts = [
    tint(new THREE.BoxGeometry(W + 0.06, 0.22, 0.25).translate(0, bodyLow + 0.12, L / 2 - 0.02), D),
    tint(new THREE.BoxGeometry(W + 0.06, 0.22, 0.25).translate(0, bodyLow + 0.12, -L / 2 + 0.02), D),
    // grille with a chrome bar
    tint(new THREE.BoxGeometry(W * 0.52, 0.16, 0.04).translate(0, bodyLow + 0.32, L / 2 + 0.07), '#070707'),
    tint(new THREE.BoxGeometry(W * 0.52, 0.025, 0.05).translate(0, bodyLow + 0.4, L / 2 + 0.075), C),
    // number plates
    tint(new THREE.BoxGeometry(0.52, 0.13, 0.02).translate(0, bodyLow + 0.12, L / 2 + 0.15), '#f2efe6'),
    tint(new THREE.BoxGeometry(0.52, 0.13, 0.02).translate(0, bodyLow + 0.12, -L / 2 - 0.15), '#f2efe6'),
    // side skirts
    tint(new THREE.BoxGeometry(0.06, 0.12, P.wb - 0.6).translate(-W / 2 - 0.02, bodyLow + 0.05, 0), D),
    tint(new THREE.BoxGeometry(0.06, 0.12, P.wb - 0.6).translate(W / 2 + 0.02, bodyLow + 0.05, 0), D),
    // chrome beltline, door seams and handles
    tint(new THREE.BoxGeometry(W + 0.015, 0.025, roofLen + 0.6).translate(0, P.cab[0][1] - 0.02, (P.cab[0][0] + P.cab[3][0]) / 2), C),
  ];
  const seamZ = (P.cab[0][0] + P.cab[3][0]) / 2, seamTop = P.cab[0][1] - 0.05;
  for (const sx of [-1, 1]) {
    trimParts.push(tint(new THREE.BoxGeometry(0.02, seamTop - bodyLow - 0.1, 0.02).translate(sx * (W / 2 + 0.005), (seamTop + bodyLow) / 2 + 0.05, seamZ), '#202020'));
    trimParts.push(tint(new THREE.BoxGeometry(0.03, 0.04, 0.16).translate(sx * (W / 2 + 0.01), seamTop - 0.12, seamZ + 0.3), C));
    if (!sporty || BASE[type] === 'van') trimParts.push(tint(new THREE.BoxGeometry(0.03, 0.04, 0.16).translate(sx * (W / 2 + 0.01), seamTop - 0.12, seamZ - 0.75), C));
  }
  // wheel arches
  for (const sz of [1, -1]) {
    const arch = new THREE.CylinderGeometry(P.wr + 0.1, P.wr + 0.1, W + 0.02, 16, 1, true, -Math.PI / 2, Math.PI);
    arch.rotateZ(Math.PI / 2); arch.translate(0, P.wr, sz * P.wb / 2);
    trimParts.push(tint(arch.index ? arch.toNonIndexed() : arch, '#0b0b0b'));
  }
  // exhausts
  const ex = sporty ? [-0.45, -0.3, 0.3, 0.45] : [W / 2 - 0.45];
  for (const x of ex) trimParts.push(tint(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 8).rotateX(Math.PI / 2).translate(x, bodyLow + 0.02, -L / 2 - 0.08), C));
  if (type === 'police') { trimParts.push(tint(new THREE.BoxGeometry(W + 0.03, 0.3, 2.2).translate(0, 0.66, 0.1), '#f4f4f4')); trimParts.push(tint(new THREE.BoxGeometry(1.2, 0.12, 0.35).translate(0, 1.5, -0.3), '#1a1a1a')); trimParts.push(tint(new THREE.BoxGeometry(W + 0.08, 0.12, 0.3).translate(0, 0.42, L / 2 + 0.12), '#1a1a1a')); }
  if (type === 'taxi') trimParts.push(tint(new THREE.BoxGeometry(0.7, 0.2, 0.3).translate(0, 1.55, -0.3), '#ffe26a'), tint(new THREE.BoxGeometry(W + 0.02, 0.1, 2.6).translate(0, 0.7, 0), '#1a1a1a'));
  if (BASE[type] === 'suv' || BASE[type] === 'van') for (const sx of [-1, 1]) trimParts.push(tint(new THREE.BoxGeometry(0.06, 0.05, roofLen + (BASE[type] === 'van' ? 2.8 : 0.4)).translate(sx * (W / 2 - 0.25), (BASE[type] === 'van' ? 2.33 : roofY + 0.07), (c1[0] + c2[0]) / 2 - (BASE[type] === 'van' ? 1.4 : 0)), '#2a2a2a'));
  const trim = mergeGeometries(trimParts.map((p) => p.index ? p.toNonIndexed() : p));
  const hy = P.body[3][1] - 0.18, ty = P.ty || P.body[P.body.length - 2][1] - 0.2;
  const lp = [
    tint(new THREE.BoxGeometry(0.42, 0.11, 0.06).translate(-W / 2 + 0.33, hy, L / 2 + 0.01), '#fff4d8'),
    tint(new THREE.BoxGeometry(0.42, 0.11, 0.06).translate(W / 2 - 0.33, hy, L / 2 + 0.01), '#fff4d8'),
    tint(new THREE.BoxGeometry(0.46, 0.03, 0.065).translate(-W / 2 + 0.33, hy - 0.09, L / 2 + 0.015), '#dff2ff'),
    tint(new THREE.BoxGeometry(0.46, 0.03, 0.065).translate(W / 2 - 0.33, hy - 0.09, L / 2 + 0.015), '#dff2ff'),
    tint(new THREE.BoxGeometry(0.44, 0.12, 0.06).translate(-W / 2 + 0.31, ty, -L / 2 - 0.01), '#d01020'),
    tint(new THREE.BoxGeometry(0.44, 0.12, 0.06).translate(W / 2 - 0.31, ty, -L / 2 - 0.01), '#d01020'),
  ];
  if (sporty) lp.push(tint(new THREE.BoxGeometry(W - 0.9, 0.035, 0.05).translate(0, ty + 0.02, -L / 2 - 0.012), '#ff1a2a'));
  const lights = mergeGeometries(lp);
  // wheels: tyre, sidewall, rim with five spokes, hub
  const wr = P.wr, wp = [
    tint(new THREE.CylinderGeometry(wr, wr, 0.26, 22).rotateZ(Math.PI / 2), '#121212'),
    tint(new THREE.CylinderGeometry(wr * 0.82, wr * 0.82, 0.27, 18).rotateZ(Math.PI / 2), '#1d1d1d'),
    tint(new THREE.CylinderGeometry(wr * 0.66, wr * 0.66, 0.275, 18).rotateZ(Math.PI / 2), '#3a3d42'),
    tint(new THREE.CylinderGeometry(wr * 0.16, wr * 0.16, 0.3, 10).rotateZ(Math.PI / 2), sporty ? '#c9a24a' : '#d8dadd'),
  ];
  for (let i = 0; i < 5; i++) { const g = new THREE.BoxGeometry(0.29, wr * 1.22, 0.075); g.rotateX((i / 5) * Math.PI * 2); wp.push(tint(g, sporty ? '#2a2a2e' : '#c6c9cd')); }
  const wheel = mergeGeometries(wp.map((p) => p.index ? p.toNonIndexed() : p));
  return (geoCache[type] = { paint, cab, trim, lights, wheel, P });
}
// soft contact shadow under every car, and headlight glow at night
const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.6, 'rgba(0,0,0,0.4)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,250,235,1)'); g.addColorStop(0.25, 'rgba(255,235,200,0.45)'); g.addColorStop(1, 'rgba(255,220,180,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
export const glowMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: true });
const beamTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 0, 0, 32, 30, 110); g.addColorStop(0, 'rgba(255,240,210,0.55)'); g.addColorStop(1, 'rgba(255,240,210,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(26, 0); x.lineTo(38, 0); x.lineTo(64, 128); x.lineTo(0, 128); x.fill(); return new THREE.CanvasTexture(c); })();
export const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -6 });
const beamGeo = new THREE.PlaneGeometry(4.2, 11).rotateX(-Math.PI / 2).rotateY(Math.PI);
const paintCache = {};
const paintMat = (c) => paintCache[c] || (paintCache[c] = new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 }));
const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0b1016', metalness: 0.9, roughness: 0.06 });
const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 });
export const carLightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const sirenR = new THREE.MeshBasicMaterial({ color: '#ff2030' }), sirenB = new THREE.MeshBasicMaterial({ color: '#2050ff' });
const sirenGeo = new THREE.BoxGeometry(0.5, 0.14, 0.3);

export class Vehicle {
  constructor(type, color) {
    this.type = type;
    const g = carGeos(type);
    this.P = g.P; this.spec = Object.assign({}, g.P, OVR[type] || {});
    this.color = color;
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const pm = new THREE.Mesh(g.paint, paintMat(color)); pm.castShadow = true; body.add(pm);
    this.cab = new THREE.Mesh(g.cab, glassMat); body.add(this.cab);
    const trim = new THREE.Mesh(g.trim, trimMat); body.add(trim); this.trim = trim;
    body.add(new THREE.Mesh(g.lights, carLightMat));
    if (type === 'police') { const r = new THREE.Mesh(sirenGeo, sirenR); r.position.set(-0.3, 1.6, -0.3); const b = new THREE.Mesh(sirenGeo, sirenB); b.position.set(0.3, 1.6, -0.3); body.add(r, b); }
    this.wheels = [];
    const P = this.P;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const piv = new THREE.Group(); piv.position.set(sx * (P.W / 2 - 0.12), P.wr, sz * P.wb / 2);
      const w = new THREE.Mesh(g.wheel, wheelMat); piv.add(w); root.add(piv);
      this.wheels.push({ piv, w, front: sz > 0 });
    }
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(P.W * 1.35, P.L * 1.12).rotateX(-Math.PI / 2), blobMat); blob.position.y = 0.04; blob.renderOrder = -1; root.add(blob); this.blob = blob;
    const hy = P.body[3][1] - 0.18;
    this.glows = [];
    for (const sx of [-1, 1]) { const sp = new THREE.Sprite(glowMat); sp.scale.set(1.3, 1.3, 1); sp.position.set(sx * (P.W / 2 - 0.33), hy, P.L / 2 + 0.15); body.add(sp); this.glows.push(sp); }
    const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.set(0, 0.05, P.L / 2 + 5.4); beam.rotation.y = Math.PI; root.add(beam); this.beam = beam;
    this.mesh = root; this.body = body; scene.add(root);
    this.pos = new THREE.Vector3(); this.heading = 0; this.vx = 0; this.vz = 0; this.speed = 0; this.steer = 0; this.y = 0;
    this.kind = 'parked'; this.owned = false; this.stun = 0; this.r = P.W * 0.52; this.off = P.L * 0.28; this.mass = 1; this.impact = 0; this.alive = true; this.lat = 0; this.acc = 0;
    this.hp = 100; this.yawV = 0; this.crumple = 0; this.wreck = false; this.fxT = 0; this.paint = pm;
    G.vehicles.push(this);
  }
  place(x, z, h) { this.pos.set(x, groundY(x, z), z); this.y = this.pos.y; this.heading = h; this.vx = this.vz = this.speed = 0; this.sync(0); return this; }
  get fx() { return Math.sin(this.heading); }
  get fz() { return Math.cos(this.heading); }
  drive(dt, thr, st, hb) {
    const s = this.spec;
    const along0 = this.vx * this.fx + this.vz * this.fz;
    const target = st * s.steer * (1 - Math.min(Math.abs(along0) / s.max, 1) * 0.62);
    this.steer = damp(this.steer, target, 9, dt);
    if (this.wreck) { thr = 0; hb = true; }
    this.heading += (along0 * Math.tan(this.steer) / s.wb) * dt * (hb ? 1.4 : 1) + this.yawV * dt;
    this.yawV *= Math.exp(-2.6 * dt);
    const fx = this.fx, fz = this.fz, rx = -fz, rz = fx;
    let along = this.vx * fx + this.vz * fz, lat = this.vx * rx + this.vz * rz;
    const prev = along;
    if (thr > 0) along += s.acc * thr * Math.max(0.08, 1 - Math.max(0, along) / s.max) * dt;
    else if (thr < 0) { if (along > 0.5) along -= s.brake * -thr * dt; else if (along > -s.max * 0.3) along += thr * s.acc * 0.6 * dt; }
    along -= along * 0.06 * dt;
    if (!thr) along -= Math.sign(along) * Math.min(Math.abs(along), 2.2 * dt);
    if (hb) along -= Math.sign(along) * Math.min(Math.abs(along), 10 * dt);
    lat = damp(lat, 0, hb ? 1.4 : s.grip, dt);
    this.vx = fx * along + rx * lat; this.vz = fz * along + rz * lat;
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.speed = along; this.lat = lat; this.acc = (along - prev) / Math.max(dt, 1e-3);
    this.collideWorld();
  }
  collideWorld() {
    let n = null, hs = 1;
    for (const sgn of [1, -1]) {
      const c = { x: this.pos.x + this.fx * this.off * sgn, z: this.pos.z + this.fz * this.off * sgn };
      const ox = c.x, oz = c.z, h = resolveCircle(c, this.r);
      if (h) { this.pos.x += c.x - ox; this.pos.z += c.z - oz; n = h; hs = sgn; }
    }
    if (n) {
      const vn = this.vx * n.nx + this.vz * n.nz;
      if (vn < 0) {
        const jx = -n.nx * vn * 1.25, jz = -n.nz * vn * 1.25;
        this.vx += jx; this.vz += jz; this.impact = Math.max(this.impact, -vn); this.speed = this.vx * this.fx + this.vz * this.fz;
        const rx = this.fx * this.off * hs, rz = this.fz * this.off * hs;
        this.yawV += clamp((rz * jx - rx * jz) * 0.09, -3, 3);
        this.damage(-vn, this.pos.x + rx - n.nx * this.r, this.pos.z + rz - n.nz * this.r);
      }
    }
  }
  damage(imp, x, z) {
    if (imp < 4.5 || this.wreck) return;
    const fx = G.fx, y = this.y + 0.6;
    if (fx) { fx.emit('spark', x, y, z, Math.min(28, Math.round(imp * 1.4)), 2 + imp * 0.15); if (imp > 13) fx.emit('glass', x, y + 0.4, z, 14, 3); if (imp > 9) fx.emit('dust', x, 0.3, z, 3, 1); }
    this.jolt = Math.min(0.12, imp * 0.006) * (Math.random() < 0.5 ? -1 : 1);
    if (this.kind === 'racer' || this.story && !this.owned) return;
    this.hp -= (imp - 4.5) * 1.8; this.crumple = Math.min(1, this.crumple + imp * 0.012);
    if (this.owned && this.hp < 8) this.hp = 8;
    if (this.hp <= 0) this.explode();
  }
  explode() {
    this.wreck = true; this.hp = 0;
    const fx = G.fx, p = this.pos;
    if (fx) { fx.emit('flash', p.x, this.y + 1, p.z, 2, 0.5); fx.emit('fire', p.x, this.y + 0.8, p.z, 40, 5); fx.emit('spark', p.x, this.y + 1, p.z, 40, 9); fx.emit('dark', p.x, this.y + 1.5, p.z, 12, 2); fx.emit('glass', p.x, this.y + 1.2, p.z, 24, 6); }
    this.paint.material = paintMat('#1d1a17'); this.yawV += (Math.random() - 0.5) * 4; this.vx *= 0.3; this.vz *= 0.3;
    const wasCop = this.kind === 'police'; this.byPlayer = this.kind === 'player' || G.t - (this.hitT ?? -99) < 6; this.ai = null; if (this.kind === 'traffic' || this.kind === 'police') this.kind = 'parked'; this.copWreck = wasCop;
    this.burnT = 14;
    G.onExplode && G.onExplode(this);
  }
  repair() { this.hp = 100; this.crumple = 0; this.wreck = false; this.burnT = 0; this.paint.material = paintMat(this.color); }
  sync(dt) {
    if (dt && G.fx) {
      this.fxT -= dt;
      const hx = this.pos.x + this.fx * this.P.L * 0.36, hz = this.pos.z + this.fz * this.P.L * 0.36, hy = this.y + this.P.body[3][1];
      if (this.wreck && this.burnT > 0) { this.burnT -= dt; if (this.fxT <= 0) { this.fxT = 0.07; G.fx.emit('fire', this.pos.x, this.y + 1.1, this.pos.z, 2, 0.8); G.fx.emit('dark', this.pos.x, this.y + 1.6, this.pos.z, 1, 0.6); } }
      else if (!this.wreck && this.hp < 45 && this.fxT <= 0) { this.fxT = this.hp < 20 ? 0.08 : 0.2; G.fx.emit(this.hp < 20 ? 'dark' : 'smoke', hx, hy, hz, 1, 0.4); if (this.hp < 20) G.fx.emit('fire', hx, hy, hz, 1, 0.4); }
    }
    const cr = this.crumple; this.body.scale.set(1 - cr * 0.03, 1 - cr * 0.06, 1 - cr * 0.1);
    if (this.jolt) { this.body.rotation.z += this.jolt; this.jolt *= 0.5; if (Math.abs(this.jolt) < 0.002) this.jolt = 0; }
    this.y = damp(this.y, groundY(this.pos.x, this.pos.z), 14, dt || 1);
    this.mesh.position.set(this.pos.x, this.y, this.pos.z);
    this.mesh.rotation.y = this.heading;
    const sp = this.speed * (dt || 0) / this.P.wr;
    for (const w of this.wheels) { w.w.rotation.x += sp; if (w.front) w.piv.rotation.y = this.steer; }
    this.body.rotation.z = damp(this.body.rotation.z, clamp(-this.lat * 0.012 - this.steer * this.speed * 0.004, -0.08, 0.08), 6, dt || 1);
    this.body.rotation.x = damp(this.body.rotation.x, clamp(-this.acc * 0.003, -0.05, 0.05), 6, dt || 1);
  }
  remove() {
    if (!this.alive) return;
    this.alive = false; scene.remove(this.mesh);
    const i = G.vehicles.indexOf(this); if (i >= 0) G.vehicles.splice(i, 1);
  }
}

// ---------- Road graph ----------
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const valid = (i, j, d) => { const ni = i + DIRS[d][0], nj = j + DIRS[d][1]; return ni >= 0 && ni <= N && nj >= 0 && nj <= N; };
const rightOf = (d) => [-DIRS[d][1], DIRS[d][0]];
function entryPt(i, j, d) { const f = DIRS[d], r = rightOf(d); return { x: roadPos(i) - f[0] * 10 + r[0] * LANE, z: roadPos(j) - f[1] * 10 + r[1] * LANE, node: true }; }
function exitPt(i, j, d) { const f = DIRS[d], r = rightOf(d); return { x: roadPos(i) + f[0] * 10 + r[0] * LANE, z: roadPos(j) + f[1] * 10 + r[1] * LANE }; }
function chooseDir(i, j, d) {
  const opts = [d, (d + 1) % 4, (d + 3) % 4].filter((nd) => valid(i, j, nd));
  if (!opts.length) return (d + 2) % 4;
  if (opts.includes(d) && Math.random() < 0.55) return d;
  return pick(opts);
}
function extend(ai) {
  const { i, j, d } = ai, nd = ai.nd;
  if (nd !== d) { const r1 = rightOf(d), r2 = rightOf(nd); ai.q.push({ x: roadPos(i) + (r1[0] + r2[0]) * LANE, z: roadPos(j) + (r1[1] + r2[1]) * LANE, turn: true }); }
  ai.q.push(exitPt(i, j, nd));
  const ni = i + DIRS[nd][0], nj = j + DIRS[nd][1];
  ai.i = ni; ai.j = nj; ai.d = nd; ai.nd = chooseDir(ni, nj, nd);
  const e = entryPt(ni, nj, nd); e.slow = ai.nd !== nd; ai.q.push(e);
}
export function nearestNode(x, z) { return { i: clamp(Math.round((x + HALF) / CELL), 0, N), j: clamp(Math.round((z + HALF) / CELL), 0, N) }; }

// ---------- Traffic ----------
const TRAFFIC_N = 22, PED_N = 26;
const CAR_COLS = ['#e8e8e8', '#1d1d1f', '#9aa3ab', '#7a1f24', '#1f3f73', '#d8c9a3', '#2d5a3d', '#c76b1e', '#f2f2f2', '#3b3f46', '#b3b8bd', '#8a2b2b', '#4a6a8a'];
function randomCarType() { const r = Math.random(); return r < 0.37 ? 'sedan' : r < 0.57 ? 'hatch' : r < 0.77 ? 'suv' : r < 0.85 ? 'van' : r < 0.94 ? 'taxi' : 'sports'; }
function spawnTrafficCar(car, focus, near) {
  for (let tries = 0; tries < 20; tries++) {
    const n = nearestNode(focus.x + rand(-1, 1) * (near ? 140 : 240), focus.z + rand(-1, 1) * (near ? 140 : 240));
    const d = Math.floor(Math.random() * 4); if (!valid(n.i, n.j, d)) continue;
    const f = DIRS[d], r = rightOf(d), a = rand(14, CELL - 14);
    const x = roadPos(n.i) + f[0] * a + r[0] * LANE, z = roadPos(n.j) + f[1] * a + r[1] * LANE;
    const dist = hyp(x, z, focus.x, focus.z);
    if (dist < (near ? 30 : 150) || dist > 270) continue;
    if (G.vehicles.some((v) => v !== car && hyp(v.pos.x, v.pos.z, x, z) < 12)) continue;
    car.place(x, z, Math.atan2(f[0], f[1]));
    const ai = { i: n.i + f[0], j: n.j + f[1], d, q: [] };
    ai.nd = chooseDir(ai.i, ai.j, d);
    const e = entryPt(ai.i, ai.j, d); e.slow = ai.nd !== d; ai.q.push(e);
    car.ai = ai; car.kind = 'traffic'; car.speed = 8; car.stun = 0; car.mesh.visible = true;
    return true;
  }
  car.ai = null; car.mesh.visible = false;
  return false;
}
// ---------- Parked cars along the curbs ----------
const PARKED_N = 18;
function spawnParked(v, focus, near) {
  for (let tries = 0; tries < 30; tries++) {
    const bx = Math.floor((focus.x + rand(-1, 1) * (near ? 160 : 230) + HALF) / CELL), bz = Math.floor((focus.z + rand(-1, 1) * (near ? 160 : 230) + HALF) / CELL);
    if (bx < 0 || bx >= N || bz < 0 || bz >= N || district(bx, bz) === 'park') continue;
    const sp = curb(bx, bz, 'nsew'[Math.floor(Math.random() * 4)], rand(-25, 25));
    const dist = hyp(sp.x, sp.z, focus.x, focus.z);
    if (dist < (near ? 18 : 140) || dist > 250) continue;
    if (G.vehicles.some((o) => o !== v && o.alive && hyp(o.pos.x, o.pos.z, sp.x, sp.z) < 8)) continue;
    if (G.npcs.some((n) => hyp(n.pos.x, n.pos.z, sp.x, sp.z) < 6)) continue;
    v.place(sp.x, sp.z, sp.h + (Math.random() < 0.5 ? 0 : Math.PI)); v.kind = 'parked'; v.ai = null; v.mesh.visible = true;
    return true;
  }
  v.place(0, -9999, 0); v.mesh.visible = false;
  return false;
}
export function toTraffic(car) {
  const n = nearestNode(car.pos.x, car.pos.z);
  let best = -1, bd = -2;
  for (let d = 0; d < 4; d++) { const dot = DIRS[d][0] * car.fx + DIRS[d][1] * car.fz; if (dot > bd) { bd = dot; best = d; } }
  let i = n.i, j = n.j;
  const past = (car.pos.x - roadPos(i)) * DIRS[best][0] + (car.pos.z - roadPos(j)) * DIRS[best][1] > -2;
  if (past) { i += DIRS[best][0]; j += DIRS[best][1]; }
  if (i < 0 || i > N || j < 0 || j > N) { best = (best + 2) % 4; i = n.i; j = n.j; }
  const ai = { i, j, d: best, q: [] };
  ai.nd = chooseDir(i, j, best);
  const e = entryPt(i, j, best); e.slow = ai.nd !== best; ai.q.push(e);
  car.ai = ai; car.kind = 'traffic'; car.owned = false; car.temp = true;
}
function blockedAhead(car) {
  const fx = car.fx, fz = car.fz, look = 7 + car.speed * 0.9;
  for (const o of G.vehicles) {
    if (o === car) continue;
    const dx = o.pos.x - car.pos.x, dz = o.pos.z - car.pos.z;
    const along = dx * fx + dz * fz; if (along <= 0 || along > look) continue;
    const lat = Math.abs(dx * -fz + dz * fx); if (lat < 2.3) return true;
  }
  const P = G.player;
  if (P && !P.car) { const dx = P.pos.x - car.pos.x, dz = P.pos.z - car.pos.z, along = dx * fx + dz * fz; if (along > 0 && along < 8 && Math.abs(dx * -fz + dz * fx) < 1.8) return true; }
  for (const p of G.peds) { const dx = p.pos.x - car.pos.x, dz = p.pos.z - car.pos.z, along = dx * fx + dz * fz; if (along > 0 && along < 7 && Math.abs(dx * -fz + dz * fx) < 1.6) return true; }
  return false;
}
function updateTraffic(car, dt) {
  const ai = car.ai; let tgt = ai.q[0];
  if (!tgt) { extend(ai); tgt = ai.q[0]; }
  const dx = tgt.x - car.pos.x, dz = tgt.z - car.pos.z, dd = Math.hypot(dx, dz);
  if (dd < 2.4) { ai.q.shift(); if (tgt.node) extend(ai); return; }
  const want = Math.atan2(dx, dz), turn = 1.2 + Math.abs(car.speed) * 0.14;
  car.heading += clamp(angDiff(car.heading, want), -turn * dt, turn * dt);
  let vt = 12.5;
  if (tgt.turn) vt = 6.5; else if (tgt.slow && dd < 28) vt = 7;
  if (car.stun > 0) { car.stun -= dt; vt = 0; }
  if (blockedAhead(car)) vt = 0;
  car.speed = damp(car.speed, vt, vt < car.speed ? 5 : 1.4, dt);
  car.steer = clamp(angDiff(car.heading, want) * 2, -0.5, 0.5);
  car.vx = car.fx * car.speed; car.vz = car.fz * car.speed;
  car.pos.x += car.vx * dt; car.pos.z += car.vz * dt;
  car.collideWorld();
}

// ---------- Pedestrians ----------
function corner(k, idx) { return { x: k.x + (idx === 1 || idx === 2 ? 30 : -30), z: k.z + (idx >= 2 ? 30 : -30) }; }
class Ped {
  constructor() { this.h = makeHuman(randomLook()); scene.add(this.h.root); this.pos = new THREE.Vector3(); this.heading = 0; this.speed = 1.3; this.dodge = null; this.alive = true; }
  spawn(focus) {
    this.mode = null; this.ko = 0; this.hp = 2; this.dodgeRoll = Math.random(); this.greeted = false; this.h.root.rotation.x = 0; this.h.body.rotation.y = 0;
    for (let t = 0; t < 12; t++) {
      const { bx, bz } = blockOf(focus.x + rand(-110, 110), focus.z + rand(-110, 110));
      if (bx < 0 || bz < 0 || bx >= N || bz >= N) continue;
      const k = bc(bx, bz), idx = Math.floor(Math.random() * 4), a = corner(k, idx), b = corner(k, (idx + 1) % 4), f = Math.random();
      const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, d = hyp(x, z, focus.x, focus.z);
      if (d < 35 || d > 130) continue;
      this.bx = bx; this.bz = bz; this.dir = Math.random() < 0.5 ? 1 : 3;
      this.pos.set(x, 0.25, z); this.target = this.dir === 1 ? b : a; this.idx = this.dir === 1 ? (idx + 1) % 4 : idx;
      this.speed = rand(1.1, 1.6); this.crossing = false; this.h.root.visible = true;
      return true;
    }
    this.h.root.visible = false; return false;
  }
  next() {
    const k = bc(this.bx, this.bz);
    if (this.crossing) {
      this.crossing = false;
      const nb = blockOf(this.pos.x, this.pos.z); this.bx = nb.bx; this.bz = nb.bz;
      const k2 = bc(this.bx, this.bz);
      this.idx = (this.pos.x > k2.x ? 1 : 0) + (this.pos.z > k2.z ? 2 : 0); this.idx = [0, 1, 3, 2][this.idx];
    } else if (Math.random() < 0.25) {
      const c = corner(k, this.idx), sx = Math.sign(c.x - k.x), sz = Math.sign(c.z - k.z);
      const opts = [];
      if (this.bx + sx >= 0 && this.bx + sx < N) opts.push({ x: c.x + sx * 20, z: c.z });
      if (this.bz + sz >= 0 && this.bz + sz < N) opts.push({ x: c.x, z: c.z + sz * 20 });
      if (opts.length) { this.target = pick(opts); this.crossing = true; return; }
    }
    this.idx = (this.idx + this.dir) % 4;
    this.target = corner(bc(this.bx, this.bz), this.idx);
  }
  update(dt) {
    if (this.mode && G.fightUpdate && G.fightUpdate(this, dt)) return;
    let vx = 0, vz = 0;
    if (this.dodge) {
      this.dodge.t -= dt; vx = this.dodge.x; vz = this.dodge.z;
      if (this.dodge.t <= 0) this.dodge = null;
    } else {
      const dx = this.target.x - this.pos.x, dz = this.target.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.6) { this.next(); return; }
      vx = (dx / d) * this.speed; vz = (dz / d) * this.speed;
      for (const v of G.vehicles) {
        if (Math.abs(v.speed) < 4) continue;
        const ox = this.pos.x - v.pos.x, oz = this.pos.z - v.pos.z;
        const along = ox * v.fx + oz * v.fz, lat = ox * -v.fz + oz * v.fx;
        const mine = v === G.player.car;
        if (mine && this.dodgeRoll > 0.25) continue; // most people freeze in front of a speeding driver
        if (along > 0 && along < (mine ? 6 : 9) && Math.abs(lat) < 2.0) { const s = lat >= 0 ? 1 : -1, k = mine ? 3.2 : 5; this.dodge = { x: -v.fz * s * k, z: v.fx * s * k, t: 0.35 }; break; }
      }
    }
    this.pos.x += vx * dt; this.pos.z += vz * dt;
    resolveCircle(this.pos, 0.3);
    for (const v of G.vehicles) pushFromCar(this.pos, v, 0.3);
    const sp = Math.hypot(vx, vz);
    if (sp > 0.1) this.heading = dampAngle(this.heading, Math.atan2(vx, vz), 10, dt);
    this.pos.y = damp(this.pos.y, groundY(this.pos.x, this.pos.z), 15, dt);
    this.h.root.position.copy(this.pos); this.h.root.rotation.y = this.heading;
    this.h.anim(sp, dt);
  }
}
export function pushFromCar(p, v, r) {
  for (const s of [1, -1, 0]) {
    const cx = v.pos.x + v.fx * v.off * s, cz = v.pos.z + v.fz * v.off * s;
    const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz), m = v.r + r;
    if (d < m && d > 1e-4) { p.x = cx + (dx / d) * m; p.z = cz + (dz / d) * m; }
  }
}

// ---------- Car vs car ----------
function carCollisions() {
  const V = G.vehicles;
  for (let a = 0; a < V.length; a++) for (let b = a + 1; b < V.length; b++) {
    const A = V[a], Bv = V[b];
    const ddx = A.pos.x - Bv.pos.x, ddz = A.pos.z - Bv.pos.z, lim = A.off + Bv.off + A.r + Bv.r;
    if (ddx * ddx + ddz * ddz > lim * lim) continue;
    for (const sa of [1, -1]) for (const sb of [1, -1]) {
      const ax = A.pos.x + A.fx * A.off * sa, az = A.pos.z + A.fz * A.off * sa;
      const bx = Bv.pos.x + Bv.fx * Bv.off * sb, bz = Bv.pos.z + Bv.fz * Bv.off * sb;
      let dx = ax - bx, dz = az - bz; const d = Math.hypot(dx, dz), m = A.r + Bv.r;
      if (d >= m || d < 1e-4) continue;
      dx /= d; dz /= d;
      const ma = A.kind === 'parked' ? 2 : 1, mb = Bv.kind === 'parked' ? 2 : 1, ov = m - d;
      A.pos.x += dx * ov * mb / (ma + mb); A.pos.z += dz * ov * mb / (ma + mb);
      Bv.pos.x -= dx * ov * ma / (ma + mb); Bv.pos.z -= dz * ov * ma / (ma + mb);
      const rv = (A.vx - Bv.vx) * dx + (A.vz - Bv.vz) * dz;
      if (rv < 0) {
        const j = (-1.25 * rv) / (1 / ma + 1 / mb);
        A.vx += (dx * j) / ma; A.vz += (dz * j) / ma; Bv.vx -= (dx * j) / mb; Bv.vz -= (dz * j) / mb;
        A.impact = Math.max(A.impact, -rv); Bv.impact = Math.max(Bv.impact, -rv);
        { const rax = ax - A.pos.x, raz = az - A.pos.z, rbx = bx - Bv.pos.x, rbz = bz - Bv.pos.z, Jx = dx * j, Jz = dz * j;
          A.yawV += clamp((raz * Jx - rax * Jz) / ma * 0.07, -3, 3); Bv.yawV -= clamp((rbz * Jx - rbx * Jz) / mb * 0.07, -3, 3);
          const mx = (ax + bx) / 2, mz = (az + bz) / 2; if (A.kind === 'player') Bv.hitT = G.t; if (Bv.kind === 'player') A.hitT = G.t; A.damage(-rv, mx, mz); Bv.damage(-rv, mx, mz); }
        for (const C of [A, Bv]) if (C.kind === 'traffic' && -rv > 3) { C.stun = 2; C.speed *= 0.3; }
        if (-rv > 6 && ((A.kind === 'police' && Bv.kind === 'player') || (Bv.kind === 'police' && A.kind === 'player'))) G.crime && G.crime('cop');
        A.speed = A.vx * A.fx + A.vz * A.fz; Bv.speed = Bv.vx * Bv.fx + Bv.vz * Bv.fz;
      }
    }
  }
}

// ---------- Police ----------
function policeTarget(v, P) {
  const px = P.x, pz = P.z, d = hyp(v.pos.x, v.pos.z, px, pz);
  if (d < 55) return P;
  const rx = roadPos(clamp(Math.round((v.pos.x + HALF) / CELL), 0, N)), rz = roadPos(clamp(Math.round((v.pos.z + HALF) / CELL), 0, N));
  const tx = roadPos(clamp(Math.round((px + HALF) / CELL), 0, N)), tz = roadPos(clamp(Math.round((pz + HALF) / CELL), 0, N));
  const onV = Math.abs(v.pos.x - rx) < Math.abs(v.pos.z - rz);
  if (onV) return Math.abs(v.pos.z - tz) > 10 ? { x: rx, z: tz } : { x: tx, z: tz };
  return Math.abs(v.pos.x - tx) > 10 ? { x: tx, z: rz } : { x: tx, z: tz };
}
function updatePolice(v, dt, P) {
  const t = policeTarget(v, P);
  const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
  v.stuckT = (v.stuckT || 0);
  if (v.reverseT > 0) { v.reverseT -= dt; v.drive(dt, -1, -Math.sign(diff), false); }
  else {
    const fast = Math.abs(v.speed) > 16 && Math.abs(diff) > 0.9;
    v.drive(dt, fast ? 0.2 : 1, clamp(diff * 2.4, -1, 1), fast);
    if (Math.abs(v.speed) < 1.5) { v.stuckT += dt; if (v.stuckT > 1.3) { v.reverseT = 1.1; v.stuckT = 0; } } else v.stuckT = 0;
  }
}

// ---------- NPCs (story characters) ----------
function makePram() {
  const root = new THREE.Group(), g = [];
  g.push(part(new THREE.BoxGeometry(0.62, 0.36, 0.95), '#2b4a7a', 0, 0.62, 0));
  g.push(part(new THREE.CylinderGeometry(0.33, 0.33, 0.64, 14, 1, false, 0, Math.PI), '#1f3a63', 0, 0.8, -0.3, { rz: Math.PI / 2 }));
  g.push(part(new THREE.BoxGeometry(0.56, 0.06, 0.6), '#f4efe2', 0, 0.82, 0.12));
  g.push(part(new THREE.SphereGeometry(0.12, 12, 10), '#b9825a', 0, 0.9, -0.12));
  g.push(part(new THREE.SphereGeometry(0.105, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#ffffff', 0, 0.94, -0.13));
  for (const [x, z] of [[-0.3, 0.38], [0.3, 0.38], [-0.3, -0.38], [0.3, -0.38]]) g.push(part(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12), '#151515', x, 0.13, z, { rz: Math.PI / 2 }));
  g.push(part(new THREE.BoxGeometry(0.05, 0.05, 0.05), '#999', -0.3, 0.38, 0.38), part(new THREE.BoxGeometry(0.05, 0.05, 0.05), '#999', 0.3, 0.38, 0.38));
  g.push(part(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6), '#2a2a2a', 0, 1.05, 0.62, { rz: Math.PI / 2 }));
  for (const x of [-0.3, 0.3]) g.push(part(new THREE.CylinderGeometry(0.02, 0.02, 0.62, 6), '#2a2a2a', x, 0.78, 0.55, { rx: -0.5 }));
  const m = new THREE.Mesh(mergeGeometries(g), humanMat); m.castShadow = true; root.add(m);
  return { root, body: root, anim() {} };
}
export function spawnNPC(key, p, name) {
  const h = key === 'faris' ? makePram() : makeHuman(LOOKS[key] || LOOKS.tariq);
  scene.add(h.root);
  const n = { key, name: name || key, h, pos: new THREE.Vector3(p.x, groundY(p.x, p.z), p.z), heading: p.h || 0, alive: true };
  n.remove = () => { if (!n.alive) return; n.alive = false; scene.remove(h.root); const i = G.npcs.indexOf(n); if (i >= 0) G.npcs.splice(i, 1); };
  G.npcs.push(n);
  return n;
}

// ---------- Manager ----------
export const Actors = {
  traffic: [], parked: [], peds: [], police: [], spawnCD: 0,
  init(sc) {
    scene = sc;
    const f = new THREE.Vector3(0, 0, 0);
    for (let i = 0; i < TRAFFIC_N; i++) {
      const t = randomCarType();
      const v = new Vehicle(t, t === 'taxi' ? '#f2c230' : pick(CAR_COLS));
      v.kind = 'traffic'; this.traffic.push(v);
    }
    for (let i = 0; i < PARKED_N; i++) { const t = randomCarType(); this.parked.push(new Vehicle(t === 'taxi' ? 'sedan' : t, pick(CAR_COLS))); }
    for (let i = 0; i < PED_N; i++) { const p = new Ped(); this.peds.push(p); G.peds.push(p); }
    this.respawnAll(f);
  },
  respawnAll(focus) {
    for (const v of this.traffic) if (v.alive && v.kind === 'traffic') spawnTrafficCar(v, focus, true);
    for (const v of this.parked) if (v.alive && v.kind === 'parked' && !(G.player && G.player.car === v)) spawnParked(v, focus, true);
    for (const p of this.peds) p.spawn(focus);
  },
  clearNear(x, z, r) {
    for (const v of this.traffic) if (v.kind === 'traffic' && hyp(v.pos.x, v.pos.z, x, z) < r) spawnTrafficCar(v, G.focus, false);
    for (const v of this.parked) if (v.kind === 'parked' && !(G.player && G.player.car === v) && hyp(v.pos.x, v.pos.z, x, z) < r) spawnParked(v, G.focus, false);
  },
  update(dt) {
    const F = G.focus;
    G.carLightMat = carLightMat;
    carLightMat.color.setScalar(1 + (G.night || 0) * 2.6);
    glowMat.opacity = clamp(((G.night || 0) - 0.3) * 1.4, 0, 0.9); beamMat.opacity = clamp(((G.night || 0) - 0.4) * 1.2, 0, 0.6);
    // fully transparent glows are skipped instead of drawn
    glowMat.visible = glowMat.opacity > 0.01; beamMat.visible = beamMat.opacity > 0.01;
    const on = Math.floor(G.t * 7) % 2;
    sirenR.color.setRGB(on ? 5 : 0.3, 0.05, 0.08); sirenB.color.setRGB(0.05, 0.1, on ? 0.3 : 5);
    // traffic
    for (let i = 0; i < this.traffic.length && !G.outbreak; i++) {
      const v = this.traffic[i];
      if (!v.alive || v.kind !== 'traffic') {
        // car was taken by player or story; replace it with a fresh one
        if (!v.alive || (v.kind === 'parked' && hyp(v.pos.x, v.pos.z, F.x, F.z) > 200)) {
          if (v.alive && !v.owned && !v.story && G.player.car !== v) v.remove();
          const t = randomCarType(); const nv = new Vehicle(t, t === 'taxi' ? '#f2c230' : pick(CAR_COLS)); nv.kind = 'traffic';
          spawnTrafficCar(nv, F, false); this.traffic[i] = nv;
        }
        continue;
      }
      if (!v.ai || hyp(v.pos.x, v.pos.z, F.x, F.z) > 300) { spawnTrafficCar(v, F, false); continue; }
      updateTraffic(v, dt);
    }
    // parked pool: recycle cars the player has left far behind
    for (let i = 0; i < this.parked.length; i++) {
      let v = this.parked[i];
      if (!v.alive) { const t = randomCarType(); v = this.parked[i] = new Vehicle(t === 'taxi' ? 'sedan' : t, pick(CAR_COLS)); spawnParked(v, F, false); continue; }
      if (v.kind === 'parked' && G.player.car !== v && hyp(v.pos.x, v.pos.z, F.x, F.z) > 260) { if (v.wreck && !v.owned) { v.remove(); continue; } spawnParked(v, F, false); }
    }
    // parked & temp cars slow to a stop; remove temp cars far away
    for (const v of G.vehicles.slice()) {
      if (v.kind === 'parked') { if (Math.abs(v.speed) > 0.05 || Math.abs(v.lat) > 0.05) v.drive(dt, 0, 0, true); else { v.vx = v.vz = 0; } }
      if (v.kind === 'traffic' && v.temp && !this.traffic.includes(v)) {
        if (hyp(v.pos.x, v.pos.z, F.x, F.z) > 260) v.remove(); else if (v.ai) updateTraffic(v, dt);
      }
    }
    // wrecks nobody owns are towed away once out of sight
    for (const v of G.vehicles.slice()) if (v.wreck && !v.owned && !v.story && G.player.car !== v && !this.parked.includes(v) && !this.traffic.includes(v) && hyp(v.pos.x, v.pos.z, F.x, F.z) > 220) v.remove();
    // police
    if (G.outbreak) { G.wanted = 0; if (this.police.length) this.clearPolice(); } else this.updateWanted(dt);
    const P = G.player.car ? G.player.car.pos : G.player.pos;
    for (const v of this.police) if (v.alive) updatePolice(v, dt, P);
    carCollisions();
    for (const v of G.vehicles) v.sync(dt);
    // level of detail: far cars drop their wheels and ground shadow
    const cp = G.camera.position;
    for (const v of G.vehicles) {
      const near = hyp(v.pos.x, v.pos.z, cp.x, cp.z) < 125;
      if (v._near !== near) { v._near = near; for (const w of v.wheels) w.piv.visible = near; for (const o of [v.blob, v.trim, v.beam, ...(v.glows || [])]) if (o) o.visible = near; }
    }
    const pc = G.player.car;
    if (pc && Math.abs(pc.speed) > 4 && G.fight) {
      const bodies = [...this.peds.filter((p) => p.h.root.visible), ...G.fight.thugs, ...G.fight.runners];
      for (const b of bodies) {
        if (b.mode === 'flung' || b.mode === 'down' || b.mode === 'thrown') continue;
        for (const s of [1, -1, 0]) {
          const cx = pc.pos.x + pc.fx * pc.off * s, cz = pc.pos.z + pc.fz * pc.off * s;
          if (hyp(b.pos.x, b.pos.z, cx, cz) < pc.r + 1.15) { G.fight.fling(b, pc); break; }
        }
      }
    }
    // peds (an outbreak empties the streets)
    if (G.outbreak) { for (const p of this.peds) if (p.h.root.visible) p.h.root.visible = false; }
    else for (const p of this.peds) {
      if (!p.h.root.visible || hyp(p.pos.x, p.pos.z, F.x, F.z) > 150) { if (!p.spawn(F)) continue; }
      p.update(dt);
    }
    // npcs face the player when near
    for (const n of G.npcs) {
      const d = hyp(n.pos.x, n.pos.z, G.player.pos.x, G.player.pos.z);
      if (d < 7 && !n.noTurn) n.heading = dampAngle(n.heading, Math.atan2(G.player.pos.x - n.pos.x, G.player.pos.z - n.pos.z), 5, dt);
      n.h.root.position.copy(n.pos); n.h.root.rotation.y = n.heading; n.h.anim(0, dt);
    }
  },
  updateWanted(dt) {
    const want = G.wanted ? Math.min(7, G.wanted + 1 + (G.wanted >= 4 ? 1 : 0)) : 0;
    this.police = this.police.filter((v) => v.alive && !v.wreck && v.kind === 'police');
    const P = G.player.car ? G.player.car.pos : G.player.pos;
    if (!G.wanted) {
      for (const v of this.police) if (hyp(v.pos.x, v.pos.z, P.x, P.z) > 60 || !G.policeKeep) v.remove();
      this.police = this.police.filter((v) => v.alive); G.nearestCop = 1e9; return;
    }
    this.spawnCD -= dt;
    if (this.police.length < want && this.spawnCD <= 0) { this.spawnPolice(P); this.spawnCD = 2.5; }
    let nd = 1e9;
    for (const v of this.police) nd = Math.min(nd, hyp(v.pos.x, v.pos.z, P.x, P.z));
    G.nearestCop = nd;
    // escaping
    if (nd > 110) { G.escapeT = (G.escapeT || 0) + dt; if (G.escapeT > 6 + G.wanted * 1.5) { G.wanted--; G.escapeT = 0; const far = this.police.sort((a, b) => hyp(b.pos.x, b.pos.z, P.x, P.z) - hyp(a.pos.x, a.pos.z, P.x, P.z))[0]; if (far) far.remove(); } }
    else G.escapeT = Math.max(0, (G.escapeT || 0) - dt * 2);
    // busted
    const pspeed = G.player.car ? Math.abs(G.player.car.speed) : G.player.speed;
    if (nd < (G.player.car ? 7 : 5) && pspeed < 3) { G.bustT = (G.bustT || 0) + dt; if (G.bustT > 2.6) { G.bustT = 0; G.onBusted && G.onBusted(); } }
    else G.bustT = Math.max(0, (G.bustT || 0) - dt);
  },
  spawnPolice(P) {
    const cam = G.camera, fx = -Math.sin(G.player.camYaw), fz = -Math.cos(G.player.camYaw);
    for (let t = 0; t < 16; t++) {
      const a = Math.random() * Math.PI * 2, r = rand(110, 170);
      const n = nearestNode(P.x + Math.cos(a) * r, P.z + Math.sin(a) * r);
      const x = roadPos(n.i) + rand(-20, 20) * (Math.random() < 0.5 ? 1 : 0), z = roadPos(n.j);
      const dx = x - P.x, dz = z - P.z;
      if ((dx * fx + dz * fz) / Math.hypot(dx, dz) > 0.5 && t < 12) continue; // avoid spawning in view
      if (pointBlocked(x, z, 2)) continue;
      const v = new Vehicle('police', '#14161a'); v.kind = 'police'; v.spec.max = 34 + G.wanted * 2.4; v.spec.acc = 13 + G.wanted;
      v.place(x, z, Math.atan2(P.x - x, P.z - z)); this.police.push(v);
      return v;
    }
    return null;
  },
  clearPolice() { for (const v of this.police) v.remove(); this.police = []; G.wanted = 0; G.escapeT = 0; G.bustT = 0; },
};
export { DIRS, valid };
