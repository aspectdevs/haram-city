import { Hideouts } from './hideouts.js';
import { G, THREE, hit, nextFrame, sleep } from './core.js';
import { buildWorld, updateWorld, setPhase, Env } from './world.js';
import { Actors } from './actors.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Story } from './story.js';
import { Stations } from './stations.js';
import { Fight } from './fight.js';
import { Police } from './police.js';
import { Settings } from './settings.js';
import { Menu } from './menu.js';
import { Shops } from './shops.js';
import { Radio, STATIONS, DHIKR } from './radio.js';
import { FX } from './fx.js';
import { Plane } from './plane.js';
import { Crew } from './crew.js';
import { Online } from './online.js';
import { Outbreak } from './outbreak.js';
import { People } from './people.js';
import { Truck } from './truck.js';
import { Fires } from './fires.js';
import { Interiors } from './interiors.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const lbar = document.querySelector('#lbar i');
function progress(f, t) { lbar.style.width = f * 100 + '%'; if (t) $('ltext').textContent = t; }

// Colour grade: the world loses colour and turns red as Yusuf's soul darkens
const Grade = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uVig: { value: 0.3 }, uGrain: { value: 0.02 }, uTime: { value: 0 }, uAb: { value: 0 }, uPulse: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uVig, uGrain, uTime, uAb, uPulse; uniform vec3 uTint; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5; vec3 c;
      if (uAb > 0.0) { c.r = texture2D(tDiffuse, vUv + d * uAb).r; c.g = texture2D(tDiffuse, vUv).g; c.b = texture2D(tDiffuse, vUv - d * uAb).b; }
      else c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat) * uTint;
      vec3 cc = clamp(c, 0.0, 1.0); c = mix(c, cc * cc * (3.0 - 2.0 * cc), 0.18);
      c *= mix(vec3(0.97, 1.0, 1.04), vec3(1.04, 1.0, 0.95), smoothstep(0.2, 0.8, l));
      c *= 1.0 - uVig * smoothstep(0.25, 0.85, length(d * vec2(1.25, 1.0)));
      c += (h(vUv * 1000.0 + uTime) - 0.5) * uGrain * (0.3 + l);
      c = mix(c, c * vec3(1.4, 0.35, 0.35) + vec3(0.05, 0.0, 0.0), uPulse * 0.5);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

