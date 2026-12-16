import { G, THREE, mat, canvasTex, colliders, clamp, lerp, rng, pick, angDiff, tint } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Interiors, SITE_AT } from './interiors.js';

// ---------- City layout ----------
export const N = 24, CELL = 80, ROAD = 16, HALF = (N * CELL) / 2, LANE = 4, SEA_X = HALF + 24, PARK = 6.6;
// The story's original 12x12 city sits inside the grid; OX/OZ shift its block numbers.
// The grid has grown twice (12 -> 18 -> 24 blocks a side); each time the original city kept its
// exact world position, so every story location and the water tower stay where they were.
export const OX = 9, OZ = 6;
const RX = 3, RZ = 3; // the 18-block ring sits RX/RZ blocks in from the new edge
const R = rng(20261211);
export const roadPos = (i) => -HALF + i * CELL;
export const bc = (bx, bz) => ({ x: -HALF + bx * CELL + CELL / 2, z: -HALF + bz * CELL + CELL / 2 });
export const blockOf = (x, z) => ({ bx: Math.floor((x + HALF) / CELL), bz: Math.floor((z + HALF) / CELL) });

export function district(bx, bz) {
  const ox = bx - OX, oz = bz - OZ;
  if (ox >= 0 && ox < 12 && oz >= 0 && oz < 12) return coreDistrict(ox, oz);
  const rx = bx - RX, rz = bz - RZ;
  if (rx >= 0 && rx < 18 && rz >= 0 && rz < 18) return ringDistrict(rx, rz);
  // the newest outer districts: a container port in the east, suburbs and parks to the north
  // and west, factories to the south
  const hsh = ((bx * 73856093) ^ (bz * 19349663)) >>> 0, v = hsh % 10;
  if (rx >= 18) return rz < 0 || rz >= 18 ? 'industrial' : (bz >= 8 && bz <= 12) || v < 7 ? 'docks' : 'industrial';
  if (rz >= 18) return v < 6 ? 'industrial' : 'mid';
  if (rz < 0) return v < 2 ? 'park' : v < 4 ? 'mid' : 'suburb';
  return v < 2 ? 'park' : v < 5 ? 'mid' : 'suburb';
}
// the first ring around the original city (block numbers from the 18-block grid)
function ringDistrict(bx, bz) {
  const OX = 6, OZ = 3; // where the original city sat in that grid
  if (bz < OZ) return bx >= 14 ? 'docks' : bx <= 1 ? 'suburb' : bx < OX && bz === 0 ? 'park' : 'suburb';
  if (bx <= 1) return 'suburb';
  if (bx < OX) {
    if (bx >= 3 && bx <= 4 && bz >= 8 && bz <= 9) return 'park';
    if (bx >= 2 && bx <= 4 && bz >= 3 && bz <= 5) return 'downtown';
    if (bz >= 15) return 'industrial';
    return 'mid';
  }
  return bx >= 12 ? 'industrial' : 'mid';
}
function coreDistrict(bx, bz) {
  if (bx >= 10 && bz <= 5) return 'docks';
  if (bx >= 7 && bx <= 10 && bz >= 6 && bz <= 9) return 'strip';
  if ((bx === 2 || bx === 3) && (bz === 3 || bz === 4)) return 'park';
  if (bx >= 4 && bx <= 8 && bz >= 2 && bz <= 5) return 'downtown';
  if (bx <= 3 && bz >= 7) return 'old';
  if (bz >= 10 && bx >= 8) return 'industrial';
  if (bz <= 1) return 'suburb';
  return 'mid';
}
export function onBlock(x, z) {
  if (x < -HALF || x > HALF || z < -HALF || z > HALF) return false;
  const lx = (((x + HALF) % CELL) + CELL) % CELL, lz = (((z + HALF) % CELL) + CELL) % CELL;
  return lx > ROAD / 2 && lx < CELL - ROAD / 2 && lz > ROAD / 2 && lz < CELL - ROAD / 2;
}
export const groundY = (x, z) => (onBlock(x, z) ? 0.25 : 0);
// inside a building, the floor you are standing on (stairs and upper storeys); y is your current height
export const surfY = (x, z, y) => { const g = groundY(x, z); return Interiors.list.length ? Interiors.surf(x, z, y === undefined ? g : y, g) : g; };
export function curb(bx, bz, side, off = 0) {
  const k = bc(bx, bz);
  if (side === 'n') return { x: k.x + off, z: k.z - 40 + PARK, h: Math.PI / 2 };
  if (side === 's') return { x: k.x + off, z: k.z + 40 - PARK, h: -Math.PI / 2 };
  if (side === 'w') return { x: k.x - 40 + PARK, z: k.z + off, h: Math.PI };
  return { x: k.x + 40 - PARK, z: k.z + off, h: 0 };
}
export function door(bx, bz, side, off = 0) {
  const k = bc(bx, bz);
  if (side === 'n') return { x: k.x + off, z: k.z - 30.2, h: Math.PI };
  if (side === 's') return { x: k.x + off, z: k.z + 30.2, h: 0 };
  if (side === 'w') return { x: k.x - 30.2, z: k.z + off, h: -Math.PI / 2 };
  return { x: k.x + 30.2, z: k.z + off, h: Math.PI / 2 };
}
export const LM = {};
const doorO = (bx, bz, s, o) => door(bx + OX, bz + OZ, s, o), curbO = (bx, bz, s, o) => curb(bx + OX, bz + OZ, s, o);
export { doorO, curbO };
export const roadX = (i) => roadPos(i + OX), roadZ = (j) => roadPos(j + OZ);
function initLM() {
  LM.home = doorO(1, 9, 'n', 6); LM.homeCar = curbO(1, 9, 'n', 16);
  LM.shop = doorO(2, 8, 'n', 0);
  LM.mosque = doorO(1, 7, 'e', 0);
  LM.fatima = doorO(0, 8, 'e', 12);
  LM.karim = doorO(3, 10, 'n', 0);
  LM.omar = doorO(2, 11, 'n', -18);
  LM.garage = doorO(11, 2, 'w', 0);
  LM.drop = doorO(8, 8, 'e', -10);
  LM.casino = doorO(9, 7, 's', 0);
  LM.gt = curbO(6, 3, 'w', 0);
  LM.raceStart = { x: roadX(6) + 14, z: roadZ(11) + LANE, h: Math.PI / 2 };
  LM.tariq = doorO(2, 0, 's', 0);
  LM.leila = doorO(6, 9, 'n', 10);
  LM.imamStreet = doorO(3, 10, 'w', 8);
}
initLM();

// ---------- Palettes ----------
const PAL = {
  sand: ['#e8d3a9', '#dcc296', '#e9c79d', '#d9b38c', '#f0e0c0', '#cfa77a', '#f2ece0', '#e3c08f', '#d7a86e'],
  glass: ['#5c6f7e', '#40566a', '#6d7f8c', '#3a4a58', '#8193a0', '#4a5d5a', '#6a6f78'],
  concrete: ['#b9b2a6', '#a89f91', '#c8bfae', '#9c6b55', '#b07d62', '#8f8a83', '#c9b79c', '#a3a8a9', '#8e5a48'],
  dark: ['#2a2530', '#3a2d3f', '#24202a', '#40353c', '#2e2a36'],
  warehouse: ['#7d8a91', '#8a7f72', '#5e6f7a', '#9a8c7a', '#6f7b6a'],
  house: ['#f1e3cf', '#e6d2bb', '#d9e2e6', '#efe0d8', '#e0d6c2', '#f5efe2'],
};
const NEON_WORDS = ['LUCKY 7', 'JACKPOT', 'CASH NOW', 'NIGHT OWL', 'DICE', 'GOLDEN SPIN', 'BETS', 'PAWN', 'LOANS 24/7', 'HIGH ROLLER', 'KARAOKE', 'ARCADE', 'SLOTS', 'ROYAL'];
const NEON_COLS = ['#ff2d75', '#2de2ff', '#ffd23f', '#b14dff', '#ff6a2d', '#3dff8a'];
const OLD_SIGNS = ['SHAWARMA', 'BOOKS', 'TAILOR', 'SPICES', 'BARBER', 'FALAFEL', 'DATES & NUTS', 'PHONE REPAIR', 'PERFUME', 'TEA HOUSE'];
const ADS = [['EASY CREDIT', '0% today, regret tomorrow*'], ['RIBA BANK', 'We love interest'], ['VELVET CASINO', 'Feeling lucky?'], ['RAYYAN TOWERS', 'Coming soon to the Old Quarter'], ['BUY NOW', 'Pay later. Forever.'], ['QUICK LOANS', 'Cash in 10 minutes'], ['HALAL BITES', 'Best shawarma in the city'], ['MASJID AN-NOOR', 'All are welcome']];

// ---------- Collected geometry data ----------
const B = { sand: [], glass: [], concrete: [], dark: [], warehouse: [], house: [] };
const SID = { sand: 0, glass: 1, concrete: 2, dark: 3, warehouse: 4, house: 5 };
const CS = { sand: [3.6, 3.4], glass: [2.8, 3.6], concrete: [3.2, 3.3], dark: [3.0, 3.4], warehouse: [6, 12], house: [3.4, 3.0] };
const roofs = [], roofBoxes = [], tanks = [], palms = [], trees = [], lamps = [], containers = [], dashes = [], stripes = [], billboardSpots = [];
const walks = { con: [], sand: [], grass: [] };
export const mapData = { buildings: [], lakes: [], landmarks: [] };
const neonMats = [], glowMats = [], billMats = [];
let scene, poolMesh, lampGlowMat, poolMat, waterNormal, searchLights = [];

let customing = false; // buildings made by hand-built places (shops, mosque…) keep their own insides
function addB(style, x, z, w, d, h, color, y0 = 0, collide = true) {
  const cs = CS[style];
  w = Math.max(cs[0], Math.floor(w / cs[0]) * cs[0]);
  d = Math.max(cs[0], Math.floor(d / cs[0]) * cs[0]);
  h = 0.3 + Math.max(1, Math.round((h - 0.3) / cs[1])) * cs[1] + (style === 'glass' ? 0.3 : 0.6);
  const b = { x, z, w, d, h, y0, color, style };
  B[style].push(b);
  if (collide) b.col = colliders.add({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h: y0 + h });
  if (customing) b.custom = true;
  mapData.buildings.push(b);
  return b;
}
function lots(k, nx, nz, inner, fn) {
  const lw = (inner * 2) / nx, ld = (inner * 2) / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) fn(k.x - inner + lw * (i + 0.5), k.z - inner + ld * (j + 0.5), lw, ld, i, j);
}

// ---------- Textures ----------
function noiseFill(x, w, h, base, amt, n = 6000) {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * amt;
    x.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    const s = 1 + Math.random() * 2.5;
    x.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}
