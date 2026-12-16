// ---------- Buildings you can walk into and fight through ----------
// Each site is a real multi-storey building: a door on the street, rooms split by walls, cover to
// hide behind, and a stairwell (a ramp along one side) up to every floor. Floors are surfaces with a
// height, so players and the infected walk up and down; walls only block on their own floor.
// The story sends the crew inside: clear the floors, find what is upstairs, hold the top.
import { G, THREE, colliders, mat, canvasTex, rng, tint, clamp, hyp } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const FH = 4.2, BASE = 0.25; // floor to floor height; block ground height
const F = 27, T = 0.4, COLW = 2.6, V1 = 3.2, RAMP = 10; // front face distance from the block centre, wall, stair column

// bx/bz are global block numbers. side: which street the front door faces.
export const SITES = [
  { id: 'apts', bx: 10, bz: 15, side: 'n', kind: 'apts', floors: 3, W: 30, D: 22, color: '#d9c4a2', trim: '#8a5a3c', name: 'NOOR APARTMENTS' },
  { id: 'clinic', bx: 10, bz: 17, side: 'n', kind: 'clinic', floors: 2, W: 26, D: 20, color: '#e9e5dc', trim: '#2f7a6a', name: 'DR. SABA FAMILY CLINIC' },
  { id: 'library', bx: 14, bz: 9, side: 's', kind: 'library', floors: 4, W: 32, D: 24, color: '#bba78b', trim: '#5a3c28', name: 'CENTRAL LIBRARY' },
  { id: 'hospital', bx: 15, bz: 10, side: 's', kind: 'hospital', floors: 3, W: 36, D: 24, color: '#e8eef0', trim: '#c4262e', name: 'CITY HOSPITAL' },
  { id: 'depot', bx: 16, bz: 18, side: 'n', kind: 'depot', floors: 1, W: 30, D: 18, color: '#7d8389', trim: '#d4a12a', name: 'RAYYAN LOGISTICS' },
  { id: 'warehouse', bx: 22, bz: 10, side: 'w', kind: 'warehouse', floors: 2, W: 40, D: 32, color: '#6f7a80', trim: '#c96a1e', name: 'BAY 9 · RAYYAN IMPORTS' },
  { id: 'relay', bx: 3, bz: 13, side: 'n', kind: 'relay', floors: 2, W: 24, D: 18, color: '#c9c2b4', trim: '#2f4f7a', name: 'WEST RELAY STATION' },
  { id: 'overlook', bx: 6, bz: 13, side: 'n', kind: 'office', floors: 6, W: 28, D: 24, color: '#c8bfae', trim: '#3a5a6a', name: 'WEST TOWER', roofAccess: true },
  { id: 'hq', bx: 17, bz: 16, side: 'e', kind: 'office', floors: 5, W: 28, D: 24, color: '#2e3338', trim: '#c04dff', name: 'RAYYAN HOLDINGS' },
];
export const SITE = Object.fromEntries(SITES.map((s) => [s.id, s]));
export const SITE_AT = Object.fromEntries(SITES.map((s) => [s.bx + ',' + s.bz, s]));

// ---- local frame: u along the street, v into the building (v = 0 is the front wall) ----
function frame(s, k) {
  // s.o: the middle of the front wall (ordinary city buildings); story sites sit on a block's street edge
  const o = s.o || { n: [k.x, k.z - F], s: [k.x, k.z + F], w: [k.x - F, k.z], e: [k.x + F, k.z] }[s.side];
  const m = [...{ n: [1, 0, 0, 1], s: [-1, 0, 0, -1], w: [0, 1, -1, 0], e: [0, -1, 1, 0] }[s.side], o[0], o[1]];
  // world = (ox + a*u + b*v, oz + c*u + d*v)
  const [a, b, c, d, ox, oz] = [m[0], m[1], m[2], m[3], m[4], m[5]];
  s.toW = (u, v) => ({ x: ox + a * u + b * v, z: oz + c * u + d * v });
  s.toL = (x, z) => { const dx = x - ox, dz = z - oz, det = a * d - b * c; return { u: (d * dx - b * dz) / det, v: (-c * dx + a * dz) / det }; };
  s.rot = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[s.side]; // mesh yaw so local +v points into the building
  s.vAxis = b !== 0 ? 'x' : 'z';
}
function rectW(s, u0, u1, v0, v1) {
  const p = s.toW(u0, v0), q = s.toW(u1, v1);
  return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), z0: Math.min(p.z, q.z), z1: Math.max(p.z, q.z) };
}

