import { SUPABASE_URL, SUPABASE_KEY } from './online-config.js';

// ---------- Haram City Online: lobbies, presence and messages over Supabase Realtime ----------
// Only a join log is written to the database. Lobbies are presence entries on a shared "directory" channel,
// and each lobby is its own channel (presence for the player list, broadcast for everything else).
export const MAX_PLAYERS = 6;
const rid = () => Math.random().toString(36).slice(2, 10);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

// light chat filter: masks a short list of common swear words and caps length
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'bastard', 'dick', 'pussy', 'whore', 'slut', 'nigg', 'fag', 'retard'];
export function cleanText(s, max = 140) {
  s = String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  for (const w of BAD) s = s.replace(new RegExp(w + '\\w*', 'gi'), (m) => m[0] + '*'.repeat(m.length - 1));
  return s;
}
export const cleanName = (s) => cleanText(s, 16).replace(/\s+/g, ' ') || 'Player';

let sb = null;
export const Net = {
  configured: !!(SUPABASE_URL && SUPABASE_KEY),
  id: rid(), name: 'Player', look: 'yusuf1',
  dir: null, room: null, code: null, players: {}, advert: null, joinedAt: 0,
  handlers: {}, onPlayers: null, onLobbies: null, onStatus: null,
  async connect() {
    if (sb) return sb;
    if (!this.configured) throw new Error('Online play is not set up yet.');
    const m = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = m.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false }, realtime: { params: { eventsPerSecond: 40 } } });
    return sb;
  },
  // ---- lobby directory ----
  async watchLobbies() {
    await this.connect();
    if (this.dir) return;
    const ch = (this.dir = sb.channel('hc-directory', { config: { presence: { key: this.id } } }));
    ch.on('presence', { event: 'sync' }, () => this.onLobbies && this.onLobbies(this.lobbyList()));
    ch.subscribe((s) => { if (s === 'SUBSCRIBED' && this.advert) ch.track(this.advert); });
  },
  lobbyList() {
    if (!this.dir) return [];
    const out = [];
    for (const arr of Object.values(this.dir.presenceState())) for (const p of arr) if (p.code) out.push(p);
    return out.sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.count - a.count);
  },
  advertise(info) {
    this.advert = info;
    if (!this.dir) return;
    if (info) this.dir.track(info); else this.dir.untrack();
  },
  // ---- a lobby room ----
  async join(code, opts = {}) {
    await this.connect();
    if (this.room) await this.leave();
    code = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    this.code = code; this.joinedAt = Date.now(); this.players = {};
    const ch = (this.room = sb.channel('hc-room-' + code, { config: { presence: { key: this.id }, broadcast: { self: false, ack: false } } }));
    ch.on('presence', { event: 'sync' }, () => this.syncPlayers());
    // log the join for the owner's stats (insert-only table; nobody can read it from the game)
    setTimeout(() => { try { sb.from('joins').insert({ player_id: this.id, name: this.name.slice(0, 20), lobby: code, host: !!opts.create, players: Math.min(12, Object.keys(this.players).length || 1) }).then(() => {}, () => {}); } catch (e) {} }, 2500);
    ch.on('broadcast', { event: 'm' }, ({ payload }) => {
      if (!payload || payload.f === this.id) return;
      const p = this.players[payload.f];
      if (p && p.muted && payload.t === 'chat') return;
      const fn = this.handlers[payload.t]; if (fn) fn(payload);
    });
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error('Could not reach the lobby. Check your connection.')), 9000);
      ch.subscribe((s) => { if (s === 'SUBSCRIBED') { clearTimeout(to); res(); } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(to); rej(new Error('Could not reach the lobby.')); } });
    });
    // wait for the current player list (up to 2.5 s), then refuse if the lobby is empty or full
    let others = [];
    for (let t = 0; t < (opts.create ? 3 : 17); t++) {
      await new Promise((r) => setTimeout(r, 150));
      others = Object.keys(ch.presenceState()).filter((k) => k !== this.id);
      if (others.length) break;
    }
    if (!opts.create && others.length === 0) { await this.leave(); throw new Error(`No lobby with code ${code}. It may have closed.`); }
    if (others.length >= MAX_PLAYERS) { await this.leave(); throw new Error(`That lobby is full (${MAX_PLAYERS}/${MAX_PLAYERS}).`); }
    await ch.track({ name: this.name, look: this.look, ready: false, host: !!opts.create, joined: this.joinedAt });
    return code;
  },
  async setMe(patch) {
    if (!this.room) return;
    const me = this.players[this.id] || {};
    await this.room.track({ name: this.name, look: this.look, ready: !!me.ready, host: !!me.host, joined: this.joinedAt, run: me.run || null, ...patch });
  },
  syncPlayers() {
    const st = this.room.presenceState(), next = {};
    for (const [id, arr] of Object.entries(st)) { const p = arr[arr.length - 1]; next[id] = { ...p, id, muted: this.players[id] ? this.players[id].muted : false }; }
    // the first six by join time are in; anyone after that was a race and has to leave
    const order = Object.values(next).sort((a, b) => a.joined - b.joined);
    if (next[this.id] && order.findIndex((p) => p.id === this.id) >= MAX_PLAYERS) { this.leave(); this.onStatus && this.onStatus('full'); return; }
    this.players = next;
    this.onPlayers && this.onPlayers(this.list());
  },
  list() { return Object.values(this.players).sort((a, b) => a.joined - b.joined); },
  hostId() {
    const l = this.list(); const h = l.find((p) => p.host);
    return h ? h.id : l[0] ? l[0].id : this.id;
  },
  isHost() { return this.hostId() === this.id; },
  send(t, data = {}) { if (this.room) this.room.send({ type: 'broadcast', event: 'm', payload: { t, f: this.id, ...data } }); },
  on(t, fn) { this.handlers[t] = fn; },
  // ---- leaderboard (Supabase table crew_runs, written only through submit_crew_run) ----
  async topRuns() {
    await this.connect();
    const { data, error } = await sb.from('crew_runs').select('crew,players,seconds,created_at').order('seconds', { ascending: true }).limit(10);
    if (error) throw error;
    return data || [];
  },
  async submitRun(crew, seconds) {
    await this.connect();
    const { error } = await sb.rpc('submit_crew_run', { p_crew: crew.map((n) => cleanName(n)), p_seconds: Math.round(seconds) });
    if (error) throw error;
  },
  async leave() {
    const r = this.room; this.room = null; this.players = {}; this.code = null;
    if (r) { try { await r.untrack(); } catch (e) {} try { await sb.removeChannel(r); } catch (e) {} }
  },
  async disconnect() {
    await this.leave(); this.advertise(null);
    if (this.dir) { try { await sb.removeChannel(this.dir); } catch (e) {} this.dir = null; }
  },
};
