import { G, THREE, clamp, damp, dampAngle, hyp, rand, pick, hit, rayHit } from './core.js';
import { STORES, groundY } from './world.js';
import { makeHuman, randomLook } from './actors.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { People } from './people.js';

// ---------- Stores you can walk into: buy, shoplift, rob the till, smash the cases ----------
// Every choice here moves the soul meter. Buying and being polite is halal; stealing and robbing
// is haram, and if the clerk sees it or hits the alarm, the police are called.
const HELLO = { mart: ['Salaam! Welcome to Quick Mart.', 'Assalamu alaikum, take a basket!', 'Two-for-one on dates today, akhi.'], gold: ['Welcome to Gold Souq. Everything is 22 carat.', 'Salaam! Looking for something for your mother?'], tech: ['Salaam! Screen repair in twenty minutes.', 'Welcome to Phone Plus. Chargers are on the left.'] };
const SCARED = ['Please, I have a family!', 'Take it, take it, just go!', 'Okay okay, no trouble!', 'Ya Allah, please!'];
const CAUGHT = ['Hey! Put that back!', 'I saw that! I\'m calling the police!', 'Thief! THIEF!'];
const BUYS = { mart: ['a bottle of water', 'a pack of dates', 'a juice', 'a bag of crisps'], tech: ['a phone charger', 'earphones'], gold: [] };
let scene;

function clerkLook(kind) {
  const o = randomLook();
  o.apron = kind === 'mart'; o.hijab = false; o.cap = false; o.chef = false;
  if (kind === 'gold') { o.top = '#1d1d1f'; o.jacket = '#2b2b2b'; o.glasses = true; }
  if (kind === 'tech') { o.top = '#e0322a'; o.jacket = null; }
  return o;
}
function seesPlayer(b, st) {
  if (!b || !b.alive || b.mode === 'down' || b.mode === 'flung' || b.mode === 'hands') return false;
  const P = Player.pos, dx = P.x - b.pos.x, dz = P.z - b.pos.z, d = Math.hypot(dx, dz);
  if (d > 16) return false;
  const facing = Math.cos(b.heading) * dz + Math.sin(b.heading) * dx; // > 0 in front
  if (d > 4 && facing / d < 0.2) return false;
  return rayHit(b.pos.x, 1.5, b.pos.z, dx / d, 0, dz / d, d) >= d - 0.8;
}
function inside(st, x, z) { return Math.abs(x - st.cx) < st.W / 2 && z > st.fz && z < st.bz; }