export const Interiors = {
  list: [],
  // ---- building (called by the world builder, before the city is drawn) ----
  build(s, k, scene) {
    frame(s, k);
    const R = rng(s.seed ?? s.bx * 131 + s.bz * 7), W = s.W, D = s.D, n = s.floors, top = BASE + n * FH;
    const roofUp = !!s.roofAccess; // a last ramp up to a flat roof with a parapet (sniper towers)
    s.cols = []; s.meshes = [];
    const cu0 = -W / 2 + T, cu1 = cu0 + COLW, v2 = V1 + RAMP; // stair column
    s.col = { u0: cu0, u1: cu1, um: (cu0 + cu1) / 2, v1: V1, v2 };
    s.floorY = (i) => BASE + i * FH;
    s.surfaces = []; s.spawns = []; s.lights = []; s.box = rectW(s, -W / 2 + T, W / 2 - T, T, D - T);
    const geo = {}, add = (col, g) => (geo[col] || (geo[col] = [])).push(tint(g, col));
    const lit = [], glass = [];
    // a box in local coords: u/v centre, y bottom. col: collider (true = this floor, 'tall', 'ray')
    const bx = (w, h, d, u, y, v, col, c = s.color, o = {}) => {
      const g = new THREE.BoxGeometry(w, h, d); g.rotateY(s.rot); const p = s.toW(u, v); g.translate(p.x, y + h / 2, p.z);
      (o.lit ? lit : o.glass ? glass : null)?.push(g) ?? add(c, g);
      if (col) { const r = rectW(s, u - w / 2, u + w / 2, v - d / 2, v + d / 2); s.cols.push(colliders.add({ ...r, y0: y, h: y + h, ray: col === 'ray' || undefined, site: s.id })); }
    };
    s.box3 = bx;
    // ---- shell ----
    const inner = s.kind === 'warehouse' || s.kind === 'depot' ? '#9aa0a4' : s.kind === 'hospital' || s.kind === 'clinic' ? '#eef1ee' : s.kind === 'office' ? '#cfd3d6' : '#e3d8c4';
    const DW = s.kind === 'warehouse' || s.kind === 'depot' ? 5 : 3.2; // door width
    bx(T, top - BASE, D, -W / 2 + T / 2, BASE, D / 2, true); bx(T, top - BASE, D, W / 2 - T / 2, BASE, D / 2, true); // sides
    bx(W, top - BASE, T, 0, BASE, D - T / 2, true); // back
    for (let i = 0; i < n; i++) {
      const y = s.floorY(i);
      if (i === 0) {
        const side = (W - DW) / 2; for (const sg of [-1, 1]) bx(side, FH, T, sg * (DW / 2 + side / 2), y, T / 2, true);
        bx(DW, FH - 3.2, T, 0, y + 3.2, T / 2, true);
        bx(DW + 0.6, 0.25, 0.4, 0, y + 3.2, -0.1, false, s.trim); // door header
      } else bx(W, FH, T, 0, y, T / 2, true);
      // the inner faces of the walls, lighter, so rooms never read as dark boxes
      bx(W - 2 * T - 0.02, FH - 0.3, 0.04, 0, y, D - T - 0.03, false, inner);
      bx(0.04, FH - 0.3, D - 2 * T, W / 2 - T - 0.03, y, D / 2, false, inner);
      // windows on the outside (some lit), a band of trim between floors
      for (let u = -W / 2 + 2.2; u < W / 2 - 1.5; u += 3) {
        if (i === 0 && Math.abs(u) < DW / 2 + 1.2) continue;
        const on = R() < 0.35;
        bx(1.5, 1.6, 0.06, u, y + 1.3, -0.03, false, '#1d2a33', { lit: on && R() < 0.6 });
        bx(1.5, 1.6, 0.06, u, y + 1.3, D + 0.03, false, '#1d2a33');
      }
      for (let v = 2.2; v < D - 1.5; v += 3) for (const sg of [-1, 1]) bx(0.06, 1.6, 1.5, sg * (W / 2 + 0.03), y + 1.3, v, false, '#1d2a33', { lit: R() < 0.15 });
      bx(W + 0.3, 0.3, D + 0.3, 0, y + FH - 0.15, D / 2, false, s.trim);
      // the floor: tiles inside, a slab with a hole for the stairs on upper floors
      if (i === 0) { bx(W - 2 * T, 0.04, D - 2 * T, 0, y - 0.03, D / 2, false, shade(inner, -0.25)); s.surfaces.push({ ...s.box, y }); }
      else {
        bx(W / 2 - T - cu1, 0.3, D - 2 * T, (cu1 + W / 2 - T) / 2, y - 0.3, D / 2, 'ray', shade(inner, -0.25));
        bx(COLW, 0.3, V1 - T, s.col.um, y - 0.3, (T + V1) / 2, 'ray', shade(inner, -0.25));
        bx(COLW, 0.3, D - T - v2, s.col.um, y - 0.3, (v2 + D - T) / 2, 'ray', shade(inner, -0.25));
        s.surfaces.push({ ...rectW(s, cu1, W / 2 - T, T, D - T), y }, { ...rectW(s, cu0, cu1, T, V1), y }, { ...rectW(s, cu0, cu1, v2, D - T), y });
      }
      // ceiling lights
      for (let u = cu1 + 2.5; u < W / 2 - 1.5; u += 5) for (let v = 3; v < D - 2; v += 5.5) bx(1.4, 0.05, 0.5, u, y + FH - 0.42, v, false, '#fff', { lit: true });
      // the stairwell: a ramp up to the next floor, walled off from the rooms
      if (i < n - 1 || roofUp) {
        const a = s.toW(s.col.um, V1), b = s.toW(s.col.um, v2);
        s.surfaces.push({ ...rectW(s, cu0, cu1, V1, v2), ramp: { axis: s.vAxis, a0: s.vAxis === 'x' ? a.x : a.z, a1: s.vAxis === 'x' ? b.x : b.z, y0: y, y1: y + FH } });
        const len = Math.hypot(RAMP, FH), g = new THREE.BoxGeometry(COLW - 0.1, 0.22, len);
        g.rotateX(-Math.atan2(FH, RAMP)); g.rotateY(s.rot); const c = s.toW(s.col.um, (V1 + v2) / 2); g.translate(c.x, y + FH / 2 - 0.1, c.z); add('#77736b', g);
        for (let t = 0; t < 10; t++) { const st = new THREE.BoxGeometry(COLW - 0.2, 0.04, 0.08); st.rotateY(s.rot); const p = s.toW(s.col.um, V1 + (t + 0.5) * RAMP / 10); st.translate(p.x, y + (t + 0.5) * FH / 10 + 0.02, p.z); add('#d9c23a', st); }
      }
      bx(0.2, FH, RAMP, cu1 + 0.1, y, (V1 + v2) / 2, true, inner);
      if (i === n - 1 && n > 1 && !roofUp) bx(COLW, 1.1, 0.15, s.col.um, y, V1, true, s.trim); // top floor: a rail across the stairwell
      // rooms: a wall across the floor with two doorways, then the kind's furniture
      const wv = D * 0.56, gaps = [cu1 + 1.6, W / 2 - 4 - R() * 3]; // one doorway right by the stairs, so the way up is a straight corridor
      let u = cu1 + 0.2; for (const gc of gaps) { const w = gc - 1.3 - u; if (w > 0.3) bx(w, FH - 0.3, 0.2, u + w / 2, y, wv, true, inner); u = gc + 1.3; }
      if (W / 2 - T - u > 0.3) bx(W / 2 - T - u, FH - 0.3, 0.2, (u + W / 2 - T) / 2, y, wv, true, inner);
      furnish(s, i, y, R, bx, wv, gaps);
      // where the infected wait, spread over both rooms
      const sp = []; for (let t = 0; t < 60 && sp.length < 14; t++) {
        const uu = cu1 + 1.4 + R() * (W / 2 - T - cu1 - 2.8), vv = 1.4 + R() * (D - 2.8);
        if (Math.abs(vv - wv) < 1 || (i === 0 && Math.abs(uu) < 2.5 && vv < 4)) continue;
        if ((s.blocks[i] || []).some((r) => uu > r[0] - 0.6 && uu < r[1] + 0.6 && vv > r[2] - 0.6 && vv < r[3] + 0.6)) continue;
        const p = s.toW(uu, vv); sp.push({ x: p.x, z: p.z, y });
      }
      s.spawns[i] = sp;
      s.lights.push(s.toW(W * 0.15, D / 2));
    }
    // roof and parapet, the name over the door
    if (roofUp) {
      // a flat roof you can stand on, open over the stairs, with a rail round the hole
      const rc = shade(s.color, -0.2);
      bx(W / 2 + 0.3 - s.col.u1, 0.35, D + 0.6, (s.col.u1 + W / 2 + 0.3) / 2, top - 0.35, D / 2, 'ray', rc);
      bx(s.col.u0 + W / 2 + 0.3, 0.35, D + 0.6, (s.col.u0 - W / 2 - 0.3) / 2, top - 0.35, D / 2, 'ray', rc);
      bx(COLW, 0.35, V1 + 0.3, s.col.um, top - 0.35, (V1 - 0.3) / 2, 'ray', rc); bx(COLW, 0.35, D + 0.3 - s.col.v2, s.col.um, top - 0.35, (s.col.v2 + D + 0.3) / 2, 'ray', rc);
      s.surfaces.push({ ...rectW(s, s.col.u1, W / 2 - T, T, D - T), y: top }, { ...rectW(s, -W / 2 + T, s.col.u1, T, s.col.v1), y: top }, { ...rectW(s, -W / 2 + T, s.col.u1, s.col.v2, D - T), y: top });
      bx(0.12, 1.0, RAMP, s.col.u1 + 0.06, top, (V1 + s.col.v2) / 2, true, '#d9c23a');
      s.roofY = top; s.roofAt = s.toW(W * 0.22, D * 0.55);
    } else bx(W + 0.6, 0.4, D + 0.6, 0, top - 0.05, D / 2, 'ray', shade(s.color, -0.2));
    bx(W + 0.6, 1.1, 0.3, 0, top, -0.15, false, s.trim); bx(W + 0.6, 1.1, 0.3, 0, top, D + 0.15, false, s.trim);
    for (const sg of [-1, 1]) bx(0.3, 1.1, D + 0.6, sg * (W / 2 + 0.15), top, D / 2, false, s.trim);
    const meshes = [];
    for (const [c, list] of Object.entries(geo)) meshes.push(new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })));
    if (lit.length) meshes.push(new THREE.Mesh(mergeGeometries(lit), new THREE.MeshBasicMaterial({ color: '#ffe9c0' })));
    for (const m of meshes) { m.castShadow = m.receiveShadow = !m.material.isMeshBasicMaterial; scene.add(m); s.meshes.push(m); }
    if (s.name) { const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(W - 4, s.name.length * 0.62), 1.1), new THREE.MeshBasicMaterial({ map: signTex(s.name, s.trim) }));
    const sp = s.toW(0, -0.26); sign.position.set(sp.x, BASE + 3.85, sp.z); sign.rotation.y = s.rot + Math.PI; scene.add(sign); s.meshes.push(sign); }
    // the door and the way in, for the infected's path finding
    const dI = s.toW(0, 2.2), dO = s.toW(0, -2.6); s.doorIn = { x: dI.x, z: dI.z }; s.doorOut = { x: dO.x, z: dO.z };
    s.entry = s.doorOut; s.center = s.toW(0, D / 2);
    // the lot around it: a few barriers and crates
    if (!s.generic) for (let t = 0; t < 6; t++) { const uu = (R() - 0.5) * (W + 14), vv = D + 3 + R() * 6; bx(1.2, 1 + R() * 0.6, 1.2, uu, BASE, vv, true, '#6b5a3c'); }
    this.list.push(s);
  },
  // ---- queries ----
  siteAt(x, z) { for (const s of this.list) { const b = s.box; if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) return s; } return null; },
  floorOf(s, y) { return clamp(Math.floor((y - BASE) / FH + 0.12), 0, s.roofAccess ? s.floors : s.floors - 1); }, // the roof counts as a floor when you can get onto it
  // the walkable height under (x, z) for someone at height y (steps up to 0.75 m)
  surf(x, z, y, g) {
    const s = this.siteAt(x, z); if (!s) return g;
    let best = -1e9, low = 1e9;
    for (const f of s.surfaces) {
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
      let sy = f.y;
      if (f.ramp) { const r = f.ramp, c = r.axis === 'x' ? x : z; sy = r.y0 + (r.y1 - r.y0) * clamp((c - r.a0) / (r.a1 - r.a0), 0, 1); }
      if (sy <= y + 0.75 && sy > best) best = sy;
      if (sy < low) low = sy;
    }
    return best > -1e8 ? best : low < 1e8 ? low : g;
  },
  // the next point to walk to, from a (with height) toward b: through the door, up or down the stairs
  nav(a, b) {
    const sa = this.siteAt(a.x, a.z), sb = this.siteAt(b.x, b.z);
    if (!sa && !sb) return b;
    const fa = sa ? this.floorOf(sa, a.y) : -1, fb = sb ? this.floorOf(sb, b.y) : -1;
    if (sa && sa === sb && fa === fb) return b;
    if (!sa) return hyp(a.x, a.z, sb.doorOut.x, sb.doorOut.z) < 3.2 ? sb.doorIn : sb.doorOut; // go in by the door
    const goal = sa === sb ? fb : 0;
    if (fa === goal) return hyp(a.x, a.z, sa.doorIn.x, sa.doorIn.z) < 2.4 ? sa.doorOut : sa.doorIn; // ground floor: out by the door
    const c = sa.col, L = sa.toL(a.x, a.z), inCol = L.u < c.u1 + 0.05, P = (u, v) => sa.toW(u, v);
    // floors stack the same way: every ramp starts at the front of the column and ends at the back,
    // so between ramps you walk out of the column and down the corridor beside it
    if (goal > fa) {
      if (inCol && L.v > c.v2 + 0.3) return P(c.u1 + 1.3, c.v2 + 1.3);
      if (inCol && L.v > c.v1 - 1.6) return P(c.um, c.v2 + 1.6);
      if (inCol) return P(c.um, c.v1 + 1);
      return L.v > c.v1 - 0.4 ? P(c.u1 + 1.3, c.v1 - 1.3) : P(c.um, c.v1 - 1.2);
    }
    if (inCol && L.v < c.v1 - 0.3) return P(c.u1 + 1.3, c.v1 - 1.3);
    if (inCol && L.v < c.v2 + 1.6) return P(c.um, c.v1 - 1.6);
    if (inCol) return P(c.um, c.v2 - 1);
    return L.v < c.v2 + 0.4 ? P(c.u1 + 1.3, c.v2 + 1.3) : P(c.um, c.v2 + 1.2);
  },
  // points for collect objectives, spread over the floors
  itemPoints(id, count, seed) {
    const s = SITE[id], r = rng(seed), out = [];
    for (let k = 0; k < 400 && out.length < count; k++) {
      const f = k < count * 3 ? out.length % s.floors : Math.floor(r() * s.floors), list = s.spawns[f]; if (!list || !list.length) continue;
      const p = list[Math.floor(r() * list.length)];
      if (out.some((q) => hyp(q[0], q[1], p.x, p.z) < 5 && Math.abs(q[2] - p.y) < 1)) continue;
      out.push([+p.x.toFixed(1), +p.z.toFixed(1), +p.y.toFixed(2)]);
    }
    return out;
  },
  topFloor(id) { const s = SITE[id]; const p = s.toW(s.W * 0.2, s.D * 0.7); return { x: p.x, z: p.z, y: s.floorY(s.floors - 1) }; },
  // ---- every ordinary building can be walked into ----
  // The city draws its buildings as solid instanced boxes. When anyone in the crew walks up to one,
  // that box is swapped for a real shell with rooms and stairs (built from the building's own
  // position, so every player gets the same layout), and swapped back once everyone is far away.
  doors: [], open: new Map(), _scan: 0,
  register(b) {
    if (b.w < 8.5 || b.d < 8.5 || b.y0 > 0.5 || b.custom) return;
    // the front faces the closest street
    const m = (v) => ((v + 960) % 80 + 80) % 80, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
    const opts = [['n', m(z0)], ['s', 80 - m(z1)], ['w', m(x0)], ['e', 80 - m(x1)]].sort((a, c) => a[1] - c[1]);
    const side = opts[0][0], ns = side === 'n' || side === 's';
    const W = ns ? b.w : b.d, D = ns ? b.d : b.w;
    const o = { n: [b.x, z0], s: [b.x, z1], w: [x0, b.z], e: [x1, b.z] }[side];
    const out = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[side];
    b.door = { side, W, D, o, x: o[0] + out[0] * 2.6, z: o[1] + out[1] * 2.6, rot: { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[side], out };
    this.doors.push(b);
  },
  openB(b) {
    const d = b.door, tall = (b.h - 0.3) / FH, stairs = d.D >= 16 && d.W >= 12;
    const floors = stairs ? clamp(Math.floor(tall), 1, 8) : 1;
    const kind = b.style === 'warehouse' ? 'warehouse' : b.style === 'house' || b.style === 'sand' ? 'apts' : b.style === 'glass' || b.style === 'dark' ? 'office' : R0(b) < 0.5 ? 'clinic' : 'library';
    const s = { id: 'b' + Math.round(b.x) + '_' + Math.round(b.z), generic: true, seed: Math.round(b.x * 13 + b.z * 7), side: d.side, o: d.o, kind, floors, W: d.W, D: d.D, color: b.color, trim: shade(b.color, -0.22) };
    s.roofAccess = stairs && floors >= 2 && BASE + floors * FH >= b.h - 0.9; // the whole height fits: the roof is reachable
    // the solid box goes away (or only its top stays, above the floors you can walk)
    b.col.off = true;
    const top = BASE + floors * FH, M = new THREE.Matrix4(), mz = new THREE.Matrix4().makeScale(0, 0, 0);
    if (b._m) { b._m.getMatrixAt(b._i, M); b._mat = M.clone(); if (b.h > top + 0.9) { const k = new THREE.Matrix4().compose(new THREE.Vector3(b.x, top, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.h - top, b.d)); b._m.setMatrixAt(b._i, k); b._upper = colliders.add({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2, y0: top, h: b.h }); } else b._m.setMatrixAt(b._i, mz); b._m.instanceMatrix.needsUpdate = true; }
    if (b._dm) { b._dm.setMatrixAt(b._di, mz); b._dm.instanceMatrix.needsUpdate = true; }
    this.build(s, null, G.scene); s.b = b; this.open.set(b, s);
    G.onBuildingOpen && G.onBuildingOpen(s);
    return s;
  },
  closeB(b) {
    const s = this.open.get(b); if (!s) return;
    for (const m of s.meshes) { G.scene.remove(m); m.geometry.dispose(); }
    for (const c of s.cols) colliders.remove(c);
    if (b._upper) { colliders.remove(b._upper); b._upper = null; }
    b.col.off = false;
    if (b._m && b._mat) { b._m.setMatrixAt(b._i, b._mat); b._m.instanceMatrix.needsUpdate = true; }
    if (b._dm) { b._dm.setMatrixAt(b._di, b._dmat); b._dm.instanceMatrix.needsUpdate = true; }
    this.list.splice(this.list.indexOf(s), 1); this.open.delete(b);
  },
  // open what the crew walks up to, close what nobody is near
  stream(people) {
    if (++this._scan % 12) return;
    for (const b of this.doors) {
      if (this.open.has(b)) continue;
      for (const p of people) { const r = Math.max(b.w, b.d) / 2 + 26; if (Math.abs(p.x - b.x) < r && Math.abs(p.z - b.z) < r) { this.openB(b); break; } }
    }
    if (this.open.size > 18) {
      let far = null, fd = 0;
      for (const b of this.open.keys()) { const d = Math.min(...people.map((p) => hyp(p.x, p.z, b.x, b.z))); if (d > 140 && d > fd) { fd = d; far = b; } }
      if (far) this.closeB(far);
    }
  },
  // one warm light that follows you inside, so rooms are readable at night
  update(me) {
    if (me) this.stream([me, ...(G.crewDots || [])]);
    const s = me && this.siteAt(me.x, me.z);
    if (!this.lamp) { this.lamp = new THREE.PointLight('#ffe2b0', 0, 16, 1.4); G.scene && G.scene.add(this.lamp); }
    if (!s) { this.lamp.intensity = Math.max(0, this.lamp.intensity - 0.2); return; }
    const y = s.floorY(this.floorOf(s, me.y)) + FH - 0.8;
    this.lamp.position.set(me.x, y, me.z); this.lamp.intensity = Math.min(11, this.lamp.intensity + 1);
  },
};

