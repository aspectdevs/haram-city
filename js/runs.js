// ---------- Saved runs: crew progress kept on this computer, so a crew can pick a run back up ----------
// Every player keeps their own copy (localStorage). The host names the run, so the whole crew saves it
// under the same id; that id is how teammates find each other again when one of them hosts it.
import { CHAPTERS, STEP_CH } from './crew.js';

const KEY = 'haramcity.runs.v1', MAX = 30;
// roughly how long each chapter takes a crew, in minutes (used for "time left to beat")
export const EST_MIN = [0, 12, 14, 12, 14, 14, 18, 13, 14, 16];

export const Runs = {
  all() { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } },
  get(id) { return this.all().find((r) => r.id === id) || null; },
  put(run) {
    const l = this.all().filter((r) => r.id !== run.id); l.push(run);
    l.sort((a, b) => b.updated - a.updated);
    try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, MAX))); } catch (e) {}
  },
  remove(id) { try { localStorage.setItem(KEY, JSON.stringify(this.all().filter((r) => r.id !== id))); } catch (e) {} },
  newId() { return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },
  // estimated minutes for the parts from `from` to the end (a chapter's minutes split over its parts)
  estSecs(from, to = STEP_CH.length) {
    let s = 0;
    for (let i = from; i < to; i++) { const c = STEP_CH[i], n = STEP_CH.filter((x) => x === c).length; s += (EST_MIN[c] * 60) / n; }
    return s;
  },
  // seconds left to beat it, at this crew's own pace once there's enough of the run to judge it
  left(run) {
    if (run.status === 'finished') return 0;
    const done = this.estSecs(0, run.step), rest = this.estSecs(run.step);
    const pace = run.secs > 300 && done > 0 ? Math.min(1.8, Math.max(0.6, run.secs / done)) : 1;
    return Math.round(rest * pace);
  },
  chapterName(c) { return CHAPTERS[c] || ''; },
};

export const fmtLong = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')} m` : `${m} min`; };
export const fmtClock = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
export const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago'; const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago';
};
