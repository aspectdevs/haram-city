import { G } from './core.js';

// ---------- Settings: audio, controls and key bindings, kept in localStorage ----------
// Key bindings work by translating keys at the input layer: the game keeps asking for its
// default keys (KeyE, KeyW…), and a rebound key is reported as the default it replaces.
const STORE = 'haramcity.settings.v1';
export const ACTIONS = [
  ['Movement', [['fwd', 'Forward', 'KeyW'], ['back', 'Back', 'KeyS'], ['left', 'Left', 'KeyA'], ['right', 'Right', 'KeyD'], ['run', 'Run', 'ShiftLeft'], ['jump', 'Jump / handbrake', 'Space'], ['roll', 'Dodge roll', 'KeyQ']]],
  ['Action', [['use', 'Talk, use, get in/out', 'KeyE'], ['give', 'Steal / give sadaqah', 'KeyG'], ['punch', 'Punch', 'KeyF'], ['kick', 'Kick · in a car: camera / first-person driving', 'KeyV'], ['block', 'Block', 'KeyB']]],
  ['Driving & world', [['horn', 'Horn', 'KeyH'], ['call', 'Call your car', 'KeyC'], ['radio', 'Radio / reload', 'KeyR'], ['map', 'Big map (Tab also opens it)', 'KeyM'], ['chat', 'Crew chat', 'KeyT']]],
];
const DEFAULTS = () => ({ vol: { master: 0.9, music: 0.8, sfx: 1, voice: 1 }, sens: 1, invertY: false, binds: {}, quality: null });
export function keyName(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return { ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt', Space: 'Space', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Tab: 'Tab', CapsLock: 'Caps', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' }[code] || code;
}

export const Settings = {
  load() {
    let s = DEFAULTS();
    try { const j = JSON.parse(localStorage.getItem(STORE)); if (j) s = Object.assign(s, j, { vol: Object.assign(s.vol, j.vol || {}), binds: j.binds || {} }); } catch (e) {}
    G.settings = s; this.remap(); return s;
  },
  save() { try { localStorage.setItem(STORE, JSON.stringify(G.settings)); } catch (e) {} this.remap(); },
  bind(id) { const a = ACTIONS.flatMap((g) => g[1]).find((x) => x[0] === id); return (G.settings.binds[id]) || a[2]; },
  // physical key -> the default key the game listens for. A default key that has been moved
  // to another action is switched off, unless something is bound to it.
  remap() {
    const m = {};
    for (const [id, , def] of ACTIONS.flatMap((g) => g[1])) {
      const k = G.settings.binds[id];
      if (k && k !== def) { m[k] = def; if (!(def in m)) m[def] = null; }
    }
    // a key that is itself someone's new binding keeps that meaning
    for (const [id] of ACTIONS.flatMap((g) => g[1])) { const k = G.settings.binds[id]; if (k && m[k] === null) delete m[k]; }
    G.remap = m;
  },
  reset(part) {
    const d = DEFAULTS();
    if (part === 'binds') G.settings.binds = {};
    else if (part === 'audio') G.settings.vol = d.vol;
    else if (part === 'move') { G.settings.sens = d.sens; G.settings.invertY = d.invertY; }
    this.save();
  },
};
Settings.load();