function tileTex(base, line, rep = 16) {
  return canvasTex(256, 256, (x, w, h) => {
    noiseFill(x, w, h, base, 0.12, 3000);
    x.strokeStyle = line; x.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, h); x.moveTo(0, i * 64); x.lineTo(w, i * 64); x.stroke(); }
  }, { repeat: [rep, rep] });
}
function signTex(text, o = {}) {
  const w = o.w || 1024, h = o.h || 192;
  return canvasTex(w, h, (x) => {
    x.fillStyle = o.bg || '#1d5a3c'; x.fillRect(0, 0, w, h);
    if (o.border) { x.strokeStyle = o.border; x.lineWidth = h * 0.05; x.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12); }
    const font = o.font || 'Anton, Impact, sans-serif';
    let fs = h * (o.sub ? 0.46 : 0.6);
    x.font = `${fs}px ${font}`;
    while (x.measureText(text).width > w * 0.88 && fs > 10) { fs -= 2; x.font = `${fs}px ${font}`; }
    x.fillStyle = o.fg || '#f6d77a'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, w / 2, o.sub ? h * 0.38 : h / 2 + fs * 0.03);
    if (o.sub) { x.font = `600 ${h * 0.2}px Barlow, sans-serif`; x.fillStyle = o.subc || '#fff'; x.fillText(o.sub, w / 2, h * 0.76); }
  });
}
function neonTex(text, col, vertical) {
  const w = vertical ? 160 : 768, h = vertical ? 640 : 160;
  return canvasTex(w, h, (x) => {
    x.fillStyle = '#0b070d'; x.fillRect(0, 0, w, h);
    x.strokeStyle = col; x.lineWidth = 5; x.shadowColor = col; x.shadowBlur = 16;
    x.strokeRect(12, 12, w - 24, h - 24);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const draw = (blur, color) => {
      x.shadowBlur = blur; x.fillStyle = color;
      if (vertical) {
        const fs = Math.min(w * 0.62, ((h - 50) / text.length) * 0.92);
        x.font = `${fs}px Anton, Impact, sans-serif`;
        const step = (h - 50) / text.length;
        [...text].forEach((ch, i) => x.fillText(ch, w / 2, 25 + step * (i + 0.5)));
      } else {
        let fs = h * 0.56; x.font = `${fs}px Anton, Impact, sans-serif`;
        while (x.measureText(text).width > w * 0.86) { fs -= 2; x.font = `${fs}px Anton, Impact, sans-serif`; }
        x.fillText(text, w / 2, h / 2 + 2);
      }
    };
    draw(26, col); draw(6, '#ffffff');
  });
}
function neonMat(text, col, vertical) {
  const m = new THREE.MeshBasicMaterial({ map: neonTex(text, col, vertical), side: THREE.DoubleSide });
  neonMats.push(m); return m;
}
function radialTex(inner = 'rgba(255,255,255,1)') {
  return canvasTex(128, 128, (x, w, h) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner); g.addColorStop(0.45, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
}
function waterNormalTex() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), img = x.createImageData(S, S);
  const waves = [];
  for (let i = 0; i < 9; i++) waves.push([Math.floor(Math.random() * 7) - 3, Math.floor(Math.random() * 7) - 3, Math.random() * 6.28, 0.4 + Math.random()]);
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    let dx = 0, dy = 0;
    for (const [kx, ky, ph, a] of waves) {
      const k1 = kx || 1, k2 = ky;
      const arg = ((k1 * px + k2 * py) / S) * Math.PI * 2 + ph;
      const c0 = Math.cos(arg) * a;
      dx += c0 * k1; dy += c0 * k2;
    }
    const nx = -dx * 0.06, ny = -dy * 0.06, nz = 1, l = Math.hypot(nx, ny, nz);
    const o = (py * S + px) * 4;
    img.data[o] = (nx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[o + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// ---------- Building material with procedural windows ----------
function buildingMaterial(style) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: style === 1 ? 0.5 : 0.88, metalness: style === 1 ? 0.25 : 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = G.uni.uNight;
    sh.vertexShader = 'attribute vec4 aBld;\nvarying vec4 vBld;\nvarying vec3 vWP;\nvarying vec3 vWN;\nvarying float vTop;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 hw = vec4(transformed, 1.0), ht = vec4(0.0, 1.0, 0.0, 1.0);
      #ifdef USE_INSTANCING
        hw = instanceMatrix * hw; ht = instanceMatrix * ht;
      #endif
      hw = modelMatrix * hw; vWP = hw.xyz; vBld = aBld; vTop = (modelMatrix * ht).y;
      vec3 hn = objectNormal;
      #ifdef USE_INSTANCING
        hn = mat3(instanceMatrix) * hn;
      #endif
      vWN = normalize(mat3(modelMatrix) * hn);`);
    sh.fragmentShader = `#define STYLE ${style}\nuniform float uNight;\nvarying vec4 vBld;\nvarying vec3 vWP;\nvarying vec3 vWN;\nvarying float vTop;\nfloat bh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat bn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(bh(i),bh(i+vec2(1.0,0.0)),f.x),mix(bh(i+vec2(0.0,1.0)),bh(i+vec2(1.0,1.0)),f.x),f.y);}\nfloat bfbm(vec2 p){return 0.57*bn(p)+0.29*bn(p*2.03)+0.14*bn(p*4.1);}\n` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float hWin = 0.0, hLit = 0.0, hVary = 1.0; vec3 hLitCol = vec3(1.0, 0.72, 0.42);
        {
          vec3 nn = normalize(vWN);
          float wall = 1.0 - step(0.6, abs(nn.y));
          float isX = step(0.5, abs(nn.x));
          float hc = mix(vWP.x - vBld.x + vBld.z * 0.5, vWP.z - vBld.y + vBld.w * 0.5, isX);
          float y = vWP.y;
          #if STYLE == 0
            vec2 cs = vec2(3.6, 3.4); vec4 wr = vec4(0.36, 0.64, 0.3, 0.76);
          #elif STYLE == 1
            vec2 cs = vec2(2.8, 3.6); vec4 wr = vec4(0.05, 0.95, 0.1, 0.93);
          #elif STYLE == 2
            vec2 cs = vec2(3.2, 3.3); vec4 wr = vec4(0.18, 0.82, 0.3, 0.82);
          #elif STYLE == 3
            vec2 cs = vec2(3.0, 3.4); vec4 wr = vec4(0.14, 0.86, 0.26, 0.8);
          #elif STYLE == 4
            vec2 cs = vec2(6.0, 12.0); vec4 wr = vec4(0.12, 0.88, 0.72, 0.82);
          #else
            vec2 cs = vec2(3.4, 3.0); vec4 wr = vec4(0.3, 0.7, 0.32, 0.76);
          #endif
          vec2 cc = vec2(hc, y - 0.3) / cs;
          vec2 ci = floor(cc); vec2 cf = fract(cc);
          vec2 fw = fwidth(cc);
          float aa = smoothstep(0.16, 0.5, max(fw.x, fw.y));
          float inW = step(wr.x, cf.x) * step(cf.x, wr.y) * step(wr.z, cf.y) * step(cf.y, wr.w);
          #if STYLE == 1 || STYLE == 2 || STYLE == 3
            if (ci.y < 1.0) inW = step(0.05, cf.x) * step(cf.x, 0.95) * step(0.04, cf.y) * step(cf.y, 0.78);
          #endif
          float rr = bh(ci * vec2(1.0, 1.73) + floor(vBld.xy) * 0.013 + nn.xz * 7.1);
          hLit = step(0.5, rr);
          #if STYLE == 3
            hLit = step(0.25, rr);
            hLitCol = mix(vec3(1.0, 0.3, 0.65), vec3(0.55, 0.4, 1.0), step(0.7, rr));
          #endif
          #if STYLE == 1
            hLitCol = mix(vec3(0.62, 0.74, 0.9), vec3(1.0, 0.78, 0.5), step(0.6, rr));
            hLit = step(0.62, rr);
          #endif
          #if STYLE == 0
            float shut = (step(0.24, cf.x) * step(cf.x, 0.355) + step(0.645, cf.x) * step(cf.x, 0.76)) * step(wr.z, cf.y) * step(cf.y, wr.w) * wall;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.12, 0.38, 0.36), vec3(0.45, 0.22, 0.12), step(0.75, rr)), shut * step(0.35, rr) * (1.0 - aa));
          #endif
          #if STYLE == 4
            diffuseColor.rgb *= 0.86 + 0.14 * sin(hc * 8.0) * (1.0 - aa);
            hLit *= step(0.7, rr);
          #endif
          #if STYLE == 1
            float ledge = step(0.93, cf.y) * wall * (1.0 - aa);
            diffuseColor.rgb *= 1.0 - ledge * 0.25;
          #endif
          // far away the window grid gets smaller than a pixel and turns into shimmering noise:
          // fade it into its average so distant towers stay calm
          float cover = (wr.y - wr.x) * (wr.w - wr.z);
          hWin = mix(inW, cover, aa) * wall;
          // floor lines and a little per-building colour variation
          #if STYLE != 1 && STYLE != 4
            diffuseColor.rgb *= 1.0 - (1.0 - aa) * 0.12 * step(0.94, cf.y) * wall;
          #endif
          diffuseColor.rgb *= 0.93 + 0.14 * bh(floor(vBld.xy * 0.5));
          // each lit window gets its own brightness, and a ceiling-light falloff toward the bottom
          hVary = mix((0.3 + 0.7 * fract(rr * 17.13)) * mix(0.55, 1.0, smoothstep(wr.z, wr.w, cf.y)), 0.55, aa);
          hLit = mix(hLit, 0.45, aa);
          float near = 1.0 - aa;
          // how many metres one pixel covers here: fine detail fades out before it gets small
          // enough to shimmer as the camera moves
          float px = length(fwidth(vWP)), fine = 1.0 - smoothstep(0.04, 0.16, px), mid = 1.0 - smoothstep(0.12, 0.5, px);
          // weathering: broad blotches, and dirt streaks washed down the wall by rain
          float blot = bfbm(vec2(hc * 0.12, y * 0.09) + vBld.xy * 0.01);
          float streak = bn(vec2(hc * 2.6, y * 0.11 + vBld.x)) * smoothstep(0.35, 0.9, bn(vec2(hc * 0.7, y * 0.05)));
          diffuseColor.rgb *= (0.86 + 0.2 * blot) * (1.0 - 0.16 * mix(0.3, streak, fine) * wall);
          // the parapet at the top has no windows; a lighter coping stone caps it, a shadowed cornice sits under it
          float fromTop = vTop - y;
          hWin *= step(0.7, fromTop);
          diffuseColor.rgb *= 1.0 - 0.22 * mix(0.3 * 0.3, step(0.32, fromTop) * step(fromTop, 0.62), mid) * wall;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.18 + 0.03, step(fromTop, 0.16) * wall * mid);
          #if STYLE != 1
            // window frames, a stone sill with a shadow under it, and the lintel's shadow inside the opening
            float fw2 = 0.035, isW = inW * step(0.7, fromTop);
            float frame = step(wr.x - fw2, cf.x) * step(cf.x, wr.y + fw2) * step(wr.z - fw2 * 1.2, cf.y) * step(cf.y, wr.w + fw2) * (1.0 - inW);
            float sill = step(wr.x - fw2 * 2.2, cf.x) * step(cf.x, wr.y + fw2 * 2.2) * step(wr.z - 0.075, cf.y) * step(cf.y, wr.z - fw2 * 0.4);
            float under = step(wr.x - fw2 * 2.2, cf.x) * step(cf.x, wr.y + fw2 * 2.2) * step(wr.z - 0.13, cf.y) * step(cf.y, wr.z - 0.075);
            vec3 frameCol = STYLE == 3 ? vec3(0.08) : STYLE == 4 ? vec3(0.32, 0.34, 0.36) : vec3(0.9, 0.88, 0.83);
            float fk = wall * near * mid * step(0.7, fromTop);
            diffuseColor.rgb = mix(diffuseColor.rgb, frameCol, frame * 0.85 * fk);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.2 + 0.05, sill * fk);
            diffuseColor.rgb *= 1.0 - 0.3 * under * fk;
            float recess = isW * near * (smoothstep(wr.w - 0.14, wr.w, cf.y) * 0.6 + smoothstep(wr.x + 0.07, wr.x, cf.x) * 0.35);
          #else
            float recess = 0.0;
          #endif
          vec3 glassCol = mix(vec3(0.05, 0.07, 0.09), vec3(0.16, 0.2, 0.24), cf.y) * (1.0 - recess);
          diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, hWin);
          // flat roofs: tar and gravel instead of painted wall
          float roof = step(0.6, nn.y);
          vec3 roofCol = vec3(0.4, 0.39, 0.37) * (0.78 + 0.3 * mix(0.5, bn(vWP.xz * 2.3), fine)) * (0.85 + 0.3 * bfbm(vWP.xz * 0.15));
          diffuseColor.rgb = mix(diffuseColor.rgb, roofCol, roof * 0.9);
          diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 5.0, y));
          diffuseColor.rgb *= mix(0.86, 1.0, wall);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.08, hWin);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.9, hWin);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += hLitCol * hWin * hLit * hVary * uNight * 1.35;`);
  };
  m.customProgramCacheKey = () => 'bld' + style;
  return m;
}

// signs never get light text on a light board (or dark on dark)
const lum = (h) => { const c = new THREE.Color(h); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
function readable(o, alt) { if (Math.abs(lum(o.bg) - lum(o.fg)) < 0.35) o.fg = Math.abs(lum(o.bg) - lum(alt)) >= 0.35 ? alt : (lum(o.bg) > 0.5 ? '#1a1a1a' : '#ffffff'); return o; }
// ---------- Helpers for one-off meshes ----------
function box(w, h, d, color, x, y, z, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), o.mat || mat(color, o.mo || {}));
  m.position.set(x, y + h / 2, z);
  if (o.ry) m.rotation.y = o.ry;
  m.castShadow = o.cast !== false; m.receiveShadow = true;
  (o.parent || scene).add(m);
  if (o.col) colliders.add({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h: y + h });
  return m;
}
function cyl(rt, rb, h, color, x, y, z, o = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg || 16, 1, !!o.open), o.mat || mat(color, o.mo || {}));
  m.position.set(x, y + h / 2, z); m.castShadow = o.cast !== false; m.receiveShadow = true;
  (o.parent || scene).add(m);
  if (o.col) { const r = Math.max(rt, rb); colliders.add({ x0: x - r, x1: x + r, z0: z - r, z1: z + r, h: y + h }); }
  return m;
}
function plane(w, h, material, x, y, z, ry = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z); m.rotation.y = ry;
  if (o.flat) { m.rotation.x = -Math.PI / 2; m.rotation.z = ry; m.rotation.y = 0; }
  m.receiveShadow = !!o.recv;
  scene.add(m); return m;
}
function faceSpot(b, side, along = 0, out = 0.08) {
  if (side === 'n') return { x: b.x + along, z: b.z - b.d / 2 - out, ry: Math.PI };
  if (side === 's') return { x: b.x + along, z: b.z + b.d / 2 + out, ry: 0 };
  if (side === 'w') return { x: b.x - b.w / 2 - out, z: b.z + along, ry: -Math.PI / 2 };
  return { x: b.x + b.w / 2 + out, z: b.z + along, ry: Math.PI / 2 };
}
function faceWidth(b, side) { return side === 'n' || side === 's' ? b.w : b.d; }
function archShape(w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w / 2);
  s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true);
  s.lineTo(w / 2, 0); s.lineTo(-w / 2, 0);
  return s;
}
function arch(w, h, color, x, y, z, ry, emissive) {
  const m = new THREE.Mesh(new THREE.ShapeGeometry(archShape(w, h), 8), emissive ? emissive : mat(color, { roughness: 0.6 }));
  m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); return m;
}

// ---------- District generators ----------
function plaza(x, z, lw, ld) {
  for (let i = 0; i < 3; i++) trees.push({ x: x + (R() - 0.5) * lw * 0.6, z: z + (R() - 0.5) * ld * 0.6, s: 0.8 + R() * 0.5 });
}
function genOld(k, skip) {
  lots(k, 3, 3, 27, (x, z, lw, ld, i, j) => {
    if (skip && skip(i, j)) return;
    const b = addB('sand', x + (R() - 0.5), z + (R() - 0.5), lw - 0.6 - R() * 2, ld - 0.6 - R() * 2, 5 + R() * 10, pick(PAL.sand, R));
    if (R() < 0.6) tanks.push({ x: b.x + (R() - 0.5) * b.w * 0.5, y: b.y0 + b.h, z: b.z + (R() - 0.5) * b.d * 0.5, color: R() < 0.6 ? '#e9e6df' : '#2b2b2b' });
    if (R() < 0.5) roofBoxes.push({ x: b.x + (R() - 0.5) * b.w * 0.4, y: b.h, z: b.z + (R() - 0.5) * b.d * 0.4, sx: 1.2, sy: 0.8, sz: 1.0 });
    // shop sign over ground floor on an outward face
    const sides = []; if (i === 0) sides.push('w'); if (i === 2) sides.push('e'); if (j === 0) sides.push('n'); if (j === 2) sides.push('s');
    if (sides.length && R() < 0.55) {
      const side = pick(sides, R), f = faceSpot(b, side, 0, 0.06);
      const fw = Math.min(faceWidth(b, side) - 2, 8);
      const m = new THREE.MeshStandardMaterial({ map: signTex(pick(OLD_SIGNS, R), readable({ bg: pick(['#1f5f4a', '#7a2f2a', '#2a4a7a', '#5a3a1a', '#f0e2c0'], R), fg: pick(['#f6d77a', '#ffffff', '#1a1a1a'], R), border: 'rgba(255,255,255,.5)' }, '#1a1a1a')), roughness: 0.7 });
      plane(fw, fw * 0.19, m, f.x, 3.9, f.z, f.ry);
    }
  });
}
function genDowntown(k) {
  lots(k, 2, 2, 27, (x, z, lw, ld) => {
    const r = R();
    if (r < 0.1) { plaza(x, z, lw, ld); return; }
    if (r < 0.55) {
      const p = addB('concrete', x, z, lw - 2, ld - 2, 7, pick(['#c9c3b8', '#b8b2a8', '#d6d0c4', '#a9a49b'], R));
      const t = addB('glass', x, z, lw - 7 - R() * 4, ld - 7 - R() * 4, 40 + R() * 95, pick(PAL.glass, R), p.h);
      roofBoxes.push({ x, y: p.h + t.h, z, sx: t.w * 0.4, sy: 2.5, sz: t.d * 0.4 });
    } else {
      const t = addB('glass', x, z, lw - 3 - R() * 5, ld - 3 - R() * 5, 28 + R() * 110, pick(PAL.glass, R));
      roofBoxes.push({ x, y: t.h, z, sx: t.w * 0.35, sy: 2 + R() * 3, sz: t.d * 0.35 });
    }
  });
}
function genMid(k) {
  lots(k, 2, 3, 27, (x, z, lw, ld) => {
    if (R() < 0.07) { plaza(x, z, lw, ld); return; }
    const b = addB('concrete', x, z, lw - 1.5 - R() * 3, ld - 1.5 - R() * 3, 9 + R() * 28, pick(PAL.concrete, R));
    if (R() < 0.7) roofBoxes.push({ x: b.x + (R() - 0.5) * b.w * 0.4, y: b.h, z: b.z + (R() - 0.5) * b.d * 0.4, sx: 1.6, sy: 1.1, sz: 1.4 });
    if (b.h < 26 && b.w >= 12 && R() < 0.18) billboardSpots.push(b);
  });
}
function genSuburb(k) {
  lots(k, 3, 3, 27, (x, z, lw, ld) => {
    if (R() < 0.2) { trees.push({ x: x + (R() - 0.5) * 6, z: z + (R() - 0.5) * 6, s: 0.9 + R() * 0.5 }); return; }
    const b = addB('house', x, z, 8 + R() * 2.5, 8 + R() * 2, R() < 0.5 ? 4 : 7, pick(PAL.house, R));
    roofs.push({ x: b.x, y: b.h, z: b.z, w: b.w + 0.8, d: b.d + 0.8, h: 1.6 + R() * 0.9, color: pick(['#a5482f', '#8c3b2a', '#4f5b66', '#6b4a3a', '#9a5a3a'], R), rot: R() < 0.5 });
    if (R() < 0.6) trees.push({ x: x + lw * 0.38 * (R() < 0.5 ? -1 : 1), z: z + ld * 0.38 * (R() < 0.5 ? -1 : 1), s: 0.7 + R() * 0.4 });
  });
}
function neonOnBuilding(b, side) {
  const f = faceSpot(b, side, 0, 0.07), fw = Math.min(faceWidth(b, side) - 2, 12);
  plane(fw, fw * 0.21, neonMat(pick(NEON_WORDS, R), pick(NEON_COLS, R)), f.x, 4.8, f.z, f.ry);
  if (R() < 0.6) {
    // blade sign sticking out of the facade
    const along = (faceWidth(b, side) / 2 - 1.2) * (R() < 0.5 ? -1 : 1);
    const g = faceSpot(b, side, along, 1.25);
    const word = pick(['OPEN', 'BETS', 'SLOTS', 'CASH', 'VIP', 'LUCKY', 'BAR-B-Q', 'ROYAL'], R);
    plane(1.6, 7, neonMat(word, pick(NEON_COLS, R), true), g.x, 11, g.z, g.ry + Math.PI / 2);
  }
}
function genStrip(k) {
  lots(k, 2, 2, 27, (x, z, lw, ld, i, j) => {
    const b = addB('dark', x, z, lw - 3 - R() * 3, ld - 3 - R() * 3, 14 + R() * 40, pick(PAL.dark, R));
    neonOnBuilding(b, R() < 0.5 ? (i === 0 ? 'w' : 'e') : (j === 0 ? 'n' : 's'));
    roofBoxes.push({ x: b.x, y: b.h, z: b.z, sx: 2, sy: 1.2, sz: 2 });
  });
}
function containerStack(x, z, ry, n) {
  for (let i = 0; i < n; i++) containers.push({ x, y: i * 2.6, z, ry, color: pick(['#b5442e', '#2f6f9f', '#d39b2a', '#3d8b5a', '#7a3f8f', '#c7c7c7', '#24506e', '#9e2b25'], R) });
  const hw = ry ? 1.25 : 3.05, hd = ry ? 3.05 : 1.25;
  colliders.add({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, h: n * 2.6 });
}
function genDocks(k) {
  const north = R() < 0.5;
  addB('warehouse', k.x - 4, k.z + (north ? -12 : 12), 40 + R() * 6, 24, 12, pick(PAL.warehouse, R));
  const cz = k.z + (north ? 14 : -14);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) if (R() < 0.8) containerStack(k.x - 18 + i * 12, cz - 4 + j * 7, 0, 1 + Math.floor(R() * 3));
}
function genIndustrial(k) {
  addB('warehouse', k.x - 12, k.z - 12, 30, 24, 12, pick(PAL.warehouse, R));
  addB('warehouse', k.x + 14, k.z + 12, 24, 24, 12, pick(PAL.warehouse, R));
  cyl(1.4, 1.8, 26, '#8a5a48', k.x + 16, 0, k.z - 16, { col: true, seg: 12 });
  for (let i = 0; i < 3; i++) if (R() < 0.7) containerStack(k.x - 16 + i * 8, k.z + 16, Math.PI / 2, 1 + Math.floor(R() * 2));
}
function genPark(bx, bz, k) {
  const lake = (bx === 3 + OX && bz === 4 + OZ) || (bx === 3 && bz === 8) || (bx === 4 && bz === 9) || (bx === 3 && bz === 0);
  if (lake) {
    const wm = new THREE.Mesh(new THREE.CircleGeometry(17, 48), waterMat()); wm.rotation.x = -Math.PI / 2; wm.position.set(k.x, 0.28, k.z); wm.receiveShadow = true; scene.add(wm);
    const rim = new THREE.Mesh(new THREE.RingGeometry(17, 18.2, 48), mat('#cdbb9a')); rim.rotation.x = -Math.PI / 2; rim.position.set(k.x, 0.29, k.z); rim.receiveShadow = true; scene.add(rim);
    mapData.lakes.push({ x: k.x, z: k.z, r: 17 });
  }
  // paths
  const pm = mat('#d9c7a2', { roughness: 0.95 });
  const p1 = new THREE.Mesh(new THREE.PlaneGeometry(4, 56), pm); p1.rotation.x = -Math.PI / 2; p1.position.set(k.x, 0.27, k.z); p1.receiveShadow = true;
  const p2 = p1.clone(); p2.rotation.z = Math.PI / 2;
  if (!lake) scene.add(p1, p2);
  for (let i = 0; i < 16; i++) {
    const x = k.x + (R() - 0.5) * 52, z = k.z + (R() - 0.5) * 52;
    if (lake && Math.hypot(x - k.x, z - k.z) < 21) continue;
    if (!lake && (Math.abs(x - k.x) < 3.5 || Math.abs(z - k.z) < 3.5)) continue;
    trees.push({ x, z, s: 0.8 + R() * 0.7 });
  }
}
function streetProps(bx, bz, k, d) {
  for (const side of ['n', 's', 'w', 'e']) {
    for (const off of [-16, 16]) lamp(k, side, off);
    if (d === 'old' || d === 'strip') for (const off of [-26, 2, 26]) sidewalkPalm(k, side, off);
    else if (d === 'downtown' || d === 'suburb' || (d === 'mid' && R() < 0.4)) for (const off of [-26, 26]) { const p = edgePos(k, side, off, 29.6); trees.push({ x: p.x, z: p.z, s: 0.65 }); }
  }
}
function edgePos(k, side, off, dist) {
  if (side === 'n') return { x: k.x + off, z: k.z - dist, ry: Math.PI };
  if (side === 's') return { x: k.x + off, z: k.z + dist, ry: 0 };
  if (side === 'w') return { x: k.x - dist, z: k.z + off, ry: -Math.PI / 2 };
  return { x: k.x + dist, z: k.z + off, ry: Math.PI / 2 };
}
function lamp(k, side, off) { const p = edgePos(k, side, off, 31.3); lamps.push(p); }
function sidewalkPalm(k, side, off) { const p = edgePos(k, side, off, 29.8); palms.push({ x: p.x, z: p.z, h: 6 + R() * 4 }); }

// ---------- Landmarks ----------
function buildMosque(k) {
  const marble = mat('#f4eee2', { roughness: 0.55 });
  box(56, 0.06, 56, '#ece3d2', k.x, 0.25, k.z, { cast: false });
  const wc = '#efe6d6';
  box(56, 2.6, 0.8, wc, k.x, 0.25, k.z - 27.6, { col: true });
  box(56, 2.6, 0.8, wc, k.x, 0.25, k.z + 27.6, { col: true });
  box(0.8, 2.6, 56, wc, k.x - 27.6, 0.25, k.z, { col: true });
  box(0.8, 2.6, 22, wc, k.x + 27.6, 0.25, k.z - 17, { col: true });
  box(0.8, 2.6, 22, wc, k.x + 27.6, 0.25, k.z + 17, { col: true });
  // gate
  box(1.4, 6, 1.4, '#e7dcc6', k.x + 27.6, 0.25, k.z - 6, { col: true });
  box(1.4, 6, 1.4, '#e7dcc6', k.x + 27.6, 0.25, k.z + 6, { col: true });
  box(1.4, 1.2, 13.4, '#e7dcc6', k.x + 27.6, 5.4, k.z);
  const gs = new THREE.MeshStandardMaterial({ map: signTex('MASJID AN-NOOR', { bg: '#14594f', fg: '#f6e3a1', border: '#d8b65a' }), roughness: 0.6 });
  plane(9, 1.7, gs, k.x + 28.4, 6.0, k.z, Math.PI / 2);
  // prayer hall
  const hx = k.x - 8, hz = k.z;
  const hall = box(26, 11, 30, '', hx, 0.25, hz, { mat: marble, col: true });
  box(27, 0.8, 31, '#d9c9a8', hx, 11.2, hz);
  // portal on east face
  box(3, 14, 12, '', hx + 14, 0.25, hz, { mat: marble, col: true });
  arch(7, 10, '#2a3b3a', hx + 15.52, 0.3, hz, Math.PI / 2);
  const tileMat = mat('#1f8f8a', { roughness: 0.35, metalness: 0.2 });
  arch(8.4, 11.6, '', hx + 15.51, 0.25, hz, Math.PI / 2, tileMat);
  arch(7, 10, '#2a3b3a', hx + 15.53, 0.3, hz, Math.PI / 2);
  // arched windows
  for (let i = -2; i <= 2; i++) {
    arch(2.2, 5, '#2b3a3c', hx + i * 4.6, 2.5, hz + 15.02, 0);
    arch(2.2, 5, '#2b3a3c', hx + i * 4.6, 2.5, hz - 15.02, Math.PI);
  }
  // dome
  cyl(8.2, 8.2, 2.6, '', hx, 11.6, hz, { mat: marble, seg: 32 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(8.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), tileMat);
  dome.position.set(hx, 14.2, hz); dome.castShadow = true; scene.add(dome);
  const gold = mat('#d8b14a', { roughness: 0.25, metalness: 1 });
  cyl(0.15, 0.25, 2.4, '', hx, 22.3, hz, { mat: gold, seg: 8 });
  const cres = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.13, 8, 24, Math.PI * 1.35), gold);
  cres.position.set(hx, 25.4, hz); cres.rotation.z = -Math.PI * 0.18 + Math.PI / 2; scene.add(cres);
  for (const [dx, dz] of [[-10, -12], [10, -12], [-10, 12], [10, 12]]) {
    const sd = new THREE.Mesh(new THREE.SphereGeometry(2.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), tileMat);
    sd.position.set(hx + dx, 11.9, hz + dz); scene.add(sd);
  }
  // glowing trim at night
  const trim = new THREE.MeshBasicMaterial({ color: '#ffd9a0' }); glowMats.push({ m: trim, base: [1, 0.85, 0.62], day: 0.15, night: 2.2 });
  cyl(8.35, 8.35, 0.25, '', hx, 14.05, hz, { mat: trim, seg: 32, cast: false });
  // minaret
  const mx = k.x + 15, mz = k.z - 17;
  box(5, 6, 5, '', mx, 0.25, mz, { mat: marble, col: true });
  cyl(1.55, 1.75, 28, '', mx, 6.25, mz, { mat: marble, seg: 16 });
  cyl(2.5, 2.2, 0.8, '#e2d6bf', mx, 28.5, mz, { seg: 16 });
  cyl(2.55, 2.55, 0.18, '', mx, 29.25, mz, { mat: trim, seg: 16, cast: false });
  cyl(1.15, 1.25, 5, '', mx, 29.3, mz, { mat: marble, seg: 16 });
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.4, 16), tileMat); cap.position.set(mx, 36, mz); scene.add(cap);
  const c2 = cres.clone(); c2.scale.setScalar(0.7); c2.position.set(mx, 38.6, mz); scene.add(c2);
  // fountain + palms
  cyl(3, 3.2, 0.7, '#e2d6bf', k.x + 14, 0.25, k.z + 12, { col: true, seg: 24 });
  const fw = new THREE.Mesh(new THREE.CircleGeometry(2.7, 24), waterMat()); fw.rotation.x = -Math.PI / 2; fw.position.set(k.x + 14, 0.9, k.z + 12); scene.add(fw);
  for (const [dx, dz] of [[20, -6], [20, 6], [8, 22], [20, 22], [-22, 22], [-22, -22]]) palms.push({ x: k.x + dx, z: k.z + dz, h: 7 + R() * 2 });
  mapData.landmarks.push({ x: k.x, z: k.z, label: 'Mosque', c: '#1f8f8a' });
}
function buildShop(k, name, opts) {
  const x = k.x, z = k.z - 18;
  const b = addB('sand', x, z, 14.4, 13.6, 7, opts.wall);
  const fz = z - b.d / 2;
  const aw = new THREE.MeshStandardMaterial({ map: canvasTex(256, 64, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? opts.aw1 : opts.aw2; c.fillRect(i * 32, 0, 32, h); } }), roughness: 0.8, side: THREE.DoubleSide });
  const awn = new THREE.Mesh(new THREE.BoxGeometry(11, 0.12, 2.6), aw); awn.position.set(x, 3.3, fz - 1.2); awn.rotation.x = 0.28; awn.castShadow = true; scene.add(awn);
  const sm = new THREE.MeshStandardMaterial({ map: signTex(name, { bg: opts.bg, fg: opts.fg, border: opts.fg }), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0 });
  sm.emissiveMap = sm.map; billMats.push(sm);
  plane(10, 1.6, sm, x, 5.2, fz - 0.07, Math.PI);
  const win = new THREE.MeshBasicMaterial({ color: '#ffcf8a' }); glowMats.push({ m: win, base: [1, 0.8, 0.5], day: 0.25, night: 1.6 });
  plane(8, 2.2, win, x, 1.6, fz - 0.05, Math.PI);
  for (const [dx, c] of opts.crates) { box(1.3, 0.8, 1.0, '#8a6a43', x + dx, 0.25, fz - 1.6); box(1.15, 0.25, 0.85, c, x + dx, 1.05, fz - 1.6, { mo: { roughness: 0.9 } }); }
  return b;
}
// ---------- Stores you can walk into ----------
// A real room: four walls with a doorway and shop windows, a roof, lit shelves, a counter and a
// till. shops.js puts a clerk behind the counter and makes the shelves, till and cases usable.
export const STORES = [];
const storeGlass = new THREE.MeshStandardMaterial({ color: '#9fc4d8', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.6, side: THREE.DoubleSide, depthWrite: false });
const glowM = (c, k = 0.35) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.75 });
function buildStore(k, name, kind, o) {
  const cx = k.x, cz = k.z - 18, W = 14.4, D = 12, H = 4.6, T = 0.3, y0 = 0.25, fz = cz - D / 2, bz = cz + D / 2;
  const wm = mat(o.wall, { roughness: 0.85 }), inner = glowM(o.inner || '#e6dcc6', 0.07);
  const wall = (w, h, d, x, y, z, m = wm, col = true) => { box(w, h, d, '', x, y, z, { mat: m }); if (col) colliders.add({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h: y + h }); };
  wall(W, H, T, cx, y0, bz - T / 2); wall(T, H, D, cx - W / 2 + T / 2, y0, cz); wall(T, H, D, cx + W / 2 - T / 2, y0, cz);
  // inner faces a lighter, lit colour so the room never reads as a dark box
  box(W - 0.7, H - 0.1, 0.02, '', cx, y0, bz - T - 0.02, { mat: inner, cast: false });
  for (const s of [-1, 1]) box(0.02, H - 0.1, D - 0.7, '', cx + s * (W / 2 - T - 0.02), y0, cz, { mat: inner, cast: false });
  const DW = 2.4, side = (W - DW) / 2;
  for (const s of [-1, 1]) {
    const x = cx + s * (DW / 2 + side / 2);
    wall(side, 0.9, T, x, y0, fz + T / 2, wm, false); wall(side, H - 2.9, T, x, y0 + 2.9, fz + T / 2, wm, false);
    wall(0.35, 2, T, cx + s * (W / 2 - 0.17), y0 + 0.9, fz + T / 2, wm, false); wall(0.25, 2, T, cx + s * (DW / 2 + 0.12), y0 + 0.9, fz + T / 2, wm, false);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(side - 0.6, 2), storeGlass); g.position.set(x, y0 + 1.9, fz + T / 2); scene.add(g);
    colliders.add({ x0: x - side / 2, x1: x + side / 2, z0: fz, z1: fz + T, h: y0 + H });
  }
  wall(DW, H - 2.75, T, cx, y0 + 2.75, fz + T / 2, wm, false);
  box(W + 0.8, 0.35, D + 0.8, o.roof || '#8b8478', cx, y0 + H, cz);
  box(W - 0.6, 0.04, D - 0.6, '', cx, y0 + H - 0.05, cz, { mat: glowM('#d8d4cc', 0.12), cast: false });
  // floor tiles, ceiling light panels, a door frame and a mat
  const tiles = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#7d786e'; c.fillRect(0, 0, w, h); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { c.fillStyle = (i + j) % 2 ? o.tile || '#d9d0bc' : '#b3a990'; c.fillRect(i * 64 + 2, j * 64 + 2, 60, 60); } }, { repeat: [W / 1.6, D / 1.6] });
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.6, D - 0.6), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.4, emissive: '#ffffff', emissiveMap: tiles, emissiveIntensity: 0.04 }));
  fl.rotation.x = -Math.PI / 2; fl.position.set(cx, y0 + 0.012, cz); fl.receiveShadow = true; scene.add(fl);
  const lamp = new THREE.MeshBasicMaterial({ color: '#fff6e0' }); glowMats.push({ m: lamp, base: [1, 0.96, 0.88], day: 0.9, night: 1.3 });
  for (const lx of [-3.6, 0, 3.6]) for (const lz of [-2.5, 2]) box(1.6, 0.05, 0.5, '', cx + lx, y0 + H - 0.12, cz + lz, { mat: lamp, cast: false });
  for (const s of [-1, 1]) box(0.12, 2.75, 0.4, '#2a2a2a', cx + s * (DW / 2 + 0.02), y0, fz + T / 2);
  box(2, 0.02, 1.1, '#4a2f22', cx, y0, fz - 0.7, { cast: false });
  // sign and awning over the door
  const aw = new THREE.MeshStandardMaterial({ map: canvasTex(256, 64, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? o.aw1 : o.aw2; c.fillRect(i * 32, 0, 32, h); } }), roughness: 0.8, side: THREE.DoubleSide });
  const awn = new THREE.Mesh(new THREE.BoxGeometry(W - 1.5, 0.1, 1.8), aw); awn.position.set(cx, y0 + 3.05, fz - 0.85); awn.rotation.x = 0.25; awn.castShadow = true; scene.add(awn);
  const sm = new THREE.MeshStandardMaterial({ map: signTex(name, { bg: o.bg, fg: o.fg, border: o.fg }), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0 });
  sm.emissiveMap = sm.map; billMats.push(sm);
  plane(9, 1.25, sm, cx, y0 + 3.95, fz - 0.02, Math.PI);
  // the counter and till, back left; the clerk stands behind it facing the door
  const st = { name, kind, cx, cz, fz, bz, W, D, y0, shelves: [], cases: [], door: { x: cx, z: fz - 1.4 } };
  const ctrX = cx - 3.6, ctrZ = cz + 2.6;
  box(4.2, 1.02, 0.9, o.counter || '#6b4a32', ctrX, y0, ctrZ, { col: true }); box(4.3, 0.06, 1, '#2b2b2b', ctrX, y0 + 1.02, ctrZ);
  box(0.9, 1.02, 2.2, o.counter || '#6b4a32', ctrX + 2.55, y0, ctrZ + 0.7, { col: true });
  box(0.5, 0.22, 0.4, '#1d1d1f', ctrX + 0.6, y0 + 1.08, ctrZ); box(0.42, 0.28, 0.04, '', ctrX + 0.6, y0 + 1.3, ctrZ + 0.12, { mat: glowM('#3fd07a', 0.9), cast: false, ry: 0.3 });
  st.register = { x: ctrX + 0.6, z: ctrZ - 0.9 }; st.clerkPos = { x: ctrX, z: ctrZ + 1.1, h: Math.PI };
  box(3.4, 2.1, 0.45, '#4b3a2c', ctrX, y0, bz - T - 0.3, { col: true }); // shelf of cigarettes and cards behind the till, coloured packs
  const packs = []; for (let i = 0; i < 18; i++) for (let r = 0; r < 3; r++) packs.push(tint(new THREE.BoxGeometry(0.15, 0.22, 0.1).translate(ctrX - 1.5 + i * 0.175, y0 + 0.95 + r * 0.42, bz - T - 0.55), pick(['#d93a2b', '#f2d03b', '#2a6fb8', '#f4efe4', '#3a8a4a'], R)));
  const pm = new THREE.Mesh(mergeGeometries(packs), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#222', emissiveIntensity: 0.4 })); scene.add(pm);
  const prod = (x0, z0, len, rows, along) => { // a shelving unit full of products
    const g = [];
    for (let r = 0; r < rows; r++) for (let i = 0; i < Math.floor(len / 0.28); i++) {
      const w = 0.16 + R() * 0.1, hh = 0.18 + R() * 0.2, off = -len / 2 + 0.14 + i * 0.28;
      for (const sd of [-1, 1]) g.push(tint(new THREE.BoxGeometry(along ? 0.24 : w, hh, along ? w : 0.24).translate(x0 + (along ? sd * 0.27 : off), y0 + 0.2 + r * 0.48 + hh / 2, z0 + (along ? off : sd * 0.27)), pick(o.goods, R)));
    }
    const m = new THREE.Mesh(mergeGeometries(g), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: '#1a1a1a', emissiveIntensity: 0.4 })); m.castShadow = true; scene.add(m);
    return m;
  };
  if (kind === 'gold') {
    // glass display cases of gold, with velvet inside
    const gold = new THREE.MeshStandardMaterial({ color: '#e8b84a', metalness: 1, roughness: 0.25, emissive: '#5a3c08', emissiveIntensity: 0.6 });
    for (const [x, z] of [[-0.2, -2.6], [3.4, -2.6], [-0.2, 0.2], [3.4, 0.2]]) {
      const X = cx + x, Z = cz + z;
      box(2.6, 0.85, 1, '#3a2418', X, y0, Z, { col: true }); box(2.5, 0.04, 0.9, '#5a1424', X, y0 + 0.85, Z, { cast: false });
      const gl = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.38, 1), storeGlass); gl.position.set(X, y0 + 1.06, Z); scene.add(gl);
      const it = []; for (let i = 0; i < 6; i++) { const gx = X - 1 + i * 0.4; it.push(i % 2 ? new THREE.TorusGeometry(0.08, 0.025, 8, 16).rotateX(-1.2).translate(gx, y0 + 0.93, Z + (R() - 0.5) * 0.4) : new THREE.BoxGeometry(0.16, 0.05, 0.1).translate(gx, y0 + 0.9, Z + (R() - 0.5) * 0.4)); }
      const items = new THREE.Mesh(mergeGeometries(it), gold); scene.add(items);
      st.cases.push({ x: X, z: Z, glass: gl, items, value: 120 + Math.floor(R() * 120) });
    }
    box(0.8, 1.6, 0.8, '#2b2d31', cx + 6.2, y0, cz + 4.6, { col: true }); // a safe
  } else {
    // aisles of shelving with goods both sides, and a lit drinks fridge along the right wall
    const aisles = kind === 'tech' ? [[0.6, -1.2]] : [[0.4, -1.4], [3.2, -1.4]];
    for (const [x, z] of aisles) {
      box(0.1, 1.75, 4.4, o.shelf || '#c9c3b6', cx + x, y0, cz + z);
      colliders.add({ x0: cx + x - 0.5, x1: cx + x + 0.5, z0: cz + z - 2.25, z1: cz + z + 2.25, h: y0 + 1.75 });
      for (let r = 0; r < 4; r++) box(0.95, 0.04, 4.5, '#8f897c', cx + x, y0 + 0.16 + r * 0.48, cz + z, { cast: false });
      for (const e of [-1, 1]) box(0.95, 1.8, 0.06, o.shelf || '#c9c3b6', cx + x, y0, cz + z + e * 2.22);
      prod(cx + x, cz + z, 4.2, 3, true);
      st.shelves.push({ x: cx + x - 0.75, z: cz + z }, { x: cx + x + 0.75, z: cz + z });
    }
    const fx = cx + W / 2 - T - 0.5;
    box(0.9, 2.2, 5.5, '#c8ccd0', fx, y0, cz - 0.5, { col: true });
    box(0.04, 1.9, 5.2, '', fx - 0.47, y0 + 0.15, cz - 0.5, { mat: glowM(o.fridge || '#bfe6ff', 0.9), cast: false });
    const bottles = []; for (let r = 0; r < 4; r++) for (let i = 0; i < 16; i++) bottles.push(tint(new THREE.CylinderGeometry(0.04, 0.045, 0.24, 6).translate(fx - 0.6, y0 + 0.4 + r * 0.45, cz - 3 + i * 0.32), pick(['#d93a2b', '#2a6fb8', '#f2d03b', '#3a8a4a', '#e8e8e8', '#6b3fa0'], R)));
    scene.add(new THREE.Mesh(mergeGeometries(bottles), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: '#333', emissiveIntensity: 0.6 })));
    st.shelves.push({ x: fx - 1, z: cz - 0.5, fridge: true });
    if (kind === 'tech') { // phones on a display table
      box(3, 0.9, 1.2, '#f4f4f4', cx + 3.4, y0, cz - 2.4, { col: true });
      const ph = []; for (let i = 0; i < 6; i++) ph.push(new THREE.BoxGeometry(0.08, 0.16, 0.012).rotateX(-0.5).translate(cx + 2.2 + i * 0.48, y0 + 1, cz - 2.4));
      const phones = new THREE.Mesh(mergeGeometries(ph), glowM('#2a3a5a', 0.8)); scene.add(phones);
      st.cases.push({ x: cx + 3.4, z: cz - 2.4, items: phones, value: 90, open: true });
    }
  }
  mapData.landmarks.push({ x: cx, z: fz, label: name.split(' ')[0], c: '#4aa3ff' });
  STORES.push(st);
}
function buildCasino(k) {
  box(58, 0.06, 58, '#2a1a20', k.x, 0.25, k.z, { cast: false });
  const pod = box(46, 12, 38, '#1c1418', k.x, 0.25, k.z - 5, { col: true });
  pod.material = mat('#1c1418', { roughness: 0.4, metalness: 0.3 });
  const t = addB('dark', k.x, k.z - 7, 30, 24, 84, '#2a1d27', 12.25);
  const gold = new THREE.MeshBasicMaterial({ color: '#ffcf6b' }); glowMats.push({ m: gold, base: [1, 0.81, 0.42], day: 0.6, night: 2.6 });
  const top = 12.25 + t.h;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.5, t.h, 0.5, '', k.x + sx * (t.w / 2 + 0.1), 12.25, k.z - 7 + sz * (t.d / 2 + 0.1), { mat: gold, cast: false });
  box(t.w + 2, 3, t.d + 2, '#140d12', k.x, top, k.z - 7);
  const mag = new THREE.MeshBasicMaterial({ color: '#ff2d75' }); glowMats.push({ m: mag, base: [1, 0.18, 0.46], day: 0.8, night: 3 });
  box(t.w + 2.2, 0.4, t.d + 2.2, '', k.x, top + 3, k.z - 7, { mat: mag, cast: false });
  box(46.4, 0.4, 38.4, '', k.x, 12.1, k.z - 5, { mat: mag, cast: false });
  // signs
  plane(5.5, 30, neonMat('VELVET', '#ff2d75', true), k.x, 32, k.z - 7 + t.d / 2 + 0.25, 0);
  plane(18, 3.8, neonMat('VELVET CASINO', '#ffd23f'), k.x, 9.3, k.z + 14.1, 0);
  // canopy + carpet
  const can = box(18, 0.7, 7, '#120b10', k.x, 5.2, k.z + 17.5);
  const under = new THREE.MeshBasicMaterial({ color: '#ffe2a8' }); glowMats.push({ m: under, base: [1, 0.88, 0.66], day: 0.5, night: 2 });
  const u = new THREE.Mesh(new THREE.PlaneGeometry(17, 6.4), under); u.rotation.x = Math.PI / 2; u.position.set(k.x, 5.18, k.z + 17.5); scene.add(u);
  cyl(0.3, 0.3, 5, '', k.x - 8, 0.25, k.z + 20.6, { mat: gold, seg: 10, col: true });
  cyl(0.3, 0.3, 5, '', k.x + 8, 0.25, k.z + 20.6, { mat: gold, seg: 10, col: true });
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(4, 14), mat('#8e0f22', { roughness: 0.9 })); carpet.rotation.x = -Math.PI / 2; carpet.position.set(k.x, 0.32, k.z + 22); carpet.receiveShadow = true; scene.add(carpet);
  // searchlights
  const slMat = new THREE.MeshBasicMaterial({ color: '#ffd9f0', transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, map: beamTex() });
  for (const sx of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(k.x + sx * 12, top + 3.4, k.z - 7);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4, 0.4, 220, 16, 1, true).translate(0, 110, 0), slMat);
    g.add(beam); scene.add(g); searchLights.push({ g, ph: sx, m: slMat });
  }
  mapData.landmarks.push({ x: k.x, z: k.z, label: 'Casino', c: '#ff2d75' });
}
function buildGarage(k) {
  const b = addB('warehouse', k.x - 8, k.z, 36, 24, 12, '#5d6a72');
  const fx = b.x - b.w / 2 - 0.06;
  const door = new THREE.MeshStandardMaterial({ map: canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#8b9196'; c.fillRect(0, 0, w, h); c.fillStyle = '#6c7378'; for (let i = 0; i < 16; i++) c.fillRect(0, i * 8, w, 3); }), roughness: 0.6, metalness: 0.4 });
  plane(9, 6.5, door, fx, 3.5, k.z, -Math.PI / 2);
  const sm = new THREE.MeshStandardMaterial({ map: signTex("RAMI'S AUTO", { bg: '#151515', fg: '#ff3b3b', border: '#ff3b3b' }), emissive: '#ffffff', emissiveIntensity: 0 });
  sm.emissiveMap = sm.map; billMats.push(sm);
  plane(10, 1.9, sm, fx - 0.02, 8.6, k.z, -Math.PI / 2);
  for (let i = 0; i < 4; i++) cyl(0.35, 0.35, 1, i % 2 ? '#2f5f8f' : '#a33a2a', fx - 1.5, 0.25, k.z + 7 + i * 0.8, { seg: 10 });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) containerStack(k.x + 18, k.z - 16 + i * 8 + j * 0, 0, 1 + ((i + j) % 3));
  mapData.landmarks.push({ x: k.x, z: k.z, label: 'Garage', c: '#ff3b3b' });
}
function buildCrane(x, z) {
  const c = mat('#d9a21b', { roughness: 0.55, metalness: 0.4 });
  for (const [dx, dz] of [[-4, -5], [4, -5], [-4, 5], [4, 5]]) box(0.7, 22, 0.7, '', x + dx, 0, z + dz, { mat: c, col: true });
  box(9, 1.2, 11, '', x, 22, z, { mat: c });
  box(44, 1.4, 1.6, '', x + 14, 24, z, { mat: c });
  box(5, 3, 3, '#6d6d6d', x - 7, 22.5, z);
  box(2.5, 2.5, 3, '#e0e0e0', x + 1, 25.4, z);
}
function buildShip(x, z, color) {
  box(26, 9, 120, color, x, -3, z, {});
  box(22, 0.4, 116, '#5a5a5a', x, 6, z);
  box(18, 12, 14, '#efefef', x, 6, z + 46);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) for (let l = 0; l < 1 + ((i + j) % 3); l++)
    containers.push({ x: x - 6 + j * 6, y: 6.4 + l * 2.6, z: z - 40 + i * 12, ry: Math.PI / 2, color: pick(['#b5442e', '#2f6f9f', '#d39b2a', '#3d8b5a', '#c7c7c7'], R) });
}
function beamTex() {
  return canvasTex(8, 256, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,1)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
}
let _water;
function waterMat() {
  if (!_water) {
    waterNormal = waterNormalTex();
    _water = new THREE.MeshStandardMaterial({ color: '#1b4e66', roughness: 0.08, metalness: 0.1, normalMap: waterNormal, normalScale: new THREE.Vector2(0.5, 0.5) });
  }
  return _water;
}

// ---------- Instancing ----------
// Big instanced sets are split into map tiles so the renderer can skip tiles that are
// off screen or lost in the fog, instead of drawing the whole city every frame.
const chunks = [];
const TILE = 360;
function inst(geo, material, items, f, o = {}) {
  if (!items.length) return null;
  const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  if (o.chunk !== false && items.length > 60 && items.length * tris > 40000 && items[0].x !== undefined) {
    const groups = new Map();
    for (const it of items) { const k = Math.floor(it.x / TILE) + ',' + Math.floor(it.z / TILE); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    let first = null;
    for (const list of groups.values()) { const m = inst1(geo, material, list, f, o); first = first || m; }
    return first;
  }
  return inst1(geo, material, items, f, o);
}
function inst1(geo, material, items, f, o) {
  const m = new THREE.InstancedMesh(geo, material, items.length);
  const d = new THREE.Object3D(), c = new THREE.Color();
  items.forEach((it, i) => {
    d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1);
    f(d, it); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
    if (o.track) { it._m = m; it._i = i; } else if (o.trackDoor) { it._dm = m; it._di = i; it._dmat = d.matrix.clone(); }
    if (o.color) { c.set(it.color || '#ffffff'); m.setColorAt(i, c); }
  });
  m.castShadow = o.cast !== false; m.receiveShadow = o.recv !== false;
  m.computeBoundingSphere(); scene.add(m);
  if (o.far !== false) chunks.push({ m, s: m.boundingSphere });
  return m;
}
function buildBuildings() {
  for (const style in B) {
    const all = B[style]; if (!all.length) continue;
    const material = buildingMaterial(SID[style]), tiles = new Map();
    for (const b of all) { const k = Math.floor(b.x / 360) + ',' + Math.floor(b.z / 360); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(b); }
    for (const list of tiles.values()) {
      const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const aB = new Float32Array(list.length * 4);
      list.forEach((b, i) => aB.set([b.x, b.z, b.w, b.d], i * 4));
      geo.setAttribute('aBld', new THREE.InstancedBufferAttribute(aB, 4));
      inst(geo, material, list, (d, b) => { d.position.set(b.x, b.y0, b.z); d.scale.set(b.w, b.h, b.d); }, { color: true, chunk: false, track: true });
    }
  }
  // a door on the street side of every building you can walk into (it opens up as you come close)
  for (const style in B) for (const b of B[style]) if (b.col) Interiors.register(b);
  const doorT = canvasTex(64, 96, (c, w, h) => { c.fillStyle = '#2a211c'; c.fillRect(0, 0, w, h); c.fillStyle = '#4a3a2e'; c.fillRect(4, 4, w / 2 - 6, h - 8); c.fillRect(w / 2 + 2, 4, w / 2 - 6, h - 8); c.fillStyle = 'rgba(160,200,220,.35)'; c.fillRect(8, 10, w / 2 - 14, 34); c.fillRect(w / 2 + 6, 10, w / 2 - 14, 34); c.fillStyle = '#c9a24a'; c.fillRect(w / 2 - 5, h / 2, 3, 8); c.fillRect(w / 2 + 2, h / 2, 3, 8); });
  inst(new THREE.PlaneGeometry(3.0, 3.15).translate(0, 1.575, 0), new THREE.MeshStandardMaterial({ map: doorT, roughness: 0.7 }), Interiors.doors, (d, b) => { const o = b.door; d.position.set(o.o[0] + o.out[0] * 0.04, 0.25, o.o[1] + o.out[1] * 0.04); d.rotation.y = o.rot + Math.PI; }, { trackDoor: true, chunk: false });
  // pitched roofs
  const tri = new THREE.Shape(); tri.moveTo(-0.5, 0); tri.lineTo(0.5, 0); tri.lineTo(0, 1); tri.lineTo(-0.5, 0);
  const rg = new THREE.ExtrudeGeometry(tri, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2);
  inst(rg, mat('#ffffff', { roughness: 0.85 }), roofs, (d, r) => { d.position.set(r.x, r.y, r.z); if (r.rot) { d.rotation.y = Math.PI / 2; d.scale.set(r.d, r.h, r.w); } else d.scale.set(r.w, r.h, r.d); }, { color: true });
  inst(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mat('#9a9a96'), roofBoxes, (d, r) => { d.position.set(r.x, r.y, r.z); d.scale.set(r.sx, r.sy, r.sz); });
  inst(new THREE.CylinderGeometry(0.7, 0.7, 1.4, 10).translate(0, 0.7, 0), mat('#ffffff', { roughness: 0.6 }), tanks, (d, r) => d.position.set(r.x, r.y, r.z), { color: true });
  // containers
  const ctex = canvasTex(128, 64, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 32; i++) c.fillRect(i * 4, 0, 2, h); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, 0, w, 3); c.fillRect(0, h - 3, w, 3); });
  inst(new THREE.BoxGeometry(6.06, 2.58, 2.44).translate(0, 1.29, 0), new THREE.MeshStandardMaterial({ map: ctex, roughness: 0.7, metalness: 0.2 }), containers, (d, r) => { d.position.set(r.x, r.y, r.z); d.rotation.y = r.ry; }, { color: true });
}
function buildProps() {
  // palms
  // the trunk is ringed bark; each frond is a cut-out leaf texture folded along its rib and
  // drooping under its own weight
  const trunk = new THREE.CylinderGeometry(0.15, 0.26, 1, 9, 4, true).translate(0, 0.5, 0);
  { const p = trunk.attributes.position; for (let v = 0; v < p.count; v++) { const y = p.getY(v), k = 1 + 0.12 * Math.max(0, 1 - y * 6); p.setX(v, p.getX(v) * k); p.setZ(v, p.getZ(v) * k); } trunk.computeVertexNormals(); }
  const barkT = canvasTex(64, 256, (x, w, h) => {
    x.fillStyle = '#9a8060'; x.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 7 + Math.random() * 3) { x.fillStyle = `rgba(50,35,20,${0.3 + Math.random() * 0.25})`; x.fillRect(0, y, w, 2); x.fillStyle = 'rgba(255,240,210,.12)'; x.fillRect(0, y + 2, w, 1.5); }
    for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '40,30,20' : '230,210,180'},${Math.random() * 0.15})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1); }
  }, { repeat: [2, 6] });
  const frondT = canvasTex(128, 512, (x, w, h) => {
    x.clearRect(0, 0, w, h); x.lineCap = 'round';
    for (let y = 14; y < h - 6; y += 5) {
      const t = y / h, L = (w / 2 - 4) * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.95) + 6, g = 175 + Math.random() * 70;
      x.strokeStyle = `rgb(${g * 0.8},${g},${g * 0.55})`; x.lineWidth = 7 - t * 2.5;
      for (const sd of [-1, 1]) { x.beginPath(); x.moveTo(w / 2, y); x.quadraticCurveTo(w / 2 + sd * L * 0.5, y + 4, w / 2 + sd * L, y + 12 + L * 0.22); x.stroke(); }
    }
    x.strokeStyle = '#c9c98a'; x.lineWidth = 4; x.beginPath(); x.moveTo(w / 2, 0); x.lineTo(w / 2, h); x.stroke();
  });
  frondT.colorSpace = THREE.SRGBColorSpace;
  const leaves = [];
  for (let i = 0; i < 10; i++) {
    const L = 3.1 + (i % 3) * 0.35, g = new THREE.PlaneGeometry(1.5, L, 2, 5).translate(0, L / 2, 0);
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) { const t = p.getY(v) / L, x = p.getX(v); p.setZ(v, t * t * (1.5 + (i % 2) * 0.6) - Math.abs(x) * 0.35); }
    g.rotateX(Math.PI / 2 - 0.7 + (i % 3) * 0.25); g.rotateY((i / 10) * Math.PI * 2 + i * 0.37);
    leaves.push(g);
  }
  const crown = mergeGeometries(leaves); crown.computeVertexNormals();
  const tops = [];
  inst(trunk, new THREE.MeshStandardMaterial({ map: barkT, roughness: 0.95 }), palms, (d, p) => {
    const ax = (R() - 0.5) * 0.18, az = (R() - 0.5) * 0.18;
    d.position.set(p.x, groundY(p.x, p.z), p.z); d.rotation.set(ax, 0, az); d.scale.set(1, p.h, 1);
    const top = new THREE.Vector3(0, p.h, 0).applyEuler(new THREE.Euler(ax, 0, az)); tops.push({ x: p.x + top.x, y: d.position.y + top.y, z: p.z + top.z, color: pick(['#3f7d3a', '#4b8a3c', '#356f34', '#5b8f3e'], R) });
  });
  inst(crown, new THREE.MeshStandardMaterial({ color: '#ffffff', map: frondT, alphaTest: 0.35, roughness: 0.75, side: THREE.DoubleSide }), tops, (d, t) => { d.position.set(t.x, t.y, t.z); d.rotation.y = R() * 6.28; d.scale.setScalar(0.9 + R() * 0.3); }, { color: true });
  // round trees
  trees.forEach((t) => (t.color = pick(['#5b8f3e', '#4a7f39', '#6c9a45', '#3f7036', '#7a9a3f'], R)));
  // a trunk that forks into two limbs, and a canopy of several overlapping, noise-bumped
  // clumps: lighter where the sun hits the top, darker and bluer underneath
  const tg = mergeGeometries([
    new THREE.CylinderGeometry(0.14, 0.27, 1, 8, 1, true).translate(0, 0.5, 0),
    new THREE.CylinderGeometry(0.06, 0.12, 0.75, 6, 1, true).translate(0, 0.37, 0).rotateZ(0.6).translate(0.02, 0.72, 0),
    new THREE.CylinderGeometry(0.06, 0.12, 0.7, 6, 1, true).translate(0, 0.35, 0).rotateZ(-0.55).rotateY(1.9).translate(-0.02, 0.66, 0),
  ]);
  inst(tg, mat('#6b5236', { roughness: 0.95 }), trees, (d, t) => { d.position.set(t.x, groundY(t.x, t.z), t.z); d.scale.set(t.s, 2.6 * t.s, t.s); });
  // There are thousands of trees, so each clump is a cheap low-poly ball; round sphere normals
  // (not the faceted ones) make it shade as smoothly as a dense one.
  const clumps = [[0, 0.05, 0, 0.8], [0.52, -0.12, 0.2, 0.6], [-0.48, -0.08, 0.22, 0.58], [0.05, -0.1, -0.55, 0.6], [-0.1, 0.38, -0.1, 0.52]];
  const cg = mergeGeometries(clumps.map(([cx, cy, cz, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, nr = g.attributes.normal, c = new Float32Array(p.count * 3), q = new THREE.Vector3();
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v), n = Math.sin(x * 9.1 + z * 3.3) * Math.sin(y * 8.3 + x * 2.1) * Math.sin(z * 7.7 + y * 4.9);
      const k = 1 + 0.1 * n; p.setXYZ(v, x * k + cx, y * k * 0.88 + cy, z * k + cz);
      q.set(x, y + r * 0.25, z).normalize(); nr.setXYZ(v, q.x, q.y, q.z);
      const up = (y / r) * 0.5 + 0.5, b = 0.55 + 0.5 * up + 0.08 * n;
      c[v * 3] = b * 0.95; c[v * 3 + 1] = b; c[v * 3 + 2] = b * (1.05 - 0.15 * up);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  }));
  const leafT = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { const v = 120 + Math.random() * 135; x.fillStyle = `rgba(${v},${v},${v},0.8)`; x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 1 + Math.random() * 1.6, Math.random() * 3, 0, 6.28); x.fill(); } }, { repeat: [3, 3] });
  inst(cg, new THREE.MeshStandardMaterial({ color: '#ffffff', map: leafT, vertexColors: true, roughness: 0.85 }), trees, (d, t) => { d.position.set(t.x, groundY(t.x, t.z) + 3.5 * t.s, t.z); d.scale.set(2.5 * t.s, 2.3 * t.s, 2.5 * t.s); d.rotation.y = R() * 6; }, { color: true });
  // street lamps
  const lg = mergeGeometries([new THREE.CylinderGeometry(0.08, 0.12, 7, 6, 1, true).translate(0, 3.5, 0), new THREE.BoxGeometry(0.08, 0.08, 1.9).translate(0, 6.95, 0.9), new THREE.BoxGeometry(0.5, 0.16, 0.32).translate(0, 6.88, 1.75)]);
  const place = (d, p) => { d.position.set(p.x, 0.25, p.z); d.rotation.y = p.ry; };
  inst(lg, mat('#3a3d42', { roughness: 0.5, metalness: 0.6 }), lamps, place);
  lampGlowMat = new THREE.MeshBasicMaterial({ color: '#ffd59a' });
  inst(new THREE.BoxGeometry(0.42, 0.05, 0.26).translate(0, 6.78, 1.75), lampGlowMat, lamps, place, { cast: false });
  poolMat = new THREE.MeshBasicMaterial({ color: '#ffc27a', map: radialTex(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  poolMesh = inst(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), poolMat, lamps, (d, p) => d.position.set(p.x + Math.sin(p.ry) * 2.6, 0.04, p.z + Math.cos(p.ry) * 2.6), { cast: false, recv: false });
  // road markings
  inst(new THREE.PlaneGeometry(3, 0.22).rotateX(-Math.PI / 2), mat('#e8d27a', { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), dashes, (d, p) => { d.position.set(p.x, 0.02, p.z); d.rotation.y = p.r; }, { cast: false });
  inst(new THREE.PlaneGeometry(3.2, 0.75).rotateX(-Math.PI / 2), mat('#e9e6df', { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), stripes, (d, p) => { d.position.set(p.x, 0.021, p.z); d.rotation.y = p.r; }, { cast: false });
}
function genMarkings() {
  for (let j = 0; j <= N; j++) for (let i = 0; i < N; i++) for (let x = roadPos(i) + 12; x < roadPos(i + 1) - 12; x += 6) dashes.push({ x: x + 1.5, z: roadPos(j), r: 0 });
  for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) for (let z = roadPos(j) + 12; z < roadPos(j + 1) - 12; z += 6) dashes.push({ x: roadPos(i), z: z + 1.5, r: Math.PI / 2 });
  const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) for (const [fx, fz] of D) {
    const ni = i + fx, nj = j + fz; if (ni < 0 || ni > N || nj < 0 || nj > N) continue;
    const cx = roadPos(i) + fx * 10.2, cz = roadPos(j) + fz * 10.2;
    for (let s = -6.4; s <= 6.41; s += 1.6) stripes.push({ x: cx + -fz * s, z: cz + fx * s, r: fx ? 0 : Math.PI / 2 });
  }
}
// ---------- Ground surfaces: asphalt, paving, kerbs ----------
// A height canvas turned into a normal map, so grout lines and stones catch the low sun.
function normalFromHeight(src, strength = 2) {
  const w = src.width, h = src.height, s = src.getContext('2d').getImageData(0, 0, w, h).data;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), out = x.createImageData(w, h), o = out.data;
  const H = (px, py) => s[(((py + h) % h) * w + ((px + w) % w)) * 4] / 255;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const dx = (H(px - 1, py) - H(px + 1, py)) * strength, dy = (H(px, py - 1) - H(px, py + 1)) * strength, l = Math.hypot(dx, dy, 1), i = (py * w + px) * 4;
    o[i] = (dx / l * 0.5 + 0.5) * 255; o[i + 1] = (dy / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  x.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}
function speckle(x, w, h, n, a, smin = 0.6, smax = 2.2) {
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * a; x.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    const s = smin + Math.random() * (smax - smin); x.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}
// asphalt: dark binder with grey and pale aggregate stones of several sizes
function asphaltTex() {
  return canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#47474a'; x.fillRect(0, 0, w, h);
    speckle(x, w, h, 26000, 0.22, 0.6, 1.8); speckle(x, w, h, 5000, 0.3, 1.5, 3.2);
    for (let i = 0; i < 1400; i++) { const g = 120 + Math.random() * 90; x.fillStyle = `rgba(${g},${g},${g - 6},${0.18 + Math.random() * 0.3})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 0.6 + Math.random() * 1.4, 0, 6.28); x.fill(); }
  }, { repeat: [195, 195] });
}
// paving slabs (each 1 m) or old-quarter bricks, with a matching normal map
function paverTex(base, grout, bricks) {
  const W = 512, c = document.createElement('canvas'), hc = document.createElement('canvas'); c.width = c.height = hc.width = hc.height = W;
  const x = c.getContext('2d'), y = hc.getContext('2d'), col = new THREE.Color(base);
  x.fillStyle = base; x.fillRect(0, 0, W, W); y.fillStyle = '#fff'; y.fillRect(0, 0, W, W);
  const rows = bricks ? 16 : 4, cols = bricks ? 8 : 4, rh = W / rows, cw = W / cols;
  for (let r = 0; r < rows; r++) for (let k = -1; k < cols; k++) {
    const off = bricks && r % 2 ? cw / 2 : 0, px = k * cw + off, py = r * rh, v = 0.9 + Math.random() * 0.18;
    x.fillStyle = `rgb(${Math.min(255, col.r * 255 * v)},${Math.min(255, col.g * 255 * v)},${Math.min(255, col.b * 255 * v)})`;
    x.fillRect(px + 2, py + 2, cw - 4, rh - 4);
    // worn, slightly domed slab tops
    const g = y.createRadialGradient(px + cw / 2, py + rh / 2, 2, px + cw / 2, py + rh / 2, Math.max(cw, rh) * 0.7);
    g.addColorStop(0, '#fff'); g.addColorStop(1, '#d8d8d8'); y.fillStyle = g; y.fillRect(px + 2, py + 2, cw - 4, rh - 4);
  }
  // grout lines
  x.strokeStyle = grout; y.strokeStyle = '#000'; x.lineWidth = 3; y.lineWidth = 3.5;
  for (let r = 0; r <= rows; r++) for (const ctx of [x, y]) { ctx.beginPath(); ctx.moveTo(0, r * rh); ctx.lineTo(W, r * rh); ctx.stroke(); }
  for (let r = 0; r < rows; r++) for (let k = 0; k <= cols; k++) { const off = bricks && r % 2 ? cw / 2 : 0; for (const ctx of [x, y]) { ctx.beginPath(); ctx.moveTo(k * cw + off, r * rh); ctx.lineTo(k * cw + off, (r + 1) * rh); ctx.stroke(); } }
  speckle(x, W, W, 14000, 0.12, 0.6, 2);
  // stains and the odd dark spot of old gum
  for (let i = 0; i < 26; i++) { const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); const px = Math.random() * W, py = Math.random() * W, r = 6 + Math.random() * 30; x.fillStyle = `rgba(40,30,20,${0.04 + Math.random() * 0.07})`; x.beginPath(); x.ellipse(px, py, r, r * (0.5 + Math.random() * 0.5), Math.random() * 3, 0, 6.28); x.fill(); }
  for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(30,30,30,0.35)'; x.beginPath(); x.arc(Math.random() * W, Math.random() * W, 1 + Math.random() * 2.2, 0, 6.28); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const n = normalFromHeight(hc, 3); n.repeat.set(16, 16);
  return { map: t, normal: n };
}
// kerb faces: pale concrete with a dirty line where it meets the road
function kerbTex() {
  return canvasTex(256, 32, (x, w, h) => {
    x.fillStyle = '#b8b4ab'; x.fillRect(0, 0, w, h);
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(0.2, 'rgba(255,255,255,0)'); g.addColorStop(0.75, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(30,25,20,0.55)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    speckle(x, w, h, 1600, 0.2, 0.6, 1.6);
    x.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < 4; i++) x.fillRect(i * 64, 0, 1.5, h);
  }, { repeat: [16, 1] });
}
// Soft contact shadows on the ground around every building, wall and container: their
// footprints drawn blurred into one map that covers the whole city.
let aoTex = null; const AO_X0 = -HALF - 30, AO_SIZE = HALF * 2 + 60;
function buildAOMap() {
  // the footprints are drawn sharp onto one canvas, then that canvas is blurred once onto
  // the map (a filter on every rectangle would blur thousands of times)
  const S = 2048, c = document.createElement('canvas'), f = document.createElement('canvas'); c.width = c.height = f.width = f.height = S;
  const x = c.getContext('2d'), y = f.getContext('2d'), k = S / AO_SIZE;
  y.fillStyle = '#000';
  for (const b of colliders.all) if (b.h > 0.6 && b.x1 - b.x0 < 300 && b.z1 - b.z0 < 300) y.fillRect((b.x0 - AO_X0) * k, (b.z0 - AO_X0) * k, (b.x1 - b.x0) * k, (b.z1 - b.z0) * k);
  x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
  x.globalAlpha = 0.5; x.filter = 'blur(4px)'; x.drawImage(f, 0, 0);
  x.globalAlpha = 0.45; x.filter = 'blur(1.2px)'; x.drawImage(f, 0, 0);
  x.globalAlpha = 1; x.filter = 'none';
  aoTex = new THREE.CanvasTexture(c); aoTex.colorSpace = THREE.NoColorSpace; aoTex.minFilter = THREE.LinearFilter; aoTex.generateMipmaps = false;
}
const GROUND_GLSL = `
  float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 gh2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
  float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y); }
  float gfbm(vec2 p){ return 0.57 * gn(p) + 0.29 * gn(p * 2.07) + 0.14 * gn(p * 4.3); }
  // distance to the nearest cell edge of a jittered grid: a web of cracks
  float gcrack(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), r = g + gh2(i + g) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    return sqrt(d2) - sqrt(d1); }`;