export const Shops = {
  list: [],
  init(sc) {
    scene = sc;
    for (const st of STORES) {
      const s = { st, clerk: null, till: rand(60, 140), tillT: 0, alarm: 0, robT: 0, closedT: 0, welcomed: false, stolen: new Set() };
      this.list.push(s);
      // the till
      G.interactables.push({
        getPos: () => st.register, r: 1.7, carR: 0.01,
        get label() { const c = s.clerk; return !c || c.mode === 'down' || c.mode === 'hands' || c.mode === 'cower' ? (s.till > 1 ? 'Empty the till' : 'The till is empty') : 'Rob the till'; },
        active: () => !G.lock && !Player.car && !G.outbreak && s.robT <= 0,
        act: () => Shops.rob(s),
      });
      // shelves: buy with E, steal with G
      for (const sh of st.shelves) {
        G.interactables.push({
          getPos: () => sh, r: 1.25, carR: 0.01,
          get label() { return s.stolen.has(sh) ? 'Nothing left here' : `Buy ${sh.fridge ? 'a cold drink' : 'something'} · $5   ·   G  Steal it`; },
          active: () => !G.lock && !Player.car && !G.outbreak,
          act: () => Shops.buy(s, sh),
        });
      }
      for (const c of st.cases) {
        G.interactables.push({
          getPos: () => c, r: 1.6, carR: 0.01,
          get label() { return c.taken ? 'Empty' : c.open ? 'Buy a phone · $90   ·   G  Steal one' : 'Smash the case'; },
          active: () => !G.lock && !Player.car && !G.outbreak && !c.taken,
          act: () => (c.open ? Shops.buy(s, c, 90, 'a phone') : Shops.smash(s, c)),
        });
      }
    }
  },
  // ---- the clerk ----
  spawnClerk(s) {
    const st = s.st, h = makeHuman(clerkLook(st.kind)); scene.add(h.root);
    const p = st.clerkPos;
    const b = { h, clerk: true, alive: true, hp: 2, mode: 'idle', pos: new THREE.Vector3(p.x, groundY(p.x, p.z), p.z), heading: p.h, t: 0 };
    b.remove = () => { if (!b.alive) return; b.alive = false; scene.remove(h.root); People.release && People.release(h); const i = G.extraBodies.indexOf(b); if (i >= 0) G.extraBodies.splice(i, 1); };
    // hit: hands up and an alarm, or a fight back
    b.onHit = (ko) => {
      if (ko) { s.alarmT = 0; return; }
      if (st.kind === 'gold' || Math.random() < 0.3) { b.mode = 'fight'; b.fightT = 12; HUD.bubble('You picked the wrong shop!', b, 2); }
      else { b.mode = 'hands'; b.t = 0; HUD.bubble(pick(SCARED), b, 2.2); Shops.raiseAlarm(s, 2.5); }
    };
    h.root.position.copy(b.pos); h.root.rotation.y = b.heading;
    G.extraBodies = G.extraBodies || []; G.extraBodies.push(b);
    s.clerk = b; s.welcomed = false;
  },
  raiseAlarm(s, delay = 2) {
    if (s.alarmT > 0) return;
    s.alarmT = delay;
  },
  update(dt) {
    if (!this.list.length) return;
    const P = Player, pp = P.car ? P.car.pos : P.pos;
    for (const s of this.list) {
      const st = s.st, d = hyp(pp.x, pp.z, st.cx, st.cz);
      // the clerk only exists while you're nearby; a new shift starts when you come back later
      if (d > 120 || G.outbreak) { if (s.clerk) { s.clerk.remove(); s.clerk = null; } continue; }
      if (!s.clerk && d < 80 && (s.closedT -= dt) <= 0) this.spawnClerk(s);
      s.robT = Math.max(0, s.robT - dt);
      if (s.alarmT > 0) { s.alarmT -= dt; if (s.alarmT <= 0) { s.alarmT = 0; Sound.alarm(2.5); HUD.toast(`${st.name.split(' ')[0]} hit the silent alarm. The police are on their way.`, 'bad'); G.crime && G.crime(st.kind === 'gold' ? 'smash' : 'rob'); s.alarmed = true; } }
      // the till fills back up slowly
      s.till = Math.min(160, s.till + dt * 0.4);
      const c = s.clerk; if (!c) continue;
      if (!c.alive) { s.clerk = null; continue; }
      this.updateClerk(s, c, dt);
      // G next to a shelf or an open display: steal from it
      if (hit('KeyG') && !P.car && !G.lock && d < 12) {
        let best = null, bd = 1e9;
        for (const sh of [...st.shelves, ...st.cases.filter((x) => x.open)]) { const e = hyp(P.pos.x, P.pos.z, sh.x, sh.z); if (e < (sh.open ? 1.6 : 1.25) && e < bd) { bd = e; best = sh; } }
        if (best) { G.pressed.KeyG = false; this.steal(s, best); }
      }
      // walking in
      const inNow = !P.car && inside(st, P.pos.x, P.pos.z);
      if (inNow && !s.welcomed && c.mode === 'idle') {
        s.welcomed = true;
        const scared = G.wanted >= 2 || (G.state && G.state.soul > 80) || s.alarmed;
        HUD.bubble(scared ? 'Please, I don\'t want any trouble.' : pick(HELLO[st.kind]), c, 2.8);
        if (!scared) People.act(c.h, 'Idle_Talking_Loop', { loop: true });
        c.talkT = 3;
      }
      if (!inNow && d > 20) s.welcomed = false;
    }
  },
  updateClerk(s, c, dt) {
    const st = s.st, h = c.h, P = Player;
    if (['down', 'flung', 'thrown', 'fight', 'flee'].includes(c.mode)) {
      People.stop(h);
      const busy = G.fight.updateBody(c, dt, true);
      if (!busy || c.mode === 'flee') { c.mode = 'back'; c.hp = 2; }
      return;
    }
    c.t += dt;
    let sp = 0, face = null;
    const dx = P.pos.x - c.pos.x, dz = P.pos.z - c.pos.z;
    if (c.mode === 'back') { // back behind the counter
      const p = st.clerkPos, e = hyp(c.pos.x, c.pos.z, p.x, p.z);
      if (e < 0.3) { c.mode = 'idle'; } else { sp = 2.4; const vx = (p.x - c.pos.x) / e, vz = (p.z - c.pos.z) / e; c.pos.x += vx * sp * dt; c.pos.z += vz * sp * dt; c.heading = dampAngle(c.heading, Math.atan2(vx, vz), 8, dt); }
    } else face = Math.atan2(dx, dz);
    if (c.talkT > 0) { c.talkT -= dt; if (c.talkT <= 0) People.stop(h); }
    if (face !== null && hyp(P.pos.x, P.pos.z, c.pos.x, c.pos.z) < 12) c.heading = dampAngle(c.heading, face, 4, dt);
    c.pos.y = damp(c.pos.y, groundY(c.pos.x, c.pos.z), 15, dt);
    h.root.position.copy(c.pos); h.root.rotation.y = c.heading;
    h.anim(sp, dt);
    if (c.mode === 'hands') {
      // hands up, shaking a little; calms down after a while
      const k = Math.min(1, c.t * 5), sh = 0.05 * Math.sin(G.t * 23);
      h.armL.rotation.x = h.armR.rotation.x = -2.75 * k + sh; h.armL.rotation.z = 0.45 * k; h.armR.rotation.z = -0.45 * k;
      h.elbowL.rotation.x = h.elbowR.rotation.x = -0.7 * k;
      if (c.t > 14 && hyp(P.pos.x, P.pos.z, c.pos.x, c.pos.z) > 6) { c.mode = 'idle'; }
    } else if (c.mode === 'give') { // handing over the cash
      const k = Math.min(1, c.t * 3);
      h.armR.rotation.x = -1.3 * k; h.elbowR.rotation.x = -0.3 * k; h.armL.rotation.x = -2.6; h.armL.rotation.z = 0.4; h.elbowL.rotation.x = -0.7;
      if (c.t > 2.4) { c.mode = 'hands'; c.t = 1; }
    }
  },
  // ---- what you can do ----
  buy(s, sh, price = 5, what) {
    const S = G.state, c = s.clerk;
    if (s.stolen.has(sh)) return;
    if (S.money < price) { HUD.toast(`You don't have $${price}.`); return; }
    S.money -= price; Sound.coin && Sound.coin();
    People.act(Player.human, 'PickUp_Table', { speed: 1.3 });
    const item = what || (sh.fridge ? 'a cold drink' : pick(BUYS[s.st.kind] || ['a snack']));
    if (G.fight) G.fight.hp = Math.min(100, G.fight.hp + 15);
    HUD.toast(`Bought ${item}. Paid in full, the halal way.`, 'good');
    if (c && c.alive && c.mode === 'idle') { HUD.bubble(pick(['JazakAllah khair!', 'Thank you, come again!', 'Barakallahu feek!']), c, 2); People.act(c.h, 'Idle_Talking_Loop', { loop: true }); c.talkT = 2; }
  },
  steal(s, sh) {
    if (s.stolen.has(sh) || sh.taken) return;
    People.act(Player.human, 'PickUp_Table', { speed: 1.5 });
    Sound.tone && Sound.tone(300, 0.06, 'triangle', 0.04);
    const value = sh.open ? 90 : sh.fridge ? 3 : 6;
    G.state.money += value;
    if (sh.open) { sh.items.visible = false; sh.taken = true; } else s.stolen.add(sh);
    const c = s.clerk;
    if (seesPlayer(c, s.st)) {
      HUD.bubble(pick(CAUGHT), c, 2.4); G.crime && G.crime('shoplift'); this.raiseAlarm(s, 3);
    } else { G.deed && G.deed(1.5, 'Stole from a shop'); HUD.toast(`Pocketed $${value} of stock. Nobody saw... except Allah.`, 'bad'); }
  },
  rob(s) {
    const c = s.clerk;
    if (s.till < 1) { HUD.toast('The till is empty.'); return; }
    s.robT = 3;
    const taken = Math.round(s.till); s.till = 0;
    const scared = !c || ['down', 'hands', 'cower'].includes(c.mode);
    // slam the counter and demand the cash; the clerk may comply, or fight back
    if (!scared && c && c.alive) {
      G.fight.attack('cross');
      if (Math.random() < (s.st.kind === 'gold' ? 0.6 : 0.25)) { c.mode = 'fight'; c.fightT = 12; HUD.bubble('Not today, thief!', c, 2); G.crime && G.crime('rob'); s.till = taken; return; }
      c.mode = 'give'; c.t = 0; HUD.bubble(pick(SCARED), c, 2.4);
    } else People.act(Player.human, 'PickUp_Table', { speed: 1.2 });
    setTimeout(() => {
      G.state.money += taken; Sound.coin && Sound.coin();
      HUD.toast(`You robbed $${taken}. It will never feel like yours.`, 'bad');
      G.crime && G.crime('rob');
      if (c && c.alive && c.mode !== 'down') this.raiseAlarm(s, 4);
    }, scared ? 900 : 1600);
  },
  smash(s, cs) {
    if (cs.taken) return;
    G.fight.attack('cross');
    setTimeout(() => {
      cs.taken = true; if (cs.glass) cs.glass.visible = false; cs.items.visible = false;
      Sound.glass(); G.fx && G.fx.emit('glass', cs.x, 1.2, cs.z, 22, 2.2);
      Player.shake = Math.max(Player.shake, 0.25);
      G.state.money += cs.value;
      HUD.toast(`Grabbed $${cs.value} of gold. The alarm is ringing.`, 'bad');
      Sound.alarm(3); G.crime && G.crime('smash');
      const c = s.clerk; if (c && c.alive && c.mode === 'idle') { c.mode = 'hands'; c.t = 0; HUD.bubble(pick(SCARED), c, 2); }
    }, 180);
  },
  // everything back on the shelves (a new day, or a fresh story chapter)
  restock() {
    for (const s of this.list) {
      s.stolen.clear(); s.till = rand(60, 140); s.alarmed = false;
      for (const c of s.st.cases) { c.taken = false; if (c.glass) c.glass.visible = true; c.items.visible = true; }
    }
  },
};
