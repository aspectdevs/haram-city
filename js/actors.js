import { G, THREE, mat, tint, clamp, damp, angDiff, dampAngle, pick, rand, resolveCircle, pointBlocked, hyp } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { People } from './people.js';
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
// a hand: palm, four slightly curled fingers and a thumb (symmetric, so one shape fits both arms)
function makeHand() {
  const ps = [new THREE.CapsuleGeometry(0.03, 0.03, 4, 10).scale(1.3, 1, 0.62)];
  [[-0.025, 0.026], [-0.0085, 0.032], [0.0085, 0.03], [0.025, 0.022]].forEach(([x, l]) => {
    const f = new THREE.CapsuleGeometry(0.0098, l, 3, 7).translate(0, -l / 2 - 0.006, 0).rotateX(0.42);
    f.translate(x, -0.042, -0.002); ps.push(f);
  });
  ps.push(new THREE.CapsuleGeometry(0.0115, 0.028, 3, 7).translate(0, -0.02, 0).rotateX(-0.75).rotateZ(0.25).translate(-0.012, -0.004, 0.02));
  return mergeGeometries(ps);
}
const HG = {
  thigh: new THREE.CapsuleGeometry(0.096, 0.3, 4, 12).scale(1, 1, 1.08),
  shin: new THREE.CapsuleGeometry(0.076, 0.3, 4, 12),
  upperArm: new THREE.CapsuleGeometry(0.067, 0.2, 4, 12),
  forearm: new THREE.CapsuleGeometry(0.056, 0.19, 4, 12),
  hand: makeHand(),
  shoe: new THREE.CapsuleGeometry(0.066, 0.17, 4, 12).rotateX(Math.PI / 2).scale(1, 0.85, 1),
  sole: new THREE.CapsuleGeometry(0.07, 0.17, 3, 10).rotateX(Math.PI / 2).scale(1.05, 0.3, 1.02),
  torso: new THREE.LatheGeometry([[0.001, 0.97], [0.15, 0.98], [0.168, 1.04], [0.158, 1.12], [0.165, 1.2], [0.188, 1.3], [0.196, 1.38], [0.18, 1.45], [0.12, 1.5], [0.06, 1.53], [0.001, 1.535]].map(([r, y]) => new THREE.Vector2(r, y - 1.27)), 20),
  shoulders: new THREE.CapsuleGeometry(0.095, 0.36, 6, 14).rotateZ(Math.PI / 2),
  hips: new THREE.CapsuleGeometry(0.14, 0.14, 6, 14).rotateZ(Math.PI / 2),
  belt: new THREE.CylinderGeometry(0.178, 0.178, 0.05, 16),
  buckle: new THREE.BoxGeometry(0.06, 0.04, 0.02),
  head: new THREE.SphereGeometry(0.13, 26, 20).scale(0.95, 1.06, 1),
  jaw: new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55),
  hair: new THREE.SphereGeometry(0.138, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
  quiff: new THREE.SphereGeometry(0.1, 12, 8),
  curl: new THREE.SphereGeometry(0.05, 8, 6),
  sclera: new THREE.SphereGeometry(0.02, 10, 8),
  pupil: new THREE.SphereGeometry(0.0115, 8, 6),
  brow: new THREE.CapsuleGeometry(0.0065, 0.038, 3, 6).rotateZ(Math.PI / 2).scale(1, 1, 0.9),
  nose: new THREE.CapsuleGeometry(0.017, 0.03, 4, 10).rotateX(1.25).scale(1, 1, 0.85),
  ear: new THREE.SphereGeometry(0.03, 12, 10),
  mouth: new THREE.CapsuleGeometry(0.005, 0.038, 3, 6).rotateZ(Math.PI / 2),
  skirt: new THREE.CylinderGeometry(0.2, 0.3, 0.86, 14),
  kufi: new THREE.SphereGeometry(0.128, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0, -0.075, 0).scale(1, 1.15, 1),
  beard: new THREE.SphereGeometry(0.137, 16, 8, -Math.PI * 0.08, Math.PI * 1.16, Math.PI * 0.56, Math.PI * 0.34),
  stache: new THREE.CapsuleGeometry(0.012, 0.05, 2, 6).rotateZ(Math.PI / 2),
  neck: new THREE.CylinderGeometry(0.054, 0.064, 0.13, 14),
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
  cuff: new THREE.CylinderGeometry(0.06, 0.062, 0.05, 12),
  slick: new THREE.SphereGeometry(0.14, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
  knee: new THREE.BoxGeometry(0.12, 0.1, 0.05),
};
// shade a hex colour lighter (k > 0) or darker (k < 0)
function shade(hex, k) { const c = new THREE.Color(hex); if (k >= 0) c.lerp(new THREE.Color('#ffffff'), k); else c.multiplyScalar(1 + k); return '#' + c.getHexString(); }
// ---------- Flowing robes (thobe, abaya) ----------
// A draped robe turned on a lathe: snug at the hips, flaring to the ankles, with soft folds that
// deepen toward the hem. It is a separate mesh whose vertices are re-shaped every frame so the
// cloth follows each leg, trails behind when walking, swings out on turns and flutters at the hem.
function robeGeometry(color) {
  const prof = [[0.165, 1.08], [0.178, 1.0], [0.19, 0.9], [0.205, 0.78], [0.22, 0.66], [0.235, 0.54], [0.248, 0.42], [0.26, 0.3], [0.272, 0.2], [0.282, 0.12], [0.276, 0.095], [0.25, 0.1]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32);
  const p = g.attributes.position, n = p.count, base = new Float32Array(n * 3), th = new Float32Array(n), hh = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(x, z), h = clamp((1.0 - y) / 0.88, 0, 1);
    // folds: a few broad pleats plus finer creases, deeper lower down; flatter front and back
    const fold = 1 + h * (0.045 * Math.sin(a * 7 + 0.6) + 0.02 * Math.sin(a * 13 + 1.7));
    x *= fold; z *= fold * 0.86;
    base[i * 3] = x; base[i * 3 + 1] = y; base[i * 3 + 2] = z; th[i] = a; hh[i] = h;
  }
  tint(g, color);
  // a slightly darker inside of the hem
  const c = g.attributes.color; for (let i = 0; i < n; i++) if (p.getY(i) < 0.11 && Math.hypot(base[i * 3], base[i * 3 + 2]) < 0.26) c.setXYZ(i, c.getX(i) * 0.6, c.getY(i) * 0.6, c.getZ(i) * 0.6);
  g.userData = { base, th, hh };
  return g;
}
const robeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
function updateRobe(h) {
  const r = h.robe, g = r.geometry, { base, th, hh } = g.userData, p = g.attributes.position.array, n = th.length;
  const real = h.skinOn && h.legA; // the rigged model's legs, when it is shown
  const aL = real ? h.legA[0] : clamp(h.legL.rotation.x + 0.55 * h.kneeL.rotation.x, -1.2, 1.2), aR = real ? h.legA[1] : clamp(h.legR.rotation.x + 0.55 * h.kneeR.rotation.x, -1.2, 1.2), sw = h.sway, t = G.t * 6 + h.t0, mv = h.move;
  const spread = Math.abs(aL - aR) * 0.12;
  const L = real && h.legPts && G.t - h.legPtsT < 0.2 ? h.legPts : null;
  for (let i = 0; i < n; i++) {
    const bx = base[i * 3], by = base[i * 3 + 1], bz = base[i * 3 + 2], k = hh[i];
    // which leg this part of the cloth hangs over (blended softly across the middle)
    const sL = clamp(0.5 - bx / 0.16, 0, 1), side = sL * sL * (3 - 2 * sL), a = aL * side + aR * (1 - side);
    const f = k * k * (3 - 2 * k) * Math.min(1, k * 2.2); // the waist stays put, the skirt follows the legs
    const dy = by - 0.95, ca = Math.cos(a * f), sa = Math.sin(a * f);
    let y = 0.95 + dy * ca - bz * sa, z = dy * sa + bz * ca, x = bx * (1 + spread * k);
    const k2 = k * k, fl = 0.012 * k2 * mv * Math.sin(t + th[i] * 3);
    x += sw.x * k2 + fl * Math.cos(th[i]); z += sw.z * k2 + fl * Math.sin(th[i]); y += Math.abs(sw.z) * 0.25 * k2;
    // keep the cloth outside the legs: push it off each thigh and shin (rigged model only)
    if (L && k > 0.12) for (let s = 0; s < 2; s++) for (let q = 0; q < 2; q++) {
      const o = s * 9 + q * 3, ax = L[o], ay = L[o + 1], az = L[o + 2], ex = L[o + 3] - ax, ey = L[o + 4] - ay, ez = L[o + 5] - az;
      const len2 = ex * ex + ey * ey + ez * ez || 1, t = clamp(((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / len2, 0, 1);
      const dx = x - (ax + ex * t), dy = y - (ay + ey * t), dz = z - (az + ez * t), d = Math.hypot(dx, dy, dz), rad = q ? 0.085 : 0.11;
      if (d < rad && d > 1e-5) { const f2 = rad / d; x = ax + ex * t + dx * f2; y = ay + ey * t + dy * f2; z = az + ez * t + dz * f2; }
    }
    p[i * 3] = x; p[i * 3 + 1] = Math.max(y, by > 0.5 ? y : 0.06); p[i * 3 + 2] = z;
  }
  g.attributes.position.needsUpdate = true; g.computeVertexNormals();
}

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
  // two-part legs (thigh + shin, with an ankle) and arms (upper arm + forearm), so knees and
  // elbows really bend
  const thighGeo = (side) => {
    const lp = [part(HG.thigh, bot, 0, -0.21, 0)];
    if (o.stripe) lp.push(part(HG.stripe, o.stripe, side * 0.094, -0.21, 0, { sy: 0.72 }));
    return mergeGeometries(lp);
  };
  const shinGeo = (side) => {
    const lp = [part(HG.shin, bot, 0, -0.19, 0)];
    if (o.stripe) lp.push(part(HG.stripe, o.stripe, side * 0.08, -0.19, 0, { sy: 0.66 }));
    if (o.knee) lp.push(part(HG.knee, o.knee, 0, -0.03, 0.07));
    return mergeGeometries(lp);
  };
  const footGeoM = mergeGeometries([part(HG.shoe, shoe, 0, -0.04, 0.045), part(HG.sole, o.sole || shade(shoe, 0.75), 0, -0.1, 0.045)]);
  const upperGeo = mergeGeometries([part(HG.upperArm, sleeve, 0, -0.13, 0)]);
  const foreGeo = mergeGeometries([part(HG.forearm, sleeve, 0, -0.12, 0), part(HG.cuff, o.cuff || shade(sleeve, -0.2), 0, -0.2, 0), part(HG.hand, skin, 0, -0.275, 0.005)]);
  const seg = (parent, geo, x, y) => { const g = new THREE.Group(); g.position.set(x, y, 0); const m = new THREE.Mesh(geo, humanMat); m.castShadow = true; g.add(m); parent.add(g); return g; };
  const legL = seg(body, thighGeo(-1), -0.1, 0.95), legR = seg(body, thighGeo(1), 0.1, 0.95);
  const kneeL = seg(legL, shinGeo(-1), 0, -0.43), kneeR = seg(legR, shinGeo(1), 0, -0.43);
  const ankleL = seg(kneeL, footGeoM, 0, -0.37), ankleR = seg(kneeR, footGeoM, 0, -0.37);
  const armL = seg(body, upperGeo, -0.27, 1.47), armR = seg(body, upperGeo, 0.27, 1.47);
  const elbowL = seg(armL, foreGeo, 0, -0.28), elbowR = seg(armR, foreGeo, 0, -0.28);
  armL.rotation.z = 0.1; armR.rotation.z = -0.1;
  const limbs = [armL, armR, legL, legR], joints = [elbowL, elbowR, kneeL, kneeR];
  let robe = null;
  if (o.long) {
    robe = new THREE.Mesh(robeGeometry(o.long), robeMat); robe.castShadow = true; robe.frustumCulled = false; body.add(robe);
    // the legs are under the robe: only the feet show, so nothing pokes through the cloth
    for (const L of [legL, legR, kneeL, kneeR]) L.children[0].visible = false;
  }
  const H = {
    root, body, legL, legR, armL, armR, kneeL, kneeR, ankleL, ankleR, elbowL, elbowR, phase: Math.random() * 6, t0: Math.random() * 50,
    robe, sway: { x: 0, z: 0, vx: 0, vz: 0 }, _ps: 0, spd: 0, move: 0, _w: [1, 1, 1, 1], _held: [0, 0, 0, 0], _heldJ: [0, 0, 0, 0], _set: null, _yaw: null, lean: 0,
    // Procedural gait. Every frame it builds an idle pose and a walk/run pose and blends them by
    // how much the person is moving, so starting, stopping and speeding up never snap.
    // Hips swing, knees fold through the swing phase, ankles roll heel-to-toe, the pelvis bobs
    // and sways, arms counter-swing with elbows that bend more at a run, and the body leans into
    // speed and turns. Code that poses a limb itself (punches, aiming, sitting) wins for that
    // limb; when it lets go, the limb eases back into the walk instead of jumping.
    anim(speed, dt) {
      dt = Math.min(dt || 0, 0.05);
      if (this._pplGone) { this._pplGone = false; People.register(this, o); } // back in the world after a long absence
      const set = this._set, w = this._w, held = this._held, heldJ = this._heldJ;
      for (let i = 0; i < 4; i++) {
        const posed = set && (Math.abs(limbs[i].rotation.x - set[i]) > 1e-4 || Math.abs(joints[i].rotation.x - set[i + 4]) > 1e-4);
        if (posed) { w[i] = 0; held[i] = limbs[i].rotation.x; heldJ[i] = joints[i].rotation.x; } else w[i] = damp(w[i], 1, 9, dt);
      }
      this.spd = damp(this.spd, speed, 7, dt);
      this.move = damp(this.move, speed > 0.12 ? 1 : 0, speed > 0.12 ? 7 : 4.5, dt);
      const v = this.spd, mv = this.move, run = clamp((v - 2.7) / 2.3, 0, 1), wf = 1 - run;
      if (mv > 0.01) this.phase += Math.PI * 2 * clamp(0.45 + 0.36 * v - 0.025 * v * v, 0.55, 1.5) * dt;
      const ph = this.phase, A = (0.3 + 0.08 * clamp(v - 1.4, 0, 1.2) + 0.48 * run) * Math.min(1, v / 0.9);
      const t = G.t + this.t0, shift = Math.sin(t * 0.45), br = Math.sin(t * 1.7);
      const out = this._out || (this._out = new Float32Array(10));
      for (let k = 0; k < 2; k++) {
        const p = ph + k * Math.PI, sn = Math.sin(p), cs = Math.cos(p), swing = Math.max(0, -cs);
        // legs: walk/run values, then idle values, blended
        const hip = (A * sn - 0.12 * run) * (robe ? 0.78 : 1);
        const knee = (Math.pow(swing, 1.3) * (0.7 + 1.3 * run) * Math.min(1, v) + Math.max(0, cs) * 0.1 * wf + 0.05 + 0.22 * run) * (robe ? 0.55 : 1);
        const ankle = -(hip + knee) * 0.75 + Math.max(0, Math.sin(p - 0.5)) * 0.3 * (1 - 0.4 * run) - 0.1 * swing;
        const ik = 0.04 + 0.09 * Math.max(0, k ? -shift : shift), ih = -ik * 0.45;
        out[k * 3] = ih + (hip - ih) * mv; out[k * 3 + 1] = ik + (knee - ik) * mv; out[k * 3 + 2] = (-(ih + ik) * 0.9) + (ankle + (ih + ik) * 0.9) * mv;
        // arms swing against the leg on the same side
        const sh = -(0.55 + 0.35 * run) * A * sn - 0.14 * run, el = -(0.16 + 1.25 * run + 0.35 * Math.max(0, sn) * (0.3 + 0.7 * run));
        const ish = (k ? -br : br) * 0.025 + 0.02, iel = -0.13 - 0.03 * br;
        out[6 + k * 2] = ish + (sh - ish) * mv; out[7 + k * 2] = iel + (el - iel) * mv;
      }
      for (let k = 0; k < 2; k++) {
        const L = 2 + k, a = k; // leg index, arm index
        limbs[L].rotation.x = held[L] + (out[k * 3] - held[L]) * w[L];
        joints[L].rotation.x = heldJ[L] + (out[k * 3 + 1] - heldJ[L]) * w[L];
        (k ? this.ankleR : this.ankleL).rotation.x = out[k * 3 + 2] * w[L];
        const hold = limbs[a].children.length > 2; // something in the hand: keep that forearm straight
        limbs[a].rotation.x = held[a] + (out[6 + k * 2] - held[a]) * w[a];
        joints[a].rotation.x = heldJ[a] + ((hold ? -0.04 : out[7 + k * 2]) - heldJ[a]) * w[a];
      }
      // body: bob, sway, twist and lean
      const b = this.body, c2 = Math.cos(2 * ph);
      const by = (wf * 0.028 * c2 - run * (0.065 * c2 + 0.05)) * mv + 0.006 * Math.sin(t * 2.2) * (1 - mv) - 0.012 * Math.abs(shift) * (1 - mv);
      const yaw = this.root.rotation.y, turn = this._yaw === null ? 0 : angDiff(this._yaw, yaw) / Math.max(dt, 1e-3); this._yaw = yaw;
      this.lean = damp(this.lean, clamp(-turn * 0.015 * Math.min(1, v / 5), -0.1, 0.1), 6, dt);
      // the rigged model has its own motion-captured bob and sway: then only the lean into turns is added
      const sk = this.skinOn ? 0 : 1;
      b.position.y = damp(b.position.y, by * sk, 30, dt);
      b.position.x = damp(b.position.x, (-0.022 * Math.cos(ph) * wf * mv + 0.014 * shift * (1 - mv)) * sk, 12, dt);
      b.position.z = damp(b.position.z, 0, 12, dt); // poses (prayer) may shift the body; ease it back
      b.rotation.x = damp(b.rotation.x, (0.03 + 0.17 * run) * mv * sk, 8, dt);
      b.rotation.y = damp(b.rotation.y, -0.07 * Math.sin(ph) * (0.6 + run) * mv * sk, 12, dt);
      b.rotation.z = damp(b.rotation.z, (0.03 * Math.cos(ph) * wf * mv - 0.018 * shift * (1 - mv)) * sk + this.lean, 10, dt);
      if (robe) {
        // the hem trails behind when speeding up, swings out on turns, and settles with a little bounce
        const acc = (this.spd - this._ps) / Math.max(dt, 1e-3); this._ps = this.spd;
        const sw = this.sway, tz = -0.05 * Math.min(1, v / 5) - clamp(acc, -8, 8) * 0.006, tx = clamp(turn * 0.03 * Math.min(1, v / 3), -0.08, 0.08);
        sw.vz += ((tz - sw.z) * 70 - sw.vz * 7) * dt; sw.vx += ((tx - sw.x) * 70 - sw.vx * 7) * dt;
        sw.z += sw.vz * dt; sw.x += sw.vx * dt;
      }
      const s = set || (this._set = new Float32Array(8));
      for (let i = 0; i < 4; i++) { s[i] = limbs[i].rotation.x; s[i + 4] = joints[i].rotation.x; }
      // limbs twisted by IK (a held gun) untwist once nothing holds them
      if (!this.post || this.holdOff) for (let i = 0; i < 2; i++) { const r = limbs[i].rotation, z0 = i ? -0.1 : 0.1; if (Math.abs(r.y) > 1e-3 || Math.abs(r.z - z0) > 1e-3) { r.y = damp(r.y, 0, 10, dt); r.z = damp(r.z, z0, 10, dt); } }
      if (this.post) this.post(dt);
    },
  };
  // reshape the cloth once per frame, right before it is drawn, so it follows any pose set after anim()
  if (robe) robe.onBeforeRender = () => { if (H._rt !== G.t) { H._rt = G.t; updateRobe(H); } };
  People.register(H, o);
  return H;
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
  bully: { skin: '#b98a62', top: '#3d4b2a', hood: '#33401f', bottom: '#2a2a2a', stripe: '#d9d9d9', shoes: '#e8e8e8', cap: '#1a1a1a', angry: true },
  bully2: { skin: '#9a6a48', top: '#5a2a2a', bottom: '#1f2a3a', shoes: '#222', hair: '#120c08', hairStyle: 'curly', angry: true },
  snatcher: { skin: '#a8784e', top: '#55585e', hood: '#4a4d52', bottom: '#2b2d31', shoes: '#151515', cap: '#2a2a2a', angry: true },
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

// ---------- Falling down and lying still ----------
// Rich (motion-captured) bodies play a real death fall and hold the last frame. Far-away simple
// bodies tip over from the feet with gravity, land with a small bounce and go limp. Nothing keeps
// animating on the ground, so bodies don't twitch.
export function lieDown(h, root, dt, x, y, z, heading) {
  if (!h._down) { h._down = { t: 0, side: Math.random() < 0.5 ? 1 : -1 }; People.act(h, 'Death01', { hold: true, speed: 1.15 }); }
  const D = h._down; D.t += dt;
  root.position.set(x, y, z); root.rotation.y = heading;
  const rich = h.people && h.people.on;
  if (rich) { root.rotation.x = damp(root.rotation.x, 0, 12, dt); root.rotation.z = damp(root.rotation.z, 0, 12, dt); }
  else {
    // a quarter turn about the feet, speeding up like a real fall, then a little bounce
    const k = Math.min(1, D.t / 0.55), fall = k * k, bounce = D.t > 0.55 && D.t < 0.8 ? Math.sin((D.t - 0.55) / 0.25 * Math.PI) * 0.08 : 0;
    root.rotation.x = -Math.PI / 2 * fall + bounce;
    root.rotation.z = D.side * 0.25 * fall;
    root.position.y = y + 0.16 * fall;
  }
  // limp limbs instead of an idle loop on a horizontal body
  const lk = Math.min(1, D.t / 0.5), e = lk * lk * (3 - 2 * lk);
  h.armL.rotation.set(-0.4 * e, 0, 0.6 * e); h.armR.rotation.set(-2.2 * e, 0, -0.3 * e);
  if (h.elbowL) h.elbowL.rotation.x = -0.3 * e; if (h.elbowR) h.elbowR.rotation.x = -0.2 * e;
  h.legL.rotation.x = 0.1 * e; h.legR.rotation.x = -0.25 * e;
  h.body.rotation.set(0, 0, 0); h.body.position.y = 0;
}
export function getUp(h, root) {
  if (!h._down) return;
  h._down = null; People.stop(h);
  if (root) { root.rotation.x = 0; root.rotation.z = 0; }
}

// ---------- Cars ----------
const PROF = {
  sedan: { L: 4.5, W: 1.82, wb: 2.7, wr: 0.36, body: [[-2.25, 0.32], [2.25, 0.32], [2.3, 0.62], [2.18, 0.84], [0.95, 0.95], [-1.5, 1.0], [-2.2, 0.95], [-2.3, 0.62]], cab: [[0.95, 0.95], [0.2, 1.42], [-1.05, 1.44], [-1.6, 1.0]], max: 31, acc: 10, steer: 0.55, grip: 7, brake: 22, mass: 1 },
  hatch: { L: 3.9, W: 1.72, wb: 2.4, wr: 0.33, body: [[-1.95, 0.3], [1.95, 0.3], [2.0, 0.6], [1.88, 0.84], [0.9, 0.94], [-1.92, 1.0], [-2.0, 0.6]], cab: [[0.9, 0.94], [0.25, 1.45], [-1.72, 1.48], [-1.95, 1.0]], max: 27, acc: 8.5, steer: 0.6, grip: 6.5, brake: 18, mass: 0.85 },
  sports: { L: 4.4, W: 1.9, wb: 2.6, wr: 0.35, body: [[-2.2, 0.28], [2.2, 0.28], [2.28, 0.48], [2.1, 0.68], [0.55, 0.84], [-1.45, 0.9], [-2.2, 0.86], [-2.28, 0.55]], cab: [[0.55, 0.84], [-0.15, 1.17], [-0.95, 1.19], [-1.6, 0.89]], max: 42, acc: 16, steer: 0.5, grip: 8.5, brake: 28, mass: 0.95 },
  van: { L: 5.0, W: 2.0, wb: 3.1, wr: 0.4, ty: 1.0, body: [[-2.5, 0.42], [2.5, 0.42], [2.55, 0.85], [2.4, 1.15], [1.6, 1.3], [0.7, 1.3], [0.7, 2.3], [-2.5, 2.3], [-2.55, 0.85]], cab: [[1.6, 1.3], [0.95, 2.25], [0.7, 2.25], [0.7, 1.3]], max: 27, acc: 8.5, steer: 0.5, grip: 6, brake: 17, mass: 1.5 },
  suv: { L: 4.7, W: 1.95, wb: 2.85, wr: 0.42, body: [[-2.35, 0.42], [2.35, 0.42], [2.4, 0.75], [2.3, 1.05], [1.2, 1.15], [-2.3, 1.15], [-2.4, 0.8]], cab: [[1.2, 1.15], [0.6, 1.8], [-2.15, 1.82], [-2.3, 1.15]], max: 29, acc: 9.5, steer: 0.52, grip: 6.5, brake: 19, mass: 1.3 },
};
// two-wheelers: the body points are only used for light heights, the cab for the rider's eye line
PROF.moto = { L: 2.15, W: 0.78, wb: 1.45, wr: 0.33, body: [[-1.05, 0.42], [1.05, 0.42], [1.05, 0.8], [0.9, 0.98], [-0.9, 0.98], [-1.05, 0.8]], cab: [[0.35, 1.0], [0.1, 1.86], [-0.4, 1.86], [-0.6, 1.0]], max: 40, acc: 14, steer: 0.62, grip: 10, brake: 26, mass: 0.55 };
PROF.scooter = { L: 1.8, W: 0.7, wb: 1.25, wr: 0.25, body: [[-0.9, 0.35], [0.9, 0.35], [0.9, 0.75], [0.75, 0.92], [-0.8, 0.85], [-0.9, 0.7]], cab: [[0.3, 0.95], [0.05, 1.78], [-0.45, 1.78], [-0.6, 0.95]], max: 22, acc: 9, steer: 0.66, grip: 9, brake: 18, mass: 0.45 };
const BASE = { van: 'van', sedan: 'sedan', hatch: 'hatch', sports: 'sports', suv: 'suv', police: 'sedan', taxi: 'sedan', gt: 'sports', phantom: 'sports', ev: 'sedan', moto: 'moto', scooter: 'scooter' };
const OVR = { police: { max: 39, acc: 15, mass: 1.1 }, gt: { max: 46, acc: 18, grip: 9 }, phantom: { max: 45, acc: 17, grip: 9 }, ev: { max: 37, acc: 15, grip: 8.5, brake: 26 } };
export const BIKES = new Set(['moto', 'scooter']), ELECTRIC = new Set(['ev', 'scooter']);
const geoCache = {};
// every corner of a side profile becomes a short curve, so bodies read as pressed metal, not blocks
function roundedShape(points, r) {
  const s = new THREE.Shape(), n = points.length, V = (p) => new THREE.Vector2(p[0], p[1]);
  for (let i = 0; i < n; i++) {
    const p = V(points[i]), a = V(points[(i + n - 1) % n]), b = V(points[(i + 1) % n]);
    const da = a.clone().sub(p), db = b.clone().sub(p), la = da.length(), lb = db.length();
    const k = Math.min(r, la * 0.42, lb * 0.42);
    const p1 = p.clone().add(da.multiplyScalar(k / la)), p2 = p.clone().add(db.multiplyScalar(k / lb));
    if (i === 0) s.moveTo(p1.x, p1.y); else s.lineTo(p1.x, p1.y);
    s.quadraticCurveTo(p.x, p.y, p2.x, p2.y);
  }
  s.closePath();
  return s;
}
function extrude(points, width, r = 0.18, bev = 0.08) {
  const g = new THREE.ExtrudeGeometry(roundedShape(points, r), { depth: width - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(width - bev * 2) / 2); g.rotateY(-Math.PI / 2);
  return g;
}
const flat = (p) => (p.index ? p.toNonIndexed() : p);
// a capsule between two points (forks, frame tubes, limbs)
function seg(a, b, r, segs = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CapsuleGeometry(r, Math.max(0.01, d.length() - r * 2), 3, segs);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return g;
}
function wheelGeo(wr, sporty, width = 0.24) {
  const tyre = new THREE.TorusGeometry(wr * 0.78, wr * 0.24, 8, 18).rotateY(Math.PI / 2).scale(width / 0.24 * 1.15, 1, 1), wp = [
    tint(tyre, '#121212'),
    tint(new THREE.CylinderGeometry(wr * 0.66, wr * 0.66, width, 20).rotateZ(Math.PI / 2), '#3a3d42'),
    tint(new THREE.CylinderGeometry(wr * 0.16, wr * 0.16, width + 0.04, 10).rotateZ(Math.PI / 2), sporty ? '#c9a24a' : '#d8dadd'),
  ];
  for (let i = 0; i < 5; i++) { const g = new THREE.BoxGeometry(width + 0.02, wr * 1.22, 0.075); g.rotateX((i / 5) * Math.PI * 2); wp.push(tint(g, sporty ? '#2a2a2e' : '#c6c9cd')); }
  return mergeGeometries(wp.map(flat));
}
function bikeGeos(type) {
  const P = PROF[type], moto = type === 'moto', wb = P.wb, wr = P.wr, fz = wb / 2, rz = -wb / 2;
  const D = '#151515', C = '#c9ccd1', paint = [], trim = [], lp = [];
  if (moto) {
    paint.push(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10).rotateX(Math.PI / 2).scale(1.25, 0.85, 1).translate(0, 0.98, 0.18)); // tank
    paint.push(new THREE.BoxGeometry(0.34, 0.22, 0.55).translate(0, 0.86, -0.55).rotateX(-0.12)); // tail
    paint.push(new THREE.BoxGeometry(0.42, 0.34, 0.22).translate(0, 1.04, fz - 0.28)); // front fairing
    paint.push(new THREE.BoxGeometry(0.2, 0.05, 0.5).translate(0, wr * 2 + 0.06, fz)); // front fender
    trim.push(tint(new THREE.BoxGeometry(0.3, 0.32, 0.5).translate(0, 0.55, 0.02), '#3b3e44')); // engine
    trim.push(tint(new THREE.BoxGeometry(0.3, 0.08, 0.6).translate(0, 1.0, -0.34), D)); // seat
    trim.push(tint(seg([0.1, 0.42, -0.1], [0.14, 0.5, rz - 0.15], 0.045), C)); // exhaust
    trim.push(tint(seg([0, 0.62, 0.1], [0, wr, rz], 0.04), D)); // swingarm
  } else {
    paint.push(new THREE.BoxGeometry(0.42, 0.1, 0.85).translate(0, 0.38, -0.05)); // floorboard
    paint.push(new THREE.BoxGeometry(0.46, 0.62, 0.16).translate(0, 0.72, fz - 0.24).rotateX(-0.18)); // leg shield
    paint.push(new THREE.CapsuleGeometry(0.2, 0.36, 4, 10).rotateX(Math.PI / 2).scale(1.1, 0.95, 1).translate(0, 0.62, -0.42)); // rear body
    paint.push(new THREE.BoxGeometry(0.16, 0.05, 0.36).translate(0, wr * 2 + 0.05, fz)); // fender
    trim.push(tint(new THREE.BoxGeometry(0.3, 0.09, 0.5).translate(0, 0.86, -0.4), D)); // seat
    trim.push(tint(new THREE.BoxGeometry(0.24, 0.1, 0.3).translate(0, 0.42, -0.05), '#2a7fff')); // battery pack stripe
  }
  // forks and handlebars
  const hy = moto ? 1.18 : 1.1, hz = fz - (moto ? 0.3 : 0.24);
  for (const sx of [-0.09, 0.09]) trim.push(tint(seg([sx, wr, fz], [sx, hy - 0.08, hz], 0.03), C));
  trim.push(tint(seg([-0.36, hy, hz - 0.04], [0.36, hy, hz - 0.04], 0.022), D));
  for (const sx of [-0.33, 0.33]) trim.push(tint(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8).rotateZ(Math.PI / 2).translate(sx, hy, hz - 0.04), '#222'));
  for (const sx of [-0.27, 0.27]) trim.push(tint(new THREE.SphereGeometry(0.04, 8, 6).scale(1.3, 0.8, 0.5).translate(sx, hy + 0.2, hz), C)); // mirrors
  trim.push(tint(new THREE.BoxGeometry(0.16, 0.1, 0.02).translate(0, 0.62, rz - 0.18), '#f2efe6')); // plate
  lp.push(tint(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 14).rotateX(Math.PI / 2).translate(0, moto ? 1.0 : 0.95, fz - (moto ? 0.16 : 0.15)), '#fff4d8'));
  lp.push(tint(new THREE.BoxGeometry(0.16, 0.05, 0.03).translate(0, moto ? 0.9 : 0.72, moto ? -0.84 : -0.62), '#d01020'));
  const cab = new THREE.BoxGeometry(0.34, 0.24, 0.03).rotateX(-0.45).translate(0, moto ? 1.3 : 1.18, fz - (moto ? 0.3 : 0.2));
  return { paint: mergeGeometries(paint.map((p) => tint(flat(p), '#ffffff'))), cab, trim: mergeGeometries(trim.map(flat)), lights: mergeGeometries(lp.map(flat)), wheel: wheelGeo(wr, false, 0.13), P };
}
function carGeos(type) {
  if (geoCache[type]) return geoCache[type];
  if (BIKES.has(type)) return (geoCache[type] = bikeGeos(type));
  const P = PROF[BASE[type]], W = P.W, L = P.L, sporty = BASE[type] === 'sports';
  const body = extrude(P.body, W, 0.2, 0.09);
  const c1 = P.cab[1], c2 = P.cab[2], roofLen = c1[0] - c2[0], roofY = Math.max(c1[1], c2[1]);
  const parts = [body, new THREE.CapsuleGeometry(0.04, roofLen * 0.82, 2, 8).rotateX(Math.PI / 2).scale(W * 8, 1, 1).translate(0, roofY + 0.02, (c1[0] + c2[0]) / 2)];
  // side mirrors
  const mz = P.cab[0][0] - 0.12, my = P.cab[0][1] + 0.12;
  for (const sx of [-1, 1]) parts.push(new THREE.SphereGeometry(0.1, 10, 6).scale(1.1, 0.7, 0.8).translate(sx * (W / 2 + 0.07), my, mz));
  if (type === 'gt' || type === 'phantom') parts.push(new THREE.BoxGeometry(W - 0.1, 0.06, 0.4).translate(0, 1.15, -L / 2 + 0.2), new THREE.BoxGeometry(0.08, 0.28, 0.12).translate(-0.6, 1.0, -L / 2 + 0.25), new THREE.BoxGeometry(0.08, 0.28, 0.12).translate(0.6, 1.0, -L / 2 + 0.25));
  // roof pillars (A, B, C) so the glass reads as windows, not a bubble
  const pillar = (a, b, x, t = 0.07) => { const A = new THREE.Vector3(x, a[1], a[0]), B = new THREE.Vector3(x, b[1], b[0]), d = B.clone().sub(A), g = new THREE.BoxGeometry(t, t, d.length() + 0.04); g.lookAt(d); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return g; };
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - 0.15), cb = P.cab;
    parts.push(pillar(cb[0], cb[1], x), pillar(cb[cb.length - 2], cb[cb.length - 1], x, 0.12));
    const bz = (cb[0][0] + cb[cb.length - 1][0]) / 2 + (BASE[type] === 'van' ? 0 : 0.1), topY = Math.min(c1[1], c2[1]) - 0.02;
    if (BASE[type] !== 'van') parts.push(new THREE.BoxGeometry(0.07, topY - P.cab[0][1] + 0.04, 0.12).translate(x, (topY + P.cab[0][1]) / 2, bz));
    parts.push(new THREE.BoxGeometry(0.07, 0.07, roofLen + 0.05).translate(x, roofY - 0.02, (c1[0] + c2[0]) / 2)); // roof rail
  }
  // paint carries a white vertex colour, so dents can scuff the metal of one car only
  const paint = mergeGeometries(parts.map((p) => tint(flat(p), '#ffffff')));
  const cab = extrude(P.cab, W - 0.28, 0.12, 0.05);
  const D = '#121212', C = '#c9ccd1', bodyLow = P.body[0][1];
  const trimParts = [
    tint(new THREE.CapsuleGeometry(0.11, W - 0.1, 2, 8).rotateZ(Math.PI / 2).translate(0, bodyLow + 0.12, L / 2 - 0.02), D),
    tint(new THREE.CapsuleGeometry(0.11, W - 0.1, 2, 8).rotateZ(Math.PI / 2).translate(0, bodyLow + 0.12, -L / 2 + 0.02), D),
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
    const arch = new THREE.CylinderGeometry(P.wr + 0.1, P.wr + 0.1, W + 0.02, 18, 1, true, -Math.PI / 2, Math.PI);
    arch.rotateZ(Math.PI / 2); arch.translate(0, P.wr, sz * P.wb / 2);
    trimParts.push(tint(flat(arch), '#0b0b0b'));
  }
  // exhausts
  const ex = type === 'ev' ? [] : sporty ? [-0.45, -0.3, 0.3, 0.45] : [W / 2 - 0.45];
  for (const x of ex) trimParts.push(tint(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 8).rotateX(Math.PI / 2).translate(x, bodyLow + 0.02, -L / 2 - 0.08), C));
  if (type === 'police') { trimParts.push(tint(new THREE.BoxGeometry(W + 0.03, 0.3, 2.2).translate(0, 0.66, 0.1), '#f4f4f4')); trimParts.push(tint(new THREE.BoxGeometry(1.2, 0.12, 0.35).translate(0, 1.5, -0.3), '#1a1a1a')); trimParts.push(tint(new THREE.BoxGeometry(W + 0.08, 0.12, 0.3).translate(0, 0.42, L / 2 + 0.12), '#1a1a1a')); }
  if (type === 'taxi') trimParts.push(tint(new THREE.BoxGeometry(0.7, 0.2, 0.3).translate(0, 1.55, -0.3), '#ffe26a'), tint(new THREE.BoxGeometry(W + 0.02, 0.1, 2.6).translate(0, 0.7, 0), '#1a1a1a'));
  if (BASE[type] === 'suv' || BASE[type] === 'van') for (const sx of [-1, 1]) trimParts.push(tint(new THREE.BoxGeometry(0.06, 0.05, roofLen + (BASE[type] === 'van' ? 2.8 : 0.4)).translate(sx * (W / 2 - 0.25), (BASE[type] === 'van' ? 2.33 : roofY + 0.07), (c1[0] + c2[0]) / 2 - (BASE[type] === 'van' ? 1.4 : 0)), '#2a2a2a'));
  const trim = mergeGeometries(trimParts.map(flat));
  const hy = P.body[3][1] - 0.18, ty = P.ty || P.body[P.body.length - 2][1] - 0.2;
  const lp = [
    tint(new THREE.CapsuleGeometry(0.055, 0.32, 2, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.6).translate(-W / 2 + 0.33, hy, L / 2 + 0.01), '#fff4d8'),
    tint(new THREE.CapsuleGeometry(0.055, 0.32, 2, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.6).translate(W / 2 - 0.33, hy, L / 2 + 0.01), '#fff4d8'),
    tint(new THREE.BoxGeometry(0.46, 0.03, 0.065).translate(-W / 2 + 0.33, hy - 0.09, L / 2 + 0.015), '#dff2ff'),
    tint(new THREE.BoxGeometry(0.46, 0.03, 0.065).translate(W / 2 - 0.33, hy - 0.09, L / 2 + 0.015), '#dff2ff'),
    tint(new THREE.CapsuleGeometry(0.06, 0.32, 2, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.6).translate(-W / 2 + 0.31, ty, -L / 2 - 0.01), '#d01020'),
    tint(new THREE.CapsuleGeometry(0.06, 0.32, 2, 8).rotateZ(Math.PI / 2).scale(1, 1, 0.6).translate(W / 2 - 0.31, ty, -L / 2 - 0.01), '#d01020'),
  ];
  if (sporty || type === 'ev') lp.push(tint(new THREE.BoxGeometry(W - 0.9, 0.035, 0.05).translate(0, ty + 0.02, -L / 2 - 0.012), '#ff1a2a'));
  if (type === 'ev') lp.push(tint(new THREE.BoxGeometry(W - 0.5, 0.03, 0.05).translate(0, hy - 0.02, L / 2 + 0.02), '#7fd8ff'));
  const lights = mergeGeometries(lp.map(flat));
  // wheels: tyre with a rounded sidewall, rim with five spokes, hub
  const wr = P.wr, tyre = new THREE.TorusGeometry(wr * 0.78, wr * 0.24, 8, 18).rotateY(Math.PI / 2).scale(1.15, 1, 1), wp = [
    tint(tyre, '#121212'),
    tint(new THREE.CylinderGeometry(wr * 0.66, wr * 0.66, 0.24, 20).rotateZ(Math.PI / 2), '#3a3d42'),
    tint(new THREE.CylinderGeometry(wr * 0.16, wr * 0.16, 0.28, 10).rotateZ(Math.PI / 2), sporty ? '#c9a24a' : '#d8dadd'),
  ];
  for (let i = 0; i < 5; i++) { const g = new THREE.BoxGeometry(0.26, wr * 1.22, 0.075); g.rotateX((i / 5) * Math.PI * 2); wp.push(tint(g, sporty ? '#2a2a2e' : '#c6c9cd')); }
  const wheel = mergeGeometries(wp.map(flat));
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
const paintMat = (c) => paintCache[c] || (paintCache[c] = new THREE.MeshPhysicalMaterial({ color: c, vertexColors: true, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 }));
const burntMat = new THREE.MeshStandardMaterial({ color: '#2a2622', vertexColors: true, roughness: 0.95, metalness: 0.2 });
const glassMat = new THREE.MeshPhysicalMaterial({ color: '#16202a', metalness: 0.3, roughness: 0.04, transparent: true, opacity: 0.66, depthWrite: false, clearcoat: 1, envMapIntensity: 1.6 });
// shattered safety glass: a web of white cracks over the dark pane
const crackTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#5a646c'; x.fillRect(0, 0, 256, 256); x.strokeStyle = 'rgba(235,245,255,0.85)'; x.lineWidth = 1.2;
  for (let k = 0; k < 4; k++) {
    const cx = Math.random() * 256, cy = Math.random() * 256;
    for (let i = 0; i < 14; i++) { let px = cx, py = cy, a = Math.random() * 6.28; x.beginPath(); x.moveTo(px, py); for (let s = 0; s < 7; s++) { a += (Math.random() - 0.5) * 0.7; px += Math.cos(a) * 14; py += Math.sin(a) * 14; x.lineTo(px, py); } x.stroke(); }
    for (let r = 10; r < 70; r += 14 + Math.random() * 10) { x.beginPath(); x.arc(cx, cy, r, 0, 6.28); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.6, 0.6); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const brokenGlassMat = new THREE.MeshPhysicalMaterial({ map: crackTex, metalness: 0.5, roughness: 0.35, transparent: true, opacity: 0.8, depthWrite: false });
const burntGlassMat = new THREE.MeshStandardMaterial({ color: '#0a0908', roughness: 1 });
const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 });
export const carLightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
const sirenR = new THREE.MeshBasicMaterial({ color: '#ff2030' }), sirenB = new THREE.MeshBasicMaterial({ color: '#2050ff' });
const sirenGeo = new THREE.BoxGeometry(0.5, 0.14, 0.3);
const hash = (i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };

