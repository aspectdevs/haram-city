import { G, THREE, clamp, damp, dampAngle, angDiff, axis, key, hit, resolveCircle, rayHit, pointBlocked, hyp } from './core.js';
import { makeHuman, LOOKS, pushFromCar } from './actors.js';
import { groundY, surfY, roadPos, HALF, CELL, N, PARK } from './world.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { People } from './people.js';

const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
export const Player = {
  pos: new THREE.Vector3(), heading: 0, vx: 0, vz: 0, speed: 0, human: null, root: null, car: null, plane: null, outfit: -1, jy: 0, jv: 0, wave: 0, lean: 0,
  camYaw: Math.PI, camPitch: 0.28, camD: 4.4, lastLook: -10, shake: 0, fov: 60,
  init(scene) {
    this.root = new THREE.Group(); scene.add(this.root);
    this.setOutfit(0);
    G.player = this; G.focus = this.pos;
  },
  setOutfit(n) {
    if (n === this.outfit) return;
    if (this.human) this.root.remove(this.human.root);
    this.human = makeHuman(LOOKS[typeof n === 'string' ? n : 'yusuf' + n] || LOOKS.yusuf1);
    this.root.add(this.human.root); this.outfit = n;
    this.human.root.visible = !this.car;
  },
  teleport(x, z, h = 0, y) {
    if (this.car) this.leaveCar(true);
    if (this.plane) { const pl = this.plane; pl.exit(); pl.reset(); }
    this.camT = null; this.jy = this.jv = 0;
    this.pos.set(x, y === undefined ? groundY(x, z) : y, z); this.heading = h; this.vx = this.vz = 0;
    this.camYaw = h + Math.PI; this.camPitch = 0.12; this.camD = 2.75;
    this.root.position.copy(this.pos); this.root.rotation.y = h;
  },
  update(dt) {
    const lock = G.lock;
    const ax = lock ? { x: 0, y: 0 } : axis();
    const ldx = G.mouse.dx + G.look.dx; let ldy = G.mouse.dy + G.look.dy;
    const sens = (G.aiming ? (G.outbreakApi && G.outbreakApi.cur === 'sniper' ? 0.22 : 0.6) : 1) * ((G.settings && G.settings.sens) || 1); // finer control while aiming down the sights
    if (G.settings && G.settings.invertY) ldy = -ldy;
    if (ldx || ldy) { this.camYaw -= ldx * 0.0028 * sens; this.camPitch = clamp(this.camPitch + ldy * 0.0022 * sens, this.fp() ? -1.2 : -0.55, 1.1); this.lastLook = G.t; }
    if (!lock && (this.car || this.rideCar || this.plane) && hit('KeyV')) this.cycleView();
    else if (!lock && !this.car && !this.rideCar && !this.plane && hit('KeyO')) this.cycleView();
    G.lastAxis = ax;
    if (this.rideCar) { this.rideUpdate && this.rideUpdate(dt); return; }
    if (G.jack || this.plane) { if (G.jack) HUD.prompt(null); return; }
    if (this.car) this.updateCar(dt, ax, lock); else this.updateFoot(dt, ax, lock);
    if (this.car && !lock && hit('KeyR')) G.radioNext && G.radioNext();
    if (!lock) this.interact(); else HUD.prompt(null);
    if (!lock && hit('KeyC')) this.callCar();
  },
  updateFoot(dt, ax, lock) {
    const F = G.fight;
    if (F && F.roll) { this.human.anim(0, dt); return; }
    const run = key('ShiftLeft') || key('ShiftRight') || G.tbtn.run;
    const cy = this.camYaw, fx = -Math.sin(cy), fz = -Math.cos(cy), rx = Math.cos(cy), rz = -Math.sin(cy);
    let mx = fx * ax.y + rx * ax.x, mz = fz * ax.y + rz * ax.x;
    const busy = F && (F.move || F.blocking);
    const aimFace = G.aiming || (G.armed && G.t - (G.lastShotT || -9) < 0.9); // aiming or just fired: face where the camera looks
    const ml = Math.hypot(mx, mz), vmax = busy ? 1.2 : G.aiming ? 1.9 : run ? 6.4 : 2.5;
    const h0 = this.heading;
    if (ml > 0.05 && !(F && F.move)) { mx /= Math.max(1, ml); mz /= Math.max(1, ml); if (!aimFace && !this.fp()) this.heading = dampAngle(this.heading, Math.atan2(mx, mz), 12, dt); }
    // aiming a gun or looking in first person: the body faces where the camera looks
    if ((aimFace || this.fp()) && !(F && F.move)) this.heading = dampAngle(this.heading, this.camYaw + Math.PI, 16, dt);
    if (G.downed || G.praying || G.hiding) { mx = mz = 0; }
    // jumping
    if (!lock && hit('Space') && this.jy <= 0.001 && !busy && !G.downed && !G.praying) { this.jv = 5.4; Sound.whoosh(); People.act(this.human, 'Jump_Start', { speed: 2.3 }); }
    if (this.jy > 0 || this.jv > 0) { this.jv -= 17 * dt; this.jy += this.jv * dt; if (this.jy <= 0) { this.jy = 0; this.jv = 0; if (!this.car) People.act(this.human, 'Jump_Land', { speed: 2.4 }); Sound.tone(90, 0.08, 'sine', 0.12); if (G.fx) G.fx.emit('dust', this.pos.x, 0.3, this.pos.z, 2, 0.6); } }
    const acc = this.jy > 0 ? 3 : 10;
    this.vx = damp(this.vx, mx * vmax, acc, dt); this.vz = damp(this.vz, mz * vmax, acc, dt);
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    resolveCircle(this.pos, 0.35);
    for (const v of G.vehicles) if (v.alive !== false) pushFromCar(this.pos, v, 0.35);
    for (const n of G.npcs) {
      const dx = this.pos.x - n.pos.x, dz = this.pos.z - n.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.7 && d > 1e-4) { this.pos.x = n.pos.x + (dx / d) * 0.7; this.pos.z = n.pos.z + (dz / d) * 0.7; }
    }
    if (this.cargo) this.cargo.hold(this); // standing in the back of the box truck: it carries you
    else { const fy = surfY(this.pos.x, this.pos.z, this.pos.y); this.pos.y = fy > this.pos.y ? damp(this.pos.y, fy, 22, dt) : Math.max(fy, this.pos.y - Math.max(0.12, (this.pos.y - fy) * 9) * dt * 2.2); }
    this.speed = Math.hypot(this.vx, this.vz);
    this.root.position.copy(this.pos); this.root.position.y += this.jy; this.root.rotation.y = this.heading;
    this.human.anim(this.jy > 0 ? 0 : this.speed, dt);
    // lean into turns when running
    const turn = angDiff(h0, this.heading) / Math.max(dt, 1e-3);
    this.lean = damp(this.lean, clamp(-turn * 0.045 * clamp(this.speed / 6, 0, 1), -0.22, 0.22), 8, dt);
    this.human.root.rotation.z = this.lean;
  },
  updateCar(dt, ax, lock) {
    const c = this.car;
    if (!c.alive) { this.car = null; this.human.root.visible = true; return; }
    const hb = key('Space') || G.tbtn.brake;
    c.boost = !lock && (key('ShiftLeft') || key('ShiftRight') || G.tbtn.run);
    if (c.boost && c.nitro > 0 && c.nitroMax && !this._nosT) { this._nosT = 1; Sound.whoosh && Sound.whoosh(); } if (!c.nosOn) this._nosT = 0;
    c.drive(dt, lock ? 0 : ax.y, lock ? 0 : -ax.x, lock || hb);
    this.pos.copy(c.pos); this.speed = Math.abs(c.speed);
    if (c.impact > 6) { Sound.crash(c.impact); this.shake = Math.min(1, c.impact / 18); }
    c.impact = 0;
    // warn once when the engine catches fire, and again in the last moment
    if (c.fireT !== null && !c.wreck) {
      if (this._fireCar !== c) { this._fireCar = c; HUD.toast('Your engine is on fire! Get out now (E)!', 'bad'); }
      G.pulse = Math.max(G.pulse || 0, 0.25 + 0.2 * Math.sin(G.t * 12));
    } else if (c.hp < 30 && this._smokeCar !== c && !c.wreck) { this._smokeCar = c; HUD.toast('The engine is smoking. One more big crash could set it on fire.', 'calm'); }
  },
  interact() {
    let best = null, bd = 1e9;
    const inCar = !!this.car;
    for (const it of G.interactables) {
      if (it.active && !it.active()) continue;
      const p = it.getPos(), r = it.r * (inCar ? it.carR || 2.6 : 1), d = hyp(p.x, p.z, this.pos.x, this.pos.z);
      if (d < r && d < bd && (!inCar || Math.abs(this.car.speed) < 5)) { bd = d; best = it; }
    }
    if (!best && !inCar) {
      for (const v of G.vehicles) {
        if (v.wreck) continue;
        // someone else is driving it in a mission: say so instead of showing nothing
        if (v.kind === 'racer') { if (hyp(v.pos.x, v.pos.z, this.pos.x, this.pos.z) < 3.4 && !best) best = { label: v.remote ? 'A teammate is driving this one' : 'Someone is driving this one', act: () => {} }; continue; }
        // your car, a crew car, or one you've already broken into: just get in
        const mine = v.owned || v.storyAllow || v.unlocked || v === G.ownedCar;
        // your own car wins over a stranger's parked right next to it
        const d = hyp(v.pos.x, v.pos.z, this.pos.x, this.pos.z) - (mine ? 2 : 0);
        const what = v.bike ? (v.type === 'moto' ? 'motorbike' : 'scooter') : 'car';
        if (d < (mine ? 2.4 : 3.6) && d < bd && Math.abs(v.speed) < 9) { bd = d; best = { label: mine ? (v === G.ownedCar ? 'Get in your car' : v.bike ? 'Get on' : 'Get in') : v.kind === 'police' ? 'Steal the police car' : v.kind === 'traffic' ? (v.bike ? 'Knock the rider off' : 'Carjack the driver') : 'Steal this ' + what, act: () => this.tryEnter(v) }; }
      }
    }
    // people on the street
    if (!best && !inCar && G.fight) {
      const p = G.fight.nearestPed(2.3);
      if (p) {
        best = { label: 'Say salaam   ·   G  Give $10', act: () => G.fight.greet(p) };
        if (hit('KeyG')) { G.pressed.KeyG = false; G.fight.give(p); }
      }
    }
    if (!best && inCar && (Math.abs(this.car.speed) < 4 || (this.car.fireT !== null && Math.abs(this.car.speed) < 16))) best = { label: this.car.fireT !== null ? 'Bail out!' : 'Get out', act: () => this.leaveCar() };
    HUD.prompt(best ? best.label : null);
    if (best && hit('KeyE')) {
      G.pressed.KeyE = false;
      // reach out for whatever you're using: pick things up, press or open the rest
      if (best.getPos && !inCar) People.act(this.human, /pick up|grab|take|collect|wallet|loot|ammo/i.test(best.label) ? 'PickUp_Table' : 'Interact', { speed: 1.2 });
      best.act();
    }
  },
  tryEnter(v) {
    if (v.owned || v.storyAllow || v.unlocked || v === G.ownedCar) return this.enterCar(v);
    G.onSteal && G.onSteal(v, v.kind === 'traffic' ? 'carjack' : v.kind === 'police' ? 'copcar' : 'steal');
    if (G.fight) G.fight.startJack(v); else this.enterCar(v);
  },
  enterCar(v) {
    v.ai = null; v.kind = 'player'; v.stun = 0; v.openDoor(-1, 0.55); v.unlocked = true; // broken into once is enough
    this.car = v; this.human.root.visible = false; this.vx = this.vz = 0;
    Sound.blip();
  },
  leaveCar(silent) {
    const c = this.car; if (!c) return;
    this.car = null; c.kind = 'parked'; c.openDoor(-1, 0.85);
    this.human.root.visible = true; this.vx = this.vz = 0;
    if (silent) return;
    const lx = Math.cos(c.heading), lz = -Math.sin(c.heading);
    let ex = c.pos.x - lx * 2.1, ez = c.pos.z - lz * 2.1;
    if (pointBlocked(ex, ez, 0.4)) { ex = c.pos.x + lx * 2.1; ez = c.pos.z + lz * 2.1; }
    if (pointBlocked(ex, ez, 0.4)) { ex = c.pos.x - c.fx * 3.4; ez = c.pos.z - c.fz * 3.4; }
    this.pos.set(ex, groundY(ex, ez), ez); this.heading = c.heading;
    if (Math.abs(c.speed) > 4) { this.vx = c.vx * 0.5; this.vz = c.vz * 0.5; this.jv = 2.5; Sound.thud && Sound.thud(); if (G.fx) G.fx.emit('dust', ex, 0.3, ez, 4, 1.2); }
    this.root.position.copy(this.pos); this.root.rotation.y = this.heading;
  },
  callCar() {
    const oc = G.ownedCar;
    if (!oc || !oc.alive) { HUD.toast("You don't have a car of your own right now."); return; }
    if (this.car === oc) return;
    if (hyp(oc.pos.x, oc.pos.z, this.pos.x, this.pos.z) < 40) { HUD.toast('Your car is right there. Look for the blue mark on the map.'); return; }
    const p = this.pos, rx = roadPos(clamp(Math.round((p.x + HALF) / CELL), 0, N)), rz = roadPos(clamp(Math.round((p.z + HALF) / CELL), 0, N));
    let spot;
    if (Math.abs(p.x - rx) < Math.abs(p.z - rz)) { const s = p.x > rx ? 1 : -1; spot = { x: rx + s * PARK, z: p.z, h: s > 0 ? Math.PI : 0 }; }
    else { const s = p.z > rz ? 1 : -1; spot = { x: p.x, z: rz + s * PARK, h: s > 0 ? Math.PI / 2 : -Math.PI / 2 }; }
    if (pointBlocked(spot.x, spot.z, 1.5) || Math.abs(p.x) > HALF + 8 || Math.abs(p.z) > HALF + 8) { HUD.toast("Can't bring your car here. Try standing near a road."); return; }
    oc.place(spot.x, spot.z, spot.h); oc.kind = 'parked';
    HUD.toast('Your car has been brought round.', 'good');
  },
  setFov(f, dt) {
    this.fov = damp(this.fov, f, 3, dt);
    if (Math.abs(G.camera.fov - this.fov) > 0.02) { G.camera.fov = this.fov; G.camera.updateProjectionMatrix(); }
  },
  // ---- camera views: V in a car (O on foot, or CAM on touch) cycles them ----
  views: { foot: ['Third person', 'Far', 'First person'], car: ['Chase', 'Far chase', 'Driver seat', 'Hood'], plane: ['Chase', 'Cockpit'] },
  viewI: { foot: 0, car: 0, plane: 0 },
  viewKind() { return this.plane ? 'plane' : this.car || this.rideCar ? 'car' : 'foot'; },
  view() { const k = this.viewKind(); return this.views[k][this.viewI[k] % this.views[k].length]; },
  fp() { const v = this.view(); return !G.cutCam && (v === 'First person' || v === 'Driver seat' || v === 'Hood' || v === 'Cockpit'); },
  cycleView() {
    const k = this.viewKind(); this.viewI[k] = (this.viewI[k] + 1) % this.views[k].length;
    HUD.toast('Camera: ' + this.view(), 'calm'); this.camT = null;
  },
  // first-person driving: a dashboard, a steering wheel that turns with you, and your hands on it
  cockpit(car, cam) {
    if (!car) { if (this._ck) this._ck.visible = false; return; }
    if (!this._ck) {
      const g = new THREE.Group(), M = (c, r = 0.6) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
      const dash = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 0.7), M('#1d1b1c', 0.85)); dash.position.set(0.36, -0.6, -0.9); g.add(dash);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.03, 0.12), M('#2b2729', 0.6)); lip.position.set(0.36, -0.355, -0.58); g.add(lip);
      const gauge = new THREE.Mesh(new THREE.CircleGeometry(0.06, 24), new THREE.MeshBasicMaterial({ color: '#2a1d10' })); gauge.position.set(0, -0.33, -0.72); gauge.rotation.x = -0.25; g.add(gauge);
      const needle = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.06, 0.004), new THREE.MeshBasicMaterial({ color: '#ff6a2a' })); needle.geometry.translate(0, 0.03, 0); gauge.add(needle); needle.position.z = 0.003;
      const wheel = new THREE.Group(); wheel.position.set(0, -0.33, -0.56); wheel.rotation.x = -0.4; g.add(wheel);
      wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.016, 10, 36), M('#121214', 0.5)));
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.03, 18), M('#202024')); hub.rotation.x = Math.PI / 2; wheel.add(hub);
      for (const a of [0, Math.PI, -Math.PI / 2]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.012), M('#202024')); sp.position.set(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0); sp.rotation.z = a; wheel.add(sp); }
      // hands grip the rim at ten to two; forearms run from them back to the shoulders (set each frame)
      const hands = [], arms = [];
      for (const sd of [-1, 1]) {
        const h = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), M('#b9825a', 0.7)); h.scale.set(1, 1.2, 0.85);
        h.position.set(sd * 0.14, 0.07, 0.01); wheel.add(h); hands.push(h);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.05, 1, 12), M('#ffffff', 0.85)); g.add(arm); arms.push(arm);
      }
      // drawn over the car's own body, like any first-person view: dashboard first, then wheel, arms, hands
      g.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.material.transparent = true; m.material.depthTest = false; m.material.depthWrite = false; m.renderOrder = 20; } });
      dash.renderOrder = lip.renderOrder = 18; gauge.renderOrder = needle.renderOrder = 19;
      for (const a of arms) a.renderOrder = 21; for (const h of hands) h.renderOrder = 22;
      G.scene.add(g); this._ck = { g, wheel, needle, hands, arms, get visible() { return g.visible; }, set visible(v) { g.visible = v; } };
    }
    const k = this._ck, look = LOOKS['yusuf' + Math.max(0, this.outfit)] || {};
    const sleeve = look.sleeve || look.jacket || look.top || '#ffffff';
    for (const a of k.arms) if (a.material.userData.c !== sleeve) { a.material.color.set(sleeve); a.material.userData.c = sleeve; }
    k.g.visible = true; k.g.position.copy(cam.position); k.g.rotation.set(0, car.heading + Math.PI, 0);
    // keep the wheel level when you look around with the mouse: it belongs to the car, not your head
    k.wheel.rotation.z = clamp(-car.steer * 3.2, -2, 2);
    k.needle.rotation.z = 1.9 - clamp(Math.abs(car.speed) / 45, 0, 1) * 3.8;
    k.g.updateMatrixWorld(true);
    const inv = _m.copy(k.g.matrixWorld).invert();
    k.arms.forEach((arm, i) => {
      const hand = k.hands[i].getWorldPosition(_a).applyMatrix4(inv), sh = _b.set(i ? 0.26 : -0.26, -0.62, 0.12);
      const d = _c.subVectors(hand, sh), len = d.length();
      arm.position.copy(sh).addScaledVector(d, 0.5); arm.scale.set(1, len - 0.03, 1);
      arm.quaternion.setFromUnitVectors(_up, d.divideScalar(len));
    });
  },
  updateCamera(dt) {
    const cam = G.camera;
    if (this.hiddenCab) { this.hiddenCab.cab.visible = true; this.hiddenCab = null; }
    const hideBody = !G.cutCam && !G.dialogCam && this.view() === 'First person' && !this.car && !this.rideCar;
    if (this.human) this.human.root.visible = !this.car && !this.plane && (!this.rideCar || !!this.rideTrunk) && !hideBody;
    if (G.cutCam) {
      const c = G.cutCam; cam.position.copy(c.pos); cam.lookAt(c.look);
      if (this.shake > 0) { cam.rotateZ((Math.random() - 0.5) * this.shake * 0.06); cam.rotateX((Math.random() - 0.5) * this.shake * 0.04); this.shake = Math.max(0, this.shake - G.dt * 1.8); }
      if (Math.abs(cam.fov - c.fov) > 0.01) { cam.fov = this.fov = c.fov; cam.updateProjectionMatrix(); }
      this.camT = null; return;
    }
    if (this.plane) {
      this.camT = null;
      if (this.view() === 'Cockpit') {
        const p = this.plane; cam.position.set(p.pos.x + p.fx * 5.2, p.pos.y + 2.3, p.pos.z + p.fz * 5.2);
        cam.lookAt(p.pos.x + p.fx * 40, p.pos.y + 2.3 + Math.sin(p.pitch) * 40, p.pos.z + p.fz * 40); cam.rotateZ(-p.roll); this.setFov(70, dt); return;
      }
      return this.plane.camera(cam, dt);
    }
    if (G.dialogCam) {
      const d = G.dialogCam;
      if (!d.pos) {
        const mx = (d.a.x + d.b.x) / 2, mz = (d.a.z + d.b.z) / 2;
        let px = -(d.b.z - d.a.z), pz = d.b.x - d.a.x; const pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl;
        const dist = Math.max(3.8, hyp(d.a.x, d.a.z, d.b.x, d.b.z) * 1.1 + 2.4);
        const ok = (s) => !pointBlocked(mx + px * dist * s, mz + pz * dist * s, 0.6) && rayHit(mx, 1.6, mz, px * s, 0.04, pz * s, dist) >= dist - 0.1;
        const s = ok(1) ? 1 : ok(-1) ? -1 : 1;
        d.pos = new THREE.Vector3(mx + px * dist * s + (d.a.x - mx) * 0.45, 2.0, mz + pz * dist * s + (d.a.z - mz) * 0.45);
        d.look = new THREE.Vector3(mx, 1.45, mz);
        cam.position.copy(d.pos);
      }
      cam.lookAt(d.look); this.setFov(50, dt * 4); return;
    }
    let tx, ty, tz, dist, fov;
    // riding in the trunk: an over-the-shoulder view facing out the back, that turns with the car
    if (this.rideCar && this.rideTrunk) {
      const c = this.rideCar;
      if (this._trunkCar !== c) { this._trunkCar = c; this._trunkH = c.heading; this.camYaw = c.heading; this.camPitch = 0.2; }
      this.camYaw += Math.atan2(Math.sin(c.heading - this._trunkH), Math.cos(c.heading - this._trunkH)); this._trunkH = c.heading;
      // over the shoulder: a little above and in front of the rider, high enough to see them over the roof, looking out the back
      const pitch = Math.min(Math.max(this.camPitch, -0.25), 0.75), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const hx = -Math.sin(this.camYaw), hz = -Math.cos(this.camYaw), fx = hx * cp, fz = hz * cp, fy = -sp, rx = -hz, rz = hx;
      const roof = Math.max(...c.P.cab.map((q) => q[1]), ...c.P.body.map((q) => q[1]));
      let px = this.pos.x - hx * 1.4 + rx * 0.32, py = Math.max(c.y + roof + 0.4, (this.trunkY || c.y) + 1.28), pz = this.pos.z - hz * 1.4 + rz * 0.32;
      if (this.shake > 0) { px += (Math.random() - 0.5) * this.shake * 0.3; py += (Math.random() - 0.5) * this.shake * 0.3; this.shake = Math.max(0, this.shake - dt * 2.5); }
      cam.position.set(px, py, pz); cam.lookAt(px + fx * 10, py + fy * 10, pz + fz * 10);
      this.camT = null; this._fpCar = null; this.setFov(64 + Math.min(Math.abs(c.speed), 40) * 0.25, dt); return;
    }
    this._trunkCar = null;
    const view = this.view(), car = this.car || this.rideCar;
    this.aimK = damp(this.aimK || 0, G.aiming && !car ? 1 : 0, G.aiming ? 9 : 11, dt); this.aimE = this.aimK * this.aimK * (3 - 2 * this.aimK);
    let aimCam = false;
    // first-person style views
    if (!G.dialogCam && (view === 'First person' || view === 'Driver seat' || view === 'Hood')) {
      const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
      let lx = -Math.sin(this.camYaw) * cp, ly = -sp, lz = -Math.cos(this.camYaw) * cp, px, py, pz;
      if (car) {
        // the view is locked to the car; mouse look is an offset that drifts back to centre
        const base = car.heading + Math.PI;
        let off = Math.atan2(Math.sin(this.camYaw - base), Math.cos(this.camYaw - base));
        if (this._fpCar !== car) { this._fpCar = car; off = 0; this.camPitch = 0.05; }
        if (G.t - this.lastLook > 1.2) { off = damp(off, 0, 3, dt); this.camPitch = damp(this.camPitch, 0.05, 2, dt); }
        this.camYaw = base + off;
        lx = -Math.sin(this.camYaw) * cp; lz = -Math.cos(this.camYaw) * cp;
        // eye positions come from each car's own shape, so vans, sports cars and sedans all fit
        const P = car.P, c0 = P.cab[0], c1 = P.cab[1], c2 = P.cab[2], roofY = Math.max(c1[1], c2[1]), eyeZ = (c1[0] + c2[0]) / 2 + 0.1;
        const fx = car.fx, fz = car.fz, rx = fz, rz = -fx, seat = this.rideCar ? this.rideSeat || [0.38, eyeZ] : [car.bike ? 0 : -0.36, eyeZ];
        if (view === 'Hood') { const hz = c0[0] + 0.35; px = car.pos.x + fx * hz; py = car.y + c0[1] + 0.32; pz = car.pos.z + fz * hz; }
        else { const sz = this.rideCar ? Math.min(seat[1], eyeZ) : eyeZ; px = car.pos.x + rx * seat[0] + fx * sz; py = car.y + roofY - 0.26; pz = car.pos.z + rz * seat[0] + fz * sz; }
        // from inside, the glass block would show as a dark wall: hide it for this car
        if (car.cab) { car.cab.visible = false; this.hiddenCab = car; }
        fov = 72 + Math.min(Math.abs(car.speed), 40) * 0.3;
      } else { this._fpCar = null; px = this.pos.x; py = this.pos.y + 1.66 + this.jy; pz = this.pos.z; fov = 74 + (50 - 74) * this.aimE; }
      if (this.shake > 0) { px += (Math.random() - 0.5) * this.shake * 0.2; py += (Math.random() - 0.5) * this.shake * 0.2; this.shake = Math.max(0, this.shake - dt * 2.5); }
      cam.position.set(px, py, pz); cam.lookAt(px + lx, py + ly, pz + lz); this.setFov(fov, this.aimE > 0.01 && this.aimE < 0.99 ? dt * 6 : dt); this.camT = null;
      this.cockpit(view === 'Driver seat' && this.car && !this.rideCar && !this.car.bike ? this.car : null, cam);
      return;
    }
    this._fpCar = null; this.cockpit(null);
    if (car) {
      const c = car, s = Math.abs(c.speed);
      if (G.t - this.lastLook > 1.2) { this.camYaw = dampAngle(this.camYaw, c.heading + Math.PI, 3.2, dt); this.camPitch = damp(this.camPitch, 0.2, 2, dt); }
      dist = (view === 'Far chase' ? 9.5 : 5.4) + Math.min(s, 40) * 0.05; tx = c.pos.x; ty = c.y + 1.35; tz = c.pos.z; fov = 60 + Math.min(s, 42) * 0.38;
      tx += c.vx * 0.06; tz += c.vz * 0.06; // look slightly ahead of where the car is going
    } else {
      const F = G.fight, fight = F && (F.move || F.blocking || F.hurtT < 1.5), a = this.aimE;
      // a close over-the-shoulder camera, like modern third-person action games: the player sits
      // left of centre, a little closer when armed, right behind the shoulder when aiming
      const sprint = this.speed > 6 ? Math.min(1, (this.speed - 6) / 3) : 0;
      this.sprK = damp(this.sprK || 0, sprint, 3, dt);
      const d0 = view === 'Far' ? 5.6 : G.armed ? 2.45 : fight ? 3.3 : 2.75 + this.sprK * 0.35, f0 = (G.armed ? 56 : 60) + this.sprK * 6, s0 = G.armed ? 0.62 : 0.55;
      const scoped = G.outbreakApi && G.outbreakApi.cur === 'sniper';
      dist = d0 + (1.25 - d0) * a; fov = f0 + ((scoped ? 14 : 42) - f0) * a; aimCam = true;
      // over-the-shoulder offset (tight over the right shoulder when aiming)
      const so = s0 + (0.68 - s0) * a, sx = Math.cos(this.camYaw) * so, sz = -Math.sin(this.camYaw) * so;
      tx = this.pos.x - sx; ty = this.pos.y + 1.6 + this.jy * 0.35 - 0.06 * a; tz = this.pos.z - sz;
      if (this.cargo) { dist = Math.min(dist, 1.5 + 0.3 * (1 - a)); fov = Math.max(fov, 66 - 18 * a); } // inside the truck: close over the shoulder
    }
    if (!this.camT) this.camT = new THREE.Vector3(tx, ty, tz);
    const tr = this.car ? 14 : 16;
    if (this.cargo) this.camT.set(tx, ty, tz); else this.camT.set(damp(this.camT.x, tx, tr, dt), damp(this.camT.y, ty, 10, dt), damp(this.camT.z, tz, tr, dt));
    tx = this.camT.x; ty = this.camT.y; tz = this.camT.z;
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const dx = Math.sin(this.camYaw) * cp, dy = sp, dz = Math.cos(this.camYaw) * cp;
    // walls pull the camera in quickly but smoothly; poles and trunks are ignored, so running
    // past them no longer makes the camera snap in and out
    const t = rayHit(tx, ty, tz, dx, dy, dz, dist + 0.4, 1.0);
    const want = Math.max(0.7, Math.min(dist, t - 0.3)), wall = t - 0.35 < dist;
    // walls pull in fast; otherwise follow the (already smooth) aim distance closely, both ways
    this.camD = wall && want < this.camD ? (this.camD - want > 2.5 ? damp(this.camD, want, 30, dt) : damp(this.camD, want, 18, dt)) : damp(this.camD, want, aimCam ? 14 : 3, dt);
    let px = tx + dx * this.camD, py = ty + dy * this.camD, pz = tz + dz * this.camD;
    py = Math.max(py, surfY(px, pz, ty - 1.4) + 0.4);
    if (this.shake > 0) { px += (Math.random() - 0.5) * this.shake * 0.4; py += (Math.random() - 0.5) * this.shake * 0.4; this.shake = Math.max(0, this.shake - dt * 2.5); }
    // look along the view direction (not at the pivot), so the frame stays steady as the camera pulls in
    cam.position.set(px, py, pz); cam.lookAt(px - dx * 10, py - dy * 10 + (car ? 1.4 : 0.15), pz - dz * 10);
    this.setFov(fov, aimCam && this.aimE > 0.01 && this.aimE < 0.99 ? dt * 6 : dt);
  },
};
