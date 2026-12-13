import { G, clamp } from './core.js';
import { Radio } from './radio.js';
import { MenuMusic } from './menumusic.js';

// All sound is synthesised with WebAudio, so the page ships no audio files.
export const Sound = {
  ctx: null, master: null, ok: false,
  init() {
    // test pages (?debug or ?silent) never make a sound
    if (/[?&](debug|silent)\b/.test(location.search)) return;
    if (this.ctx) { this.ctx.resume && this.ctx.resume().catch(() => {}); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      const ctx = (this.ctx = new C());
      this.master = ctx.createGain(); this.master.gain.value = G.muted ? 0 : 0.8 * this.vol('master'); this.master.connect(ctx.destination);
      // two buses under the master: music (menu, credits, car radio) and everything else
      this.music = ctx.createGain(); this.music.gain.value = this.vol('music'); this.music.connect(this.master);
      this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = this.vol('sfx'); this.sfxBus.connect(this.master);
      // noise buffer
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = i % 2 ? w : last * 3.5; }
      this.noise = nb;
      // engine
      this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
      this.engF = ctx.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 500;
      this.eo1 = ctx.createOscillator(); this.eo1.type = 'sawtooth'; this.eo1.frequency.value = 50;
      this.eo2 = ctx.createOscillator(); this.eo2.type = 'square'; this.eo2.frequency.value = 25;
      const g2 = ctx.createGain(); g2.gain.value = 0.5;
      this.eo1.connect(this.engF); this.eo2.connect(g2); g2.connect(this.engF); this.engF.connect(this.engGain); this.engGain.connect(this.sfxBus);
      this.eo1.start(); this.eo2.start();
      // siren
      this.sirGain = ctx.createGain(); this.sirGain.gain.value = 0;
      this.sir = ctx.createOscillator(); this.sir.type = 'triangle'; this.sir.frequency.value = 700;
      this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 0.9; const lg = ctx.createGain(); lg.gain.value = 260;
      this.lfo.connect(lg); lg.connect(this.sir.frequency); this.sir.connect(this.sirGain); this.sirGain.connect(this.sfxBus); this.sir.start(); this.lfo.start();
      // ambience: city rumble + rain + unease drone
      const amb = ctx.createBufferSource(); amb.buffer = nb; amb.loop = true;
      const af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 260;
      this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0.05; amb.connect(af); af.connect(this.ambGain); this.ambGain.connect(this.sfxBus); amb.start();
      const rn = ctx.createBufferSource(); rn.buffer = nb; rn.loop = true; rn.playbackRate.value = 0.7;
      const rf = ctx.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 2400; rf.Q.value = 0.4;
      this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0; rn.connect(rf); rf.connect(this.rainGain); this.rainGain.connect(this.sfxBus); rn.start();
      this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0; this.droneGain.connect(this.sfxBus);
      for (const f of [55, 55.6, 82.4]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(this.droneGain); o.start(); }
      // horn
      this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0; this.hornGain.connect(this.sfxBus);
      for (const f of [392, 494]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1400; o.connect(hf); hf.connect(this.hornGain); o.start(); }
      Radio.setup(this);
      MenuMusic.setup(this);
      this.ok = true;
    } catch (e) { this.ok = false; }
  },
  setMuted(m) { G.muted = m; this.applyVolume(); },
  // volumes from the settings (0..1 each)
  vol(k) { const v = G.settings && G.settings.vol; return v && typeof v[k] === 'number' ? v[k] : 1; },
  applyVolume() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(G.muted ? 0 : 0.8 * this.vol('master'), t, 0.05);
    this.music.gain.setTargetAtTime(this.vol('music'), t, 0.05); this.sfxBus.gain.setTargetAtTime(this.vol('sfx'), t, 0.05);
    if (this.voiceBus) this.voiceBus.gain.setTargetAtTime(this.vol('voice'), t, 0.05);
  },
  // a big low hit for the title card
  slam() { if (!this.ctx) return; this.tone(48, 1.6, 'sine', 0.55, 0, 30); this.noiseBurst(0.5, 0.3, 700); this.tone(96, 0.5, 'sawtooth', 0.08, 0, 50); },
  whooshBig() { if (!this.ctx) return; this.noiseBurst(1.1, 0.12, 900); },
  tone(f, dur = 0.15, type = 'sine', vol = 0.15, when = 0, slide) {
    if (!this.ok) return;
    const t = this.ctx.currentTime + when, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  },
  noiseBurst(dur, vol, freq = 900) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  },
  blip() { this.tone(880, 0.08, 'triangle', 0.08); },
  coin() { this.tone(988, 0.1, 'square', 0.06); this.tone(1319, 0.25, 'square', 0.06, 0.08); },
  crash(i) { this.noiseBurst(0.35, clamp(i / 22, 0.08, 0.6), 700); this.tone(70, 0.25, 'sine', clamp(i / 30, 0.05, 0.4)); },
  chime() { [523, 659, 784].forEach((f, i) => this.tone(f, 1.6, 'sine', 0.07, i * 0.18)); },
  sting() { [110, 116.5, 164.8].forEach((f) => this.tone(f, 1.4, 'sawtooth', 0.04, 0, f * 0.7)); this.noiseBurst(0.6, 0.06, 300); },
  fail() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.1, i * 0.18)); },
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.09, i * 0.1)); },
  beep(hi) { this.tone(hi ? 1320 : 660, hi ? 0.5 : 0.22, 'square', 0.08); },
  whoosh() { this.noiseBurst(0.12, 0.05, 1600); },
  punch() { this.noiseBurst(0.09, 0.3, 900); this.tone(110, 0.12, 'sine', 0.25, 0, 60); },
  thud() { this.tone(70, 0.25, 'sine', 0.3, 0, 40); this.noiseBurst(0.18, 0.15, 300); },
  glass() { for (let i = 0; i < 5; i++) this.tone(2400 + Math.random() * 2600, 0.12, 'triangle', 0.04, i * 0.025); this.noiseBurst(0.3, 0.16, 6000); },
  door() { this.noiseBurst(0.06, 0.18, 1200); this.tone(320, 0.05, 'square', 0.05); },
  engineStart() { this.tone(60, 0.5, 'sawtooth', 0.08, 0, 120); this.noiseBurst(0.4, 0.08, 500); },
  shot(kind) {
    if (kind === 'shotgun') { this.noiseBurst(0.32, 0.5, 900); this.tone(60, 0.25, 'sine', 0.35, 0, 30); }
    else if (kind === 'rifle') { this.noiseBurst(0.09, 0.3, 2200); this.tone(110, 0.08, 'square', 0.08, 0, 50); }
    else { this.noiseBurst(0.14, 0.38, 1600); this.tone(150, 0.1, 'square', 0.1, 0, 60); }
  },
  // a police pistol, quieter the further away it is
  copShot(d = 10) {
    if (!this.ctx) return; const v = Math.max(0.06, 1 - d / 90);
    this.noiseBurst(0.12, 0.34 * v, 1500); this.tone(140, 0.09, 'square', 0.09 * v, 0, 55);
  },
  // the squelch before and after a police radio message
  radioChirp() {
    if (!this.ctx) return;
    this.tone(1650, 0.05, 'square', 0.035); this.tone(2100, 0.05, 'square', 0.03, 0.06); this.noiseBurst(0.22, 0.05, 2800);
  },
  // a shop alarm bell
  alarm(dur = 2) { if (!this.ctx) return; for (let i = 0; i < dur * 8; i++) this.tone(i % 2 ? 980 : 1240, 0.1, 'square', 0.035, i * 0.125); },
  groan() { const f = 70 + Math.random() * 40; this.tone(f, 0.9, 'sawtooth', 0.025, 0, f * 0.7); },
  block() { this.tone(520, 0.06, 'square', 0.06); this.noiseBurst(0.05, 0.12, 2400); },
  explode() { this.noiseBurst(1.4, 0.7, 500); this.tone(55, 1.2, 'sine', 0.5, 0, 28); this.noiseBurst(0.5, 0.35, 2600); },
  ring() { for (let i = 0; i < 2; i++) { this.tone(1200, 0.12, 'sine', 0.06, i * 0.3); this.tone(1500, 0.12, 'sine', 0.06, i * 0.3 + 0.13); } },
  update(dt) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, P = G.player;
    MenuMusic.update(G.mode === 'title' || !!G.creditsOn, !!G.creditsOn);
    const car = P && (P.car || P.plane) && G.mode === 'play' ? (P.car || P.plane) : null;
    if (car) {
      const s = Math.abs(car.speed), gear = Math.min(5, Math.floor(s / 10)), rpm = clamp((s - gear * 10) / 12 + 0.25 + (G.keys.KeyW ? 0.12 : 0), 0.2, 1.2);
      this.eo1.frequency.setTargetAtTime(38 + rpm * 120 + gear * 6, t, 0.05); this.eo2.frequency.setTargetAtTime((38 + rpm * 120) / 2, t, 0.05);
      this.engF.frequency.setTargetAtTime(300 + rpm * 1100, t, 0.08);
      if (P.plane) { const th = P.plane.thr; this.eo1.frequency.setTargetAtTime(90 + th * 160, t, 0.3); this.eo2.frequency.setTargetAtTime(45 + th * 80, t, 0.3); this.engF.frequency.setTargetAtTime(700 + th * 2600, t, 0.3); this.engGain.gain.setTargetAtTime(0.04 + th * 0.06, t, 0.3); }
      this.engGain.gain.setTargetAtTime(0.05 + rpm * 0.035, t, 0.1);
    } else this.engGain.gain.setTargetAtTime(0, t, 0.15);
    const cop = G.wanted ? clamp(1 - (G.nearestCop || 999) / 160, 0, 1) : 0;
    this.sirGain.gain.setTargetAtTime(cop * 0.07, t, 0.2);
    this.rainGain.gain.setTargetAtTime((G.rainAmt || 0) * 0.12, t, 0.5);
    this.droneGain.gain.setTargetAtTime((G.soulShown / 100) ** 1.5 * 0.05, t, 1);
    this.ambGain.gain.setTargetAtTime(G.mode === 'play' ? 0.05 : 0.03, t, 0.5);
    Radio.update(!!car && !G.paused);
    this.hornGain.gain.setTargetAtTime(car && (G.keys.KeyH || G.tbtn.horn) ? 0.05 : 0, t, 0.02);
  },
};