let renderer, scene, camera, composer, bloom, grade, canvas, isTouch, titleA = 0, menuFrame = 0, introT = 0;
// when play starts, the camera glides from the title view down to the player instead of cutting
const blend = { t: 0, dur: 1.4, pos: new THREE.Vector3(), q: new THREE.Quaternion() };
function startBlend() { blend.t = blend.dur; blend.pos.copy(camera.position); blend.q.copy(camera.quaternion); }
const ease = (x) => x * x * (3 - 2 * x);
const titleFocus = new THREE.Vector3(-10, 0, 220);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
// three graphics tiers; inside a tier the render resolution also scales itself (resScale)
// so a busy moment drops a few pixels instead of frames
const TIERS = { high: { pr: 1.5, shadow: 2048, bloom: true }, medium: { pr: 1, shadow: 1024, bloom: true }, low: { pr: 1, shadow: 0, bloom: false } };
let resScale = 1;
function setRes() { const T = TIERS[G.quality] || TIERS.high; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, T.pr) * resScale); resize(); }
function applyQuality() {
  const T = TIERS[G.quality] || TIERS.high, sun = Env.sun;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, T.pr) * resScale);
  const sh = T.shadow > 0;
  if (sh && sun.shadow.mapSize.x !== T.shadow) { sun.shadow.mapSize.set(T.shadow, T.shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  renderer.shadowMap.enabled = sh; sun.castShadow = sh; bloom.enabled = T.bloom;
  G.uni.uDetail.value = G.quality === 'low' ? 0 : 1; // the low setting skips road cracks, patches and stains
  scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
  $('mGfx').textContent = 'GRAPHICS: ' + G.quality.toUpperCase();
  if (userGfx) try { localStorage.setItem('haramcity.gfx', G.quality); } catch (e) {}
  resize();
}
function openMenu() { if (G.mode !== 'play' || G.paused) return; G.paused = true; menuFrame = G.frame; $('menu').classList.remove('hide'); if (document.pointerLockElement) document.exitPointerLock(); }
function closeMenu() { G.paused = false; $('menu').classList.add('hide'); $('mapView').classList.add('hide'); canvas.focus(); }
function openMap() { G.paused = true; menuFrame = G.frame; $('menu').classList.add('hide'); HUD.drawBig(); $('mapView').classList.remove('hide'); if (document.pointerLockElement) document.exitPointerLock(); }
function lockPointer() { if (isTouch) return; try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }

function setupInput() {
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // mouse like most third-person games (GTA, Ghost of Tsushima): moving the mouse turns the camera, hold right
  // button to aim (or block with fists), left button shoots or punches. Either button captures the mouse.
  canvas.addEventListener('mousedown', (e) => { if (e.button === 2) G.mouse.rdown = true; else G.mouse.down = true; canvas.focus(); if (G.mode === 'play' && !G.paused && !G.lock && !document.pointerLockElement) lockPointer(); });
  addEventListener('mouseup', (e) => { if (e.button === 2) G.mouse.rdown = false; else G.mouse.down = false; });
  // not captured (yet): drag with either button to look
  addEventListener('mousemove', (e) => { if (isTouch) return; if (document.pointerLockElement === canvas || G.mouse.down || G.mouse.rdown) { G.mouse.dx += e.movementX || 0; G.mouse.dy += e.movementY || 0; } });
  canvas.addEventListener('click', () => { G.pressed.Click = true; });
  document.addEventListener('pointerlockchange', () => {
    const locked = !!document.pointerLockElement;
    if (!locked && G.wasLocked && G.mode === 'play' && !G.paused && !G.lock && !G.typing) openMenu();
    G.wasLocked = locked;
  });
  $('mResume').onclick = closeMenu;
  $('mMap').onclick = openMap;
  // the big map: hover shows coordinates, click pings that spot for the crew
  const bm = $('bigMap'), mapXY = (e) => { const r = bm.getBoundingClientRect(), W = HUD.mapWorld(); return { x: ((e.clientX - r.left) / r.width - 0.5) * W, z: ((e.clientY - r.top) / r.height - 0.5) * W }; };
  bm.addEventListener('mousemove', (e) => { const p = mapXY(e); $('mapXY').textContent = `X ${Math.round(p.x)} · Z ${Math.round(p.z)}`; });
  bm.addEventListener('click', (e) => { if (!G.crewMode) return; const p = mapXY(e); Crew.pingAt(p.x, p.z); HUD.drawBig(); });
  $('mGfx').onclick = () => { userGfx = true; resScale = 1; G.quality = { high: 'medium', medium: 'low', low: 'high' }[G.quality] || 'high'; G.settings.quality = G.quality; Settings.save(); applyQuality(); };
  $('mSnd').onclick = () => { Sound.init(); Sound.setMuted(!G.muted); $('mSnd').textContent = 'SOUND: ' + (G.muted ? 'OFF' : 'ON'); };
  $('mSet').onclick = () => Menu.openSettings();
  $('mTitle').onclick = () => { try { sessionStorage.setItem('haramcity.back', '1'); } catch (e) {} location.reload(); };
  $('mapView').onclick = closeMenu;
  // touch controls
  if (isTouch) {
    const joy = $('joy'), knob = joy.firstElementChild; let jid = null;
    const setJ = (e) => { const r = joy.getBoundingClientRect(); let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const d = Math.hypot(dx, dy), m = 50; if (d > m) { dx *= m / d; dy *= m / d; } G.joy.x = dx / m; G.joy.y = -dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`; };
    joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(jid); G.joy.on = true; setJ(e); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) setJ(e); });
    const end = () => { jid = null; G.joy.on = false; G.joy.x = G.joy.y = 0; knob.style.transform = ''; };
    joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
    let lid = null, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; lid = e.pointerId; lx = e.clientX; ly = e.clientY; });
    canvas.addEventListener('pointermove', (e) => { if (e.pointerId !== lid) return; G.look.dx += (e.clientX - lx) * 1.6; G.look.dy += (e.clientY - ly) * 1.6; lx = e.clientX; ly = e.clientY; });
    canvas.addEventListener('pointerup', (e) => { if (e.pointerId === lid) lid = null; });
    $('tE').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.KeyE = true; G.tbtn.use = true; });
    const tb = $('tB');
    tb.addEventListener('pointerdown', (e) => { e.preventDefault(); G.tbtn.run = G.tbtn.brake = true; });
    tb.addEventListener('pointerup', () => (G.tbtn.run = G.tbtn.brake = false));
    tb.addEventListener('pointercancel', () => (G.tbtn.run = G.tbtn.brake = false));
    $('tM').addEventListener('click', openMenu);
    $('tP').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.Punch = true; });
    $('tR').addEventListener('pointerdown', (e) => { e.preventDefault(); if (Player.car) G.radioNext(); });
    // hold-style buttons: set while the finger is down
    const hold = (id, down, up) => { const el = $(id); el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.classList.add('on'); down(); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { el.classList.remove('on'); up(); }); };
    hold('tJ', () => { G.pressed.Space = true; G.keys.Space = true; }, () => { G.keys.Space = false; });
    hold('tQ', () => { if (Player.plane) G.tbtn.dive = true; else G.pressed.KeyQ = true; }, () => { G.tbtn.dive = false; });
    hold('tL', () => { G.mouse.rdown = true; }, () => { G.mouse.rdown = false; });
    $('tK').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.KeyV = true; });
    $('tG').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.KeyG = true; });
    $('tV').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.Tab = true; });
    hold('tS', () => { G.pressed.Shoot = true; G.tbtn.shoot = true; }, () => { G.tbtn.shoot = false; });
    $('tW').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.Swap = true; });
    $('tRl').addEventListener('pointerdown', (e) => { e.preventDefault(); G.pressed.Reload = true; });
    $('tE').addEventListener('pointerup', () => { G.tbtn.use = false; }); $('tE').addEventListener('pointercancel', () => { G.tbtn.use = false; });
  }
}

// radio: R cycles stations while driving
let radioShow = 0, dhikrT = 0, dhikrI = 0, wasInCar = false;
G.radioNext = () => {
  Sound.init();
  Radio.set((Radio.st + 1) % STATIONS.length);
  const S = STATIONS[Radio.st];
  $('rName').textContent = S.name;
  $('rSub').textContent = S.songs && S.songs.length ? `${S.sub} · Now playing: ${S.songs[Math.floor(Math.random() * S.songs.length)]}` : (S.sub || 'Press R to turn it back on');
  radioShow = 4; dhikrT = 3.5;
};
let touchMode = '';
function updateTouchLabels() {
  if (!isTouch) return;
  const m = Player.plane ? 'plane' : Player.car ? 'car' : Player.rideCar ? 'ride' : 'foot';
  const mk = m + (G.outbreak ? 'o' : '') + (Player.rideCar ? 'r' : '');
  if (mk === touchMode) return; touchMode = mk;
  $('tJ').textContent = m === 'plane' ? 'UP' : m === 'car' ? 'BRAKE' : 'JUMP';
  $('tQ').textContent = m === 'plane' ? 'DOWN' : 'ROLL';
  for (const id of ['tK', 'tL', 'tG', 'tP']) $(id).style.display = m === 'foot' ? '' : 'none';
  for (const id of ['tS', 'tW', 'tRl']) $(id).style.display = G.outbreak && m !== 'plane' ? '' : 'none';
  if (G.outbreak) $('tG').style.display = 'none';
}
function updateRadioHud(dt) {
  updateTouchLabels();
  const inCar = !!(Player.car && G.mode === 'play');
  if (inCar && !wasInCar && Radio.st > 0) { $('rName').textContent = STATIONS[Radio.st].name; $('rSub').textContent = STATIONS[Radio.st].sub; radioShow = 2.5; }
  wasInCar = inCar;
  radioShow -= dt;
  if (inCar && Radio.st === 3 && radioShow <= 0) {
    dhikrT -= dt;
    if (dhikrT <= 0) { const [a, b] = DHIKR[dhikrI++ % DHIKR.length]; $('rName').textContent = a; $('rSub').textContent = `${b} · SALAH 99.1`; dhikrT = 7; }
    $('radio').classList.toggle('hide', dhikrT < 1 || G.lock); return;
  }
  $('radio').classList.toggle('hide', !(inCar && radioShow > 0) || G.lock);
}

// Crew Online: same city, no story missions; the crew mission runs instead
function startCrew(slot, resume) {
  Sound.init();
  $('online').classList.add('hide'); $('title').classList.add('hide');
  startBlend(); G.mode = 'play'; G.crewMode = true; G.focus = Player.pos; HUD.show(true);
  if (isTouch) { $('touch').classList.remove('hide'); document.body.classList.add('touch'); $('tC').classList.remove('hide'); }
  $('mRetry').textContent = 'SAVE & LEAVE CREW'; $('mRetry').onclick = () => { Crew.saveRun(false); setTimeout(() => { location.href = location.pathname + '?online'; }, 400); };
  $('mSave').classList.remove('hide'); $('mSave').onclick = () => { const r = Crew.saveRun(false); $('mSave').textContent = r ? 'PROGRESS SAVED' : 'NOTHING TO SAVE YET'; setTimeout(() => { $('mSave').textContent = 'SAVE PROGRESS'; }, 1800); };
  canvas.focus(); lockPointer();
  Crew.begin(slot, resume);
}


let last = performance.now(), perfT = 0, perfN = 0, perfSum = 0, userGfx = false;
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now;
  // Keep it smooth: every 2 seconds of play, nudge the render resolution, and if even the
  // lowest resolution is too slow, step down one graphics tier (only if the player hasn't chosen one)
  if (G.mode === 'play' && !G.paused && raw < 0.5 && !document.hidden) {
    perfT += raw; perfSum += raw; perfN++;
    if (perfT > 2) {
      const avg = perfSum / perfN; perfT = perfSum = perfN = 0;
      if (avg > 1 / 42 && resScale > 0.7) { resScale = Math.max(0.7, resScale - 0.1); setRes(); }
      else if (avg < 1 / 55 && resScale < 1) { resScale = Math.min(1, resScale + 0.05); setRes(); }
      else if (avg > 1 / 32 && resScale <= 0.7 && !userGfx && G.quality !== 'low') {
        G.quality = G.quality === 'high' ? 'medium' : 'low'; resScale = 1; applyQuality();
        HUD.toast(`Graphics set to ${G.quality} for smoother play. Change it in the pause menu.`, 'calm');
      }
    }
  }
  step(dt);
  composer.render();
}
function step(dt) {
  G.dt = dt; G.frame++;
  if (G.mode === 'play') {
    const mapOpen = !$('mapView').classList.contains('hide');
    if (hit('Escape', 'KeyP') && G.frame - menuFrame > 10) { if (G.paused) closeMenu(); else openMenu(); }
    else if (hit('KeyM', 'Tab') && !G.lock) { if (mapOpen) closeMenu(); else if (!G.paused) openMap(); }
    if (mapOpen && G.crewMode && G.frame % 10 === 0) HUD.drawBig();
  }
  if (G.mode === 'title') {
    G.t += dt;
    if (G.booting) Menu.update(dt);
    else {
      titleA += dt * 0.04; introT = Math.min(1, introT + dt / 4.5);
      const k = 1 - ease(introT), rad = 175 + 230 * k, hgt = 58 + 190 * k;
      camera.position.set(titleFocus.x + Math.cos(titleA - k * 0.6) * rad, hgt, titleFocus.z + Math.sin(titleA - k * 0.6) * rad);
      camera.lookAt(titleFocus.x, 12 - 10 * k, titleFocus.z);
    }
    Actors.update(dt); FX.update(dt);
  } else if (G.mode === 'play' && (!G.paused || G.crewMode)) {
    // online, the world keeps running while the pause menu is open
    G.t += dt;
    Player.update(dt); Plane.update(dt); Fight.update(dt); Actors.update(dt); Shops.update(dt); Story.update(dt); Stations.update(dt); Outbreak.update(dt); Crew.update(dt); if (G.crewMode) { Fires.update(dt); Interiors.update(Player.pos); } FX.update(dt); Player.updateCamera(dt);
    if (blend.t > 0) {
      blend.t = Math.max(0, blend.t - dt); const k = ease(blend.t / blend.dur);
      camera.position.lerp(blend.pos, k); camera.quaternion.slerp(blend.q, k);
    }
  }
  const near = G.mode === 'title' ? 1.5 : 0.2;
  if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  if (!G.paused) { G.uni.uTime.value = G.t; updateWorld(dt, G.focus, camera, renderer); }
  // rigged people last, after every pose for this frame is set
  People.update(G.paused && !G.crewMode ? 0 : dt);
  HUD.update(G.paused ? 0 : dt);
  Sound.update(dt);
  updateRadioHud(dt);
  const s = G.soulShown / 100, u = grade.uniforms;
  u.uSat.value = 1.12 - 0.5 * s; u.uTint.value.set(1 + 0.14 * s, 1 - 0.05 * s, 1 - 0.1 * s);
  u.uVig.value = 0.28 + 0.45 * s; u.uGrain.value = 0.015 + 0.05 * s; u.uAb.value = s > 0.8 ? (s - 0.8) * 0.02 : 0; u.uTime.value = G.t % 100;
  G.pulse = Math.max(0, (G.pulse || 0) - dt * 1.4); u.uPulse.value = G.pulse;
  const n = G.night || 0; bloom.strength = 0.22 + 0.7 * n; bloom.threshold = 1.7 - 0.8 * n;
  G.pressed = {}; G.mouse.dx = G.mouse.dy = 0; G.look.dx = G.look.dy = 0;
}

// ?debug&nogl pretends the computer has no WebGL, to check the help screen
if (/[?&]debug\b/.test(location.search) && /[?&]nogl\b/.test(location.search)) { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; }
async function boot() {
  try {
    progress(0.05, 'Starting the engine…');
    canvas = $('c');
    renderer = makeRenderer();
    isTouch = matchMedia('(pointer: coarse)').matches; G.touch = isTouch;
    G.quality = isTouch ? 'low' : 'high';
    try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); if (ext && /swiftshader|basic render|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))) G.quality = 'low'; } catch (e) {}
    try { const q = (G.settings && G.settings.quality) || localStorage.getItem('haramcity.gfx'); if (TIERS[q]) { G.quality = q; userGfx = true; } } catch (e) {}
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 7000);
    G.scene = scene; G.camera = camera; G.renderer = renderer;
    if (document.fonts) await Promise.race([document.fonts.load('40px Anton').then(() => document.fonts.ready), sleep(2500)]).catch(() => {});
    progress(0.15, 'Laying out the streets…'); await nextFrame();
    buildWorld(scene, progress); await nextFrame();
    Actors.init(scene); Fight.init(scene); Player.init(scene); HUD.init(); Story.init(scene); FX.init(scene); Plane.init(scene); Outbreak.init(scene); Crew.init(scene); Police.init(scene); Shops.init(scene); Hideouts.init(scene); Stations.init(scene); Truck.init(scene); Fires.init(scene); G.outbreakApi = Outbreak;
    G.lockPointer = lockPointer; G.sound = Sound; G.toastCar = (m) => HUD.toast(m, 'good');
    Online.init({ startCrew, back: () => $('title').classList.remove('hide') });
    G.focus = titleFocus; Actors.respawnAll(titleFocus);
    progress(0.7, 'Dressing the people…'); await People.load();
    progress(0.85, 'Waking up the city…'); await nextFrame();
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.55, 1.4); composer.addPass(bloom);
    grade = new ShaderPass(Grade); composer.addPass(grade);
    composer.addPass(new OutputPass());
    applyQuality(); addEventListener('resize', resize);
    setupInput();
    setPhase('sunset', true);
    G.mode = 'title';
    camera.position.set(titleFocus.x + 175, 58, titleFocus.z); camera.lookAt(titleFocus.x, 12, titleFocus.z);
    updateWorld(0.016, G.focus, camera, renderer);
    // compile every shader now (hidden pools included: markers, rain, tracers) so the
    // first gunshot, rainstorm or marker later never stutters while a shader compiles
    { const hidden = []; scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } }); renderer.compile(scene, camera); for (const o of hidden) o.visible = false; }
    progress(1, 'Ready');
    $('bOnline').onclick = () => { Sound.init(); Online.open(); };
    Menu.init({
      story: Story,
      applyQuality: (q) => { userGfx = true; resScale = 1; G.quality = q; applyQuality(); },
      // where the title screen's orbit camera sits once it has settled
      titleCam: () => ({ pos: new THREE.Vector3(titleFocus.x + Math.cos(titleA + 0.5) * 175, 58, titleFocus.z + Math.sin(titleA + 0.5) * 175), look: new THREE.Vector3(titleFocus.x, 12, titleFocus.z) }),
    });
    for (let i = 0; i < 3; i++) { step(1 / 60); composer.render(); await nextFrame(); }
    $('loading').classList.add('out'); setTimeout(() => $('loading').classList.add('hide'), 900);
    const showTitle = () => { titleA += 0.5; introT = 1; $('title').classList.remove('hide'); $('title').classList.add('intro'); };
    // a short intro on every launch. Browsers only allow sound after a key or click, so it opens
    // on "press any key" and the music starts with the first frame of the intro.
    // Test pages (?debug, ?silent) and invite links go straight to the menu.
    const qs0 = new URLSearchParams(location.search);
    // coming back from a game (Quit to title reloads the page) skips the intro: it is only for opening the site
    let back = false; try { back = sessionStorage.getItem('haramcity.back') === '1'; sessionStorage.removeItem('haramcity.back'); } catch (e) {}
    if (/[?&](debug|silent)\b/.test(location.search) || qs0.has('join') || qs0.has('online') || back) {
      introT = back ? 1 : 0; $('title').classList.remove('hide'); $('title').classList.add('intro');
      // the menu music comes in with the first key or click, if the browser held it back
      if (back) { const wake = () => { removeEventListener('pointerdown', wake, true); removeEventListener('keydown', wake, true); Sound.init(); Sound.ctx && Sound.ctx.resume && Sound.ctx.resume().catch(() => {}); }; addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true); Sound.init(); }
    }
    else Menu.boot(showTitle);
    const qs = new URLSearchParams(location.search), jc = qs.get('join');
    if (jc || qs.has('online')) Online.open(jc ? jc.toUpperCase().slice(0, 5) : '');
    requestAnimationFrame(loop);
  } catch (e) {
    console.error(e);
    if (e && e.noGL) return glHelp();
    $('ltext').textContent = 'Haram City could not start: ' + (e && e.message ? e.message : e);
  }
}

// Some computers refuse the fast GPU settings (old drivers, blocklisted graphics, battery saver, remote desktops).
// Try gentler settings one by one, each on a fresh canvas, before giving up.
let glWhy = '';
function makeRenderer() {
  const tries = [
    { powerPreference: 'high-performance' },
    {},
    { powerPreference: 'low-power' },
    { powerPreference: 'default', failIfMajorPerformanceCaveat: false, depth: true, stencil: false, precision: 'mediump' },
  ];
  let last;
  for (const t of tries) {
    canvas.addEventListener('webglcontextcreationerror', (ev) => { if (ev.statusMessage) glWhy = ev.statusMessage; }, { once: true });
    try {
      const r = new THREE.WebGLRenderer({ canvas, antialias: false, ...t });
      if (r.getContext()) return r;
    } catch (e) {
      last = e;
      const fresh = canvas.cloneNode(false); canvas.replaceWith(fresh); canvas = fresh; // a canvas that failed once can stay broken
    }
  }
  const err = new Error((last && last.message) || 'WebGL is not available'); err.noGL = true; throw err;
}
function glHelp() {
  const el = $('ltext'); $('lbar') && ($('lbar').style.display = 'none');
  el.style.maxWidth = '560px'; el.style.textAlign = 'left'; el.style.lineHeight = '1.5';
  el.innerHTML = '<b>Your browser blocked 3D graphics (WebGL), so the game can\'t start.</b> A VPN doesn\'t cause this. Try these, in order:' +
    '<ol style="margin:10px 0 0 18px;padding:0">' +
    '<li><b>Turn on graphics acceleration.</b> Chrome / Edge: Settings &rarr; System &rarr; turn on <i>Use graphics acceleration when available</i>, then press Relaunch. Firefox: Settings &rarr; Performance &rarr; untick <i>Use recommended</i> and tick <i>Use hardware acceleration</i>.</li>' +
    '<li><b>Fully close the browser and open it again</b> (too many tabs or a crashed GPU can do this).</li>' +
    '<li><b>Try another browser</b>: Chrome, Edge or Firefox, up to date.</li>' +
    '<li><b>Update the graphics driver</b> (Windows Update &rarr; Optional updates, or the NVIDIA / AMD / Intel app).</li>' +
    '<li><b>Your graphics card may be on the browser\'s blocklist</b> (common even with acceleration on). Open <b>chrome://flags/#ignore-gpu-blocklist</b> (or edge://flags/#ignore-gpu-blocklist), set <i>Override software rendering list</i> to <b>Enabled</b>, then Relaunch.</li>' +
    '<li>On a school or work computer, 3D graphics may be blocked by the admin.</li></ol>' +
    (glWhy ? '<p style="margin-top:10px;font-size:12px;opacity:.75">Browser says: <code style="user-select:all">' + glWhy.replace(/[<>&]/g, '') + '</code></p>' : '') +
    '<p style="margin-top:6px;font-size:12px;opacity:.75">Browser: <code style="user-select:all">' + navigator.userAgent.replace(/[<>&]/g, '') + '</code></p>' +
    '<p style="margin-top:10px;opacity:.75">To check: open <b>chrome://gpu</b> (or edge://gpu). WebGL should say <i>Hardware accelerated</i>.</p>' +
    '<button id="glRetry" style="margin-top:12px;padding:8px 18px;font:inherit;cursor:pointer">Try again</button>';
  $('glRetry').onclick = () => location.reload();
}

if (/[?&]debug\b/.test(location.search)) window.HC = { G, Player, Story, HUD, Actors, Env, setPhase, Plane, Fight, FX, Crew, Online, startCrew, step: (dt, n = 1) => { for (let i = 0; i < n; i++) step(dt); }, render: () => composer.render() };
boot();