// ---------- What you see through the glass: seats, dashboard, wheel and the driver ----------
const cabinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
const cabinCache = {}, driverCache = {};
// where the driver sits, from each car's own profile (matches the first-person driver-seat camera)
function seatOf(P) {
  const c1 = P.cab[1], c2 = P.cab[2], roofY = Math.max(c1[1], c2[1]);
  return { x: -0.36, z: (c1[0] + c2[0]) / 2 + 0.1, headY: roofY - 0.3, belt: P.cab[0][1] };
}
function cabinGeo(type) {
  if (cabinCache[type]) return cabinCache[type];
  const P = PROF[BASE[type]], S = seatOf(P), W = P.W, dashZ = P.cab[0][0] - 0.12, parts = [];
  parts.push(tint(new THREE.BoxGeometry(W - 0.36, 0.16, 0.45).translate(0, S.belt + 0.02, dashZ - 0.1), '#1b1b1d')); // dashboard
  for (const x of [S.x, -S.x]) { // front seat backs + headrests
    parts.push(tint(new THREE.BoxGeometry(0.48, 0.5, 0.12).translate(x, S.belt + 0.1, S.z - 0.32), '#2a2522'));
    parts.push(tint(new THREE.BoxGeometry(0.26, 0.2, 0.1).translate(x, S.headY - 0.02, S.z - 0.36), '#2a2522'));
  }
  if (BASE[type] !== 'sports') parts.push(tint(new THREE.BoxGeometry(W - 0.4, 0.45, 0.12).translate(0, S.belt + 0.08, S.z - 1.15), '#2a2522')); // back bench
  const wz = S.z + 0.42, wy = S.headY - 0.36;
  parts.push(tint(new THREE.TorusGeometry(0.17, 0.022, 6, 18).rotateX(-0.35).translate(S.x, wy, wz), '#151515'));
  parts.push(tint(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 6).rotateX(Math.PI / 2 - 0.35).translate(S.x, wy - 0.04, wz + 0.14), '#151515'));
  return (cabinCache[type] = { geo: mergeGeometries(parts.map(flat)), S, wz, wy });
}
const DRIVER_LOOKS = [
  { skin: '#c68c5e', top: '#f3f0e8', kufi: '#ffffff', hair: '#1a120c' }, { skin: '#e0b08a', top: '#2f5d8c', hair: '#3a2a1a' },
  { skin: '#8d5524', top: '#c0392b', hair: '#0d0d0d' }, { skin: '#d5a27c', top: '#3a3a3a', hair: '#1a120c', cap: '#111' },
  { skin: '#b9825a', top: '#e8e8e8', hair: '#0d0d0d', scarf: '#5a2a6a' }, { skin: '#f1c9a5', top: '#5a7a3a', hair: '#7a5a2a' },
];
const COP_LOOK = { skin: '#b07a52', top: '#1e2a44', hair: '#111', cap: '#141c30' };
function driverGeo(type, look) {
  const key = type + JSON.stringify(look);
  if (driverCache[key]) return driverCache[key];
  const { S, wz, wy } = cabinGeo(type), hy = S.headY, ty = hy - 0.34, parts = [];
  parts.push(tint(new THREE.CapsuleGeometry(0.16, 0.24, 3, 8).scale(1.3, 1, 0.8).translate(S.x, ty, S.z - 0.12), look.top)); // torso
  parts.push(tint(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 8).translate(S.x, hy - 0.13, S.z - 0.06), look.skin));
  parts.push(tint(new THREE.SphereGeometry(0.105, 12, 10).scale(0.95, 1.08, 1).translate(S.x, hy, S.z - 0.04), look.skin)); // head
  if (look.kufi) parts.push(tint(new THREE.CylinderGeometry(0.1, 0.105, 0.07, 12).translate(S.x, hy + 0.08, S.z - 0.05), look.kufi));
  else if (look.scarf) parts.push(tint(new THREE.SphereGeometry(0.125, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(1, 1.1, 1.05).translate(S.x, hy + 0.01, S.z - 0.06), look.scarf));
  else if (look.cap) parts.push(tint(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(S.x, hy + 0.03, S.z - 0.05), look.cap), tint(new THREE.BoxGeometry(0.16, 0.015, 0.1).translate(S.x, hy + 0.04, S.z + 0.07), look.cap));
  else parts.push(tint(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45).translate(S.x, hy + 0.015, S.z - 0.06), look.hair));
  if (look.beard) parts.push(tint(new THREE.SphereGeometry(0.085, 10, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5).translate(S.x, hy - 0.02, S.z - 0.01), look.hair));
  // arms reaching to the wheel at ten-to-two
  for (const sx of [-1, 1]) {
    const sh = new THREE.Vector3(S.x + sx * 0.2, ty + 0.14, S.z - 0.12), hd = new THREE.Vector3(S.x + sx * 0.14, wy + 0.06, wz - 0.02);
    const d = hd.clone().sub(sh), len = d.length(), arm = new THREE.CapsuleGeometry(0.05, len - 0.08, 3, 6);
    arm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); arm.translate((sh.x + hd.x) / 2, (sh.y + hd.y) / 2, (sh.z + hd.z) / 2);
    parts.push(tint(arm, look.top), tint(new THREE.SphereGeometry(0.045, 8, 6).translate(hd.x, hd.y, hd.z), look.skin));
  }
  return (driverCache[key] = mergeGeometries(parts.map(flat)));
}
// a seated driver for things that are not Vehicles (the shipment truck), in van-cab coordinates
export function seatedDriver(look) { const L = { skin: look.skin, top: look.jacket || look.top, hair: look.hair, beard: look.beard, kufi: look.kufi }; return new THREE.Mesh(driverGeo('van', L), cabinMat); }
// someone sitting astride a bike, hands on the bars, feet on the pegs
function riderGeo(type, look) {
  const key = 'r' + type + JSON.stringify(look);
  if (driverCache[key]) return driverCache[key];
  const moto = type === 'moto', P = PROF[type], fz = P.wb / 2, sy = moto ? 1.02 : 0.9, sz = moto ? -0.36 : -0.38;
  const hipY = sy + 0.08, shY = hipY + 0.5, lean = moto ? 0.3 : 0.08, shZ = sz + lean, hy = moto ? 1.18 : 1.1, hz = fz - (moto ? 0.3 : 0.24);
  const parts = [], pants = look.bottom || '#2c3b55';
  parts.push(tint(seg([0, hipY, sz], [0, shY, shZ], 0.17, 8).scale(1.25, 1, 0.85), look.top)); // torso
  const hd = [0, shY + 0.24, shZ + 0.06];
  parts.push(tint(new THREE.SphereGeometry(0.11, 12, 10).translate(...hd), look.skin));
  // a helmet on the motorbike, the usual head of hair on the scooter
  if (moto) parts.push(tint(new THREE.SphereGeometry(0.15, 14, 10).scale(1, 1.05, 1.12).translate(hd[0], hd[1] + 0.03, hd[2]), look.helmet || '#1b1b1d'), tint(new THREE.BoxGeometry(0.2, 0.08, 0.02).translate(hd[0], hd[1] + 0.02, hd[2] + 0.16), '#0a0d12'));
  else if (look.kufi) parts.push(tint(new THREE.CylinderGeometry(0.1, 0.105, 0.07, 12).translate(hd[0], hd[1] + 0.08, hd[2] - 0.01), look.kufi));
  else if (look.scarf) parts.push(tint(new THREE.SphereGeometry(0.125, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(1, 1.1, 1.05).translate(hd[0], hd[1] + 0.01, hd[2] - 0.02), look.scarf));
  else parts.push(tint(new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45).translate(hd[0], hd[1] + 0.015, hd[2] - 0.02), look.hair || '#111'));
  for (const sx of [-1, 1]) {
    const sh = [sx * 0.19, shY - 0.04, shZ], hand = [sx * 0.3, hy + 0.02, hz - 0.04], el = [sx * 0.27, (sh[1] + hand[1]) / 2 - 0.08, (sh[2] + hand[2]) / 2 - 0.05];
    parts.push(tint(seg(sh, el, 0.05), look.top), tint(seg(el, hand, 0.045), look.top), tint(new THREE.SphereGeometry(0.045, 8, 6).translate(...hand), look.skin));
    const hip = [sx * 0.11, hipY, sz], knee = moto ? [sx * 0.2, hipY + 0.02, sz + 0.42] : [sx * 0.16, hipY - 0.05, sz + 0.4], foot = moto ? [sx * 0.2, 0.42, sz + 0.24] : [sx * 0.14, 0.47, sz + 0.5];
    parts.push(tint(seg(hip, knee, 0.075), pants), tint(seg(knee, foot, 0.06), pants), tint(new THREE.BoxGeometry(0.1, 0.07, 0.2).translate(foot[0], foot[1] - 0.02, foot[2] + 0.05), look.shoes || '#111'));
  }
  return (driverCache[key] = mergeGeometries(parts.map(flat)));
}
// a door panel that swings out on a hinge at its front edge; sits a hair proud of the body
function doorGeo(type) {
  const k = 'door' + type; if (cabinCache[k]) return cabinCache[k];
  const P = PROF[BASE[type]], low = P.body[0][1] + 0.08, belt = P.cab[0][1] - 0.04, len = BASE[type] === 'sports' ? 1.25 : 1.05;
  const g = new THREE.BoxGeometry(0.05, belt - low, len).translate(0, (belt + low) / 2, -len / 2);
  const h = new THREE.BoxGeometry(0.035, 0.04, 0.16).translate(0.03, belt - 0.12, -len + 0.25);
  return (cabinCache[k] = { panel: tint(flat(g), '#ffffff'), handle: tint(flat(h), '#c9ccd1'), hingeZ: P.cab[0][0] - 0.05 });
}
// ---------- Flying wreckage: panels, bumpers and wheels that come off in a crash ----------
const debris = [];
const DG = { panel: new THREE.BoxGeometry(0.62, 0.04, 0.42), bit: new THREE.BoxGeometry(0.55, 0.13, 0.12), hood: new THREE.BoxGeometry(1.35, 0.05, 1.05), door: new THREE.BoxGeometry(0.06, 0.66, 1.0) };
const plasticMat = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.7 });
function addDebris(mesh, x, y, z, vx, vy, vz, h) {
  mesh.position.set(x, y, z); mesh.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6)); mesh.castShadow = true; scene.add(mesh);
  debris.push({ m: mesh, vx, vy, vz, ax: rand(-9, 9), ay: rand(-6, 6), az: rand(-9, 9), h, t: 0, rest: false });
  if (debris.length > 60) { const o = debris.shift(); scene.remove(o.m); }
}
const RQ = Math.PI / 2, snapQ = (a) => Math.round(a / RQ) * RQ;
function updateDebris(dt) {
  const F = G.focus;
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i], p = d.m.position; d.t += dt;
    if (d.t > 60 || hyp(p.x, p.z, F.x, F.z) > 230) { scene.remove(d.m); debris.splice(i, 1); continue; }
    if (d.rest) continue;
    d.vy -= 22 * dt; p.x += d.vx * dt; p.y += d.vy * dt; p.z += d.vz * dt;
    d.m.rotation.x += d.ax * dt; d.m.rotation.y += d.ay * dt; d.m.rotation.z += d.az * dt;
    const c = { x: p.x, z: p.z };
    if (resolveCircle(c, d.h + 0.1)) { p.x = c.x; p.z = c.z; d.vx *= -0.35; d.vz *= -0.35; }
    const gy = groundY(p.x, p.z) + d.h;
    if (p.y <= gy) {
      p.y = gy;
      if (d.vy < -2.5) { d.vy *= -0.3; if (G.fx && Math.random() < 0.4) G.fx.emit('spark', p.x, p.y, p.z, 3, 1.4); } else d.vy = 0;
      const f = Math.exp(-6 * dt); d.vx *= f; d.vz *= f; d.ax *= f; d.ay *= f; d.az *= f;
      d.m.rotation.x = damp(d.m.rotation.x, snapQ(d.m.rotation.x), 8, dt); d.m.rotation.z = damp(d.m.rotation.z, snapQ(d.m.rotation.z), 8, dt);
      if (d.vy === 0 && Math.hypot(d.vx, d.vz) < 0.15) d.rest = true;
    }
  }
}
// ---------- Skid marks: a ring of dark rubber strips laid under sliding tyres ----------
const SKID_N = 700, _so = new THREE.Object3D();
let skidMesh = null, skidI = 0;
function addSkid(x0, z0, x1, z1, y) {
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
  if (len < 0.05 || len > 3) return;
  if (!skidMesh) {
    const m = new THREE.MeshBasicMaterial({ color: '#0d0d0d', transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    skidMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 1).rotateX(-Math.PI / 2), m, SKID_N);
    _so.scale.set(0, 0, 0); _so.updateMatrix(); for (let i = 0; i < SKID_N; i++) skidMesh.setMatrixAt(i, _so.matrix);
    skidMesh.frustumCulled = false; skidMesh.renderOrder = -1; scene.add(skidMesh);
  }
  _so.position.set((x0 + x1) / 2, y + 0.022, (z0 + z1) / 2); _so.rotation.set(0, Math.atan2(dx, dz), 0); _so.scale.set(1, 1, len + 0.04); _so.updateMatrix();
  skidMesh.setMatrixAt(skidI, _so.matrix); skidI = (skidI + 1) % SKID_N; skidMesh.instanceMatrix.needsUpdate = true;
}
// ---------- Scorch marks left on the road by explosions ----------
const scorchMat = new THREE.MeshBasicMaterial({ map: (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(8,6,5,0.92)'); g.addColorStop(0.5, 'rgba(15,12,10,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(0,0,0,0.25)'; const a = Math.random() * 6.28, r = 30 + Math.random() * 30; x.beginPath(); x.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + Math.random() * 6, 0, 6.28); x.fill(); } return new THREE.CanvasTexture(c); })(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
const scorchGeo = new THREE.PlaneGeometry(6.5, 6.5).rotateX(-Math.PI / 2), scorches = [];
function addScorch(x, z) {
  const m = new THREE.Mesh(scorchGeo, scorchMat); m.position.set(x, groundY(x, z) + 0.03, z); m.rotation.y = Math.random() * 6.28; m.renderOrder = -1; scene.add(m);
  scorches.push(m); if (scorches.length > 10) scene.remove(scorches.shift());
}
export class Vehicle {
  constructor(type, color) {
    this.type = type;
    // nitro: every sports car has it, and about one ordinary car in five
    this.nitroMax = BASE[type] === 'sports' ? 1 : ['sedan', 'hatch', 'suv', 'ev', 'taxi'].includes(type) && Math.random() < 0.2 ? 0.6 : 0;
    this.nitro = this.nitroMax; this.boost = false;
    const g = carGeos(type);
    this.P = g.P; this.spec = Object.assign({}, g.P, OVR[type] || {});
    this.color = color;
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.rotation.order = 'YXZ';
    const pm = new THREE.Mesh(g.paint, paintMat(color)); pm.castShadow = true; body.add(pm);
    this.cab = new THREE.Mesh(g.cab, glassMat); body.add(this.cab);
    const trim = new THREE.Mesh(g.trim, trimMat); trim.castShadow = true; body.add(trim); this.trim = trim;
    this.lightMesh = new THREE.Mesh(g.lights, carLightMat); body.add(this.lightMesh);
    if (type === 'police') { const r = new THREE.Mesh(sirenGeo, sirenR); r.position.set(-0.3, 1.6, -0.3); const b = new THREE.Mesh(sirenGeo, sirenB); b.position.set(0.3, 1.6, -0.3); body.add(r, b); }
    this.wheels = [];
    const P = this.P;
    this.bike = BIKES.has(type); this.electric = ELECTRIC.has(type);
    for (const [sx, sz] of this.bike ? [[0, 1], [0, -1]] : [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const piv = new THREE.Group(); piv.position.set(sx * (P.W / 2 - 0.12), P.wr, sz * P.wb / 2);
      const w = new THREE.Mesh(g.wheel, wheelMat); w.castShadow = true; piv.add(w); root.add(piv);
      this.wheels.push({ piv, w, front: sz > 0, sx, sz, off: false });
    }
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(P.W * 1.35, P.L * 1.12).rotateX(-Math.PI / 2), blobMat); blob.position.y = 0.04; blob.renderOrder = -1; root.add(blob); this.blob = blob;
    const hy = P.body[3][1] - 0.18;
    this.glows = [];
    for (const sx of this.bike ? [0] : [-1, 1]) { const sp = new THREE.Sprite(glowMat); sp.scale.setScalar(this.bike ? 0.6 : 1.3); sp.position.set(sx * (P.W / 2 - 0.33), this.bike ? (type === 'moto' ? 1.0 : 0.95) : hy, P.L / 2 + 0.15); body.add(sp); this.glows.push(sp); }
    const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.set(0, 0.05, P.L / 2 + 5.4); beam.rotation.y = Math.PI; root.add(beam); this.beam = beam;
    this.mesh = root; this.body = body; scene.add(root);
    this.pos = new THREE.Vector3(); this.heading = 0; this.vx = 0; this.vz = 0; this.speed = 0; this.steer = 0; this.y = 0;
    this.kind = 'parked'; this.owned = false; this.stun = 0; this.r = P.W * 0.52; this.off = P.L * 0.28; this.mass = this.spec.mass || 1; this.impact = 0; this.alive = true; this.lat = 0; this.acc = 0;
    this.hp = 100; this.yawV = 0; this.crumple = 0; this.wreck = false; this.fxT = 0; this.paint = pm; this.fireT = null; this.dentT = 0;
    // body physics: springy suspension, and flight + tumbling when something throws the car
    this.susp = { p: 0, pv: 0, r: 0, rv: 0 }; this.air = 0; this.vy = 0; this.tilt = { x: 0, z: 0, vx: 0, vz: 0 }; this.accS = 0; this._ls = 0;
    this.dentMeshes = [pm, this.cab, trim];
    // interior, a driver (shown whenever someone is at the wheel) and two doors that can swing open
    this.driverLook = type === 'police' ? COP_LOOK : DRIVER_LOOKS[Math.floor(Math.random() * DRIVER_LOOKS.length)];
    this.dGeo = (look) => (this.bike ? riderGeo(type, look) : driverGeo(type, look));
    this.driver = new THREE.Mesh(this.dGeo(this.driverLook), cabinMat); this.driver.visible = false; this.driver.castShadow = this.bike; body.add(this.driver);
    // fuel (or battery charge), 0-100
    this.fuel = 35 + Math.random() * 60;
    this.doors = [];
    if (!this.bike) {
    const cg = cabinGeo(type); this.cabin = new THREE.Mesh(cg.geo, cabinMat); body.add(this.cabin);
    const dg = doorGeo(type);
    for (const sx of [-1, 1]) {
      const piv = new THREE.Group(); piv.position.set(sx * (P.W / 2 + 0.01), 0, dg.hingeZ);
      const panel = new THREE.Mesh(dg.panel, pm.material); panel.castShadow = true; piv.add(panel);
      const hd = new THREE.Mesh(dg.handle, trimMat); hd.position.x = sx * 0.0; piv.add(hd);
      body.add(piv); this.doors.push({ piv, panel, sx, a: 0, t: 0 });
    }
    }
    G.vehicles.push(this);
  }
  place(x, z, h) { this.pos.set(x, groundY(x, z), z); this.y = this.pos.y; this.heading = h; this.vx = this.vz = this.speed = 0; this.air = 0; this.vy = 0; this.sync(0); return this; }
  get fx() { return Math.sin(this.heading); }
  get fz() { return Math.cos(this.heading); }
  // can this car be destroyed? Mission cars only get battered so a story can never break
  get tough() { return this.kind === 'racer' || this.remote || this.storyAllow || (this.story && !this.owned); }
  drive(dt, thr, st, hb) {
    const s = this.spec;
    if (this.air > 0.25) { thr = 0; st *= 0.2; } // wheels off the ground: no grip
    const along0 = this.vx * this.fx + this.vz * this.fz;
    const target = st * s.steer * (1 - Math.min(Math.abs(along0) / s.max, 1) * (this.bike ? 0.86 : 0.62));
    this.steer = damp(this.steer, target, this.bike ? 5.5 : 9, dt);
    if (this.wreck) { thr = 0; hb = true; }
    // only the cars players drive burn fuel; an empty tank (or flat battery) gives no power
    if (this.kind === 'player' && thr) {
      const along1 = Math.abs(this.vx * this.fx + this.vz * this.fz);
      this.fuel = Math.max(0, this.fuel - dt * Math.abs(thr) * (0.16 + 0.4 * along1 / s.max) * (this.bike ? 0.7 : 1));
      if (this.fuel <= 0) thr = 0;
    }
    // a battered engine loses power; a burning one barely pulls
    const eng = this.fireT !== null ? 0.3 : this.hp >= 40 ? 1 : 0.45 + this.hp / 72;
    this.heading += (along0 * Math.tan(this.steer) / s.wb) * dt * (hb ? 1.4 : 1) + this.yawV * dt;
    this.yawV *= Math.exp(-2.6 * dt);
    const fx = this.fx, fz = this.fz, rx = -fz, rz = fx;
    let along = this.vx * fx + this.vz * fz, lat = this.vx * rx + this.vz * rz;
    // nitro: a hard shove and a higher top speed while it lasts, then it slowly refills
    const nos = this.boost && thr > 0 && this.nitro > 0 && !this.wreck && this.air <= 0.25;
    if (nos) this.nitro = Math.max(0, this.nitro - dt / 4); else if (this.nitroMax) this.nitro = Math.min(this.nitroMax, this.nitro + dt / 45);
    this.nosOn = nos;
    const prev = along, vmax = s.max * (0.55 + 0.45 * eng) * (nos ? 1.35 : 1);
    if (thr > 0) along += s.acc * eng * thr * (nos ? 1.9 : 1) * Math.max(0.08, 1 - Math.max(0, along) / vmax) * dt;
    if (nos && G.fx && Math.random() < 0.7) { const bx = this.pos.x - this.fx * (this.P.L / 2 + 0.2), bz = this.pos.z - this.fz * (this.P.L / 2 + 0.2); G.fx.emit('fire', bx, (this.y || 0) + 0.35, bz, 2, 0.15); }
    else if (thr < 0) { if (along > 0.5) along -= s.brake * -thr * dt; else if (along > -s.max * 0.3) along += thr * s.acc * 0.6 * dt; }
    along -= along * 0.06 * dt;
    if (!thr) along -= Math.sign(along) * Math.min(Math.abs(along), 2.2 * dt);
    if (hb) along -= Math.sign(along) * Math.min(Math.abs(along), 10 * dt);
    lat = damp(lat, 0, this.air > 0.25 ? 0.2 : hb ? 1.4 : s.grip, dt);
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
        this.damage(-vn, this.pos.x + rx - n.nx * this.r, this.pos.z + rz - n.nz * this.r, n.nx, n.nz);
      }
    }
  }
  // world point + the direction the hit pushes the car -> the car's own frame
  toLocal(x, z) { const c = Math.cos(this.heading), s = Math.sin(this.heading), wx = x - this.pos.x, wz = z - this.pos.z; return [wx * c - wz * s, wx * s + wz * c]; }
  damage(imp, x, z, nx = 0, nz = 0) {
    if (imp < 3.2 || this.remote) return;
    const fx = G.fx, y = this.y + 0.6;
    if (fx && imp > 4.5) { fx.emit('spark', x, y, z, Math.min(30, Math.round(imp * 1.5)), 2 + imp * 0.15); if (imp > 13) fx.emit('glass', x, y + 0.4, z, 14, 3); if (imp > 9) fx.emit('dust', x, 0.3, z, 3, 1); }
    const [lx, lz] = this.toLocal(x, z), c = Math.cos(this.heading), s = Math.sin(this.heading);
    let dx = nx * c - nz * s, dz = nx * s + nz * c;
    if (!nx && !nz) { const l = Math.hypot(lx, lz) || 1; dx = -lx / l; dz = -lz / l; }
    // the body rocks on its springs: front/rear hits pitch it, side hits roll it
    const sp = this.susp, k = Math.min(imp, 30);
    sp.pv += clamp(lz / (this.P.L / 2), -1, 1) * k * 0.028; sp.rv += clamp(lx / (this.P.W / 2), -1, 1) * k * 0.03;
    if (imp > 5 && this.dentT <= 0) { this.dent(lx, 0.62, lz, dx, -0.15, dz, imp); this.dentT = 0.06; this.crack(lx, lz, imp); if (imp > 12) this.shed(x, z, dx, dz, imp); }
    if (this.wreck) return;
    this.hp -= Math.pow(imp - 3.2, 1.35) * 0.8;
    this.crumple = Math.min(1, this.crumple + imp * 0.012);
    if (this.tough) { if (this.hp < 12) this.hp = 12; return; }
    // out of health: the engine catches fire and blows a few seconds later (a huge hit, almost at once)
    if (this.hp <= 0) { const t = this.hp < -45 ? 0.35 : 3.6; this.fireT = this.fireT === null ? t : Math.min(this.fireT, t); }
  }
  // give this car its own copy of its meshes the first time it gets hurt
  ownGeo() {
    if (this._own) return; this._own = true;
    for (const m of this.dentMeshes) { m.geometry = m.geometry.clone(); m.userData.orig = Float32Array.from(m.geometry.attributes.position.array); }
  }
  // push the metal in around a point (car frame), crumpling the shading where it bends
  dent(lx, ly, lz, dx, dy, dz, imp) {
    this.ownGeo();
    const R = Math.min(1.7, 0.7 + imp * 0.04), depth = Math.min(0.34, (imp - 4) * 0.022), maxD = 0.55, mark = this._mark || (this._mark = []);
    for (let mi = 0; mi < this.dentMeshes.length; mi++) {
      const m = this.dentMeshes[mi], g = m.geometry, a = g.attributes.position.array, o = m.userData.orig, col = g.attributes.color && mi === 0 ? g.attributes.color.array : null;
      const nv = a.length / 3; let any = false;
      const mk = mark[mi] && mark[mi].length === nv ? mark[mi] : (mark[mi] = new Uint8Array(nv)); mk.fill(0);
      for (let v = 0, i = 0; v < nv; v++, i += 3) {
        const ex = a[i] - lx, ey = (a[i + 1] - ly) * 1.2, ez = a[i + 2] - lz, dd = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (dd >= R) continue;
        const f = 1 - dd / R, kk = depth * f * f * (0.65 + 0.7 * hash(v + mi * 7919));
        let px = a[i] + dx * kk, py = a[i + 1] + dy * kk, pz = a[i + 2] + dz * kk;
        const ox = px - o[i], oy = py - o[i + 1], oz = pz - o[i + 2], ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (ol > maxD) { const q = maxD / ol; px = o[i] + ox * q; py = o[i + 1] + oy * q; pz = o[i + 2] + oz * q; }
        a[i] = px; a[i + 1] = Math.max(py, 0.1); a[i + 2] = pz; mk[v] = 1; any = true;
        if (col) { const t = Math.min(0.55, f * 0.7); col[i] += (0.5 - col[i]) * t; col[i + 1] += (0.5 - col[i + 1]) * t; col[i + 2] += (0.52 - col[i + 2]) * t; }
      }
      if (!any) continue;
      // bent triangles get flat normals: the crumpled panel catches the light in facets
      const na = g.attributes.normal.array;
      for (let t = 0; t < nv; t += 3) {
        if (!(mk[t] | mk[t + 1] | mk[t + 2])) continue;
        const i = t * 3, ax = a[i + 3] - a[i], ay = a[i + 4] - a[i + 1], az = a[i + 5] - a[i + 2], bx = a[i + 6] - a[i], by = a[i + 7] - a[i + 1], bz = a[i + 8] - a[i + 2];
        let cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx; const l = Math.hypot(cx, cy, cz) || 1; cx /= l; cy /= l; cz /= l;
        for (let j = 0; j < 9; j += 3) { na[i + j] = cx; na[i + j + 1] = cy; na[i + j + 2] = cz; }
      }
      g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; if (col) g.attributes.color.needsUpdate = true;
      g.computeBoundingSphere();
    }
  }
  // glass and lamps break where the car is hit
  crack(lx, lz, imp) {
    const P = this.P;
    if ((imp > 11 || this.hp < 45) && this.cab.material === glassMat) this.cab.material = brokenGlassMat;
    if (imp < 8) return;
    const front = lz > P.L / 2 - 0.9, rear = lz < -P.L / 2 + 0.9;
    if (!front && !rear) return;
    this.breakLamps(front ? 1 : -1, Math.abs(lx) < 0.35 ? 0 : Math.sign(lx));
  }
  breakLamps(endZ, side) {
    if (!this._ownL) { this._ownL = true; this.lightMesh.geometry = this.lightMesh.geometry.clone(); }
    const g = this.lightMesh.geometry, a = g.attributes.position.array, c = g.attributes.color.array;
    for (let i = 0; i < a.length; i += 3) if (a[i + 2] * endZ > 0 && (!side || a[i] * side > 0)) { c[i] = 0.05; c[i + 1] = 0.05; c[i + 2] = 0.05; }
    g.attributes.color.needsUpdate = true;
    if (endZ > 0) for (let i = 0; i < 2; i++) if (this.glows[i] && (!side || (i ? 1 : -1) === side)) { this.glows[i].userData.broken = true; this.glows[i].visible = false; }
    if (endZ > 0 && this.beam && this.glows.every((q) => q.userData.broken)) { this.beam.userData.broken = true; this.beam.visible = false; }
  }
  // bits of bumper and panel fly off a hard hit
  shed(x, z, dx, dz, imp) {
    const n = imp > 22 ? 3 : imp > 16 ? 2 : 1, c = Math.cos(this.heading), s = Math.sin(this.heading);
    const wx = -(dx * c + dz * s), wz = -(-dx * s + dz * c); // outward, in the world
    for (let i = 0; i < n; i++) {
      const panel = Math.random() < 0.5, m = new THREE.Mesh(panel ? DG.panel : DG.bit, panel ? this.paint.material : plasticMat);
      const sp = 2 + imp * 0.18;
      addDebris(m, x, this.y + 0.6, z, this.vx * 0.4 + wx * sp + rand(-1.5, 1.5), rand(2, 4.5), this.vz * 0.4 + wz * sp + rand(-1.5, 1.5), panel ? 0.03 : 0.07);
    }
  }
  explode() {
    if (this.wreck) return;
    this.wreck = true; this.hp = 0; this.fireT = null;
    const fx = G.fx, p = this.pos, y = this.y;
    if (fx) { if (fx.blast) fx.blast(p.x, y + 0.9, p.z); else { fx.emit('flash', p.x, y + 1, p.z, 2, 0.5); fx.emit('fire', p.x, y + 0.8, p.z, 40, 5); } fx.emit('glass', p.x, y + 1.2, p.z, 24, 6); }
    addScorch(p.x, p.z);
    // the shell bulges out and the roof sags
    this.dent(0, 1.6, 0, 0, -1, 0, 22);
    for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28; this.dent(Math.cos(a) * 0.7, 0.9, Math.sin(a) * 1.6, Math.cos(a), 0.35, Math.sin(a), 18); }
    this.paint.material = burntMat; this.cab.material = burntGlassMat;
    this.breakLamps(1, 0); this.breakLamps(-1, 0);
    // wheels, the bonnet and a door come off
    const c = Math.cos(this.heading), s = Math.sin(this.heading), toW = (lx, lz) => [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
    for (const w of this.wheels) {
      if (Math.random() < 0.45) continue;
      w.off = true; w.piv.visible = false;
      const [wx, wz] = toW(w.sx * this.P.W / 2, w.sz * this.P.wb / 2), out = 4 + Math.random() * 4;
      addDebris(new THREE.Mesh(w.w.geometry, wheelMat), wx, y + this.P.wr, wz, (wx - p.x) * out * 0.8, rand(5, 9), (wz - p.z) * out * 0.8, 0.14);
    }
    this.wheelsOff = this.wheels.some((w) => w.off);
    const [hx, hz] = toW(0, this.P.L * 0.32);
    addDebris(new THREE.Mesh(DG.hood, burntMat), hx, y + 1.2, hz, rand(-3, 3), rand(8, 12), rand(-3, 3), 0.03);
    const [dx2, dz2] = toW((Math.random() < 0.5 ? -1 : 1) * this.P.W / 2, 0);
    addDebris(new THREE.Mesh(DG.door, burntMat), dx2, y + 0.8, dz2, (dx2 - p.x) * 5, rand(4, 7), (dz2 - p.z) * 5, 0.04);
    for (let i = 0; i < 3; i++) addDebris(new THREE.Mesh(DG.bit, plasticMat), p.x, y + 0.8, p.z, rand(-7, 7), rand(5, 10), rand(-7, 7), 0.07);
    // and the car itself is thrown into the air, tumbling
    this.air = 0.02; this.vy = rand(6, 8.5); this.tilt.vx = rand(-1.4, 1.4); this.tilt.vz = rand(-3, 3);
    this.yawV += (Math.random() - 0.5) * 4; this.vx *= 0.3; this.vz *= 0.3;
    const wasCop = this.kind === 'police'; this.byPlayer = this.kind === 'player' || G.t - (this.hitT ?? -99) < 6; this.ai = null; if (this.kind === 'traffic' || this.kind === 'police') this.kind = 'parked'; this.copWreck = wasCop;
    this.burnT = 16; this.wreckT = G.t;
    G.onExplode && G.onExplode(this);
  }
  repair() {
    this.hp = 100; this.crumple = 0; this.wreck = false; this.burnT = 0; this.fireT = null; this.wheelsOff = false;
    const g = carGeos(this.type);
    if (this._own) { this._own = false; [this.paint.geometry, this.cab.geometry, this.trim.geometry].forEach((x) => x.dispose()); this.paint.geometry = g.paint; this.cab.geometry = g.cab; this.trim.geometry = g.trim; }
    if (this._ownL) { this._ownL = false; this.lightMesh.geometry.dispose(); this.lightMesh.geometry = g.lights; }
    this.paint.material = paintMat(this.color); this.cab.material = glassMat;
    for (const w of this.wheels) w.off = false;
    for (const q of [...this.glows, this.beam]) q.userData.broken = false;
    this._near = undefined; this.air = 0; this.vy = 0; Object.assign(this.tilt, { x: 0, z: 0, vx: 0, vz: 0 });
  }
  // how high the root must sit so the lowest corner of the tumbling body stays above the road
  lift() {
    const t = this.tilt; if (Math.abs(t.x) < 0.02 && Math.abs(t.z) < 0.02) return 0;
    const P = this.P, H = Math.max(...P.cab.map((q) => q[1])), cb = Math.cos(t.z), sb = Math.sin(t.z), ca = Math.cos(t.x), sa = Math.sin(t.x);
    let lo = 0;
    for (const x of [-P.W / 2, P.W / 2]) for (const y of [0.2, H]) for (const z of [-P.L / 2, P.L / 2]) { const y1 = x * sb + y * cb, y2 = y1 * ca - z * sa; if (y2 < lo) lo = y2; }
    return -lo;
  }
  // open a door for a moment (getting in or out). side: -1 driver's side, +1 passenger side
  openDoor(side = -1, hold = 0.7) { const dr = this.doors && this.doors.find((q) => q.sx === side); if (dr) dr.t = hold; }
  cabinSync(d) {
    if (!this.doors) return;
    for (const dr of this.doors) {
      dr.t -= d; const want = dr.t > 0 && !this.wreck ? 1.05 : 0;
      dr.a = d ? damp(dr.a, want, want ? 9 : 7, d) : want;
      dr.piv.rotation.y = -dr.sx * dr.a; // swings outward, rear edge first
      if (dr.panel.material !== this.paint.material) dr.panel.material = this.paint.material;
    }
    // somebody at the wheel? (the player in first person is drawn by the cockpit instead)
    const pl = G.player, mine = pl && pl.car === this;
    if (mine) this.driverOut = false;
    let on = !this.wreck && !this.driverOut && (this.kind === 'traffic' || this.kind === 'police' || this.kind === 'racer' || this.remote || mine);
    if (mine && pl.view && /Driver seat|Hood/.test(pl.view())) on = false;
    if (this.bike && this.kind === 'parked' && !mine) on = false; // nobody sits on a parked bike
    if (mine) {
      const L = LOOKS['yusuf' + Math.max(0, pl.outfit)] || {}, key = pl.outfit;
      if (this._dk !== key) { this._dk = key; this.driver.geometry = this.dGeo({ skin: L.skin, top: L.jacket || L.top, hair: L.hair, beard: L.beard, kufi: L.kufi, bottom: L.bottom, shoes: L.shoes }); }
    } else if (this._dk !== undefined && this._dk !== 'npc') { this._dk = 'npc'; this.driver.geometry = this.dGeo(this.driverLook); }
    this.driver.visible = on && this._near !== false;
  }
  sync(dt) {
    const d = dt || 0;
    this.cabinSync(d);
    if (d) {
      this.dentT -= d;
      // flying and tumbling
      if (this.air > 0 || this.vy > 0) {
        this.vy -= 22 * d; this.air += this.vy * d; this.tilt.x += this.tilt.vx * d; this.tilt.z += this.tilt.vz * d;
        if (!this.wreck) { this.tilt.x = clamp(this.tilt.x, -0.5, 0.5); this.tilt.z = clamp(this.tilt.z, -0.5, 0.5); }
        if (this.air <= 0) {
          this.air = 0;
          if (this.vy < -4) {
            const hit = -this.vy; this.vy = hit * 0.28; this.air = 0.001; this.tilt.vx *= 0.45; this.tilt.vz *= 0.45; this.susp.pv += 0.25;
            if (G.fx) { G.fx.emit('dust', this.pos.x, 0.4, this.pos.z, 6, 2.5); G.fx.emit('spark', this.pos.x, 0.3, this.pos.z, 10, 3); }
            if (this.kind === 'player') { G.player.shake = Math.max(G.player.shake, Math.min(1, hit / 12)); G.sound && G.sound.crash(hit * 1.5); }
          } else { this.vy = 0; }
        }
      }
      if (this.air <= 0 && this.vy <= 0) {
        const t = this.tilt; t.vx = t.vz = 0;
        t.z = damp(t.z, Math.round(t.z / Math.PI) * Math.PI, 6, d); t.x = damp(t.x, 0, 6, d);
      }
      // fire, smoke and the countdown to the bang
      this.fxT -= d;
      const P = this.P, hx = this.pos.x + this.fx * P.L * 0.34, hz = this.pos.z + this.fz * P.L * 0.34, hy = this.y + this.air + P.body[3][1];
      if (this.fireT !== null && !this.wreck) {
        this.fireT -= d;
        if (G.fx && this.fxT <= 0) { this.fxT = 0.05; G.fx.emit('fire', hx, hy + 0.2, hz, 2, 0.7); G.fx.emit('dark', hx, hy + 0.6, hz, 1, 0.5); if (Math.random() < 0.3) G.fx.emit('spark', hx, hy, hz, 2, 1.5); }
        if (this.fireT <= 0) this.explode();
      } else if (G.fx) {
        if (this.wreck && this.burnT > 0) { this.burnT -= d; if (this.fxT <= 0) { this.fxT = 0.07; G.fx.emit('fire', this.pos.x, this.y + this.air + 1.1, this.pos.z, 2, 0.8); G.fx.emit('dark', this.pos.x, this.y + this.air + 1.6, this.pos.z, 1, 0.6); } }
        else if (this.wreck && this.fxT <= 0 && G.t - this.wreckT < 90) { this.fxT = 0.35; G.fx.emit('smoke', this.pos.x, this.y + 1.2, this.pos.z, 1, 0.3); }
        else if (!this.wreck && this.hp < 60 && this.fxT <= 0) { this.fxT = this.hp < 25 ? 0.07 : this.hp < 40 ? 0.14 : 0.3; G.fx.emit(this.hp < 25 ? 'dark' : 'smoke', hx, hy, hz, 1, 0.4); if (this.hp < 18 && Math.random() < 0.5) G.fx.emit('fire', hx, hy, hz, 1, 0.3); }
      }
      // springy suspension: squat, dive and body roll that overshoot and settle
      const a = (this.speed - this._ls) / d; this._ls = this.speed; this.accS = damp(this.accS, clamp(a, -40, 40), 10, d);
      const sp = this.susp, tp = clamp(-this.accS * 0.0042, -0.07, 0.07), tr = clamp(-this.lat * 0.014 - this.steer * this.speed * 0.005, -0.09, 0.09);
      sp.pv += (95 * (tp - sp.p) - 9 * sp.pv) * d; sp.p += sp.pv * d;
      sp.rv += (85 * (tr - sp.r) - 8.5 * sp.rv) * d; sp.r += sp.rv * d;
      sp.p = clamp(sp.p, -0.22, 0.22); sp.r = clamp(sp.r, -0.22, 0.22);
      // tyre smoke and rubber on the road when the car slides or spins its wheels
      const slide = this.air <= 0 && !this.wheelsOff && (Math.abs(this.lat) > 3.2 || (this.kind === 'player' && Math.abs(this.speed) > 6 && G.keys && (G.keys.Space || G.tbtn.brake)) || (this.accS > 7 && Math.abs(this.speed) < 9));
      if (slide && this.mesh.visible) {
        const c = Math.cos(this.heading), s = Math.sin(this.heading), rz = -P.wb / 2;
        const pts = [-1, 1].map((sx) => { const lx = sx * (P.W / 2 - 0.12); return [this.pos.x + lx * c + rz * s, this.pos.z - lx * s + rz * c]; });
        if (this._skid) for (let i = 0; i < 2; i++) addSkid(this._skid[i][0], this._skid[i][1], pts[i][0], pts[i][1], this.y);
        this._skid = pts;
        if (G.fx && Math.random() < 0.35) { const q = pts[Math.random() < 0.5 ? 0 : 1]; G.fx.emit('smoke', q[0], this.y + 0.3, q[1], 1, 0.6); }
      } else this._skid = null;
    }
    this.body.rotation.x = this.susp.p; this.body.rotation.z = this.susp.r;
    if (this.bike) { this.lean = damp(this.lean || 0, -this.steer * clamp(Math.abs(this.speed) / 14, 0, 1) * 0.9, 6, d || 0.016); this.body.rotation.z += this.lean; }
    this.y = damp(this.y, groundY(this.pos.x, this.pos.z), 14, dt || 1);
    const sag = this.wheelsOff && Math.abs(this.tilt.z) < 0.5 ? this.P.wr * 0.7 : 0;
    this.mesh.position.set(this.pos.x, this.y + this.air + this.lift() - sag, this.pos.z);
    this.mesh.rotation.set(this.tilt.x, this.heading, this.tilt.z);
    const sp = this.speed * (dt || 0) / this.P.wr;
    for (const w of this.wheels) { w.w.rotation.x += sp; if (w.front) w.piv.rotation.y = this.steer; }
    this.blob.visible = this._near !== false && this.air < 1.2;
  }
  burnOut() {
    this.wreck = true; this.hp = 0; this.fireT = null; this.paint.material = burntMat; this.cab.material = burntGlassMat;
    this.breakLamps(1, 0); this.breakLamps(-1, 0); this.dent(0, 1.6, 0, 0, -1, 0, 10);
    for (const w of this.wheels) if (Math.random() < 0.35) { w.off = true; w.piv.visible = false; }
    this.wheelsOff = this.wheels.some((w) => w.off); this.burnT = 0;
  }
  remove() {
    if (!this.alive) return;
    this.alive = false; scene.remove(this.mesh);
    if (this._own) for (const m of this.dentMeshes) m.geometry.dispose();
    const i = G.vehicles.indexOf(this); if (i >= 0) G.vehicles.splice(i, 1);
  }
}
export function updateCarFX(dt) { updateDebris(dt); }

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
const TRAFFIC_N = 42, PED_N = 26; // traffic is kept within about 200 m of you, so streets feel busy
const CAR_COLS = ['#e8e8e8', '#1d1d1f', '#9aa3ab', '#7a1f24', '#1f3f73', '#d8c9a3', '#2d5a3d', '#c76b1e', '#f2f2f2', '#3b3f46', '#b3b8bd', '#8a2b2b', '#4a6a8a'];
function randomCarType() { const r = Math.random(); return r < 0.3 ? 'sedan' : r < 0.45 ? 'hatch' : r < 0.6 ? 'suv' : r < 0.66 ? 'van' : r < 0.73 ? 'taxi' : r < 0.79 ? 'sports' : r < 0.87 ? 'ev' : r < 0.94 ? 'moto' : 'scooter'; }
function spawnTrafficCar(car, focus, near) {
  for (let tries = 0; tries < 20; tries++) {
    const n = nearestNode(focus.x + rand(-1, 1) * (near ? 140 : 200), focus.z + rand(-1, 1) * (near ? 140 : 200));
    const d = Math.floor(Math.random() * 4); if (!valid(n.i, n.j, d)) continue;
    const f = DIRS[d], r = rightOf(d), a = rand(14, CELL - 14);
    const x = roadPos(n.i) + f[0] * a + r[0] * LANE, z = roadPos(n.j) + f[1] * a + r[1] * LANE;
    const dist = hyp(x, z, focus.x, focus.z);
    if (dist < (near ? 30 : 120) || dist > 210) continue;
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
// a parked car; now and then a supercar (rare, always with nitro, shown on the map, slow to break into)
export const SUPERS = ['gt', 'phantom'];
function makeParked() {
  if (Math.random() < 0.06) { const v = new Vehicle(pick(SUPERS), pick(['#d4202f', '#f2c230', '#1d1d22', '#2f7ae0', '#f4f4f4', '#ff6a00'])); v.super = true; v.nitroMax = v.nitro = 1; return v; }
  const t = randomCarType(); return new Vehicle(t === 'taxi' ? 'sedan' : t, pick(CAR_COLS));
}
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
    if (G.fewCars && !v.wreck) { if (v.super || Math.random() < 0.8) { v.fuel = v.super ? 70 : 20 + Math.random() * 45; v.hp = v.super ? 90 : 50 + Math.random() * 40; } else v.burnOut(); } // the outbreak: most abandoned cars are burnt-out shells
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
      const ma = A.mass * (A.kind === 'parked' ? 1.7 : 1), mb = Bv.mass * (Bv.kind === 'parked' ? 1.7 : 1), ov = m - d;
      A.pos.x += dx * ov * mb / (ma + mb); A.pos.z += dz * ov * mb / (ma + mb);
      Bv.pos.x -= dx * ov * ma / (ma + mb); Bv.pos.z -= dz * ov * ma / (ma + mb);
      const rv = (A.vx - Bv.vx) * dx + (A.vz - Bv.vz) * dz;
      if (rv < 0) {
        const j = (-1.25 * rv) / (1 / ma + 1 / mb);
        A.vx += (dx * j) / ma; A.vz += (dz * j) / ma; Bv.vx -= (dx * j) / mb; Bv.vz -= (dz * j) / mb;
        A.impact = Math.max(A.impact, -rv); Bv.impact = Math.max(Bv.impact, -rv);
        { const rax = ax - A.pos.x, raz = az - A.pos.z, rbx = bx - Bv.pos.x, rbz = bz - Bv.pos.z, Jx = dx * j, Jz = dz * j;
          A.yawV += clamp((raz * Jx - rax * Jz) / ma * 0.07, -3, 3); Bv.yawV -= clamp((rbz * Jx - rbx * Jz) / mb * 0.07, -3, 3);
          const mx = (ax + bx) / 2, mz = (az + bz) / 2; if (A.kind === 'player') Bv.hitT = G.t; if (Bv.kind === 'player') A.hitT = G.t; A.damage(-rv * 2 * mb / (ma + mb), mx, mz, dx, dz); Bv.damage(-rv * 2 * ma / (ma + mb), mx, mz, -dx, -dz); }
        for (const C of [A, Bv]) if (C.kind === 'traffic' && -rv > 3) { C.stun = 2; C.speed *= 0.3; }
        // ramming the police is a crime; being rammed by them is not
        if (-rv > 6 && ((A.kind === 'police' && Bv.kind === 'player') || (Bv.kind === 'police' && A.kind === 'player'))) {
          const pl = A.kind === 'player' ? A : Bv, cop = pl === A ? Bv : A;
          const into = (pl.vx * (cop.pos.x - pl.pos.x) + pl.vz * (cop.pos.z - pl.pos.z)) / (hyp(cop.pos.x, cop.pos.z, pl.pos.x, pl.pos.z) || 1);
          if (into > 4 && Math.abs(pl.speed) > Math.abs(cop.speed)) G.crime && G.crime('cop');
        }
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
    for (let i = 0; i < PARKED_N; i++) this.parked.push(makeParked());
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
      if (!v.ai || hyp(v.pos.x, v.pos.z, F.x, F.z) > 235) { spawnTrafficCar(v, F, false); continue; }
      updateTraffic(v, dt);
    }
    // parked pool: recycle cars the player has left far behind
    for (let i = 0; i < this.parked.length; i++) {
      let v = this.parked[i];
      if (!v.alive) { v = this.parked[i] = makeParked(); spawnParked(v, F, false); continue; }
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
    if (G.outbreak) { G.wanted = 0; if (this.police.length) this.clearPolice(); } else if (G.policeAI) G.policeAI(dt); else this.updateWanted(dt);
    carCollisions();
    for (const v of G.vehicles) v.sync(dt);
    updateCarFX(dt);
    this.fixOwnedWreck(dt);
    // level of detail: far cars drop their wheels and ground shadow
    const cp = G.camera.position;
    for (const v of G.vehicles) {
      const near = hyp(v.pos.x, v.pos.z, cp.x, cp.z) < 125;
      if (v._near !== near) { v._near = near; for (const w of v.wheels) w.piv.visible = near && !w.off; for (const o of [v.blob, v.trim, v.beam, v.cabin, ...(v.glows || []), ...(v.doors || []).map((d) => d.piv)]) if (o) o.visible = near && !o.userData.broken; }
    }
    const pc = G.player.car;
    if (pc && Math.abs(pc.speed) > 4 && G.fight) {
      const bodies = [...this.peds.filter((p) => p.h.root.visible), ...G.fight.thugs, ...G.fight.runners, ...(G.extraBodies || []).filter((b) => b.alive && b.h.root.visible)];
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
      // story characters talk with their hands while it's their line
      const talking = G.lock && G.speaker && (G.speaker === n.name || G.speaker.toLowerCase() === n.key);
      if (talking !== !!n._talk) { n._talk = talking; if (talking) People.act(n.h, 'Idle_Talking_Loop', { loop: true }); else People.stop(n.h); }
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
  // the player's own car is never lost for good: once it has burnt out and the player has
  // walked away (or after a while), the garage tows it home and fixes it
  fixOwnedWreck() {
    const v = G.ownedCar;
    if (!v || !v.alive || !v.wreck || G.player.car === v || v.burnT > 0) return;
    const far = hyp(v.pos.x, v.pos.z, G.player.pos.x, G.player.pos.z) > 45;
    if (!far && G.t - v.wreckT < 30) return;
    v.repair(); G.toastCar && G.toastCar("Rami's crew towed your burnt-out car and fixed it up. Press C to call it.");
  },
  clearPolice() { for (const v of this.police) { for (const b of v.crew || []) b.remove(); v.remove(); } this.police = []; G.policeClear && G.policeClear(); G.wanted = 0; G.escapeT = 0; G.bustT = 0; },
};
export { DIRS, valid };
