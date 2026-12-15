// Real people: rigged, motion-captured characters (Quaternius "Universal Base Characters" and
// "Universal Animation Library", both CC0) dressed in each character's own clothes.
//
// Every person still has the simple procedural rig from actors.js. It stays invisible and keeps
// doing what it always did: walk cycles, punches, sitting, praying, holding guns. The rigged body
// sits on top of it:
//   - walking, jogging, sprinting and standing come from the motion-capture clips, played in step
//     with how fast the person really moves, so feet don't skate;
//   - whenever game code poses a limb itself (a punch, a gun grip, a seat), that limb of the rigged
//     body is bent to match (two-bone IK for arms, direction matching for legs);
//   - far away (or before the files load) the old low-detail body is shown instead.
// Clothes are painted onto the body by region (torso, sleeves, legs, shoes...) in the shader; the
// skin under the clothes is smoothed and pushed out a few millimetres so it reads as fabric.
import { G, THREE, clamp, damp } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const NEAR = 55, MAX_RICH = 36; // full models within this distance, at most this many at once
const R = { SKIN: 0, TOP: 1, SLEEVE: 2, FORE: 3, PANTS: 4, STRIPE: 5, SHOE: 6, SOLE: 7, PANEL: 8, BELT: 9, COLLAR: 10, TIE: 11, LOGO: 12, SOCK: 13 };
const NREG = 14;
// how far each kind of clothing stands off the skin (m)
const THICK = [0, 0.016, 0.012, 0.009, 0.011, 0.011, 0.013, 0.013, 0.017, 0.016, 0.014, 0.018, 0.017, 0.01];
const BASE = {}; // per gender: { scene, body, geo, pelvisRatio, headInv, hipR }
let HAIR = {}, CLIPS = {}, GRIP = null, ready = false, failed = false, clipSeq = 0;
const list = [];
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _p = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion();

// ---------- loading ----------
export const People = {
  get ready() { return ready; },
  async load(onProgress) {
    try {
      const L = new GLTFLoader();
      const [p, a] = await Promise.all([L.loadAsync('models/people.glb'), L.loadAsync('models/anims.glb')]);
      onProgress && onProgress();
      for (const k of ['M', 'F']) BASE[k] = prepBase(p.scene, k);
      p.scene.updateMatrixWorld(true);
      p.scene.traverse((o) => { if (o.isMesh && o.name.startsWith('H_')) HAIR[o.name.slice(2)] = o; });
      for (const k of ['M', 'F']) CLIPS[k] = prepClips(a.animations, BASE[k].pelvisRatio);
      // finger positions for gripping something, from the pistol idle pose
      GRIP = {};
      const pc = a.animations.find((c) => c.name === 'Pistol_Idle_Loop');
      if (pc) for (const t of pc.tracks) { const [bn, prop] = t.name.split('.'); if (prop === 'quaternion' && /^(index|middle|ring|pinky|thumb)_/.test(bn)) GRIP[bn] = new THREE.Quaternion().fromArray(t.values, 0); }
      ready = true;
      for (const P of list) if (!P.model) dress(P);
      return true;
    } catch (e) {
      console.warn('People: falling back to simple models', e); failed = true; return false;
    }
  },
  // called by makeHuman for every person
  register(H, o) {
    const P = { H, o, model: null, on: false, det: 0 };
    H.people = P; list.push(P);
    if (ready) dress(P);
  },
  // play a motion-capture clip on a person over their walk: a one-shot (opening a door, grabbing
  // something, getting hit) or a loop (talking, sitting) until stop() or another clip
  act(H, name, o = {}) { H.clipReq = { name, loop: !!o.loop, hold: !!o.hold, speed: o.speed || 1, id: ++clipSeq }; },
  stop(H) { H.clipReq = null; },
  // drive one person directly (the lobby preview has its own scene and renderer)
  solo(H, dt) {
    const P = H.people; if (!P || !P.model) return;
    P.solo = true; if (!P.on) setOn(P, true);
    drive(P, dt);
  },
  // a person that is gone for good: free their own buffers now
  release(H) {
    const P = H.people; if (!P) return;
    const i = list.indexOf(P); if (i >= 0) list.splice(i, 1);
    dispose(P); H._pplGone = false;
  },
  update(dt) {
    if (!ready || !list.length) return;
    const cam = G.camera.position;
    // who gets a full model this frame: visible, in the scene, close, the nearest first
    const cand = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const P = list[i], root = P.H.root;
      if (P.solo) continue;
      if (!inScene(root)) { P.det += dt; if (P.det > 8) { dispose(P); list.splice(i, 1); } if (P.on) setOn(P, false); continue; }
      P.det = 0;
      if (!P.model) continue;
      root.getWorldPosition(_v);
      P.d = _v.distanceTo(cam);
      if (visibleChain(root) && (P.d < NEAR || P.H.always)) cand.push(P); else if (P.on) setOn(P, false);
    }
    cand.sort((x, y) => (y.H.always ? 1 : 0) - (x.H.always ? 1 : 0) || x.d - y.d);
    for (let i = 0; i < cand.length; i++) {
      const P = cand[i], on = i < MAX_RICH;
      if (P.on !== on) setOn(P, on);
      if (on) drive(P, dt);
    }
  },
};