const R0 = (b) => (Math.sin(b.x * 12.9898 + b.z * 78.233) * 43758.5453) % 1 + (Math.sin(b.x * 12.9898 + b.z * 78.233) < 0 ? 1 : 0);
function shade(hex, k) { const c = new THREE.Color(hex); return '#' + c.offsetHSL(0, 0, k).getHexString(); }
function signTex(text, bg) {
  return canvasTex(512, 64, (c, w, h) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = '900 40px Barlow, Anton, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 2, w - 20); });
}

// ---- what each kind of building is full of (all of it is cover, low enough to shoot over) ----
function furnish(s, i, y, R, bx, wv, gaps) {
  const W = s.W, D = s.D, c = s.col, blocks = (s.blocks || (s.blocks = []))[i] = [];
  const put = (w, h, d, col, solid = true) => {
    for (let t = 0; t < 30; t++) {
      const u = c.u1 + 2.7 + w / 2 + R() * (W / 2 - T - c.u1 - 4.3 - w), v = 1.4 + d / 2 + R() * (D - 2.8 - d);
      if (Math.abs(v - wv) < d / 2 + 1.4) continue;
      if (i === 0 && Math.abs(u) < 3 + w / 2 && v < 6 + d / 2) continue; // the way in stays clear
      if (gaps.some((g) => Math.abs(u - g) < 2 + w / 2 && Math.abs(v - wv) < 2.4 + d / 2)) continue;
      if (blocks.some((r) => u + w / 2 > r[0] - 1.1 && u - w / 2 < r[1] + 1.1 && v + d / 2 > r[2] - 1.1 && v - d / 2 < r[3] + 1.1)) continue;
      blocks.push([u - w / 2, u + w / 2, v - d / 2, v + d / 2]); bx(w, h, d, u, y, v, solid, col); return [u, v];
    }
    return null;
  };
  const k = s.kind, n = 6 + Math.floor(R() * 3);
  for (let t = 0; t < n; t++) {
    if (k === 'apts') { const r = R(); r < 0.3 ? put(2.2, 0.85, 0.9, '#6b4a6a') : r < 0.55 ? put(1.4, 0.78, 1.4, '#8a6a46') : r < 0.8 ? put(0.6, 1.9, 1.6, '#5a4232') : put(1.9, 0.55, 1, '#c9b49a'); }
    else if (k === 'clinic' || k === 'hospital') { const r = R(); r < 0.45 ? (put(2.1, 0.62, 1, '#dfe6ea'), 0) : r < 0.7 ? put(2.4, 1.05, 0.7, '#9fb8c4') : r < 0.85 ? put(0.6, 1.4, 0.6, '#c9d4da') : put(1.5, 0.9, 0.7, '#b0b8bd'); }
    else if (k === 'library') { R() < 0.6 ? put(3.6, 2.0, 0.55, '#6a4630') : put(2.2, 0.78, 1.1, '#8a6a46'); }
    else if (k === 'office') { R() < 0.6 ? put(1.7, 0.76, 0.85, '#3d4248') : R() < 0.5 ? put(2.6, 1.2, 0.12, '#8a9096') : put(1.2, 1.4, 0.6, '#2b2f33'); }
    else if (k === 'warehouse' || k === 'depot') { const r = R(), w = 1.2 + R() * 1.4; r < 0.6 ? put(w, 1.1 + R() * 1.2, w, R() < 0.5 ? '#8a6a3c' : '#4f6a3c') : put(2.6, 2.6, 6, pick3(R)); }
    else if (k === 'relay') { R() < 0.5 ? put(0.9, 2.0, 2.6, '#2f3a48') : put(1.8, 0.8, 0.8, '#5a6068'); }
  }
}
const pick3 = (R) => ['#b5462c', '#2f6aa0', '#3c7a46'][Math.floor(R() * 3)];
