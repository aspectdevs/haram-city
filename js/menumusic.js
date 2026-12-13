// Title-screen music: a slow, warm night-drive groove in D Hijaz (D Eb F# G A Bb C).
// Soft pad chords, a deep bass, a darbuka-style hand-drum pattern and a plucked,
// oud-like melody that changes every loop. Everything is synthesised; a small
// look-ahead scheduler queues notes a fraction of a second ahead of the clock.
const BPM = 92, BEAT = 60 / BPM, STEP = BEAT / 4; // sixteenth notes
const D = 146.83, mt = (s) => D * Math.pow(2, s / 12);
// scale degrees in semitones above D
const HIJAZ = [0, 1, 4, 5, 7, 8, 10, 12, 13, 16, 17, 19];
// four bars per loop: D, Cm, Bb, D (chord tones in semitones from D)
const CHORDS = [[0, 4, 7], [-2, 1, 5], [-4, 0, 5], [0, 4, 7]];
const BASS = [0, -2, -4, 0];
// darbuka: D = doum (low), T = tek (high), k = ka (soft tek), . = rest
const DRUM = 'D..kT.k.D.D.T.k.';
const MELODY = [
  [7, -1, 8, 7, 4, -1, 5, 4, 1, -1, 0, -1, -1, -1, -1, -1],
  [10, -1, 8, 7, 8, -1, 7, 5, 4, -1, 5, 4, 1, -1, 0, -1],
  [12, 13, 12, 10, 8, -1, 10, 8, 7, -1, -1, 5, 4, -1, -1, -1],
  [4, 5, 7, -1, 8, 7, 5, 4, 1, 0, 1, 4, 0, -1, -1, -1],
];