function inScene(o) { while (o.parent) o = o.parent; return o === G.scene; }
function visibleChain(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }

function prepBase(scene, k) {
  const arm = scene.getObjectByName(k + '_Armature');
  const group = new THREE.Group(); group.name = 'person_' + k;
  group.add(arm);
  arm.traverse((o) => { if (o.isBone) o.name = o.name.slice(2); });
  let body = null;
  arm.traverse((o) => { if (o.isSkinnedMesh && /Super/i.test(o.name)) body = o; });
  arm.updateMatrixWorld(true);
  const bones = body.skeleton.bones, byName = (n) => bones.find((b) => b.name === n);
  // UAL clips were made on a slightly shorter mannequin (pelvis 0.917 m high)
  const pelvisRatio = byName('pelvis').getWorldPosition(new THREE.Vector3()).y / 0.917;
  const headInv = byName('Head').matrixWorld.clone().invert();
  const geo = dressGeometry(body);
  // how wide the hips are, so robes can be sized to fit
  let hipR = 0.2; { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.82 && y < 1.08) hipR = Math.max(hipR, Math.hypot(p.getX(i), p.getZ(i) + 0.03)); } }
  return { scene: group, geo, pelvisRatio, headInv, hipR };
}

// the clips, with the hip height scaled for this body (so feet meet the ground)
function prepClips(anims, ratio) {
  const out = {};
  for (const c of anims) {
    const cc = c.clone();
    for (const t of cc.tracks) if (t.name === 'pelvis.position') for (let i = 0; i < t.values.length; i++) t.values[i] *= ratio;
    out[c.name] = cc;
  }
  return out;
}

