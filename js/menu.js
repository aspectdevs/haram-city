import { G, THREE, clamp } from './core.js';
import { Settings, ACTIONS, keyName } from './settings.js';
import { Sound } from './audio.js';
import { LM } from './world.js';
import { HUD } from './hud.js';

// ---------- Title screen, settings, saves, credits and the boot intro ----------
const $ = (id) => document.getElementById(id);
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const ease = (t) => t * t * (3 - 2 * t);
const SAVE_KEY = 'haramcity.save.v1';
function readSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && typeof s.mission === 'number') return s; } catch (e) {} return null; }
function ago(t) {
  if (!t) return ''; const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
function playTime(s) { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; }
function soulWord(v) { return v < 15 ? 'Clean' : v < 40 ? 'Slipping' : v < 65 ? 'Compromised' : v < 85 ? 'Lost' : 'Gone'; }

export const Menu = {
  init(o) {
    this.o = o; // { story, start(fresh), applyQuality(q), titleCam() }
    HUD.saved = (auto) => this.savedPip(auto);
    this.fillFile();
    $('bNew').onclick = () => { if (readSave()) this.confirm('Start a new story?', 'Your saved progress will be replaced when the new story saves. Clear it for good from Settings.', 'Start over', () => o.start(true)); else o.start(true); };
    $('bCont').onclick = () => o.start(false);
    $('bSettings').onclick = () => this.openSettings();
    $('bCredits').onclick = () => this.credits();
    this.setupSettings();
    addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || G.capturingKey) return;
      if (!$('confirm').classList.contains('hide')) { $('confirm').classList.add('hide'); G.pressed.Escape = false; }
      else if (!$('settings').classList.contains('hide')) { this.closeSettings(); G.pressed.Escape = false; }
    });
  },
  // ---- the case file on the title screen ----
  fillFile() {
    const s = readSave(), list = this.o.story.list(), total = list.length;
    const done = s ? (s.roam ? total : s.mission) : 0, cur = s && !s.roam ? s.mission : -1;
    const tr = $('fTrack'); tr.innerHTML = '';
    let lastCh = 0;
    list.forEach((m, i) => {
      const li = document.createElement('li'); li.textContent = i + 1; li.dataset.t = `Ch ${m.ch} · ${m.title}`;
      if (i < done) li.className = 'done'; if (i === cur) li.className = 'now';
      if (m.ch !== lastCh && i) li.classList.add('ch'); lastCh = m.ch; tr.appendChild(li);
    });
    if (!s) { $('fState').textContent = 'NEW FILE'; $('fChap').textContent = 'Chapter One · ' + list[0].title; }
    else if (s.roam) { $('fState').textContent = s.ending ? `ENDING ${s.ending}` : 'FREE ROAM'; $('fChap').textContent = s.ending === 'A' ? 'King of Haram City' : s.ending === 'B' ? 'The Way Back' : 'Free roam'; }
    else { const m = list[Math.min(s.mission, total - 1)]; $('fState').textContent = `MISSION ${s.mission + 1} / ${total}`; $('fChap').textContent = `Chapter ${WORDS[m.ch] || m.ch} · ${m.title}`; }
    const soul = s ? s.soul : 0;
    $('fSoulMark').style.left = `calc(${clamp(soul, 0, 100)}% - 1px)`;
    $('fSoulTxt').textContent = soulWord(soul);
    $('fCash').textContent = '$' + (s ? s.money : 0).toLocaleString('en-US');
    $('fTime').textContent = playTime(s && s.playT);
    const w = s && s.wallets ? Object.values(s.wallets) : [];
    $('fWal').textContent = w.length ? `${w.filter((x) => x === 'returned').length} returned` : 'None yet';
    $('fWal').previousElementSibling.textContent = 'Wallets';
    $('fSaved').textContent = s && s.savedAt ? `Saved ${ago(s.savedAt)} · the game autosaves as you play` : 'The game autosaves as you play.';
    if (s && (s.mission > 0 || s.roam)) {
      $('bCont').classList.remove('hide');
      $('contSub').textContent = s.roam ? 'Free roam' : `Mission ${s.mission + 1} of ${total} · ${list[s.mission].title}`;
      $('bNew').querySelector('small').textContent = 'Start again from Chapter One'; $('bNew').classList.add('alt');
    } else { $('bCont').classList.add('hide'); $('bNew').classList.remove('alt'); $('bNew').querySelector('small').textContent = 'Seven chapters · two endings'; }
    const si = $('sSaveInfo'); if (si) si.textContent = s ? `${s.roam ? 'Free roam' : `Mission ${s.mission + 1} of ${total}`} · $${(s.money || 0).toLocaleString('en-US')} · saved ${ago(s.savedAt) || 'earlier'}` : 'No save yet.';
    $('sClear').disabled = !s;
  },
  savedPip(auto) {
    const p = $('savedPip'); p.textContent = auto ? 'Autosaved' : 'Game saved'; p.classList.remove('hide', 'done');
    clearTimeout(this.pipT); setTimeout(() => p.classList.add('done'), 500); this.pipT = setTimeout(() => p.classList.add('hide'), 2200);
  },
  confirm(title, text, yes, fn) {
    $('cfTitle').textContent = title; $('cfText').textContent = text; $('cfYes').textContent = yes;
    $('confirm').classList.remove('hide');
    $('cfNo').onclick = () => $('confirm').classList.add('hide');
    $('cfYes').onclick = () => { $('confirm').classList.add('hide'); fn(); };
    $('cfNo').focus();
  },
  // ---- settings ----
  openSettings() { this.fillFile(); this.syncSettings(); $('settings').classList.remove('hide'); if (document.pointerLockElement) document.exitPointerLock(); },
  closeSettings() { $('settings').classList.add('hide'); this.cancelCapture(); },
  setupSettings() {
    const st = G.settings;
    $('sClose').onclick = () => this.closeSettings();
    $('settings').addEventListener('pointerdown', (e) => { if (e.target.id === 'settings') this.closeSettings(); });
    for (const b of document.querySelectorAll('#sTabs button')) b.onclick = () => {
      for (const x of document.querySelectorAll('#sTabs button')) x.classList.toggle('on', x === b);
      for (const p of document.querySelectorAll('.spane')) p.classList.toggle('hide', p.dataset.p !== b.dataset.t);
      this.cancelCapture();
    };
    for (const r of document.querySelectorAll('[data-vol]')) r.oninput = () => { st.vol[r.dataset.vol] = r.value / 100; r.nextElementSibling.textContent = r.value; Sound.applyVolume(); Settings.save(); };
    $('sMute').onchange = () => { Sound.init(); Sound.setMuted($('sMute').checked); const m = $('mSnd'); if (m) m.textContent = 'SOUND: ' + (G.muted ? 'OFF' : 'ON'); };
    $('sSens').oninput = () => { st.sens = $('sSens').value / 100; $('sSens').nextElementSibling.textContent = st.sens.toFixed(1) + '×'; Settings.save(); };
    $('sInv').onchange = () => { st.invertY = $('sInv').checked; Settings.save(); };
    for (const b of document.querySelectorAll('#sGfx button')) b.onclick = () => { st.quality = b.dataset.q; Settings.save(); this.o.applyQuality(b.dataset.q); this.syncSettings(); };
    for (const b of document.querySelectorAll('[data-reset]')) b.onclick = () => { Settings.reset(b.dataset.reset); Sound.applyVolume(); this.syncSettings(); };
    $('sClear').onclick = () => this.confirm('Clear your progress?', 'Your story save will be deleted for good: missions, cash, soul and wallets. Settings are kept.', 'Delete save', () => {
      try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
      this.fillFile(); this.syncSettings();
    });
    // key binds: click a key, press the new one (Esc cancels). Taking a key from another action swaps them.
    addEventListener('keydown', (e) => {
      if (!this.capture) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const id = this.capture.id;
      if (e.code !== 'Escape') {
        const mine = Settings.bind(id);
        const other = ACTIONS.flatMap((g) => g[1]).find((a) => a[0] !== id && Settings.bind(a[0]) === e.code);
        if (other) st.binds[other[0]] = mine;
        st.binds[id] = e.code;
        for (const a of ACTIONS.flatMap((g) => g[1])) if (st.binds[a[0]] === a[2]) delete st.binds[a[0]];
        Settings.save();
      }
      this.cancelCapture(); this.syncSettings();
    }, true);
  },
  cancelCapture() { if (this.capture) { this.capture.btn.classList.remove('wait'); this.capture = null; } setTimeout(() => (G.capturingKey = false), 0); },
  syncSettings() {
    const st = G.settings;
    for (const r of document.querySelectorAll('[data-vol]')) { r.value = Math.round((st.vol[r.dataset.vol] ?? 1) * 100); r.nextElementSibling.textContent = r.value; }
    $('sMute').checked = !!G.muted;
    $('sSens').value = Math.round(st.sens * 100); $('sSens').nextElementSibling.textContent = st.sens.toFixed(1) + '×';
    $('sInv').checked = !!st.invertY;
    for (const b of document.querySelectorAll('#sGfx button')) b.classList.toggle('on', b.dataset.q === G.quality);
    const box = $('sKeys'); box.innerHTML = '';
    for (const [group, acts] of ACTIONS) {
      const h = document.createElement('h3'); h.textContent = group; box.appendChild(h);
      for (const [id, label, def] of acts) {
        const row = document.createElement('div'); row.className = 'krow';
        const k = Settings.bind(id);
        row.innerHTML = `<span>${label}</span><button aria-label="Change key for ${label}">${keyName(k)}</button>`;
        const btn = row.querySelector('button'); if (k !== def) btn.classList.add('clash');
        btn.title = k !== def ? `Default: ${keyName(def)}` : 'Default key';
        btn.onclick = () => { this.cancelCapture(); this.capture = { id, btn }; G.capturingKey = true; btn.classList.add('wait'); btn.textContent = 'Press a key…'; };
        box.appendChild(row);
      }
    }
  },
  // ---- credits, with their own music ----
  async credits() {
    $('title').classList.add('hide'); G.creditsOn = true; Sound.init();
    await this.o.story.credits();
    G.creditsOn = false; $('title').classList.remove('hide');
  },
  // ---- the boot intro: press a key (that's what lets the browser play sound), then ~7 s ----
  boot(done) {
    const el = $('boot'); el.classList.remove('hide');
    const go = () => {
      removeEventListener('keydown', go, true); el.removeEventListener('pointerdown', go);
      Sound.init(); if (Sound.ctx && Sound.ctx.resume) Sound.ctx.resume().catch(() => {});
      this.play(done);
    };
    // if the browser already allows sound (you've played before), skip the gate
    if (Sound.ctx && Sound.ctx.state === 'running') { this.play(done); return; }
    addEventListener('keydown', go, true); el.addEventListener('pointerdown', go);
  },
  play(done) {
    const el = $('boot');
    el.classList.add('play'); G.bootT = 0; G.booting = true;
    Sound.whooshBig && Sound.whooshBig();
    setTimeout(() => el.classList.add('by'), 250);
    const skip = (e) => { if (G.bootT > 0.6) finish(); };
    const finish = () => {
      if (!G.booting) return; G.booting = false; G.bootCam = null;
      removeEventListener('keydown', skip, true); el.removeEventListener('pointerdown', skip);
      el.classList.add('out'); setTimeout(() => el.classList.add('hide'), 700);
      done();
    };
    this.finish = finish;
    setTimeout(() => { addEventListener('keydown', skip, true); el.addEventListener('pointerdown', skip); }, 50);
  },
  // the camera path for the intro: low through the Strip's neon, a crane up over the city,
  // then a hand-off to the title screen's slow orbit
  update(dt) {
    if (!G.booting) return;
    const t = (G.bootT += dt), el = $('boot'), c = LM.casino, cam = G.camera;
    if (t > 0.9 && !el.classList.contains('open')) el.classList.add('open');
    if (t > 3.6 && !this.slammed) { this.slammed = true; el.classList.add('slam', 'flash'); Sound.slam && Sound.slam(); }
    const A = new THREE.Vector3(c.x + 150, 7, c.z + 70), B = new THREE.Vector3(c.x + 55, 14, c.z + 26), C = new THREE.Vector3(c.x + 10, 120, c.z + 160);
    const look1 = new THREE.Vector3(c.x, 40, c.z - 7);
    const orbit = this.o.titleCam();
    let p, l;
    if (t < 3.6) { const k = ease(t / 3.6); p = A.clone().lerp(B, k); l = look1; }
    else if (t < 5.6) { const k = ease((t - 3.6) / 2); p = B.clone().lerp(C, k); l = look1.clone().lerp(orbit.look, k * 0.6); }
    else { const k = ease(Math.min(1, (t - 5.6) / 1.6)); p = C.clone().lerp(orbit.pos, k); l = look1.clone().lerp(orbit.look, 0.6 + 0.4 * k); }
    cam.position.copy(p); cam.lookAt(l);
    G.bootCam = true;
    if (t > 7.2) this.finish();
  },
};
