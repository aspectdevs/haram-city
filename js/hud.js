import { G, THREE, damp, hit, hyp, sleep } from './core.js';
import { N, HALF, SEA_X, bc, district, mapData, LM, Env, PHASES } from './world.js';
import { Sound } from './audio.js';
import { Voice } from './voice.js';

const $ = (id) => document.getElementById(id);
const SPEAKER = { Yusuf: '#e9cf9b', Mom: '#ff9db1', Rami: '#ff6a5f', Rayyan: '#f2c14e', Muhammad: '#3fe0b0', Bodyguard: '#9a9a9a', 'Imam Hamza': '#5fd3c4', Viper: '#6fe39a', Jinx: '#c9c9c9', Karim: '#e8b884', Fatima: '#f0b86a', Omar: '#8fb8e8', Tariq: '#c8c8c8', Leila: '#ff8fc0', 'Officer Noor': '#7aa6ff', 'Pastor Ron': '#c9a6ff', Faris: '#ffd6e7' };
const DCOL = { old: '#e2c99a', downtown: '#9fb2c4', strip: '#6d4a7c', docks: '#8c9399', park: '#79ad62', suburb: '#d8d0c0', mid: '#c4b8a6', industrial: '#a39a8c' };
const SOUL_WORDS = [[12, 'Halal'], [30, 'Slipping'], [50, 'Tempted'], [70, 'Lost'], [88, 'Haram'], [101, 'Gone']];
const WM = HALF * 2 + 180; // metres covered by the map image