// ---------- clothes on the body geometry ----------
// Each vertex gets a region from the bone that moves it most and where it sits. Under clothing the
// muscles are smoothed away and the surface pushed out a little, so it reads as fabric, not skin.
function dressGeometry(mesh) {
  const g = mesh.geometry, pos = g.attributes.position, n = pos.count;
  const J = g.attributes.skinIndex, W = g.attributes.skinWeight, bones = mesh.skeleton.bones;
  const reg = new Float32Array(n);
  const C4 = ['getX', 'getY', 'getZ', 'getW'], comp = (A, i, k) => A[C4[k]](i);
  const P = (i) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  // torso centre line (front of chest) to place panels and ties
  for (let i = 0; i < n; i++) {
    let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = comp(W, i, k); if (w > bw) { bw = w; best = comp(J, i, k); } }
    const bn = bones[best].name, [x, y, z] = P(i);
    let r = R.SKIN;
    if (/^(Head)$/.test(bn)) r = R.SKIN;
    else if (bn === 'neck_01') r = y < 1.5 ? R.COLLAR : R.SKIN;
    else if (/^(spine_0[123]|clavicle)/.test(bn)) r = R.TOP;
    else if (bn === 'pelvis' || bn === 'root') r = y > 1.0 ? R.TOP : R.PANTS;
    else if (/^upperarm/.test(bn)) r = R.SLEEVE;
    else if (/^lowerarm/.test(bn)) r = R.FORE;
    else if (/^(hand|index|middle|ring|pinky|thumb)/.test(bn)) r = R.SKIN;
    else if (/^(thigh|calf)/.test(bn)) r = y < 0.11 ? R.SOCK : R.PANTS;
    else if (/^(foot|ball)/.test(bn)) r = R.SHOE;
    // the shirt hangs untucked over the waistband
    if (r === R.PANTS && y > 0.9) r = R.TOP;
    if (r === R.TOP && y < 0.9) r = R.PANTS;
    // panels, stripes and soles are drawn in the shader from the bind-pose position (crisp edges)
    reg[i] = r;
  }
  // weld by position so smoothing and normals ignore UV seams
  const key = new Map(), kid = new Int32Array(n); let nk = 0;
  for (let i = 0; i < n; i++) { const s = Math.round(pos.getX(i) * 2e4) + ',' + Math.round(pos.getY(i) * 2e4) + ',' + Math.round(pos.getZ(i) * 2e4); let k = key.get(s); if (k === undefined) { k = nk++; key.set(s, k); } kid[i] = k; }
  const kp = new Float32Array(nk * 3), cloth = new Float32Array(nk), thick = new Float32Array(nk), idx = g.index.array;
  for (let i = 0; i < n; i++) { const k = kid[i]; kp[k * 3] = pos.getX(i); kp[k * 3 + 1] = pos.getY(i); kp[k * 3 + 2] = pos.getZ(i); const r = reg[i]; cloth[k] = Math.max(cloth[k], r === R.SKIN ? 0 : 1); thick[k] = Math.max(thick[k], THICK[r]); }
  const adj = Array.from({ length: nk }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) { const a = kid[idx[t]], b = kid[idx[t + 1]], c = kid[idx[t + 2]]; adj[a].add(b).add(c); adj[b].add(a).add(c); adj[c].add(a).add(b); }
  // smooth the clothed parts (Laplacian, a few passes)
  const tmp = new Float32Array(kp.length);
  // Taubin smoothing (shrink then grow) so sleeves and torsos keep their size
  for (let it = 0; it < 70; it++) {
    tmp.set(kp);
    const lam = it % 2 ? -0.53 : 0.5;
    for (let k = 0; k < nk; k++) {
      const w = cloth[k] * lam; if (w === 0) continue;
      let sx = 0, sy = 0, sz = 0, c = 0; for (const j of adj[k]) { sx += tmp[j * 3]; sy += tmp[j * 3 + 1]; sz += tmp[j * 3 + 2]; c++; }
      if (!c) continue;
      kp[k * 3] += (sx / c - tmp[k * 3]) * w; kp[k * 3 + 1] += (sy / c - tmp[k * 3 + 1]) * w; kp[k * 3 + 2] += (sz / c - tmp[k * 3 + 2]) * w;
    }
  }
  // fabric shading comes from a much smoother copy, so abs and muscle lines don't show through
  const hp = kp.slice();
  for (let it = 0; it < 60; it++) {
    tmp.set(hp);
    for (let k = 0; k < nk; k++) {
      if (!cloth[k]) continue;
      let sx = 0, sy = 0, sz = 0, c = 0; for (const j of adj[k]) { sx += tmp[j * 3]; sy += tmp[j * 3 + 1]; sz += tmp[j * 3 + 2]; c++; }
      if (!c) continue;
      hp[k * 3] += (sx / c - tmp[k * 3]) * 0.6; hp[k * 3 + 1] += (sy / c - tmp[k * 3 + 1]) * 0.6; hp[k * 3 + 2] += (sz / c - tmp[k * 3 + 2]) * 0.6;
    }
  }
  const kn2 = weldedNormals(hp, kid, idx, nk);
  // push cloth out along those normals
  for (let k = 0; k < nk; k++) { const th = thick[k]; kp[k * 3] += kn2[k * 3] * th; kp[k * 3 + 1] += kn2[k * 3 + 1] * th; kp[k * 3 + 2] += kn2[k * 3 + 2] * th; }
  const geo = g.clone();
  const np = new Float32Array(n * 3), nn = new Float32Array(n * 3);
  const orig = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    const k = kid[i];
    np[i * 3] = kp[k * 3]; np[i * 3 + 1] = kp[k * 3 + 1]; np[i * 3 + 2] = kp[k * 3 + 2];
    // skin keeps its sculpted normals; cloth uses the smooth welded ones
    if (cloth[k] > 0) { nn[i * 3] = kn2[k * 3]; nn[i * 3 + 1] = kn2[k * 3 + 1]; nn[i * 3 + 2] = kn2[k * 3 + 2]; }
    else { _v.fromBufferAttribute(orig, i).normalize(); nn[i * 3] = _v.x; nn[i * 3 + 1] = _v.y; nn[i * 3 + 2] = _v.z; }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(np, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  geo.setAttribute('region', new THREE.BufferAttribute(reg, 1));
  geo.computeBoundingBox(); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
  mesh.geometry = geo;
  return geo;
}
function weldedNormals(kp, kid, idx, nk) {
  const kn = new Float32Array(nk * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const a = kid[idx[t]], b = kid[idx[t + 1]], c = kid[idx[t + 2]];
    _a.fromArray(kp, a * 3); _b.fromArray(kp, b * 3); _c.fromArray(kp, c * 3);
    _d.subVectors(_b, _a); _e.subVectors(_c, _a); _d.cross(_e);
    for (const k of [a, b, c]) { kn[k * 3] += _d.x; kn[k * 3 + 1] += _d.y; kn[k * 3 + 2] += _d.z; }
  }
  for (let k = 0; k < nk; k++) { const l = Math.hypot(kn[k * 3], kn[k * 3 + 1], kn[k * 3 + 2]) || 1; kn[k * 3] /= l; kn[k * 3 + 1] /= l; kn[k * 3 + 2] /= l; }
  return kn;
}

