import { G } from './core.js';
import { Net, MAX_PLAYERS, newCode, cleanName, cleanText } from './net.js';
import { Crew, CREW_LOOKS, LOOK_NAMES, lookColor, esc, CHAPTERS, STEP_CH, STEP_TITLE } from './crew.js';
import { Runs, fmtLong, fmtClock, ago } from './runs.js';
import { Sound } from './audio.js';
import { Preview } from './preview.js';

// ---------- The online dashboard: profile, lobby browser, join by code, leaderboard, and the lobby room ----------
const $ = (id) => document.getElementById(id);
const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export const Online = {
  isPublic: true, busy: false, started: false,
  init({ startCrew, back }) {
    this.startCrew = startCrew; this.back = back;
    Net.name = cleanName(store.get('haramcity.name', 'Player' + Math.floor(100 + Math.random() * 900)));
    Net.look = CREW_LOOKS.includes(store.get('haramcity.look')) ? store.get('haramcity.look') : CREW_LOOKS[0];
    // profile
    $('oName').value = Net.name;
    $('oName').addEventListener('change', () => { Net.name = cleanName($('oName').value); $('oName').value = Net.name; store.set('haramcity.name', Net.name); if (Net.room) Net.setMe({}); });
    // skin pickers: one on the dashboard, one in the lobby (with a turning 3D preview)
    for (const id of ['oLooks', 'lLooks']) {
      for (const k of CREW_LOOKS) {
        const b = document.createElement('button'); b.className = 'look'; b.dataset.k = k; b.title = LOOK_NAMES[k];
        b.innerHTML = `<i style="background:${lookColor(k)}"></i><span>${LOOK_NAMES[k]}</span>`;
        b.onclick = () => this.setLook(k);
        $(id).appendChild(b);
      }
    }
    const step = (d) => this.setLook(CREW_LOOKS[(CREW_LOOKS.indexOf(Net.look) + d + CREW_LOOKS.length) % CREW_LOOKS.length]);
    $('lPrevLook').onclick = () => step(-1); $('lNextLook').onclick = () => step(1);
    addEventListener('resize', () => { if (!$('oLobby').classList.contains('hide')) Preview.fit(); });
    this.renderLooks();
    // dashboard actions
    $('oCreate').onclick = () => this.create();
    $('oJoin').onclick = () => this.joinCode($('oCode').value);
    $('oCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.joinCode($('oCode').value); });
    $('oCode').addEventListener('input', () => { $('oCode').value = $('oCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
    $('oBack').onclick = () => this.close();
    // lobby actions
    $('lReady').onclick = () => { const me = Net.players[Net.id]; Net.setMe({ ready: !(me && me.ready) }); Sound.tone(900, 0.06, 'triangle', 0.05); };
    $('lStart').onclick = () => this.start();
    $('lLeave').onclick = () => this.leaveLobby();
    $('lVis').onclick = () => { this.isPublic = !this.isPublic; this.updateAdvert(); this.renderLobby(); };
    $('lCopy').onclick = () => this.copyInvite();
    $('lChatIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { this.lobbySay($('lChatIn').value); $('lChatIn').value = ''; } });
    $('lSend').onclick = () => { this.lobbySay($('lChatIn').value); $('lChatIn').value = ''; };
    // network events
    G.lobbyChat = (name, text) => this.lobbyLine(name, text);
    Net.onPlayers = () => { if (Crew.active) Crew.onPlayersChanged(); else this.renderLobby(); this.updateAdvert(); };
    Net.onLobbies = (list) => { this.renderLobbies(list); this.renderRuns(); };
    Net.onStatus = (s) => { if (s === 'full') { this.showDash(); this.err('That lobby filled up just before you got in.'); } };
    Net.on('start', (m) => {
      if (m.to && m.to !== Net.id) return;
      if (Crew.active || this.started) return;
      this.started = true; Preview.stop();
      const slot = m.to ? m.slot : Math.max(0, Net.list().findIndex((p) => p.id === Net.id));
      this.startCrew(slot, m.run || null);
    });
    Net.on('kick', (m) => { if (m.to === Net.id) { this.leaveLobby(); this.err('The host removed you from the lobby.'); } });
    G.onCrewEnd = (r) => this.crewEnd(r);
  },
  // ---- dashboard ----
  async open(prefillCode) {
    $('title').classList.add('hide'); $('online').classList.remove('hide');
    if (!Net.configured) { this.err('Online play is not set up on this copy of the game.'); return; }
    this.showDash(); this.renderRuns();
    if (prefillCode) $('oCode').value = prefillCode;
    $('oLobbies').innerHTML = '<p class="empty">Looking for lobbies…</p>';
    try { await Net.watchLobbies(); this.renderLobbies(Net.lobbyList()); } catch (e) { this.err(e.message); }
    this.loadBoard();
    if (prefillCode && store.get('haramcity.name')) this.joinCode(prefillCode);
  },
  close() { if (Net.room) return; $('online').classList.add('hide'); this.back(); },
  showDash() { $('oDash').classList.remove('hide'); $('oLobby').classList.add('hide'); Preview.stop(); this.preparePreview(); },
  preparePreview() { try { Preview.ensure($('lPrev3d')); this.usePortraits(); Preview.set(Net.look); } catch (e) { console.warn('preview unavailable', e); } },
  err(msg) { const e = $('oErr'); e.textContent = msg; e.classList.remove('hide'); clearTimeout(this.errT); this.errT = setTimeout(() => e.classList.add('hide'), 6000); },
  setLook(k) {
    if (!CREW_LOOKS.includes(k)) return;
    Net.look = k; store.set('haramcity.look', k); this.renderLooks();
    if (Net.room) Net.setMe({});
    Sound.tone(820, 0.05, 'triangle', 0.05);
  },
  // swap the colour dots for rendered portraits once the preview renderer exists
  usePortraits() {
    if (this.havePortraits) return; this.havePortraits = true;
    for (const id of ['oLooks', 'lLooks']) for (const b of $(id).children) { const url = Preview.portrait(b.dataset.k); if (url) b.querySelector('i').outerHTML = `<img alt="" src="${url}">`; }
  },
  renderLooks() {
    for (const id of ['oLooks', 'lLooks']) for (const b of $(id).children) b.classList.toggle('on', b.dataset.k === Net.look);
    $('lLookName').textContent = LOOK_NAMES[Net.look] || '';
    Preview.set(Net.look);
  },
  renderLobbies(list) {
    const el = $('oLobbies');
    list = (list || []).filter((l) => !l.hidden && l.count > 0 && l.count <= MAX_PLAYERS && (!Net.code || l.code !== Net.code || Net.room)); // a host that just left can linger for a moment
    if (!list.length) { el.innerHTML = '<p class="empty">No open lobbies right now. Create one and share the code.</p>'; return; }
    el.innerHTML = '';
    for (const l of list) {
      const full = l.count >= MAX_PLAYERS, b = document.createElement('button');
      b.className = 'lob'; b.disabled = full;
      b.innerHTML = `<b>${esc(l.host)}'s crew</b><span>${l.status === 'playing' ? 'Mission in progress' : 'In the lobby'}</span><em>${l.count}/${MAX_PLAYERS}</em><code>${esc(l.code)}</code>`;
      b.onclick = () => this.joinCode(l.code);
      el.appendChild(b);
    }
  },
  async loadBoard() {
    const el = $('oBoard');
    try {
      const rows = await Net.topRuns();
      if (!rows.length) { el.innerHTML = '<p class="empty">No crew has cured the city yet. Be the first.</p>'; return; }
      el.innerHTML = '<ol>' + rows.map((r) => `<li><b>${fmt(r.seconds)}</b><span>${r.crew.map(esc).join(', ')}</span><em>${r.players}P</em></li>`).join('') + '</ol>';
    } catch (e) { el.innerHTML = '<p class="empty">Leaderboard is offline right now.</p>'; }
  },
  setBusy(b) { this.busy = b; for (const id of ['oCreate', 'oJoin']) $(id).disabled = b; },
  saveName() { Net.name = cleanName($('oName').value); $('oName').value = Net.name; store.set('haramcity.name', Net.name); },
  async create() {
    if (this.busy) return; this.saveName(); this.setBusy(true);
    try { await Net.join(newCode(), { create: true }); this.isPublic = true; this.enterLobby(); } catch (e) { this.err(e.message); }
    this.setBusy(false);
  },
  async joinCode(code) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) { this.err('Lobby codes are 5 letters and numbers.'); return; }
    if (this.busy) return; this.saveName(); this.setBusy(true);
    try { await Net.join(code); this.isPublic = false; this.enterLobby(); } catch (e) { this.err(e.message); }
    this.setBusy(false);
  },
  // ---- lobby room ----
  enterLobby() {
    $('oDash').classList.add('hide'); $('oLobby').classList.remove('hide');
    $('lCode').textContent = Net.code; $('lChat').innerHTML = '';
    this.preparePreview(); this.renderLooks(); requestAnimationFrame(() => Preview.start());
    this.lobbyLine('', `You're in lobby ${Net.code}. Share the code or the invite link with up to 4 friends.`);
    history.replaceState(null, '', location.pathname + '?join=' + Net.code + (/[?&]debug\b/.test(location.search) ? '&debug' : ''));
    this.renderLobby(); Sound.tone(700, 0.08, 'triangle', 0.06); Sound.tone(1050, 0.1, 'triangle', 0.06, 0.08);
  },
  async leaveLobby() {
    this.resume = null;
    await Net.leave(); Net.advertise(null);
    history.replaceState(null, '', location.pathname + (/[?&]debug\b/.test(location.search) ? '?debug' : ''));
    this.showDash();
  },
  renderLobby() {
    if (!Net.room) return;
    const list = Net.list(), host = Net.isHost(), hid = Net.hostId(), me = Net.players[Net.id] || {};
    this.renderLobbyRun(list, hid);
    const slots = $('lSlots'); slots.innerHTML = '';
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = list[i], d = document.createElement('div');
      if (!p) { d.className = 'slot empty'; d.innerHTML = '<span>Open slot</span>'; slots.appendChild(d); continue; }
      d.className = 'slot' + (p.ready || p.id === hid ? ' ready' : '');
      const pf = Preview.portrait(p.look);
      d.innerHTML = `${pf ? `<img class="pf" alt="" src="${pf}">` : `<i style="background:${lookColor(p.look)}"></i>`}<div><b>${esc(p.name)}${p.id === Net.id ? ' (you)' : ''}</b><span>${p.id === hid ? 'Host' : p.ready ? 'Ready' : 'Not ready'} · ${LOOK_NAMES[p.look] || ''}</span></div>`;
      if (p.id !== Net.id) {
        const mute = document.createElement('button'); mute.className = 'mini'; mute.textContent = p.muted ? 'Unmute' : 'Mute';
        mute.onclick = () => { Net.players[p.id].muted = !Net.players[p.id].muted; this.renderLobby(); };
        d.appendChild(mute);
        if (host) { const k = document.createElement('button'); k.className = 'mini'; k.textContent = 'Remove'; k.onclick = () => Net.send('kick', { to: p.id }); d.appendChild(k); }
      }
      slots.appendChild(d);
    }
    const others = list.filter((p) => p.id !== hid), allReady = others.every((p) => p.ready);
    $('lReady').classList.toggle('hide', host); $('lReady').textContent = me.ready ? 'NOT READY' : 'READY UP';
    $('lStart').classList.toggle('hide', !host); $('lStart').disabled = !allReady;
    $('lStart').innerHTML = `START MISSION<small>${allReady ? `${list.length} of ${MAX_PLAYERS} players` : 'Waiting for everyone to ready up'}</small>`;
    $('lVis').classList.toggle('hide', !host); $('lVis').textContent = this.isPublic ? 'Public lobby' : 'Private lobby';
    $('lCount').textContent = `${list.length}/${MAX_PLAYERS}`;
    $('lHint').textContent = host ? 'You are the host. Start when your crew is ready. Missions scale with crew size.' : `Waiting for ${list.find((p) => p.id === hid)?.name || 'the host'} to start.`;
  },
  updateAdvert() {
    // private lobbies of a saved run are still listed (hidden), so that run's crew can find them under Runs
    const runId = (this.resume && this.resume.id) || Crew.runId;
    if (!Net.room || !Net.isHost() || (!this.isPublic && !runId)) { Net.advertise(null); return; }
    Net.advertise({ code: Net.code, host: Net.name, count: Net.list().length, status: Crew.active ? 'playing' : 'open', run: runId || null, hidden: !this.isPublic });
  },
  lobbySay(text) {
    text = cleanText(text); if (!text || !Net.room) return;
    if (performance.now() - (this.lastSayMs || 0) < 600) return;
    this.lastSayMs = performance.now();
    Net.send('chat', { text }); this.lobbyLine(Net.name, text, true);
  },
  lobbyLine(name, text, me) {
    const box = $('lChat'), d = document.createElement('div'); d.className = 'cm' + (me ? ' me' : name ? '' : ' sys');
    if (name) { const b = document.createElement('b'); b.textContent = name + ': '; d.appendChild(b); }
    d.appendChild(document.createTextNode(text)); box.appendChild(d); box.scrollTop = box.scrollHeight;
    while (box.children.length > 60) box.firstChild.remove();
    if (name && !me) Sound.tone(1100, 0.05, 'triangle', 0.04);
  },
  async copyInvite() {
    const url = location.origin + location.pathname + '?join=' + Net.code;
    try { await navigator.clipboard.writeText(url); $('lCopy').textContent = 'Link copied!'; } catch (e) { $('lCopy').textContent = url; }
    setTimeout(() => { $('lCopy').textContent = 'Copy invite link'; }, 2500);
  },
  start() {
    if (!Net.isHost() || this.started) return;
    Preview.stop();
    this.started = true;
    const r = this.resume, run = r ? { id: r.id, step: r.step, secs: r.secs, sac: r.sac || 0, at: r.at || null } : null;
    Net.send('start', run ? { run } : {});
    // realtime broadcasts can occasionally drop: repeat it (joiners ignore duplicates)
    for (const ms of [800, 2000, 4500]) setTimeout(() => Net.send('start', run ? { run } : {}), ms);
    this.startCrew(0, run);
    setTimeout(() => this.updateAdvert(), 500);
  },
  // ---- Runs: saved progress, and a way back in with the same crew ----
  renderRuns() {
    const el = $('oRuns'); if (!el) return;
    const runs = Runs.all(), live = {};
    for (const l of Net.lobbyList()) if (l.run && l.code !== Net.code) live[l.run] = l;
    $('oRunsN').textContent = runs.length ? `${runs.length} saved` : '';
    if (!runs.length) { el.innerHTML = '<p class="empty">No saved runs yet. Start a mission: your progress saves itself at every new objective.</p>'; return; }
    el.innerHTML = '';
    for (const r of runs) {
      const L = live[r.id], won = r.status === 'finished', d = document.createElement('div');
      d.className = 'run' + (L ? ' live' : '');
      const step = Math.min(r.step, STEP_CH.length), ch = won ? 9 : STEP_CH[step] || r.ch, part = won ? 'The city is cured' : STEP_TITLE[step] || r.title;
      const inCh = STEP_CH.filter((c) => c === ch).length, nInCh = won ? inCh : STEP_CH.slice(0, step).filter((c) => c === ch).length + 1;
      const pill = L ? (L.status === 'playing' ? '<span class="pill go">Crew playing now</span>' : '<span class="pill go">Crew in the lobby</span>') : won ? '<span class="pill won">Beaten</span>' : '<span class="pill">In progress</span>';
      const bar = STEP_CH.map((c, i) => `<i class="${i < step ? 'd' : i === step && !won ? 'c' : ''}"></i>`).join('');
      const left = Runs.left(r), pct = Math.round((Math.min(step, STEP_CH.length) / STEP_CH.length) * 100);
      const who = (r.crew || []).map((c) => { const pf = Preview.portrait && Preview.portrait(c.look); return `<span class="${c.away ? 'away' : ''}">${pf ? `<img alt="" src="${pf}">` : `<i style="background:${lookColor(c.look)}"></i>`}${esc(c.name)}${c.me ? ' <em>you</em>' : c.host ? ' <em>host</em>' : ''}</span>`; }).join('');
      d.innerHTML = `<div class="rh"><small>${won ? 'Velvet Outbreak · beaten' : `Chapter ${ch} of 9 · part ${nInCh} of ${inCh}`}</small><b>${esc(CHAPTERS[ch] || '')}</b><span>${esc(part)}</span></div>${pill}
        <div class="bar" title="${pct}% of the story">${bar}</div>
        <dl><div><dt>Progress</dt><dd>${pct}% · part ${Math.min(step + 1, STEP_CH.length)} of ${STEP_CH.length}</dd></div>
        <div><dt>Time played</dt><dd>${fmtClock(r.secs || 0)}</dd></div>
        <div><dt>${won ? 'Finished' : 'Left to beat'}</dt><dd>${won ? 'Cured the city' : 'About ' + fmtLong(left)}</dd></div>
        <div><dt>Last played</dt><dd>${ago(r.updated)}</dd></div>
        <div><dt>Hosted by</dt><dd>${esc(r.hostName || '?')}</dd></div></dl>
        <div class="who">${who}</div><div class="acts"></div>`;
      const acts = d.querySelector('.acts');
      const btn = (label, cls, fn) => { const b = document.createElement('button'); b.className = cls; b.innerHTML = label; b.onclick = fn; acts.appendChild(b); return b; };
      if (L) btn(`JOIN ${esc(L.host).toUpperCase()}'S CREW<small>${L.count}/${MAX_PLAYERS} · code ${esc(L.code)}</small>`, 'btn', () => this.joinCode(L.code));
      else if (!won) btn('JUMP BACK IN<small>Host it, your crew sees it here</small>', 'btn', () => this.resumeHost(r));
      if (!L && !won) { const n = document.createElement('span'); n.className = 'note'; n.textContent = 'Send your crew the invite link from the lobby, or they can join from their own Runs list.'; acts.appendChild(n); }
      const del = btn('Delete', 'mini', () => { if (del.dataset.sure) { Runs.remove(r.id); this.renderRuns(); } else { del.dataset.sure = 1; del.textContent = 'Sure? Click again'; setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Delete'; } }, 3000); } });
      el.appendChild(d);
    }
  },
  // host a saved run: a lobby that carries the run, listed (hidden) so that run's crew can find it
  async resumeHost(r) {
    if (this.busy) return; this.saveName(); this.setBusy(true);
    try {
      await Net.join(newCode(), { create: true }); this.isPublic = false; this.resume = r;
      await Net.setMe({ run: { id: r.id, ch: STEP_CH[r.step] || r.ch, title: STEP_TITLE[r.step] || r.title, step: r.step, crew: (r.crew || []).map((c) => c.name) } });
      this.enterLobby(); this.updateAdvert();
      this.lobbyLine('', `Picking up your run at chapter ${STEP_CH[r.step] || r.ch}. Your old crew will see this lobby under Runs. You can also send them the invite link.`);
    } catch (e) { this.err(e.message); }
    this.setBusy(false);
  },
  renderLobbyRun(list, hid) {
    const box = $('lRun'), host = Net.players[hid], run = host && host.run;
    if (!run) { box.classList.add('hide'); return; }
    const here = new Set(list.map((p) => p.name));
    box.classList.remove('hide');
    box.innerHTML = `<small>Resuming a saved run · chapter ${run.ch} of 9</small><b>${esc(CHAPTERS[run.ch] || '')} · ${esc(run.title || '')}</b><div class="who">${(run.crew || []).map((n) => `<span class="${here.has(n) ? 'on' : ''}">${here.has(n) ? '✓ ' : ''}${esc(n)}</span>`).join('')}</div>`;
  },
  // ---- the end screen ----
  async crewEnd(r) {
    const st = $('ceSave');
    if (/[?&](debug|silent)\b/.test(location.search)) { st.textContent = 'Test run · not saved to the leaderboard.'; return; }
    if (r.secs < 900) { st.textContent = 'Too quick to count for the leaderboard.'; return; }
    if (!r.host) { st.textContent = 'Your host is saving the run to the leaderboard.'; return; }
    st.textContent = 'Saving to the crew leaderboard…';
    try { await Net.submitRun(r.names, r.secs); st.textContent = 'Saved to the crew leaderboard.'; } catch (e) { st.textContent = 'Could not save this run to the leaderboard.'; }
  },
};