// kind 0 = road, 1 = paving, 2 = grass
function groundShader(m, kind) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAO = { value: aoTex }; sh.uniforms.uAOr = { value: new THREE.Vector3(AO_X0, AO_X0, AO_SIZE) }; sh.uniforms.uWet = G.uni.uWet; sh.uniforms.uDetail = G.uni.uDetail;
    sh.vertexShader = 'varying vec3 vGW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 gw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        gw = instanceMatrix * gw;
      #endif
      vGW = (modelMatrix * gw).xyz;`);
    sh.fragmentShader = `#define GKIND ${kind}\nuniform sampler2D uAO; uniform vec3 uAOr; uniform float uWet; uniform float uDetail; varying vec3 vGW;\n${GROUND_GLSL}\n` + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 wp = vGW.xz; float gLane = 0.0, gPud = 0.0, gpx = length(fwidth(vGW)), gfine = 1.0 - smoothstep(0.05, 0.2, gpx);
        float gAO = texture2D(uAO, (wp - uAOr.xy) / uAOr.z).r;
        diffuseColor.rgb *= 0.86 + 0.28 * (0.65 * gn(wp * 0.045) + 0.35 * gn(wp * 0.1));
        #if GKIND == 0
          vec2 gm = mod(wp + ${HALF.toFixed(1)}, ${CELL.toFixed(1)}); vec2 dc = min(gm, ${CELL.toFixed(1)} - gm);
          float onA = step(dc.x, 8.0) * step(9.0, dc.y), onB = step(dc.y, 8.0) * step(9.0, dc.x), dd = onA * dc.x + onB * dc.y;
          // darker, polished tyre tracks in each lane, and grime along the gutters
          gLane = (onA + onB) * (exp(-pow((dd - 3.2) / 0.34, 2.0)) + exp(-pow((dd - 4.8) / 0.34, 2.0))) * (0.6 + 0.4 * gn(wp * 0.3));
          diffuseColor.rgb *= 1.0 - 0.2 * gLane;
          diffuseColor.rgb *= 1.0 - 0.16 * (onA + onB) * smoothstep(6.2, 7.9, dd);
          if (uDetail > 0.5) {
          // patched repairs and oil stains
          vec2 pc = floor(wp / vec2(6.0, 3.5)), pf = fract(wp / vec2(6.0, 3.5)); float pr = gh(pc + 7.0);
          float inP = step(0.9, pr) * step(0.1, pf.x) * step(pf.x, 0.9) * step(0.14, pf.y) * step(pf.y, 0.86);
          diffuseColor.rgb *= mix(1.0, pr > 0.95 ? 0.8 : 1.1, inP);
          diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(0.78, 0.9, gn(wp * 0.7 + 11.0)) * (onA + onB);
          // cracks where the surface is old
          // (the crack web and puddles are only worked out where they can show)
          float ckM = smoothstep(0.56, 0.7, 0.65 * gn(wp * 0.021 + 3.0) + 0.35 * gn(wp * 0.05 + 7.0));
          ckM *= gfine;
          if (ckM > 0.001) diffuseColor.rgb *= 1.0 - 0.38 * ckM * smoothstep(0.035, 0.0, gcrack(wp * 0.23) + 0.03 * gn(wp * 3.0));
          }
          if (uWet > 0.01) { gPud = smoothstep(0.6, 0.68, gfbm(wp * 0.09 + 5.0)) * uWet; diffuseColor.rgb *= 1.0 - 0.3 * gPud; }
        #elif GKIND == 2
          diffuseColor.rgb *= mix(vec3(0.82, 0.78, 0.6), vec3(1.05, 1.08, 1.0), smoothstep(0.3, 0.7, gfbm(wp * 0.12)));
        #endif
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - 0.14 * gLane, 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.03, gPud);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= mix(0.3, 1.0, gAO); reflectedLight.directDiffuse *= mix(0.72, 1.0, gAO); reflectedLight.indirectSpecular *= mix(0.4, 1.0, gAO);`);
  };
  m.customProgramCacheKey = () => 'ground' + kind;
  return m;
}
function buildGround() {
  const sandT = canvasTex(256, 256, (x, w, h) => noiseFill(x, w, h, '#d6bf93', 0.1, 9000), { repeat: [600, 1000] });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4504, 8000), new THREE.MeshStandardMaterial({ map: sandT, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(SEA_X - 2252, -0.03, 0); ground.receiveShadow = true; scene.add(ground);
  buildAOMap();
  G.asphalt = groundShader(new THREE.MeshStandardMaterial({ map: asphaltTex(), roughness: 0.92, metalness: 0 }), 0);
  const as = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 18, HALF * 2 + 18), G.asphalt);
  as.rotation.x = -Math.PI / 2; as.position.y = 0; as.receiveShadow = true; scene.add(as);
  const quay = new THREE.Mesh(new THREE.PlaneGeometry(SEA_X - HALF - 9, HALF * 2 + 18), mat('#9b968c', { roughness: 0.9 }));
  quay.rotation.x = -Math.PI / 2; quay.position.set((HALF + 9 + SEA_X) / 2, 0.005, 0); quay.receiveShadow = true; scene.add(quay);
  box(2.5, 2.4, HALF * 2 + 200, '#8c877d', SEA_X + 1.2, -2.38, 0, { cast: false });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 8000), waterMat());
  sea.rotation.x = -Math.PI / 2; sea.position.set(SEA_X + 2000, -0.9, 0); sea.receiveShadow = true; scene.add(sea);
  waterNormal.repeat.set(220, 440);
  // sidewalks
  const sg = new THREE.BoxGeometry(CELL - ROAD, 0.25, CELL - ROAD).translate(0, 0.125, 0);
  const place = (d, p) => d.position.set(p.x, 0, p.z);
  // box faces: +x, -x, top, bottom, +z, -z. The sides are kerb stones, the top is paving
  const kerb = groundShader(new THREE.MeshStandardMaterial({ map: kerbTex(), roughness: 0.85 }), 1);
  const pave = (t, k = 1) => { const m = groundShader(new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.88 }), k); return [kerb, kerb, m, m, kerb, kerb]; };
  inst(sg, pave(paverTex('#bcb7ad', 'rgba(60,55,50,.55)', false)), walks.con, place, { cast: false });
  inst(sg, pave(paverTex('#d6bf96', 'rgba(110,80,45,.6)', true)), walks.sand, place, { cast: false });
  const grassT = canvasTex(512, 512, (x, w, h) => { noiseFill(x, w, h, '#6a9446', 0.2, 30000); for (let i = 0; i < 9000; i++) { const g = 90 + Math.random() * 70; x.strokeStyle = `rgba(${g * 0.55},${g},${g * 0.35},0.5)`; const px = Math.random() * w, py = Math.random() * h; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (Math.random() - 0.5) * 3, py - 2 - Math.random() * 4); x.stroke(); } }, { repeat: [14, 14] });
  inst(sg, [kerb, kerb, groundShader(new THREE.MeshStandardMaterial({ map: grassT, roughness: 1 }), 2), kerb, kerb, kerb], walks.grass, place, { cast: false });
  // world bounds
  colliders.add({ x0: SEA_X, x1: 3000, z0: -3000, z1: 3000, h: -1 });
  const EDGE = HALF + 160;
  colliders.add({ x0: -3000, x1: -EDGE, z0: -3000, z1: 3000, h: -1 });
  colliders.add({ x0: -3000, x1: 3000, z0: -3000, z1: -EDGE, h: -1 });
  colliders.add({ x0: -3000, x1: 3000, z0: EDGE, z1: 3000, h: -1 });
  // distant mountains and dunes
  const mts = [];
  for (let i = 0; i < 46; i++) {
    const a = Math.PI * 0.55 + (i / 46) * Math.PI * 1.9 + (R() - 0.5) * 0.1;
    const r = HALF + 1260 + R() * 900;
    mts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 260 + R() * 380, h: 120 + R() * 260 });
  }
  const mtMat = new THREE.MeshBasicMaterial({ color: '#b89a78', fog: false });
  G.mountainMat = mtMat;
  inst(new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0), mtMat, mts, (d, m) => { d.position.set(m.x, -5, m.z); d.scale.set(m.s, m.h, m.s); d.rotation.y = R() * 6; }, { cast: false, recv: false });
  const dunes = [];
  for (let i = 0; i < 110; i++) {
    const x = -(HALF + 620) + R() * (HALF * 2 + 690), z = -(HALF + 620) + R() * (HALF * 2 + 1240);
    if (Math.abs(x) < HALF + 180 && Math.abs(z) < HALF + 180) continue;
    dunes.push({ x, z, s: 30 + R() * 70 });
  }
  inst(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ map: sandT, color: '#e6cf9f', roughness: 1 }), dunes, (d, m) => { d.position.set(m.x, -1, m.z); d.scale.set(m.s, m.s * 0.12, m.s * 0.8); d.rotation.y = R() * 6; }, { cast: false });
}
function buildBillboards() {
  const spots = billboardSpots.slice(0, ADS.length);
  spots.forEach((b, i) => {
    const [t, s] = ADS[i];
    const m = new THREE.MeshStandardMaterial({ map: signTex(t, readable({ sub: s, bg: pick(['#f2efe6', '#13202b', '#7a1020', '#1b4d3e'], R), fg: pick(['#d61f36', '#f6d77a', '#ffffff'], R), w: 1024, h: 420 }, '#d61f36')), roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0 });
    m.emissiveMap = m.map; billMats.push(m);
    const ry = R() < 0.5 ? 0 : Math.PI;
    const y = b.h + 2.2;
    box(0.3, 2.2, 0.3, '#333', b.x - 4, b.h, b.z); box(0.3, 2.2, 0.3, '#333', b.x + 4, b.h, b.z);
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.9), m); bm.position.set(b.x, y + 2.45, b.z + (ry ? -0.2 : 0.2)); bm.rotation.y = ry; scene.add(bm);
    box(12.3, 5.2, 0.3, '#222', b.x, y - 0.15, b.z);
  });
}

// ---------- Generate everything ----------
const K = (bx, bz) => bx + OX + ',' + (bz + OZ);
const CUSTOM = {
  [K(1, 7)]: { whole: true, build: buildMosque },
  [K(9, 7)]: { whole: true, build: buildCasino },
  [K(11, 2)]: { whole: true, build: buildGarage },
  [K(2, 8)]: { skip: (i, j) => i === 1 && j === 0, build: (k) => buildShop(k, 'PARACHA GROCERY', { wall: '#eddcb6', aw1: '#c8302e', aw2: '#f4efe4', bg: '#1f5f4a', fg: '#f6d77a', crates: [[-3.5, '#f08a24'], [-1.8, '#6aa83a'], [1.8, '#d93a2b'], [3.5, '#f2d03b']] }) },
  [K(2, 9)]: { skip: (i, j) => i === 1 && j === 0, build: (k) => buildStore(k, 'QUICK MART 24/7', 'mart', { wall: '#e4ddd0', aw1: '#1f6fd1', aw2: '#f4f4f4', bg: '#1f6fd1', fg: '#ffffff', counter: '#7a2f24', goods: ['#d93a2b', '#f2d03b', '#2a6fb8', '#f08a24', '#3a8a4a', '#f4efe4', '#8a2b6a'] }) },
  [K(0, 10)]: { skip: (i, j) => i === 1 && j === 0, build: (k) => buildStore(k, 'GOLD SOUQ JEWELLERS', 'gold', { wall: '#d8c3a0', aw1: '#5a1424', aw2: '#e8b84a', bg: '#1a1410', fg: '#e8b84a', counter: '#3a2418', inner: '#efe2c6', tile: '#f2ead6' }) },
  [K(3, 7)]: { skip: (i, j) => i === 1 && j === 0, build: (k) => buildStore(k, 'PHONE PLUS', 'tech', { wall: '#d6dbe0', aw1: '#e0322a', aw2: '#ffffff', bg: '#e0322a', fg: '#ffffff', counter: '#2b2d31', shelf: '#f4f4f4', goods: ['#1d1d1f', '#e8e8e8', '#2a6fb8', '#d93a2b', '#9aa3ab'], fridge: '#e6f2ff' }) },
  [K(3, 10)]: { skip: (i, j) => i === 1 && j === 0, build: (k) => buildShop(k, "KARIM'S BAKERY", { wall: '#e6cfa3', aw1: '#6b3f22', aw2: '#efe2c4', bg: '#5a3418', fg: '#fbe6b8', crates: [[-3, '#d9a35a'], [3, '#c98a3e']] }) },
};

export function buildWorld(sc, progress) {
  scene = sc;
  for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) {
    const d = district(bx, bz), k = bc(bx, bz), cust = CUSTOM[bx + ',' + bz];
    (d === 'park' ? walks.grass : d === 'old' ? walks.sand : walks.con).push(k);
    const site = SITE_AT[bx + ',' + bz];
    if (site) { Interiors.build(site, k, scene); streetProps(bx, bz, k, d); mapData.landmarks.push({ x: site.center.x, z: site.center.z, label: site.name.split(' ')[0], c: '#e0b04a' }); continue; }
    if (d === 'park') { genPark(bx, bz, k); streetProps(bx, bz, k, d); continue; }
    if (cust && cust.whole) { customing = true; cust.build(k); customing = false; streetProps(bx, bz, k, d); continue; }
    if (d === 'old') genOld(k, cust && cust.skip);
    else if (d === 'downtown') genDowntown(k);
    else if (d === 'mid') genMid(k);
    else if (d === 'suburb') genSuburb(k);
    else if (d === 'strip') genStrip(k);
    else if (d === 'docks') genDocks(k);
    else genIndustrial(k);
    if (cust && cust.build) { customing = true; cust.build(k); customing = false; }
    streetProps(bx, bz, k, d);
  }
  progress && progress(0.45, 'Raising the towers…');
  for (const z of [-660, -500, -420, -260, -100]) buildCrane(SEA_X - 7, z);
  buildShip(SEA_X + 40, -300, '#7a2b2b');
  buildShip(SEA_X + 70, -60, '#24506e');
  buildShip(SEA_X + 55, -560, '#2f5a3a');
  genMarkings();
  buildGround();
  buildBuildings();
  buildProps();
  buildBillboards();
  initSky();
  registerStatics();
  progress && progress(0.7, 'Painting the sky…');
}
// every fixed prop in the city gets a world-space bounding sphere, so props lost in the fog
// or too small to see (a few pixels) can be skipped each frame
const statics = [];
const HIDE = 30;
function registerStatics() {
  const inChunks = new Set(chunks.map((c) => c.m));
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || inChunks.has(o) || o.frustumCulled === false) return;
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    const sp = g.boundingSphere.clone().applyMatrix4(o.matrixWorld);
    if (sp.radius > 400) return; // sky, ground, sea and mountains are always drawn
    statics.push({ o, x: sp.center.x, y: sp.center.y, z: sp.center.z, r: sp.radius, on: true });
  });
}

// ---------- Sky, light, phases ----------
export const PHASES = {
  noon: { clock: '12:40', el: 62, az: 35, lel: 62, laz: 35, sun: '#fff1d8', si: 2.7, hs: '#bcd6ff', hg: '#b89a74', hi: 0.95, fog: '#cdd6da', fn: 200, ff: 1300, top: '#3c7ccc', hor: '#d2e2ec', bot: '#c8b48f', cloud: '#ffffff', night: 0, stars: 0, exp: 0.92, rain: 0, mt: '#b6a48a' },
  afternoon: { clock: '16:10', el: 30, az: 250, lel: 32, laz: 250, sun: '#ffe0b4', si: 2.6, hs: '#c6d4ef', hg: '#a8835c', hi: 0.9, fog: '#e2d2b6', fn: 180, ff: 1200, top: '#4a7cc4', hor: '#f2d9b4', bot: '#b89870', cloud: '#fff2e0', night: 0, stars: 0, exp: 0.95, rain: 0, mt: '#c2a07c' },
  sunset: { clock: '18:25', el: 5, az: 262, lel: 12, laz: 262, sun: '#ff8c4a', si: 2.4, hs: '#ffb38a', hg: '#5a3d2e', hi: 0.75, fog: '#d48868', fn: 140, ff: 1000, top: '#2c3f7a', hor: '#ff8f5a', bot: '#7a4a3a', cloud: '#ffa070', night: 0.4, stars: 0, exp: 1.0, rain: 0, mt: '#9a5a4a' },
  dusk: { clock: '19:50', el: -6, az: 268, lel: 28, laz: 255, sun: '#8a7cff', si: 0.7, hs: '#5c5c9e', hg: '#2a2030', hi: 0.65, fog: '#3b2f4f', fn: 100, ff: 850, top: '#141a40', hor: '#8a4a66', bot: '#2a2030', cloud: '#6a4a6a', night: 0.85, stars: 0.4, exp: 1.1, rain: 0, mt: '#3d2e48' },
  night: { clock: '23:15', el: -30, az: 120, lel: 50, laz: 130, sun: '#a8b8ff', si: 0.45, hs: '#3a4470', hg: '#151020', hi: 0.55, fog: '#140f22', fn: 80, ff: 720, top: '#03040c', hor: '#1d1236', bot: '#0a0810', cloud: '#1a1a2a', night: 1, stars: 1, exp: 1.2, rain: 0, mt: '#161226' },
  plague: { clock: '23:40', el: -30, az: 140, lel: 52, laz: 140, sun: '#c7b8ff', si: 0.85, hs: '#5a4a8a', hg: '#1c1426', hi: 0.85, fog: '#1d1230', fn: 70, ff: 620, top: '#07040f', hor: '#3a1650', bot: '#0c0812', cloud: '#22183a', night: 1, stars: 1, exp: 1.45, rain: 0, mt: '#1d1230' },
  plague2: { clock: '03:20', el: -30, az: 210, lel: 55, laz: 210, sun: '#ffb0c8', si: 0.75, hs: '#5a3050', hg: '#180a12', hi: 0.8, fog: '#2a0e22', fn: 55, ff: 520, top: '#0a0310', hor: '#4a1238', bot: '#0c0408', cloud: '#2a0e22', night: 1, stars: 0, exp: 1.45, rain: 1, mt: '#2a0e22' },
  midnight: { clock: '03:05', el: -30, az: 200, lel: 55, laz: 200, sun: '#ff9aa8', si: 0.35, hs: '#40283a', hg: '#100808', hi: 0.5, fog: '#1e0c14', fn: 40, ff: 480, top: '#060208', hor: '#2a0a16', bot: '#0a0406', cloud: '#1a0a10', night: 1, stars: 0, exp: 1.25, rain: 1, mt: '#1e0c14' },
  dawn: { clock: '05:30', el: 7, az: 95, lel: 14, laz: 95, sun: '#ffc29a', si: 1.9, hs: '#c0c8ee', hg: '#6a5a50', hi: 0.85, fog: '#d8b8b0', fn: 140, ff: 1000, top: '#4466aa', hor: '#ffc4a2', bot: '#8a7068', cloud: '#ffd6c0', night: 0.3, stars: 0.1, exp: 1.0, rain: 0, mt: '#b08a80' },
};
const CK = ['sun', 'hs', 'hg', 'fog', 'top', 'hor', 'bot', 'cloud', 'mt'];
const NK = ['el', 'si', 'hi', 'fn', 'ff', 'night', 'stars', 'exp', 'rain', 'lel'];
const AK = ['az', 'laz'];
export const Env = { phase: 'noon', cur: null, tgt: null, regen: [], sun: null, hemi: null };
let skyMat, sky, envScene, pmrem, envRT, rain;

function initSky() {
  skyMat = new THREE.ShaderMaterial({
    uniforms: { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uStars: { value: 0 }, uTime: G.uni.uTime },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uTop, uHor, uBot, uCloud, uSunCol, uSunDir; uniform float uStars, uTime; varying vec3 vDir;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * vn(p); p *= 2.03; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 col = mix(uHor, uTop, pow(max(y, 0.0), 0.55));
        col = mix(col, uBot, smoothstep(0.0, -0.2, y));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        float vis = smoothstep(-0.12, 0.04, uSunDir.y);
        col += uSunCol * (pow(sd, 1200.0) * 8.0 + pow(sd, 14.0) * 0.32 + pow(sd, 3.0) * 0.1) * vis;
        if (y > 0.0) {
          vec2 uv = d.xz / (y + 0.12) * 0.9 + vec2(uTime * 0.004, 0.0);
          float c = smoothstep(0.52, 0.82, fbm(uv)) * smoothstep(0.0, 0.25, y);
          col = mix(col, uCloud * (0.75 + 0.35 * pow(sd, 4.0)), c * 0.7);
          if (uStars > 0.0) { vec3 sp = floor(d * 280.0); float s = step(0.9972, fract(sin(dot(sp, vec3(12.9898, 78.233, 37.719))) * 43758.5453)); col += vec3(s) * uStars * smoothstep(0.05, 0.35, y) * (1.0 - c); }
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 32, 16), skyMat); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  Env.hemi = new THREE.HemisphereLight('#bcd6ff', '#b89a74', 1); scene.add(Env.hemi);
  const sun = new THREE.DirectionalLight('#fff1d8', 2.5);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 1; sc.far = 600;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
  scene.add(sun); scene.add(sun.target); Env.sun = sun;
  scene.fog = new THREE.Fog('#cdd6da', 200, 1300);
  Env.cur = {}; setPhase('noon', true);
}
export function setPhase(name, instant) {
  const p = PHASES[name]; if (!p) return;
  Env.phase = name; Env.tgt = p;
  if (instant || !Env.cur.sun) { for (const k of CK) Env.cur[k] = new THREE.Color(p[k]); for (const k of NK) Env.cur[k] = p[k]; for (const k of AK) Env.cur[k] = p[k]; }
  Env.regen = instant ? [0.05] : [0.4, 1.5, 3, 5.5];
  Env.age = 0;
}
const _c = new THREE.Color(), _v = new THREE.Vector3();
function dirFrom(el, az, out) { const e = (el * Math.PI) / 180, a = (az * Math.PI) / 180; return out.set(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)); }

const _sd = new THREE.Vector3(), _sr = new THREE.Vector3(), _su = new THREE.Vector3();
export function updateWorld(dt, focus, camera, renderer) {
  const c = Env.cur, t = Env.tgt, k = 1 - Math.exp(-dt * 0.9);
  for (const key of CK) c[key].lerp(_c.set(t[key]), k);
  for (const key of NK) c[key] = lerp(c[key], t[key], k);
  for (const key of AK) c[key] = c[key] + angDiff((c[key] * Math.PI) / 180, (t[key] * Math.PI) / 180) * (180 / Math.PI) * k;
  const sun = Env.sun;
  dirFrom(c.lel, c.laz, _v);
  // keep the shadow map steady: move it in whole shadow-texel steps along the light's own axes
  const sdir = _sd.copy(_v).normalize(), right = _sr.set(0, 1, 0).cross(sdir).normalize(), up = _su.copy(sdir).cross(right);
  const texel = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;
  const a = Math.round((focus.x * right.x + focus.z * right.z) / texel) * texel, b = Math.round((focus.x * up.x + focus.z * up.z) / texel) * texel;
  const d0 = focus.x * sdir.x + focus.z * sdir.z;
  const fx = right.x * a + up.x * b + sdir.x * d0, fy = right.y * a + up.y * b + sdir.y * d0, fz = right.z * a + up.z * b + sdir.z * d0;
  sun.position.set(fx + sdir.x * 300, fy + sdir.y * 300, fz + sdir.z * 300); sun.target.position.set(fx, fy, fz); sun.target.updateMatrixWorld();
  sun.color.copy(c.sun); sun.intensity = c.si;
  Env.hemi.color.copy(c.hs); Env.hemi.groundColor.copy(c.hg); Env.hemi.intensity = c.hi;
  scene.fog.color.copy(c.fog); scene.fog.near = c.fn; scene.fog.far = c.ff;
  // skip tiles that are completely inside the fog
  const cp = camera.position, farC = c.ff + 40;
  for (const ch of chunks) { const sp = ch.s.center; ch.m.visible = Math.hypot(sp.x - cp.x, sp.z - cp.z) - ch.s.radius < farC; }
  const pxK = 0.0022 * (camera.fov / 60);
  for (const st of statics) {
    const d = Math.hypot(st.x - cp.x, st.y - cp.y, st.z - cp.z), on = d - st.r < farC && st.r > d * pxK;
    if (on !== st.on) { st.on = on; if (on) st.o.layers.enable(0); else st.o.layers.disable(0); st.o.layers.enable(HIDE); }
  }
  skyMat.uniforms.uTop.value.copy(c.top); skyMat.uniforms.uHor.value.copy(c.hor); skyMat.uniforms.uBot.value.copy(c.bot); skyMat.uniforms.uCloud.value.copy(c.cloud);
  skyMat.uniforms.uSunCol.value.copy(c.sun); dirFrom(c.el, c.az, skyMat.uniforms.uSunDir.value); skyMat.uniforms.uStars.value = c.stars;
  sky.position.copy(camera.position);
  G.mountainMat.color.copy(c.mt);
  renderer.toneMappingExposure = c.exp;
  const night = c.night; G.uni.uNight.value = night; G.night = night;
  lampGlowMat.color.setRGB(1, 0.84, 0.6).multiplyScalar(0.4 + night * 3.2);
  poolMat.opacity = night * 0.55; poolMat.visible = night > 0.02;
  for (const m of neonMats) m.color.setScalar(0.9 + night * 2.6);
  for (const g of glowMats) g.m.color.setRGB(g.base[0], g.base[1], g.base[2]).multiplyScalar(lerp(g.day, g.night, night));
  for (const m of billMats) m.emissiveIntensity = night * 0.7;
  for (const s of searchLights) { s.g.rotation.z = Math.sin(G.t * 0.5 + s.ph) * 0.45; s.g.rotation.x = Math.cos(G.t * 0.37 + s.ph * 2) * 0.3; s.m.opacity = night * 0.16; s.m.visible = night > 0.02; }
  if (waterNormal) { waterNormal.offset.x = G.t * 0.004; waterNormal.offset.y = G.t * 0.0025; }
  G.asphalt.roughness = lerp(0.92, 0.32, c.rain); G.uni.uWet.value = c.rain;
  G.asphalt.color.setScalar(lerp(1, 0.7, c.rain));
  // environment reflections
  Env.age += dt;
  if (Env.regen.length && Env.age > Env.regen[0]) {
    Env.regen.shift();
    if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.04);
    if (envRT) envRT.dispose();
    envRT = rt; scene.environment = rt.texture;
  }
  updateRain(dt, camera, c.rain);
}
function updateRain(dt, camera, amt) {
  if (amt < 0.02) { if (rain) rain.visible = false; G.rainAmt = 0; return; }
  G.rainAmt = amt;
  const NUM = 3500;
  if (!rain) {
    const pos = new Float32Array(NUM * 6);
    for (let i = 0; i < NUM; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60; pos.set([x, y, z, x + 0.05, y - 0.9, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#a9b8d6', transparent: true, opacity: 0.4, fog: false }));
    rain.frustumCulled = false; scene.add(rain);
  }
  rain.visible = true; rain.material.opacity = 0.42 * amt;
  const p = rain.geometry.attributes.position.array, sp = 28 * dt;
  for (let i = 0; i < NUM; i++) {
    const o = i * 6; p[o + 1] -= sp; p[o + 4] -= sp;
    if (p[o + 1] < 0) { const x = (Math.random() - 0.5) * 60, z = (Math.random() - 0.5) * 60, y = 26 + Math.random() * 6; p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = x + 0.05; p[o + 4] = y - 0.9; p[o + 5] = z; }
  }
  rain.geometry.attributes.position.needsUpdate = true;
  rain.position.set(camera.position.x, camera.position.y - 14, camera.position.z);
}

// ---------- Mission markers ----------
let _beamTex;
export function makeMarker() {
  if (!_beamTex) _beamTex = beamTex();
  const g = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), ringMat);
  const beamMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', map: _beamTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), beamMat);
  // small markers (people to talk to) get a floating arrow instead of a beam, so the beam never hides the person
  const arrowMat = new THREE.MeshBasicMaterial({ color: '#ffd23f' });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.55, 4).rotateX(Math.PI), arrowMat);
  g.add(ring, beam, arrow); g.visible = false; scene.add(g);
  let r0 = 3;
  return {
    g, get visible() { return g.visible; },
    set(x, z, r, color, y) {
      r0 = r; g.position.set(x, (y === undefined ? groundY(x, z) : y) + 0.05, z); beam.scale.set(r * 0.7, 36, r * 0.7);
      ringMat.color.set(color).multiplyScalar(1.6); beamMat.color.set(color).multiplyScalar(1.4); arrowMat.color.set(color);
      const small = r < 2; beam.visible = !small; arrow.visible = small; beamMat.opacity = r > 5 ? 0.42 : 0.32;
      g.visible = true;
    },
    hide() { g.visible = false; },
    update() {
      if (!g.visible) return; const s = r0 * (1 + Math.sin(G.t * 4) * 0.06); ring.scale.set(s, 1, s); beam.rotation.y += 0.01;
      arrow.position.y = 2.75 + Math.sin(G.t * 3) * 0.12; arrow.rotation.y += 0.04;
    },
  };
}
