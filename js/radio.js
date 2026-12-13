
// ---------- Radio: every station is generated live, so no songs are shipped or borrowed ----------
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const STATIONS = [
  { name: 'RADIO OFF' },
  { name: 'HITS 101.7', sub: 'Pop, all day', bpm: 116, songs: ['Neon Summer · The Dunes', 'Call Me After Maghrib · Layla Star', 'Highway Hearts · Nova Kid', 'Golden Hour · Sami & the Palms'] },
  { name: 'NOOR FM 92.4', sub: 'Nasheeds · voice and daf', bpm: 92, songs: ['Lanterns at Fajr · Old Quarter Choir', 'Paths of Mercy · Brothers of the Masjid', 'The Patient Heart · Noor Ensemble'] },
  { name: 'SALAH 99.1', sub: 'Prayer and reflection', bpm: 56, songs: [] },
  { name: 'VELVET FM 88.8', sub: 'Strip beats', bpm: 140, songs: ['No Questions · Rami ft. Viper', 'Strip Lights · Lil Jinx', 'Purple Ledger · The Family'] },
];
export const DHIKR = [
  ['SubhanAllah', 'Glory be to God'], ['Alhamdulillah', 'All praise is for God'], ['Allahu Akbar', 'God is the Greatest'],
  ['Astaghfirullah', 'I seek God\'s forgiveness'], ['La ilaha illa Allah', 'There is no god but God'], ['Bismillah', 'In the name of God'],
  ['Hasbunallahu wa ni\'mal wakeel', 'God is enough for us, and the best guardian'], ['Rabbi zidni ilma', 'My Lord, increase me in knowledge'],
];
export const Radio = {
  st: 0, next: 0, step: 0, out: null,
  setup(S) {
    const ctx = S.ctx; this.S = S;
    this.out = ctx.createGain(); this.out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70;
    this.out.connect(hp); hp.connect(lp); lp.connect(S.master);
    // shared reverb-ish echo for the nasheed and prayer stations
    this.echo = ctx.createDelay(1); this.echo.delayTime.value = 0.31; const fb = ctx.createGain(); fb.gain.value = 0.32; const wet = ctx.createGain(); wet.gain.value = 0.35;
    this.echo.connect(fb); fb.connect(this.echo); this.echo.connect(wet); wet.connect(this.out);
  },
  env(o, g, t, a, d, v) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); o.start(t); o.stop(t + a + d + 0.05); },
  note(f, t, d, type = 'triangle', v = 0.05, a = 0.01, fx) {
    const c = this.S.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f;
    o.connect(g); g.connect(this.out); if (fx) g.connect(this.echo); this.env(o, g, t, a, d, v); return o;
  },
  noise(t, d, v, type, f, q = 1) {
    const c = this.S.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.S.noise; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    s.connect(fl); fl.connect(g); g.connect(this.out);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.start(t, Math.random()); s.stop(t + d + 0.05);
  },
  kick(t, v = 0.5, low = 42) { const c = this.S.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(low, t + 0.12); o.connect(g); g.connect(this.out); this.env(o, g, t, 0.004, 0.3, v); },
  voice(f, t, d, v = 0.05) { // a soft sung "ah": two saws through vowel formants, with vibrato
    const c = this.S.ctx, g = c.createGain(), mix = c.createGain(); mix.gain.value = 1;
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 5.2; vg.gain.value = f * 0.012; vib.connect(vg);
    for (const det of [0, 4]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; vg.connect(o.frequency); o.connect(mix); o.start(t); o.stop(t + d + 0.3); }
    vib.start(t); vib.stop(t + d + 0.3);
    for (const [ff, q, gv] of [[750, 6, 1], [1150, 8, 0.5], [2600, 10, 0.18]]) { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = ff; b.Q.value = q; const bg = c.createGain(); bg.gain.value = gv; mix.connect(b); b.connect(bg); bg.connect(g); }
    g.connect(this.out); g.connect(this.echo);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.09); g.gain.setValueAtTime(v, t + d * 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.25);
  },
  // one sixteenth-note step of each station
  pop(i, t, s16) {
    const bar = Math.floor(i / 16) % 4, k = i % 16, ch = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]][bar];
    if (k % 4 === 0) this.kick(t, 0.45);
    if (k === 4 || k === 12) { this.noise(t, 0.18, 0.22, 'bandpass', 1800, 0.8); this.note(190, t, 0.1, 'triangle', 0.06); }
    if (k % 2 === 1) this.noise(t, 0.04, 0.07, 'highpass', 7000);
    if (k % 2 === 0) this.note(mtof(ch[0] - 24), t, s16 * 1.6, 'sawtooth', 0.045, 0.005);
    if (k === 0) for (const n of ch) this.note(mtof(n), t, s16 * 15, 'triangle', 0.022, 0.08);
    const mel = [0, -1, 2, -1, 1, -1, 2, 0, -1, 1, -1, 2, -1, 1, 0, -1];
    const m = mel[(k + bar * 3) % 16];
    if (m >= 0) this.note(mtof(ch[m] + 12), t, s16 * 1.8, 'square', 0.022, 0.005);
  },
  nasheed(i, t, s16) {
    const k = i % 16, phrase = Math.floor(i / 64) % 2;
    // daf: dum on 0 and 10, tak on 4, 6, 12, a soft roll on 14
    if (k === 0 || k === 10) { this.kick(t, 0.38, 60); this.noise(t, 0.12, 0.08, 'lowpass', 400); }
    if (k === 4 || k === 6 || k === 12) this.noise(t, 0.07, 0.16, 'bandpass', 2400, 1.4);
    if (k === 14 || k === 15) this.noise(t, 0.05, 0.06, 'bandpass', 3200, 1.4);
    if (i % 64 === 0) { this.note(mtof(38), t, s16 * 63, 'sine', 0.03, 0.6, true); this.note(mtof(45), t, s16 * 63, 'sine', 0.02, 0.6, true); }
    // Hijaz on D: D Eb F# G A Bb C D
    const sc = [62, 63, 66, 67, 69, 70, 72, 74];
    const A = [[0, 4], [2, 2], [3, 2], [4, 6], [3, 2], [2, 4], [1, 2], [0, 6], [-1, 4], [2, 4], [4, 4], [5, 4], [4, 2], [3, 2], [2, 4], [0, 8]];
    const B = [[4, 4], [5, 2], [7, 2], [7, 4], [5, 4], [4, 6], [3, 2], [2, 4], [-1, 4], [4, 4], [3, 2], [2, 2], [1, 4], [2, 2], [1, 2], [0, 8]];
    const P = phrase ? B : A; let pos = 0; const at = i % 64;
    for (const [deg, len] of P) { if (pos === at && deg >= 0) this.voice(mtof(sc[deg] - 12), t, s16 * len * 0.95, 0.07); pos += len; if (pos > at) break; }
  },
  prayer(i, t, s16) {
    if (i % 32 === 0) { const ch = [[50, 57, 62, 66], [47, 54, 59, 62], [52, 59, 64, 67], [45, 52, 57, 61]][Math.floor(i / 32) % 4]; ch.forEach((n, j) => this.note(mtof(n), t + j * 0.05, s16 * 34, 'sine', 0.025, 1.6, true)); }
    if (i % 16 === 8 && Math.random() < 0.5) this.note(mtof(74 + [0, 2, 5, 7][Math.floor(Math.random() * 4)]), t, 2.2, 'sine', 0.02, 0.01, true);
  },
  velvet(i, t, s16) {
    const k = i % 16, bar = Math.floor(i / 16) % 4, root = [41, 41, 44, 39][bar];
    if (k === 0 || k === 7 || (k === 10 && bar % 2)) { const c = this.S.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(mtof(root), t); if (k === 7) o.frequency.exponentialRampToValueAtTime(mtof(root - 5), t + s16 * 3); o.connect(g); g.connect(this.out); this.env(o, g, t, 0.005, s16 * 5, 0.32); this.kick(t, 0.3, 45); }
    if (k === 8) { this.noise(t, 0.16, 0.2, 'bandpass', 1500, 0.7); this.noise(t, 0.05, 0.12, 'highpass', 5000); }
    const roll = bar === 3 && k >= 12;
    if (k % 2 === 0 || roll) this.noise(t, 0.03, roll ? 0.05 : 0.06, 'highpass', 8000);
    if (roll) this.noise(t + s16 / 2, 0.03, 0.04, 'highpass', 8000);
    if (k % 4 === 2) this.note(mtof([65, 68, 72, 70][(k / 4 + bar) % 4 | 0]), t, s16 * 3, 'triangle', 0.025, 0.003);
  },
  set(st) { this.st = st; this.step = 0; if (this.S && this.S.ctx) this.next = this.S.ctx.currentTime + 0.05; },
  update(on) {
    if (!this.out) return;
    const c = this.S.ctx, t = c.currentTime, live = on && this.st > 0;
    this.out.gain.setTargetAtTime(live ? (this.duckUntil > t ? 0.14 : 0.55) : 0, t, 0.08);
    if (!live) { this.next = t + 0.05; return; }
    const S = STATIONS[this.st], s16 = 60 / S.bpm / 4, fn = ['', 'pop', 'nasheed', 'prayer', 'velvet'][this.st];
    if (this.next < t) this.next = t + 0.02;
    while (this.next < t + 0.18) { this[fn](this.step, this.next, s16); this.step++; this.next += s16; }
  },
};
