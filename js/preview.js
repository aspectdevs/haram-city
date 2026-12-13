import { G, THREE } from './core.js';
import { makeHuman, LOOKS } from './actors.js';
import { People } from './people.js';

// ---------- Character preview for the crew lobby ----------
// One small renderer draws your character turning on a little stage, and renders a
// head-and-shoulders portrait of every skin once (cached as images for the player slots).
let renderer, scene, cam, stage, human, look = null, raf = 0, last = 0, spin = 0.5, drag = null, canvas = null;
const portraits = {};

function setup(cv) {
  if (renderer) return;
  canvas = cv;
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
  scene.add(new THREE.HemisphereLight('#ffe9d2', '#3a2230', 1.2));
  const key = new THREE.DirectionalLight('#fff1dc', 2.4); key.position.set(2, 3, 3); scene.add(key);
  const rim = new THREE.DirectionalLight('#f2c14e', 2.2); rim.position.set(-3, 2, -2.5); scene.add(rim);
  const rim2 = new THREE.DirectionalLight('#6a8cff', 1.2); rim2.position.set(3, 1.5, -3); scene.add(rim2);
  // a round stage with a soft glow
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 8, 64, 64, 64); g.addColorStop(0, 'rgba(242,193,78,.55)'); g.addColorStop(0.6, 'rgba(242,193,78,.12)'); g.addColorStop(1, 'rgba(242,193,78,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  glow.position.y = 0.005; scene.add(glow);
  stage = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.06, 40), new THREE.MeshStandardMaterial({ color: '#2a1c22', roughness: 0.5, metalness: 0.3 }));
  stage.position.y = -0.03; scene.add(stage);
  // drag to turn the character
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, s: spin }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (drag) spin = drag.s + (e.clientX - drag.x) * 0.012; });
  const up = () => { drag = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
}
function disposeHuman(h) { if (!h) return; scene.remove(h.root); People.release(h); h.root.traverse((o) => { if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose(); }); }
function size(w, h) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }

export const Preview = {
  // portraits for every skin (head and shoulders), made once
  portrait(k) {
    if (portraits[k]) return portraits[k];
    if (!renderer) return '';
    const h = makeHuman(LOOKS[k] || LOOKS.yusuf1); scene.add(h.root); h.root.rotation.y = 0.35; h.anim(0, 0.016); People.solo(h, 0.5);
    const keepHuman = human; if (keepHuman) keepHuman.root.visible = false; stage.visible = false;
    size(112, 112); cam.fov = 24; cam.position.set(0.35, 1.62, 1.35); cam.lookAt(0, 1.56, 0); cam.updateProjectionMatrix();
    renderer.setClearColor('#3a2630', 1); renderer.render(scene, cam);
    portraits[k] = canvas.toDataURL('image/png');
    renderer.setClearColor('#000000', 0);
    disposeHuman(h); if (keepHuman) keepHuman.root.visible = true; stage.visible = true;
    this.fit();
    return portraits[k];
  },
  ensure(cv) { setup(cv); },
  set(k) {
    if (!renderer || k === look) return;
    look = k; disposeHuman(human);
    human = makeHuman(LOOKS[k] || LOOKS.yusuf1); scene.add(human.root);
    // a confident stance
    human.armL.rotation.z = 0.22; human.armR.rotation.z = -0.22;
  },
  fit() { const r = canvas.getBoundingClientRect(); size(Math.max(80, r.width | 0), Math.max(100, r.height | 0)); cam.fov = 28; cam.position.set(0, 1.15, 4.6); cam.lookAt(0, 0.95, 0); cam.updateProjectionMatrix(); },
  start() {
    if (!renderer || raf) return;
    this.fit(); last = performance.now();
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (!canvas.isConnected || !canvas.getClientRects().length) return; // hidden: skip drawing
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (!drag) spin += dt * 0.45;
      if (human) { human.root.rotation.y = spin; human.anim(0, dt); People.solo(human, dt); }
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(tick);
  },
  stop() { if (raf) cancelAnimationFrame(raf); raf = 0; },
  get camera() { return cam; },
};
