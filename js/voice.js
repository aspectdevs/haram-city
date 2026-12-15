// Voice acting: every story line has a pre-recorded clip (made with Kokoro TTS by tools/voices.py).
// A clip is found by a hash of speaker + text, so a line keeps its voice wherever it is said.
import { G } from './core.js';
import { Sound } from './audio.js';

// FNV-1a 32-bit, matched by tools/voices.py
export function voiceKey(sp, text) {
  const s = sp + '|' + text;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export const Voice = {
  list: null, // key -> seconds
  cache: new Map(), // key -> Promise<AudioBuffer|null>
  cur: null,
  bus: null,
  async load() {
    try { const r = await fetch('voice/manifest.json'); if (r.ok) this.list = await r.json(); } catch (e) { this.list = null; }
  },
  has(sp, text) { return !!(this.list && this.list[voiceKey(sp, text)]); },
  dur(sp, text) { return (this.list && this.list[voiceKey(sp, text)]) || 0; },
  ensureBus() {
    const ctx = Sound.ctx; if (!ctx || !Sound.master) return null;
    if (!this.bus) { this.bus = Sound.voiceBus = ctx.createGain(); this.bus.gain.value = Sound.vol('voice'); this.bus.connect(Sound.master); }
    return this.bus;
  },
  fetch(sp, text) {
    const k = voiceKey(sp, text);
    if (!this.list || !this.list[k] || !Sound.ctx) return Promise.resolve(null);
    if (!this.cache.has(k)) {
      this.cache.set(k, fetch('voice/' + k + '.mp3').then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? Sound.ctx.decodeAudioData(b) : null)).catch(() => null));
      if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(k);
  },
  preload(lines) { for (const [sp, t] of lines) this.fetch(sp, t); },
  // Plays a line; resolves true when it finishes, false if it was stopped or has no clip.
  play(sp, text, o = {}) {
    this.stop();
    const tok = (this.cur = { src: null, done: null });
    return new Promise((res) => {
      tok.done = res;
      this.fetch(sp, text).then((buf) => {
        if (this.cur !== tok) return res(false);
        const bus = this.ensureBus();
        if (!buf || !bus) { this.cur = null; return res(false); }
        const ctx = Sound.ctx, src = ctx.createBufferSource(); src.buffer = buf;
        let node = src;
        const g = ctx.createGain(); g.gain.value = sp.endsWith('*') ? 0.8 : 1;
        if (o.phone) { // small speaker on the other end of the line
          const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 380;
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
          node.connect(hp); hp.connect(lp); node = lp; g.gain.value = 1.25;
        }
        node.connect(g); g.connect(bus);
        // music and radio dip under speech
        if (Sound.music) Sound.music.gain.setTargetAtTime(Sound.vol('music') * 0.45, ctx.currentTime, 0.12);
        src.onended = () => { if (this.cur === tok) { this.cur = null; this.duckOff(); res(true); } };
        tok.src = src; src.start();
      });
    });
  },
  stop() {
    const c = this.cur; if (!c) return;
    this.cur = null;
    if (c.src) { c.src.onended = null; try { c.src.stop(); } catch (e) { /* already ended */ } }
    this.duckOff(); if (c.done) c.done(false);
  },
  duckOff() { if (Sound.music && Sound.ctx) Sound.music.gain.setTargetAtTime(Sound.vol('music'), Sound.ctx.currentTime, 0.3); },
  get speaking() { return !!this.cur; },
  // ---- police radio: messages are put together from recorded phrases ----
  radioDur(parts) {
    if (!this.list || !parts || !parts.length) return 0;
    let t = 0;
    for (const p of parts) { const d = this.list[voiceKey('Dispatch', p)]; if (!d) return 0; t += d; }
    return t;
  },
  async radio(parts) {
    const ctx = Sound.ctx, bus = this.ensureBus(); if (!ctx || !bus) return;
    const bufs = await Promise.all(parts.map((p) => this.fetch('Dispatch', p)));
    if (bufs.some((b) => !b)) return;
    // tinny, slightly crunchy two-way radio
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2800;
    const sh = ctx.createWaveShaper(), c = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; c[i] = Math.tanh(x * 2.2); }
    sh.curve = c; const g = ctx.createGain(); g.gain.value = 0.8;
    hp.connect(lp); lp.connect(sh); sh.connect(g); g.connect(bus);
    let t = ctx.currentTime + 0.12;
    for (const b of bufs) { const s = ctx.createBufferSource(); s.buffer = b; s.connect(hp); s.start(t); t += b.duration + 0.03; }
  },
};

// every phrase the dispatcher can say (tools/voice_lines.py reads this list)
export const RADIO = [
  'All units:', 'in', 'Suspect is', 'Officer down in', 'Backup requested. Suspect is dangerous.', 'All units, box him in.',
  'in pursuit, heading', 'suspect on foot, heading', 'He switched cars. Now', 'He bailed out. Suspect on foot!', 'Eyes on him again.',
  'Lost him near', 'Suspect in custody.', 'Suspect is gone. Code 4.',
  'Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5', 'Unit 6', 'Unit 7', 'Unit 8', 'Unit 9', 'Unit 10', 'Unit 11', 'Unit 12',
  'north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest',
  'a disturbance', 'a hit and run', 'an assault', 'a fight', 'a car theft', 'a carjacking', 'a stolen police car', 'an explosion', 'a wrecked police unit',
  'an assault on an officer', 'an officer down', 'a shoplifter', 'a robbery', 'a smash and grab', 'vandalism',
  'the Old Quarter', 'downtown', 'the Strip', 'the docks', 'the industrial zone', 'the suburbs', 'midtown', 'the park', 'the city',
  'a white', 'a black', 'a silver', 'a dark red', 'a red', 'a blue', 'a beige', 'a green', 'an orange', 'a grey', 'a steel blue', 'a yellow', 'a purple', 'a gold',
  'sedan', 'hatchback', 'sports car', 'SUV', 'van', 'taxi cab', 'police cruiser', 'GT sports car', 'supercar', 'car', 'electric car', 'motorbike', 'scooter',
  ', on fire', ', smashed window', ', badly damaged', 'a male on foot, in a thobe',
];
Voice.load();
