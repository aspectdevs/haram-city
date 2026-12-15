import { G, THREE, hit } from './core.js';
import { HUD } from './hud.js';
import { Voice } from './voice.js';

// ---------- Cutscenes: letterboxed camera moves with captions ----------
// shot = { from:[x,y,z], to:[x,y,z], look:[x,y,z], lookTo?:[x,y,z], dur, text?, fov? }
const ease = (t) => t * t * (3 - 2 * t);
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

export function cutscene(shots, o = {}) {
  return new Promise((resolve) => {
    const wasLock = G.lock, start = G.frame;
    let i = -1, t = 0, cur = null;
    G.lock = true; HUD.letterbox(true);
    const next = () => {
      i++; t = 0;
      if (i >= shots.length) return false;
      const s = shots[i];
      cur = { from: v3(s.from), to: v3(s.to || s.from), look: v3(s.look), lookTo: v3(s.lookTo || s.look), dur: s.dur || 4, fov: s.fov || 50, upd: s.onUpdate };
      HUD.cutText(s.text || '');
      if (s.text && Voice.has('', s.text)) Voice.play('', s.text); // narrated captions
      if (s.onStart) s.onStart();
      return true;
    };
    const cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, cut: true };
    const finish = () => { Voice.stop(); G.cutCam = null; HUD.letterbox(false); HUD.cutText(''); G.lock = o.keepLock ? true : wasLock; resolve(); };
    next();
    G.waiters.push({
      fn: (dt) => {
        if (G.frame - start > 20 && hit('Space', 'Enter', 'KeyE', 'Click')) { G.pressed = {}; return true; }
        t += dt;
        let k = Math.min(1, t / cur.dur);
        if (k >= 1 && !next()) return true;
        k = Math.min(1, t / cur.dur);
        const e = ease(k);
        if (cur.upd) cur.upd(k, dt);
        cam.pos.lerpVectors(cur.from, cur.to, e); cam.look.lerpVectors(cur.look, cur.lookTo, e); cam.fov = cur.fov;
        cam.cut = t < 0.05; G.cutCam = cam;
        return false;
      },
      res: finish, rej: finish,
    });
  });
}