// a red-cross style plus (prayer mats on the maps)
function drawPlus(x, sx, sy, r, d) {
  const t = r * 0.38;
  x.fillStyle = '#fff'; x.beginPath(); x.arc(sx, sy, r * 1.15, 0, 7); x.fill(); x.strokeStyle = '#111'; x.lineWidth = 1.2 * d; x.stroke();
  x.fillStyle = '#e8262f'; x.fillRect(sx - t, sy - r * 0.85, t * 2, r * 1.7); x.fillRect(sx - r * 0.85, sy - t, r * 1.7, t * 2);
}
export const HUD = {
  el: {}, dq: null, cq: null, moneyShown: 0, ph: null,
  init() {
    for (const id of ['hud', 'obj', 'chap', 'objText', 'clock', 'money', 'stars', 'soul', 'soulMark', 'soulWord', 'timer', 'timerLab', 'timerVal', 'toasts', 'mini', 'speedo', 'spd', 'prompt', 'promptText', 'subs', 'phone', 'phName', 'phSub', 'dialog', 'dName', 'dText', 'choices', 'chQ', 'chOpts', 'banner', 'bTitle', 'bSub', 'card', 'cSmall', 'cTitle', 'cSub', 'fade', 'fadeText', 'bigMap']) this.el[id] = $(id);
    this.stars = [...this.el.stars.children];
    this.el.dialog.addEventListener('click', () => { G.pressed.Click = true; });
    this.mctx = this.el.mini.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1); this.el.mini.width = this.el.mini.height = 200 * dpr; this.dpr = dpr;
    this.base = this.renderBase(1536);
  },
  show(on) { this.el.hud.classList.toggle('hide', !on); },
  setChapter(t) { this.el.chap.textContent = t; },
  // a "how to play" card: text with [Key] caps, e.g. tip('Press [F] to punch')
  tip(t) {
    const el = document.getElementById('tip'); if (!el) return;
    if (!t) { el.classList.add('hide'); this._tip = null; return; }
    if (t === this._tip) return; this._tip = t;
    el.innerHTML = '<small>HOW TO PLAY</small>' + t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
    el.classList.remove('hide'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  },
  setObjective(t) { if (t === this._obj) return; this._obj = t; this.el.objText.textContent = t || ''; this.el.objText.style.display = t ? '' : 'none'; },
  prompt(t) { if (t === this._pr) return; this._pr = t; this.el.prompt.classList.toggle('hide', !t); if (t) this.el.promptText.textContent = t; },
  toast(msg, cls = '') {
    const d = document.createElement('div'); d.className = 'toast panel ' + cls; d.textContent = msg;
    this.el.toasts.appendChild(d);
    while (this.el.toasts.children.length > 3) this.el.toasts.firstChild.remove();
    setTimeout(() => d.remove(), 4300);
  },
  // floating speech bubble over a person's head
  bubble(text, b, dur = 2.6) {
    if (!this.bubs) this.bubs = [];
    const old = this.bubs.find((x) => x.b === b); if (old) { old.el.remove(); this.bubs.splice(this.bubs.indexOf(old), 1); }
    const el = document.createElement('div'); el.className = 'bub'; el.textContent = text; document.getElementById('bubbles').appendChild(el);
    this.bubs.push({ el, b, t: dur });
    while (this.bubs.length > 4) this.bubs.shift().el.remove();
  },
  updateBubbles(dt) {
    if (!this.bubs || !this.bubs.length) return;
    const cam = G.camera, v = this._bv || (this._bv = new THREE.Vector3()), W = innerWidth, H = innerHeight;
    for (const x of this.bubs.slice()) {
      x.t -= dt;
      if (x.t <= 0) { x.el.remove(); this.bubs.splice(this.bubs.indexOf(x), 1); continue; }
      const p = x.b.pos; v.set(p.x, (x.b.h ? x.b.h.root.position.y : p.y) + 2.15, p.z).project(cam);
      const vis = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      x.el.style.display = vis ? '' : 'none';
      if (vis) { x.el.style.left = ((v.x + 1) / 2 * W).toFixed(0) + 'px'; x.el.style.top = ((1 - v.y) / 2 * H).toFixed(0) + 'px'; }
    }
  },
  // "+2 HARAM · Carjacking" floating up from the meter
  soulPop(text, bad) {
    const d = document.createElement('div'); d.className = 'sp ' + (bad ? 'bad' : 'good'); d.textContent = text;
    const box = document.getElementById('soulPops'); box.appendChild(d);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => d.remove(), 2000);
  },
  wantBump() { const w = document.getElementById('want'); w.classList.remove('bump'); void w.offsetWidth; w.classList.add('bump'); },
  letterbox(on) { document.body.classList.toggle('cine', on); if (on) this.prompt(null); },
  cutText(t) { const e = document.getElementById('cutText'); e.classList.toggle('on', !!t); if (t) e.textContent = t; },
  soulPulse() { const s = this.el.soul; s.classList.remove('pulse'); void s.offsetWidth; s.classList.add('pulse'); G.pulse = 1; },
  // ---- dialogue ----
  say(lines, opts = {}) {
    return new Promise((res) => {
      this.dq = { lines, i: 0, res, chars: 0, opened: G.frame, opts };
      Voice.preload(lines);
      G.lock = true; this.renderLine(); this.el.dialog.classList.remove("hide"); document.body.classList.add("talk");
    });
  },
  renderLine() {
    const [sp, text] = this.dq.lines[this.dq.i];
    const th = sp.endsWith('*'), name = th ? sp.slice(0, -1) : sp;
    this.el.dName.textContent = th ? name + ', thinking' : name; G.speaker = th ? null : name;
    this.el.dName.style.color = SPEAKER[name] || '#ddd';
    this.el.dName.style.display = name ? '' : 'none';
    this.el.dText.className = th ? 'th' : name ? '' : 'na';
    this.dq.full = text; this.dq.chars = 0; this.el.dText.textContent = '';
    // voiced lines type out in time with the speech; the rest get the old blip
    const vd = Voice.dur(sp, text);
    this.dq.cps = vd ? Math.max(14, text.length / Math.max(0.6, vd - 0.25)) : 60;
    if (vd) Voice.play(sp, text); else { Voice.stop(); Sound.tone(th ? 440 : 660, 0.05, 'triangle', 0.05); }
  },
  endDialog() {
    const r = this.dq.res; this.dq = null; Voice.stop();
    this.el.dialog.classList.add("hide"); document.body.classList.remove("talk"); G.lock = false; G.dialogCam = null; r();
  },
  cancelDialog() {
    if (this.dq) this.endDialog();
    if (this.cq) this.pick(-1);
    this.hidePhone();
  },
  choose(q, opts, classes = []) {
    return new Promise((res) => {
      this.cq = { res, opened: G.frame };
      this.el.chQ.textContent = q; this.el.chOpts.innerHTML = '';
      opts.forEach((o, i) => {
        const b = document.createElement('button'); b.textContent = `${i + 1}.  ${o}`;
        if (classes[i]) b.className = classes[i];
        b.addEventListener('click', () => this.pick(i)); this.el.chOpts.appendChild(b);
      });
      this.el.choices.classList.remove('hide'); G.lock = true;
      if (document.pointerLockElement) document.exitPointerLock();
      setTimeout(() => this.el.chOpts.firstChild && this.el.chOpts.firstChild.focus(), 50);
    });
  },
  pick(i) {
    if (!this.cq) return;
    const r = this.cq.res; this.cq = null;
    this.el.choices.classList.add('hide'); G.lock = false; Sound.blip(); r(i);
  },
  // ---- phone calls (do not lock the controls) ----
  async phone(name, lines = [], o = {}) {
    const tok = (this.ph = {});
    this.el.phName.textContent = name; this.el.phSub.textContent = 'Incoming call';
    this.el.phone.classList.remove('decl'); this.el.phone.classList.remove('hide'); Voice.preload(lines);
    Sound.ring(); await sleep(1300); if (this.ph !== tok) return;
    Sound.ring(); await sleep(1000); if (this.ph !== tok) return;
    if (o.decline) {
      this.el.phSub.textContent = 'Declined'; this.el.phone.classList.add('decl'); Sound.tone(300, 0.3, 'triangle', 0.08);
      await sleep(1300); if (this.ph === tok) this.hidePhone(); return;
    }
    this.el.phSub.textContent = 'On call';
    for (const [sp, text] of lines) {
      if (this.ph !== tok) return;
      this.el.subs.textContent = '';
      if (sp) { const b = document.createElement('b'); b.textContent = sp + ': '; this.el.subs.appendChild(b); }
      this.el.subs.appendChild(document.createTextNode(text));
      if (Voice.has(sp, text)) { const t0 = performance.now(); await Voice.play(sp, text, { phone: true }); if (this.ph !== tok) return; await sleep(Math.max(450, 1200 - (performance.now() - t0))); }
      else await sleep(1400 + text.length * 48);
    }
    if (this.ph === tok) this.hidePhone();
  },
  hidePhone() { if (this.ph) Voice.stop(); this.ph = null; this.el.phone.classList.add('hide'); this.el.subs.textContent = ''; },
  // ---- full screen moments ----
  async card(small, title, sub) {
    this.el.cSmall.textContent = small; this.el.cTitle.textContent = title; this.el.cSub.textContent = sub || '';
    this.el.card.classList.add('on'); Sound.sting();
    await sleep(3300); this.el.card.classList.remove('on'); await sleep(500);
  },
  fade(on, ms = 500) { this.el.fade.style.transitionDuration = ms + 'ms'; this.el.fade.style.opacity = on ? 1 : 0; return sleep(ms); },
  fadeText(t) { this.el.fadeText.textContent = t || ''; this.el.fadeText.classList.toggle('on', !!t); },
  banner(title, sub, bad, ms = 3400) {
    const b = this.el.banner;
    this.el.bTitle.textContent = title; this.el.bTitle.className = bad ? 'bad' : ''; this.el.bSub.textContent = sub || '';
    b.classList.remove('hide'); const h = this.el.bTitle; h.style.animation = 'none'; void h.offsetWidth; h.style.animation = '';
    clearTimeout(this._bt); this._bt = setTimeout(() => b.classList.add('hide'), ms);
  },
  async failScreen(reason) { this.banner('MISSION FAILED', reason, true, 3000); Sound.fail(); await sleep(3000); },
  setTimer(sec, label) {
    G.timer = sec == null ? null : { end: G.t + sec, label };
    this.el.timer.classList.toggle('hide', sec == null);
    if (label) this.el.timerLab.textContent = label.toUpperCase();
  },
  // ---- per-frame ----
  update(dt) {
    const el = this.el;
    // dialogue typing and advancing
    if (this.dq) {
      const q = this.dq;
      q.chars = Math.min(q.full.length, q.chars + dt * (q.cps || 60));
      el.dText.textContent = q.full.slice(0, Math.floor(q.chars));
      if (G.frame > q.opened && hit('KeyE', 'Space', 'Enter', 'Click')) {
        if (q.chars < q.full.length) q.chars = q.full.length;
        else if (++q.i >= q.lines.length) this.endDialog();
        else this.renderLine();
      }
    }
    if (this.cq && G.frame > this.cq.opened) { if (hit('Digit1', 'Numpad1')) this.pick(0); else if (hit('Digit2', 'Numpad2')) this.pick(1); }
    if (G.mode !== 'play') return;
    const S = G.state;
    this.moneyShown = Math.abs(this.moneyShown - S.money) < 1 ? S.money : damp(this.moneyShown, S.money, 6, dt);
    el.money.textContent = '$' + Math.round(this.moneyShown).toLocaleString('en-US');
    G.soulShown = damp(G.soulShown, S.soul, 2.2, dt);
    el.soulMark.style.left = G.soulShown.toFixed(1) + '%';
    const w = SOUL_WORDS.find((x) => G.soulShown < x[0]), wt = (w ? w[1] : 'Gone') + ' · ' + Math.round(G.soulShown) + '%';
    if (wt !== this._sw) { this._sw = wt; el.soulWord.textContent = wt; }
    this.updateBubbles(dt);
    const pl = G.plane, fly = pl && pl.active;
    const pu = document.getElementById('pullUp'), pw = !!(fly && pl.warn > 0); if (pw !== this._pu) { this._pu = pw; pu.classList.toggle('hide', !pw); }
    el.clock.textContent = G.clockText || PHASES[Env.phase].clock;
    this.stars.forEach((s, i) => s.classList.toggle('on', i < G.wanted));
    const wl = ['', 'SUS', 'HARAM', 'VERY HARAM', 'ASTAGHFIRULLAH', 'RAYYAN MODE'][G.wanted] || '';
    if (wl !== this._wl) { this._wl = wl; document.getElementById('wantLab').textContent = wl; }
    const hp = Math.round(G.hp ?? 100); if (hp !== this._hp) { this._hp = hp; const hb = document.getElementById('hpBar'); hb.classList.toggle('hide', hp >= 100); hb.firstElementChild.style.width = hp + '%'; hb.firstElementChild.style.background = hp < 35 ? '#ff4a5a' : '#7fe07a'; }
    // flashing: the police can see you. Dimmed and pulsing: they're searching where you were last seen
    el.stars.classList.toggle('flash', G.wanted > 0 && !!G.copSeen);
    el.stars.classList.toggle('search', G.wanted > 0 && !!G.copSearch);
    const lose = G.wanted > 0 && G.copSearch ? Math.min(1, G.copLose || 0) : 0; if (Math.abs(lose - (this._lose || 0)) > 0.01) { this._lose = lose; el.stars.style.setProperty('--lose', lose.toFixed(2)); }
    const car = G.player.car || (fly ? pl : null);
    el.speedo.classList.toggle('hide', !car);
    if (car) el.spd.textContent = Math.round(Math.abs(car.speed) * 3.6);
    const vb = document.getElementById('vbars'); vb.style.display = car && !fly ? '' : 'none';
    const nb = document.getElementById('vbNos'); if (nb) { const has = car && !fly && car.nitroMax > 0; nb.style.display = has ? '' : 'none'; if (has) { const n = Math.round(car.nitro / car.nitroMax * 100); if (this._nos !== n + '' + car.nosOn) { this._nos = n + '' + car.nosOn; document.getElementById('vNos').style.width = n + '%'; document.getElementById('vNosN').textContent = n + '%'; nb.classList.toggle('on', !!car.nosOn); } } }
    if (car && !fly) {
      const hp = Math.max(0, Math.round(car.hp)), fu = Math.round(car.fuel ?? 100), q = (k) => `${hp}|${fu}|${car.electric}`;
      if (this._vb !== q()) {
        this._vb = q();
        const hc = hp > 60 ? '#7fe07a' : hp > 30 ? '#ffc23d' : '#ff4a5a', fc = car.electric ? (fu > 20 ? '#5ec2ff' : '#ff4a5a') : fu > 20 ? '#ffb02e' : '#ff4a5a';
        const vh = document.getElementById('vHp'); vh.style.width = hp + '%'; vh.style.background = hc; document.getElementById('vHpN').textContent = hp + '%';
        const vf = document.getElementById('vFuel'); vf.style.width = fu + '%'; vf.style.background = fc; document.getElementById('vFuelN').textContent = fu + '%';
        document.getElementById('vFuelL').textContent = car.electric ? 'BATTERY' : 'FUEL';
        document.getElementById('vbHp').classList.toggle('low', hp <= 25); document.getElementById('vbFuel').classList.toggle('low', fu <= 12);
        // warn once as it runs low, and when it's empty
        if (fu <= 12 && !car._lowWarn) { car._lowWarn = true; this.toast(car.electric ? 'Battery low. Find a station (orange on the map).' : 'Fuel low. Find a gas station (orange on the map).', 'bad'); }
        if (fu > 20) car._lowWarn = false;
        if (fu <= 0 && !car._emptyWarn) { car._emptyWarn = true; this.toast(car.electric ? 'Battery flat. Grab another ride.' : 'Out of gas. Grab another ride.', 'bad'); }
        if (fu > 0) car._emptyWarn = false;
      }
    }
    const alt = document.getElementById('alt'); alt.classList.toggle('hide', !fly); if (fly) alt.textContent = 'ALT ' + Math.round(pl.pos.y * 3.28) + ' FT · THR ' + Math.round(pl.thr * 100) + '%';
    if (G.timer) {
      const rem = G.timer.end - G.t;
      if (rem <= 0) { G.timer = null; el.timer.classList.add('hide'); G.onTimerOut && G.onTimerOut(); }
      else { el.timerVal.textContent = `${Math.floor(rem / 60)}:${String(Math.floor(rem % 60)).padStart(2, '0')}`; el.timer.classList.toggle('low', rem < 15); }
    }
    this.drawMini();
  },
  renderBase(S) {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'), k = S / WM;
    x.scale(k, k); x.translate(WM / 2, WM / 2);
    x.fillStyle = '#cdb68a'; x.fillRect(-WM / 2, -WM / 2, WM, WM);
    x.fillStyle = '#2f6d93'; x.fillRect(SEA_X, -WM / 2, WM, WM);
    x.fillStyle = '#8d8a83'; x.fillRect(HALF, -HALF - 9, SEA_X - HALF, HALF * 2 + 18);
    x.fillStyle = '#505055'; x.fillRect(-HALF - 9, -HALF - 9, HALF * 2 + 18, HALF * 2 + 18);
    for (let bx = 0; bx < N; bx++) for (let bz = 0; bz < N; bz++) { const b = bc(bx, bz); x.fillStyle = DCOL[district(bx, bz)]; x.fillRect(b.x - 32, b.z - 32, 64, 64); }
    x.fillStyle = 'rgba(40,30,30,.28)';
    for (const b of mapData.buildings) x.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
    x.fillStyle = '#3f86b0'; for (const l of mapData.lakes) { x.beginPath(); x.arc(l.x, l.z, l.r, 0, 7); x.fill(); }
    x.fillStyle = '#3c3d40'; x.fillRect(-620, HALF + 34, 1000, 36); x.fillRect(-47, HALF, 14, 34); x.fillRect(350, HALF + 15, 120, 70);
    x.fillStyle = '#e8e4d8'; for (let X = -600; X < 370; X += 40) x.fillRect(X, HALF + 51, 18, 2);
    x.fillStyle = 'rgba(40,30,30,.4)'; x.fillRect(400, HALF + 28, 70, 48); x.fillRect(-180, HALF + 86, 120, 30);
    return c;
  },
  blips() {
    const b = [];
    if (G.objective) b.push({ x: G.objective.x, z: G.objective.z, c: '#ffd23f', r: 6, edge: true, ring: true });
    if (G.objective2) b.push({ x: G.objective2.x, z: G.objective2.z, c: '#ffd23f', r: 3.5, edge: false });
    const oc = G.ownedCar;
    if (oc && oc.alive && G.player.car !== oc) b.push({ x: oc.pos.x, z: oc.pos.z, c: '#3d8bff', r: 5, sq: true, edge: true });
    const fl = Math.floor(G.t * 6) % 2;
    for (const v of G.vehicles) if (v.kind === 'police') b.push({ x: v.pos.x, z: v.pos.z, c: fl ? '#ff3344' : '#3355ff', r: 4.5, edge: true });
    for (const w of G.wallets || []) if (!w.found && hyp(w.x, w.z, G.player.pos.x, G.player.pos.z) < 70) b.push({ x: w.x, z: w.z, c: '#f2c14e', r: 3 });
    if (G.wanted > 0 && G.hideouts) for (const s of G.hideouts.spots) b.push({ x: s.x, z: s.z, c: '#9fb6ff', r: 4, sq: true, edge: hyp(s.x, s.z, G.player.pos.x, G.player.pos.z) < 260 });
    for (const s of G.stations || []) b.push({ x: s.x, z: s.z, c: '#ff7a3d', r: 4.5, sq: true, edge: hyp(s.x, s.z, G.player.pos.x, G.player.pos.z) < 300 || (G.player.car && G.player.car.fuel < 25) });
    for (const r of G.racers || []) b.push({ x: r.pos.x, z: r.pos.z, c: '#ff8a3d', r: 4 });
    // supercars: rare, pinged on the map so the crew can go and get one
    for (const v of G.vehicles) if (v.super && v.alive && !v.wreck && G.player.car !== v) b.push({ x: v.pos.x, z: v.pos.z, c: '#ff2bd6', r: 4.5, sq: true, edge: hyp(v.pos.x, v.pos.z, G.player.pos.x, G.player.pos.z) < 420 });
    // prayer mats (red plus), things to collect, the starter car
    for (const ic of G.mapIcons || []) if (ic.r > 0) b.push(ic.plus ? { ...ic, edge: hyp(ic.x, ic.z, G.player.pos.x, G.player.pos.z) < 260 } : ic);
    for (const r of G.crewDots || []) b.push({ x: r.x, z: r.z, c: '#3fd8ff', r: 4.5, edge: true });
    return b;
  },
  drawMini() {
    const x = this.mctx, S = 200 * this.dpr, P = G.player, p = P.car ? P.car.pos : P.pos;
    const zoom = (P.car ? 0.72 : 1.05) * this.dpr, cy = P.camYaw, k = 1024 / WM;
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
    x.save(); x.translate(S / 2, S / 2); x.rotate(cy); x.scale(zoom, zoom); x.translate(-p.x, -p.z);
    x.drawImage(this.base, -WM / 2, -WM / 2, WM, WM);
    // landmark letters
    x.restore();
    const cos = Math.cos(cy), sin = Math.sin(cy), R = S / 2 - 7 * this.dpr;
    const toS = (wx, wz) => { const dx = (wx - p.x) * zoom, dz = (wz - p.z) * zoom; return [dx * cos - dz * sin, dx * sin + dz * cos]; };
    x.save(); x.translate(S / 2, S / 2);
    x.font = `700 ${11 * this.dpr}px Barlow, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const [lm, t] of [[LM.home, 'H'], [LM.shop, 'S'], [LM.mosque, 'M'], [LM.garage, 'G'], [LM.casino, 'C']]) {
      const [sx, sy] = toS(lm.x, lm.z); if (sx * sx + sy * sy > R * R) continue;
      x.fillStyle = 'rgba(15,10,12,.85)'; x.beginPath(); x.arc(sx, sy, 7 * this.dpr, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillText(t, sx, sy + 0.5);
    }
    for (const b of this.blips()) {
      let [sx, sy] = toS(b.x, b.z); const d = Math.hypot(sx, sy);
      if (d > R) { if (!b.edge) continue; sx *= R / d; sy *= R / d; }
      const r = b.r * this.dpr;
      x.fillStyle = b.c; x.strokeStyle = '#111'; x.lineWidth = 1.5 * this.dpr;
      if (b.plus) { drawPlus(x, sx, sy, r * 1.25, this.dpr); continue; }
      x.beginPath(); if (b.sq) x.rect(sx - r, sy - r, r * 2, r * 2); else x.arc(sx, sy, r, 0, 7); x.fill(); x.stroke();
      if (b.ring && d <= R) { x.strokeStyle = b.c; x.beginPath(); x.arc(sx, sy, r + 3 * this.dpr + Math.sin(G.t * 5) * 2, 0, 7); x.stroke(); }
    }
    // player arrow
    const h = P.car ? P.car.heading : P.heading;
    x.rotate(cy - h);
    x.fillStyle = '#fff'; x.strokeStyle = '#111'; x.lineWidth = 2 * this.dpr; const a = 8 * this.dpr;
    x.beginPath(); x.moveTo(0, a * 1.2); x.lineTo(a * 0.8, -a * 0.8); x.lineTo(0, -a * 0.3); x.lineTo(-a * 0.8, -a * 0.8); x.closePath(); x.fill(); x.stroke();
    x.restore();
  },
  mapWorld() { return WM; },
  drawBig() {
    const c = this.el.bigMap, x = c.getContext('2d'), S = c.width, k = S / WM;
    x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(this.base, 0, 0, S, S);
    const toS = (wx, wz) => [(wx + WM / 2) * k, (wz + WM / 2) * k];
    x.font = '700 15px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const labels = [[LM.home, 'Home'], [LM.shop, "Mom's shop"], [LM.mosque, 'Masjid an-Noor'], [LM.garage, "Rami's garage"], [LM.casino, 'Velvet Casino'], [LM.karim, "Karim's bakery"]];
    for (const [lm, t] of labels) { const [sx, sy] = toS(lm.x, lm.z); x.fillStyle = 'rgba(15,10,12,.85)'; const w = x.measureText(t).width + 12; x.fillRect(sx - w / 2, sy - 11, w, 22); x.fillStyle = '#fff'; x.fillText(t, sx, sy); }
    x.font = '400 22px Anton, Impact, sans-serif'; x.fillStyle = 'rgba(20,12,16,.55)';
    for (const [t, wx, wz] of [['OLD QUARTER', -90, 260], ['DOWNTOWN', 280, -170], ['THE STRIP', 460, 160], ['THE DOCKS', 640, -400], ['THE HILLS', 100, -600], ['PARK', 10, -120], ['WEST TOWERS', -440, -360], ['PALM GARDENS', -400, 40], ['WESTSIDE', -560, 400], ['THE YARDS', 500, 610], ['SOUTH END', 40, 610]]) { const [sx, sy] = toS(wx, wz); x.fillText(t, sx, sy); }
    for (const p of G.mapPings || []) if (G.t < p.until) { const [sx, sy] = toS(p.x, p.z); x.strokeStyle = '#ffd23f'; x.lineWidth = 3; x.beginPath(); x.arc(sx, sy, 12 + Math.sin(G.t * 6) * 3, 0, 7); x.stroke(); x.fillStyle = '#ffd23f'; x.font = '700 14px Barlow, sans-serif'; x.fillText(p.who || '', sx, sy - 24); }
    for (const b of this.blips()) { const [sx, sy] = toS(b.x, b.z); if (b.plus) { drawPlus(x, sx, sy, 9, 1); continue; } x.fillStyle = b.c; x.strokeStyle = '#111'; x.lineWidth = 2; x.beginPath(); if (b.sq) x.rect(sx - 6, sy - 6, 12, 12); else x.arc(sx, sy, b.r + 2, 0, 7); x.fill(); x.stroke(); }
    const P = G.player, p = P.car ? P.car.pos : P.pos, [sx, sy] = toS(p.x, p.z), h = P.car ? P.car.heading : P.heading;
    x.save(); x.translate(sx, sy); x.rotate(-h); x.fillStyle = '#fff'; x.strokeStyle = '#111'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, 12); x.lineTo(9, -9); x.lineTo(0, -4); x.lineTo(-9, -9); x.closePath(); x.fill(); x.stroke(); x.restore();
  },
};