// ---------- materials ----------
// One shared material per body. Each person gets their own colour per vertex (clothes by region,
// and a tint for the skin texture), so edges between garments stay smooth and everyone draws with
// the same shader.
const SKIN_REF = new THREE.Color('#d8a88a');
const BODY_MAT = {};
function bodyMaterial(src, g) {
  if (BODY_MAT[g]) return BODY_MAT[g];
  const m = src.clone();
  m.roughness = 0.72; m.metalness = 0;
  m.onBeforeCompile = (s) => {
    const V = 'varying vec3 vHcCol, vHcAcc, vHcMask, vBind, vBindN;\nvarying float vHcCloth;';
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 hcCol, hcAcc, hcMask;\nattribute float hcCloth;\n' + V)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHcCol = hcCol; vHcAcc = hcAcc; vHcMask = hcMask; vHcCloth = hcCloth; vBind = position; vBindN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + V)
      .replace('#include <map_fragment>', `#include <map_fragment>
float clothK = smoothstep(0.2, 0.8, vHcCloth);
// accents from the bind pose: an open jacket's front, a stripe down the outside of each leg, shoe soles
vec3 bp = vBind, bn = normalize(vBindN);
float aa = 0.004;
float panel = vHcMask.x * step(0.0, bn.z) * (1.0 - smoothstep(0.062 - aa, 0.062 + aa, abs(bp.x))) * smoothstep(0.95, 0.96, bp.y) * (1.0 - smoothstep(1.4, 1.41, bp.y));
float stripe = vHcMask.y * smoothstep(0.86, 0.9, abs(bn.x)) * step(0.0, bp.x * bn.x) * step(0.12, bp.y);
float sole = vHcMask.z * (1.0 - smoothstep(0.028, 0.034, bp.y));
vec3 fab = mix(vHcCol, vHcAcc, max(panel, max(stripe, sole)));
// skin keeps its texture (tinted to this person's tone); fabric is plain colour, the texture's painted muscles dropped
diffuseColor.rgb = mix(diffuseColor.rgb * vHcCol, fab, clothK);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, clothK);')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (1.0 - clothK);'));
  };
  m.customProgramCacheKey = () => 'hc-person';
  return (BODY_MAT[g] = m);
}
// this person's colours, written per vertex onto a geometry that shares everything else with the base
function personGeometry(base, o) {
  const cols = new Array(NREG).fill(0).map(() => new THREE.Color());
  const top = o.top || '#dddddd', outer = o.jacket || top, bot = o.long || o.bottom || '#333333', shoe = o.shoes || '#1d1d1d';
  const sk = new THREE.Color(o.skin || '#c68a5e'), tint = new THREE.Color(sk.r / SKIN_REF.r, sk.g / SKIN_REF.g, sk.b / SKIN_REF.b);
  cols[R.SKIN].copy(tint);
  cols[R.TOP].set(outer); cols[R.SLEEVE].set(o.sleeve || outer); cols[R.FORE].set(o.sleeve || outer);
  cols[R.PANTS].set(bot); cols[R.STRIPE].set(o.stripe || bot); cols[R.SOCK].set(bot);
  cols[R.SHOE].set(shoe); cols[R.SOLE].set(o.sole || new THREE.Color(shoe).lerp(new THREE.Color('#ffffff'), 0.75));
  cols[R.PANEL].set(o.jacket ? (o.shirt || top) : top); cols[R.BELT].set(o.long || o.belt || outer);
  cols[R.COLLAR].set(o.collar || o.hood || outer); cols[R.TIE].set(o.tie || cols[R.PANEL]); cols[R.LOGO].set(o.logo || cols[R.TOP]);
  const reg = base.attributes.region.array, n = reg.length;
  const col = new Float32Array(n * 3), acc = new Float32Array(n * 3), mask = new Float32Array(n * 3), cl = new Float32Array(n);
  const panel = new THREE.Color(o.jacket ? (o.shirt || top) : outer), stripe = new THREE.Color(o.stripe || bot), sole = cols[R.SOLE];
  for (let i = 0; i < n; i++) {
    let r = reg[i]; if (r === R.FORE && o.shortSleeves) r = R.SKIN;
    const c = r === R.SKIN ? tint : cols[r];
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; cl[i] = r === R.SKIN ? 0 : 1;
    const a = r === R.TOP ? panel : r === R.PANTS || r === R.SOCK ? stripe : r === R.SHOE || r === R.SOLE ? sole : c;
    acc[i * 3] = a.r; acc[i * 3 + 1] = a.g; acc[i * 3 + 2] = a.b;
    mask[i * 3] = r === R.TOP && o.jacket ? 1 : 0; mask[i * 3 + 1] = (r === R.PANTS || r === R.SOCK) && o.stripe ? 1 : 0; mask[i * 3 + 2] = r === R.SHOE || r === R.SOLE ? 1 : 0;
  }
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) if (base.attributes[k]) g.setAttribute(k, base.attributes[k]);
  g.setIndex(base.index);
  g.setAttribute('hcCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('hcCloth', new THREE.BufferAttribute(cl, 1));
  g.setAttribute('hcAcc', new THREE.BufferAttribute(acc, 3));
  g.setAttribute('hcMask', new THREE.BufferAttribute(mask, 3));
  g.boundingBox = base.boundingBox; g.boundingSphere = base.boundingSphere;
  return g;
}
const hairMats = {};
function solidMat(hex, rough = 0.75, src = null) {
  const k = hex + rough + (src ? src.uuid : '');
  if (!hairMats[k]) { const m = src ? src.clone() : new THREE.MeshStandardMaterial(); m.map = null; m.color = new THREE.Color(hex); m.roughness = rough; m.metalness = 0; m.side = THREE.DoubleSide; hairMats[k] = m; }
  return hairMats[k];
}

// ---------- building one person ----------
function dress(P) {
  const { H, o } = P;
  const g = o.hijab || o.female ? 'F' : 'M', B = BASE[g];
  const model = cloneSkinned(B.scene);
  model.name = 'rich';
  const bones = {}; let body = null, brows = null, eyes = null;
  model.traverse((m) => {
    if (m.isBone) bones[m.name] = m;
    if (m.isSkinnedMesh) {
      m.frustumCulled = true; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
      if (/Super/i.test(m.name)) body = m; else if (/Brow/i.test(m.name)) brows = m; else eyes = m;
    }
  });
  body.geometry = personGeometry(B.geo, o); body.material = bodyMaterial(body.material, g); body.castShadow = true; body.receiveShadow = true;
  if (brows) brows.material = solidMat(o.browColor || o.hair || '#1a120c', 0.8, brows.material);
  if (eyes && o.eye && o.eye !== '#1a1410') { eyes.material = eyes.material.clone(); eyes.material.emissive = new THREE.Color(o.eye); eyes.material.emissiveIntensity = 0.6; }
  // hair, beard and headwear ride on the head bone
  const head = bones.Head;
  const onHead = (mesh, mat) => { const m = new THREE.Mesh(mesh.geometry, mat); m.matrixAutoUpdate = false; m.matrix.copy(BASE.M.headInv).multiply(mesh.matrixWorld); if (g === 'F') m.matrix.premultiply(new THREE.Matrix4().makeScale(0.94, 0.94, 0.94)); m.castShadow = true; head.add(m); return m; };
  const hairCol = o.hair || '#1a120c';
  let style = null;
  if (o.hijab || o.bald || o.chef) style = null;
  else if (o.kufi || o.cap) style = 'Buzzed';
  else if (o.hairStyle === 'long' || (g === 'F' && !o.hairStyle)) style = 'Long';
  else if (o.hairStyle === 'buns') style = 'Buns';
  else if (o.hairStyle === 'curly') style = 'Buzzed';
  else style = 'SimpleParted';
  if (style && HAIR['Hair_' + style]) onHead(HAIR['Hair_' + style], solidMat(hairCol, 0.7, HAIR['Hair_' + style].material));
  if (o.beard && HAIR.Hair_Beard) onHead(HAIR.Hair_Beard, solidMat(o.beardColor || hairCol, 0.75, HAIR.Hair_Beard.material));
  addWear(P, model, bones, g);
  // other code frees a removed person's meshes unless marked shared; these buffers are shared (or freed here, in dispose)
  model.traverse((m) => { if (m.isMesh) m.geometry.userData.shared = true; });
  model.visible = false;
  H.body.add(model);
  P.model = model; P.bones = bones; P.body = body;
  P.gender = g;
  // animation
  const mixer = new THREE.AnimationMixer(model), C = CLIPS[g];
  const act = (n, loop = true) => { const a = mixer.clipAction(C[n]); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.play(); a.setEffectiveWeight(0); return a; };
  P.mixer = mixer;
  P.acts = { idle: act('Idle_Loop'), walk: act('Walk_Loop'), jog: act('Jog_Fwd_Loop'), sprint: act('Sprint_Loop') };
  for (const k of ['walk', 'jog', 'sprint']) P.acts[k].timeScale = 0;
  P.acts.idle.time = Math.random() * 2;
  P.phase = Math.random();
  // standing pose of the legs, so a robe can hold the stride in (people.drive)
  P.rest = {};
  for (const n of ['thigh_l', 'thigh_r', 'calf_l', 'calf_r']) if (bones[n]) P.rest[n] = bones[n].quaternion.clone();
  model.updateMatrixWorld(true); P.pelvis0 = bones.pelvis.getWorldPosition(new THREE.Vector3()).applyMatrix4(model.matrixWorld.clone().invert());
  // robes are sized to this body
  if (H.robe) { const s = clamp(B.hipR / 0.17, 1.08, 1.45); H.robe.scale.set(s, 1, s); }
  // the proxy's meshes (shown when the full model is not)
  P.low = [];
  H.body.children.forEach((c) => { if (c.isMesh && c !== H.robe) P.low.push(c); });
  for (const L of [H.legL, H.legR, H.kneeL, H.kneeR, H.ankleL, H.ankleR, H.armL, H.armR, H.elbowL, H.elbowR]) for (const c of L.children) if (c.isMesh) P.low.push(c);
  P.lowVis = P.low.map((m) => m.visible);
}

// a head covering: a sphere shell with an oval opening for the face only
function hijabGeo() {
  const g = new THREE.SphereGeometry(0.125, 32, 22).toNonIndexed(), p = g.attributes.position, keep = [];
  for (let i = 0; i < p.count; i += 3) {
    let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { x += p.getX(i + k) / 3; y += p.getY(i + k) / 3; z += p.getZ(i + k) / 3; }
    const face = z > 0.03 && (x / 0.075) ** 2 + ((y + 0.02) / 0.085) ** 2 < 1;
    if (!face) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
  }
  let out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  out = mergeVertices(out); out.computeVertexNormals(); return out;
}
// headwear and extras, built around the rigged head and chest
const ACC = {};
function acc(name, make) { return ACC[name] || (ACC[name] = make()); }
function addWear(P, model, bones, g) {
  const o = P.o, head = bones.Head, chest = bones.spine_03, f = g === 'F' ? 0.94 : 1;
  const put = (bone, geo, color, x, y, z, rx = 0, sx = 1, sy = 1, sz = 1, rough = 0.8) => {
    const m = new THREE.Mesh(geo, solidMat(color, rough)); m.castShadow = true;
    // positions are given in body space (y up, standing); convert to the bone's space
    bone.updateWorldMatrix(true, false);
    const inv = bone.matrixWorld.clone().invert(), M = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
    model.updateMatrixWorld(true);
    m.matrixAutoUpdate = false; m.matrix.copy(inv).multiply(model.matrixWorld).multiply(M);
    bone.add(m); return m;
  };
  model.updateMatrixWorld(true);
  const hy = head.getWorldPosition(new THREE.Vector3()).applyMatrix4(model.matrixWorld.clone().invert()).y; // head bone height in body space
  const top = hy + 0.21 * f, mid = hy + 0.1 * f;
  if (o.hijab) {
    put(head, acc('hijab', hijabGeo), o.hijab, 0, mid - 0.005, -0.008, 0.08, 1, 1.12, 1.1);
    put(chest, acc('shawl', () => new THREE.CylinderGeometry(0.115, 0.25, 0.22, 24, 1, true)), o.hijab, 0, hy - 0.1, -0.015, 0, 1, 1, 0.82);
  }
  if (o.kufi) put(head, acc('kufi', () => new THREE.SphereGeometry(0.112, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.42)), o.kufi, 0, mid + 0.05, -0.018, -0.15, 1, 1.0, 1.05);
  if (o.cap) {
    put(head, acc('cap', () => new THREE.SphereGeometry(0.114, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)), o.cap, 0, mid + 0.045, -0.012, -0.08, 1, 0.92, 1.06);
    put(head, acc('brim', () => new THREE.CylinderGeometry(0.08, 0.08, 0.01, 20, 1, false, -Math.PI / 2, Math.PI)), o.cap, 0, mid + 0.06, 0.075, 0.18, 1.05, 1, 1.25);
  }
  if (o.chef) put(head, acc('chef', () => new THREE.CylinderGeometry(0.12, 0.105, 0.17, 20)), '#f4f4f4', 0, top + 0.03, -0.01);
  if (o.glasses) {
    const gc = o.glasses === true ? '#0c0c0c' : o.glasses;
    const lens = acc('lens', () => new THREE.CapsuleGeometry(0.019, 0.026, 4, 10).rotateZ(Math.PI / 2).scale(1, 1, 0.3));
    put(head, lens, gc, -0.034 * f, hy + 0.105 * f, 0.105 * f, 0, 1, 1, 1, 0.2); put(head, lens, gc, 0.034 * f, hy + 0.105 * f, 0.105 * f, 0, 1, 1, 1, 0.2);
    put(head, acc('bridge', () => new THREE.BoxGeometry(0.03, 0.006, 0.006)), '#0c0c0c', 0, hy + 0.11 * f, 0.108 * f);
  }
  if (o.hood) put(chest, acc('hood', () => new THREE.TorusGeometry(0.1, 0.05, 10, 20, Math.PI).rotateZ(Math.PI)), o.hood, 0, hy - 0.06, -0.085, -0.5, 1.15, 1, 1);
  if (o.chain) put(chest, acc('chain', () => new THREE.TorusGeometry(0.1, 0.008, 6, 28)), '#e8b84a', 0, hy - 0.16, 0.06, 1.25, 1, 1, 1, 0.3);
  if (o.pack) put(bones.spine_02, acc('pack', () => new THREE.BoxGeometry(0.3, 0.38, 0.14)), o.pack, 0, hy - 0.4, -0.2);
  if (o.apron) put(bones.pelvis, acc('apron', () => new THREE.CylinderGeometry(0.19, 0.25, 0.64, 14, 1, true, -0.95, 1.9)), '#f1efe8', 0, hy - 0.66, 0.0);
}

function setOn(P, on) {
  P.on = on;
  if (!P.model) return;
  P.model.visible = on; P.H.skinOn = on;
  P.low.forEach((m, i) => { m.visible = on ? false : P.lowVis[i]; });
  if (!on && P.H.robe) { P.H.robe.position.set(0, 0, 0); P.H.robe.quaternion.identity(); }
}
function dispose(P) {
  if (P.mixer) P.mixer.stopAllAction();
  if (P.model && P.model.parent) P.model.parent.remove(P.model);
  if (P.body) {
    // free only this person's own colour buffers: strip the shared ones off first
    const g = P.body.geometry;
    for (const k of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) g.deleteAttribute(k);
    g.setIndex(null); g.dispose();
  }
  P.model = null; P.H.people = null; P.H._pplGone = true;
}

// ---------- every frame ----------
const SPEED = { walk: 0.975, jog: 5.36, sprint: 8.25 }, DUR = { walk: 1.333, jog: 0.933, sprint: 0.667 };
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function drive(P, dt) {
  const H = P.H, A = P.acts, v = H.spd || 0, mv = H.move || 0;
  // locomotion: idle, walk, jog and sprint blended by speed, all sharing one stride phase
  const j = smooth(1.4, 3.6, v), s = smooth(5.0, 6.2, v);
  const ww = (1 - j) * mv, wj = j * (1 - s) * mv, ws = s * mv, wi = 1 - mv;
  const tot = ww + wj + ws || 1;
  const rate = (ww * clamp(v / SPEED.walk, 0.6, 2.2) / DUR.walk + wj * clamp(v / SPEED.jog, 0.5, 1.35) / DUR.jog + ws * clamp(v / SPEED.sprint, 0.6, 1.3) / DUR.sprint) / tot;
  if (mv > 0.01) P.phase = (P.phase + rate * dt) % 1;
  A.walk.time = P.phase * DUR.walk; A.jog.time = P.phase * DUR.jog; A.sprint.time = P.phase * DUR.sprint;
  const wo = actionClip(P, dt), lk = 1 - wo;
  A.idle.setEffectiveWeight(wi * lk); A.walk.setEffectiveWeight(ww * lk); A.jog.setEffectiveWeight(wj * lk); A.sprint.setEffectiveWeight(ws * lk);
  P.mixer.update(dt);
  const b = P.bones;
  // a thobe or abaya holds the legs in: a shorter stride and a lower heel kick, like a real robe
  if (H.robe && P.rest.calf_l) {
    const run = smooth(2.5, 6, v);
    for (const sd of ['l', 'r']) {
      b['thigh_' + sd].quaternion.slerp(P.rest['thigh_' + sd], 0.18 + 0.22 * run);
      b['calf_' + sd].quaternion.slerp(P.rest['calf_' + sd], 0.3 + 0.35 * run);
    }
  }
  // where the invisible rig has its joints this frame
  H.root.updateMatrixWorld(true);
  // arms: posed by game code (punch, gun, seat...) -> two-bone IK onto the rig's hands
  const gun = H.gunHeld && !H.holdOff;
  // a motion-captured action (a punch, a jump, talking) owns the body while it plays: hand-posed
  // limbs only fill in what it leaves
  const own = gun ? 0 : wo;
  for (let i = 0; i < 2; i++) {
    const w = gun ? 1 : (1 - (H._w ? H._w[i] : 1)) * (1 - own);
    if (w < 0.02) continue;
    const el = i ? H.elbowR : H.elbowL, sd = i ? 'l' : 'r'; // the rig's left arm is on the body's right side
    el.getWorldPosition(_p); const hand = el.localToWorld(_a.set(0, -0.275, 0.01));
    ik(b['upperarm_' + sd], b['lowerarm_' + sd], b['hand_' + sd], hand, _p, w);
    if (gun && GRIP) for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (let k = 1; k <= 3; k++) { const n = `${f}_0${k}_${sd}`, q = GRIP[n]; if (q && b[n]) b[n].quaternion.slerp(q, 0.85); }
  }
  // legs: posed (sitting, kicking, kneeling to pray) -> point thigh and shin where the rig's are
  for (let i = 0; i < 2; i++) {
    const w = (1 - (H._w ? H._w[2 + i] : 1)) * (1 - own);
    if (w < 0.02) continue;
    const kn = i ? H.kneeR : H.kneeL, an = i ? H.ankleR : H.ankleL, sd = i ? 'l' : 'r';
    kn.getWorldPosition(_b); an.getWorldPosition(_c);
    aim(b['thigh_' + sd], b['calf_' + sd].position, _b, w);
    aim(b['calf_' + sd], b['foot_' + sd].position, _c, w);
  }
  // the robe follows the real legs, and is pushed out around them so nothing pokes through
  if (H.robe) {
    H.legA = [legAngle(b.thigh_r, b.calf_r, H), legAngle(b.thigh_l, b.calf_l, H)];
    const L = H.legPts || (H.legPts = new Float32Array(18));
    // the waist rides on the real hips (the run's bob and lean), not on the invisible rig
    b.pelvis.getWorldPosition(_v); H.body.worldToLocal(_v); _v.sub(P.pelvis0);
    if (H._down) {
      // lying down: the robe hangs from the real hips along the real legs, wherever they point
      H.robe.position.copy(_v);
      b.calf_l.getWorldPosition(_a); b.calf_r.getWorldPosition(_b); _a.add(_b).multiplyScalar(0.5); H.body.worldToLocal(_a);
      b.pelvis.getWorldPosition(_c); H.body.worldToLocal(_c);
      _a.sub(_c); if (_a.lengthSq() > 1e-6) { _q.setFromUnitVectors(_e.set(0, -1, 0), _a.normalize()); H.robe.quaternion.slerp(_q, 0.35); }
    } else {
      H.robe.position.set(clamp(_v.x, -0.12, 0.12), clamp(_v.y, -0.25, 0.08), clamp(_v.z, -0.15, 0.15));
      if (H.robe.quaternion.w < 0.9999) H.robe.quaternion.slerp(_q.identity(), 0.3);
    }
    H.robe.updateWorldMatrix(true, false); _m4.copy(H.robe.matrixWorld).invert();
    let k = 0;
    for (const sd of ['r', 'l']) for (const n of ['thigh_', 'calf_', 'foot_']) { b[n + sd].getWorldPosition(_v).applyMatrix4(_m4); L[k++] = _v.x; L[k++] = _v.y; L[k++] = _v.z; }
    H.legPtsT = G.t;
  }
}

// the requested action clip, faded in over the walk; returns how much of the body it owns
function actionClip(P, dt) {
  const H = P.H, req = H.clipReq, C = CLIPS[P.gender];
  if (req && (!P.cur || P.cur.id !== req.id) && C[req.name]) {
    if (P.cur) { P.old = P.cur; P.old.done = true; }
    const clip = C[req.name], a = P.mixer.clipAction(clip);
    a.reset(); a.setLoop(req.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = true;
    a.timeScale = req.speed; a.setEffectiveWeight(0); a.play();
    P.cur = { id: req.id, a, w: 0, loop: req.loop, hold: req.hold, dur: clip.duration, done: false, rate: req.hold ? 7 : 12 * Math.max(1, req.speed) };
  }
  let wo = 0;
  for (const k of ['old', 'cur']) {
    const c = P[k]; if (!c) continue;
    if (k === 'cur' && (!req || req.id !== c.id)) c.done = true;
    if (!c.loop && !c.hold && c.a.time >= c.dur - 0.22) { c.done = true; if (req && req.id === c.id) H.clipReq = null; }
    c.w = damp(c.w, c.done ? 0 : 1, c.done ? 8 : c.rate || 12, dt); // quick clips (punches) snap in faster
    if (c.done && c.w < 0.02) { c.a.stop(); P[k] = null; continue; }
    c.a.setEffectiveWeight(c.w); wo = Math.max(wo, c.w);
  }
  return Math.min(1, wo);
}

// rotate a bone so its child sits in the direction of target (world space), blended by w
function aim(bone, childPos, target, w) {
  bone.updateWorldMatrix(true, false);
  const bp = _d.setFromMatrixPosition(bone.matrixWorld);
  const cur = _e.copy(childPos).applyMatrix4(bone.matrixWorld).sub(bp).normalize();
  const want = _v.copy(target).sub(bp); if (want.lengthSq() < 1e-8) return; want.normalize();
  _q.setFromUnitVectors(cur, want);
  bone.getWorldQuaternion(_qw).premultiply(_q);
  bone.parent.getWorldQuaternion(_qp).invert();
  _qw.premultiply(_qp);
  bone.quaternion.slerp(_qw, w);
  bone.updateMatrixWorld(true);
}
// two-bone IK: put the hand at target with the elbow toward pole
const _S = new THREE.Vector3(), _T = new THREE.Vector3(), _E = new THREE.Vector3(), _D = new THREE.Vector3(), _N = new THREE.Vector3();
function ik(upper, lower, hand, target, pole, w) {
  upper.updateWorldMatrix(true, true);
  upper.getWorldPosition(_S);
  const L1 = lower.position.length(), L2 = hand.position.length();
  _D.subVectors(target, _S); const len = _D.length(); if (len < 1e-4) return; _D.divideScalar(len);
  const d = clamp(len, 0.05, (L1 + L2) * 0.999);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _N.subVectors(pole, _S); _N.addScaledVector(_D, -_N.dot(_D));
  if (_N.lengthSq() < 1e-8) _N.set(0, -1, 0).addScaledVector(_D, -_D.y);
  _N.normalize();
  _E.copy(_S).addScaledVector(_D, a).addScaledVector(_N, h);
  _T.copy(_S).addScaledVector(_D, d);
  aim(upper, lower.position, _E, w);
  aim(lower, hand.position, _T, w);
}
// how far a leg swings forward/back, in the person's own frame (for the robe)
function legAngle(thigh, calf, H) {
  thigh.getWorldPosition(_a); calf.getWorldPosition(_b); _b.sub(_a);
  H.body.getWorldQuaternion(_qw).invert(); _b.applyQuaternion(_qw);
  const t = Math.atan2(-_b.z, -_b.y);
  calf.getWorldPosition(_a); _c.set(0, calf.children[0] ? calf.children[0].position.y : 0.45, 0); calf.localToWorld(_c); _c.sub(_a).applyQuaternion(_qw);
  const sh = Math.atan2(-_c.z, -_c.y);
  return clamp(t + 0.55 * (sh - t), -1.2, 1.2);
}