export const MenuMusic = {
  on: false, gain: null, next: 0, step: 0, bar: 0, loop: 0, timer: 0,
  setup(S) {
    const ctx = S.ctx;
    this.S = S; this.ctx = ctx;
    this.gain = ctx.createGain(); this.gain.gain.value = 0; this.gain.connect(S.music);
    // a short stereo-ish echo gives the pluck and pad some space
    this.echo = ctx.createDelay(1); this.echo.delayTime.value = BEAT * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.32; const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 2200;
    this.echo.connect(ef); ef.connect(fb); fb.connect(this.echo); ef.connect(this.gain);
    this.send = ctx.createGain(); this.send.gain.value = 0.35; this.send.connect(this.echo);
  },
  // called every frame with whether the menu is showing
  update(want, credits = false) {
    if (!this.gain) return;
    const t = this.ctx.currentTime;
    // the credits get their own arrangement: it restarts, slower and sung, with a ney-like lead
    if (credits !== this.credits) { this.credits = credits; if (this.on) { this.step = 0; this.next = t + 0.3; } }
    if (want && !this.on) {
      this.on = true; this.next = t + 0.1; this.step = 0; this.bar = 0;
      this.gain.gain.cancelScheduledValues(t); this.gain.gain.setTargetAtTime(0.95, t, 1.2);
    } else if (!want && this.on) {
      this.on = false; this.gain.gain.cancelScheduledValues(t); this.gain.gain.setTargetAtTime(0, t, 0.5);
    }
    if (!this.on) return;
    const st = this.credits ? STEP * 1.25 : STEP;
    while (this.next < t + 0.25) { (this.credits ? this.playCredits : this.play).call(this, this.step, this.next, st); this.next += st; this.step++; }
  },
  play(i, when) {
    const s = i % 16, bar = Math.floor(i / 16) % 4, loop = Math.floor(i / 64);
    if (s === 0) { this.pad(CHORDS[bar], when, BEAT * 4); this.bass(BASS[bar], when); }
    if (s === 10) this.bass(BASS[bar] + (bar === 3 ? 7 : 0), when, 0.5);
    // the drums come in after the first loop
    if (loop > 0 || bar >= 2) { const d = DRUM[s]; if (d === 'D') this.doum(when); else if (d === 'T') this.tek(when, 0.16); else if (d === 'k') this.tek(when, 0.07); }
    if (loop > 0 && s % 2 === 0) this.shaker(when, s % 4 ? 0.02 : 0.035);
    // the melody rests on the first loop, then alternates phrases with small variations
    if (loop > 0) {
      const ph = MELODY[(bar + (loop % 2) * 2) % 4], n = ph[s];
      if (n >= 0) this.pluck(n + (loop % 3 === 2 && s === 0 ? 12 : 0), when);
    }
  },
  // credits: pads and bass from bar one, a breathy ney melody in long notes, soft hand drum later
  playCredits(i, when, st) {
    const s = i % 16, bar = Math.floor(i / 16) % 4, loop = Math.floor(i / 64);
    if (s === 0) { this.pad(CHORDS[bar], when, st * 16); this.bass(BASS[bar], when, 2); }
    if (loop > 0 && (s === 0 || s === 10)) this.doum(when);
    if (loop > 0 && (s === 4 || s === 12)) this.tek(when, 0.08);
    const ph = MELODY[(bar + loop) % 4], n = ph[s];
    if (n >= 0 && (s % 4 === 0 || loop > 1)) this.ney(n + 12, when, st * (s % 4 === 0 ? 3.6 : 1.8));
    if (loop > 0 && n >= 0 && s % 2 === 0) this.pluck(n, when);
  },
  ney(n, when, dur) {
    const c = this.ctx, f = mt(n), o = c.createOscillator(), g = c.createGain(), vib = c.createOscillator(), vg = c.createGain();
    o.type = 'sine'; o.frequency.value = f; vib.frequency.value = 5; vg.gain.value = f * 0.01; vib.connect(vg); vg.connect(o.frequency);
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(0.05, when + 0.12); g.gain.setValueAtTime(0.05, when + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.3);
    o.connect(g); g.connect(this.gain); g.connect(this.send); o.start(when); o.stop(when + dur + 0.35); vib.start(when); vib.stop(when + dur + 0.35);
    this.noise(when, dur * 0.5, 0.012, 'bandpass', f * 2, 3);
  },
  osc(type, f, when, dur, vol, out, attack = 0.005, filt) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(vol, when + attack); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    let node = o;
    if (filt) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(filt[0], when); fl.frequency.exponentialRampToValueAtTime(filt[1], when + dur); o.connect(fl); node = fl; }
    node.connect(g); g.connect(out || this.gain); o.start(when); o.stop(when + dur + 0.05);
    return g;
  },
  pad(chord, when, dur) {
    for (const n of chord) for (const det of [-6, 6]) {
      const g = this.osc('sawtooth', mt(n) * Math.pow(2, det / 1200), when, dur + 0.6, 0.018, null, 0.9, [900, 500]);
      g.connect(this.send);
    }
  },
  bass(n, when, len = 1.6) { this.osc('sine', mt(n) / 4, when, BEAT * len * 2, 0.2, null, 0.01); this.osc('triangle', mt(n) / 2, when, BEAT * len, 0.05, null, 0.01, [600, 150]); },
  pluck(n, when) {
    const f = mt(n) * 2;
    const g = this.osc('triangle', f, when, 0.55, 0.09, null, 0.003, [3200, 500]);
    this.osc('sawtooth', f * 1.002, when, 0.3, 0.025, null, 0.003, [2400, 300]);
    g.connect(this.send);
  },
  noise(when, dur, vol, type, freq, q = 1) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.S.noise;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(f); f.connect(g); g.connect(this.gain); src.start(when, Math.random()); src.stop(when + dur + 0.02);
  },
  doum(when) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(120, when); o.frequency.exponentialRampToValueAtTime(58, when + 0.25);
    g.gain.setValueAtTime(0.32, when); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.4);
    o.connect(g); g.connect(this.gain); o.start(when); o.stop(when + 0.45);
  },
  tek(when, vol) { this.noise(when, 0.07, vol, 'bandpass', 3200, 1.5); this.osc('sine', 820, when, 0.05, vol * 0.4); },
  shaker(when, vol) { this.noise(when, 0.05, vol, 'highpass', 7000); },
};
