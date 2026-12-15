import { G, clamp, sleep } from './core.js';
import { LM } from './world.js';
import { Actors } from './actors.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';

// ---------- City rules shared by every online session: the haram meter, wanted stars, crimes, prayer,
// knock-outs and arrests, plus the little task runner (G.waiters) that cutscenes use.
// The single-player story was removed: Haram City is multiplayer only now. ----------
const S = G.state;
let scene;

async function rollCredits() {
  const cr = document.getElementById('credits'), roll = document.getElementById('crRoll');
  const fin = document.getElementById('crFinal');
  cr.classList.remove('hide'); for (const el of [roll, fin]) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
  await new Promise((res) => {
    const done = () => { clearTimeout(tm); cr.removeEventListener('click', done); removeEventListener('keydown', done); res(); };
    const tm = setTimeout(done, 34000);
    setTimeout(() => { cr.addEventListener('click', done); addEventListener('keydown', done); }, 800);
  });
  cr.classList.add('hide');
}
export const Story = {
  running: false,
  init(sc) {
    scene = sc;
    G.canSteal = () => true;
    const TIERS = ['', 'SUS', 'HARAM', 'VERY HARAM', 'ASTAGHFIRULLAH', 'RAYYAN MODE'];
    // Haram level (the stars) comes from "heat"; the meter (soul) moves with every sin and every good deed.
    const HEAT = [0, 0.7, 2.5, 6, 12, 22]; // 5 stars takes a real rampage, not a few bumps
    const CRIMES = {
      punch: { soul: 0.6, heat: 0.35, label: 'Assault' },
      ko: { soul: 1.5, heat: 1, label: 'Knockout' },
      runover: { soul: 3, heat: 1.6, label: 'Hit and run' },
      steal: { soul: 2, heat: 1, label: 'Car theft' },
      carjack: { soul: 3, heat: 2, label: 'Carjacking' },
      copcar: { soul: 3, heat: 3.2, label: 'Stole a police car' },
      cop: { soul: 1, heat: 1.2, label: 'Rammed the police' },
      explode: { soul: 4, heat: 2.4, label: 'Blew up a car' },
      copwreck: { soul: 5, heat: 4, label: 'Wrecked a police car' },
      copHit: { soul: 2, heat: 1.6, label: 'Assaulted an officer' },
      copDown: { soul: 4, heat: 3, label: 'Officer down' },
      shoplift: { soul: 1.5, heat: 0.9, label: 'Shoplifting' },
      rob: { soul: 5, heat: 2.4, label: 'Armed robbery' },
      smash: { soul: 3, heat: 2.2, label: 'Smash and grab' },
      vandal: { soul: 1, heat: 0.5, label: 'Vandalism' },
    };
    let heat = 0, copCd = 0, popT = {};
    const levelOf = (h) => { let l = 0; for (let i = 1; i < HEAT.length; i++) if (h >= HEAT[i]) l = i; return l; };
    const raise = (n) => { const old = G.wanted; G.wanted = clamp(Math.max(G.wanted, n), 0, 5); if (G.wanted > old) { HUD.toast(`Haram level ${G.wanted}: ${TIERS[G.wanted]}`, 'bad'); Sound.beep(false); HUD.wantBump(); } };
    const soulChange = (d, label) => {
      const before = S.soul; S.soul = clamp(S.soul + d, 0, 100); const real = S.soul - before;
      if (Math.abs(real) < 0.05) return;
      // group quick repeats of the same thing into one popup
      const k = label; if (popT[k] && G.t - popT[k].t < 1.2) { popT[k].sum += real; popT[k].el && popT[k].el.remove(); } else popT[k] = { sum: real };
      popT[k].t = G.t;
      const v = popT[k].sum;
      HUD.soulPop(`${v > 0 ? '+' : '−'}${Math.abs(v) < 1 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))} HARAM · ${label}`, v > 0);
      popT[k].el = document.getElementById('soulPops').lastChild;
      if (real > 0) { HUD.soulPulse(); if (real >= 2.5) Sound.sting(); } else Sound.tone(880, 0.25, 'sine', 0.05);
    };
    G.crime = (type) => {
      const c = CRIMES[type]; if (!c) return;
      if (type === 'cop') { if (G.t < copCd) return; copCd = G.t + 3; }
      // street crimes push the meter less the further it has gone: the last stretch to 100% is a long road.
      // Only the story's big choices move it at full strength.
      soulChange(c.soul * 0.4 * (1 - S.soul / 100) ** 2, c.label);
      G.lastCrime = { runover: 'a hit and run', ko: 'an assault', punch: 'a fight', steal: 'a car theft', carjack: 'a carjacking', copcar: 'a stolen police car', explode: 'an explosion', copwreck: 'a wrecked police unit', copHit: 'an assault on an officer', copDown: 'an officer down', shoplift: 'a shoplifter', rob: 'a robbery', smash: 'a smash and grab', vandal: 'vandalism' }[type] || G.lastCrime;
      heat = Math.max(heat, HEAT[G.wanted]) + c.heat;
      raise(levelOf(heat));
    };
    G.deed = (d, kind) => soulChange(d, { salaam: 'Salaam', sadaqah: 'Sadaqah', prayer: 'Prayer', wallet: 'Returned a wallet' }[kind] || kind);
    G.heatSync = (dt) => { if (G.wanted < levelOf(heat)) heat = HEAT[G.wanted]; if (!G.wanted) heat = Math.max(0, heat - dt * 0.02); };
    G.onSteal = (v, type) => {
      G.crime(type === true ? 'carjack' : type === false ? 'steal' : type);
      if (type === 'carjack' || type === true) HUD.toast('Carjacking! Somebody is filming on their phone.', 'bad');
      else if (type === 'copcar') HUD.toast('You stole a POLICE car. Bold.', 'bad');
    };
    G.onExplodeCrime = (v) => G.crime(v.copWreck ? 'copwreck' : 'explode');
    let prayedT = -999;
    G.interactables.push({
      getPos: () => LM.mosque, r: 3.5, carR: 1, label: 'Pray (salah)',
      active: () => !G.lock && !Player.car && G.mode === 'play' && G.t - prayedT > 120,
      act: async () => {
        prayedT = G.t; G.lock = true; Sound.chime(); await HUD.fade(1, 450);
        HUD.fadeText('Yusuf washes, steps inside, and prays. For a few minutes the city goes quiet.'); await sleep(2600); HUD.fadeText('');
        await HUD.fade(0, 550); G.lock = false; G.deed(-5, 'prayer'); HUD.toast('Prayer complete. You can pray again later.', 'calm');
      },
    });
    G.onKO = () => {
      const fine = Math.min(S.money, 100); S.money -= fine; Actors.clearPolice();
      HUD.banner('KNOCKED OUT', `Someone called an ambulance. -$${fine}`, true);
      Player.teleport(LM.home.x, LM.home.z, LM.home.h);
    };
    G.onBusted = () => this.busted();
  },
  credits: () => rollCredits(),
  busted() {
    const fine = Math.min(S.money, Math.max(100, Math.round(S.money * 0.1)));
    S.money -= fine; Actors.clearPolice();
    HUD.banner('BUSTED', `You paid a $${fine.toLocaleString('en-US')} fine`, true);
    Player.teleport(LM.home.x, LM.home.z, LM.home.h);
  },
  update(dt) {
    G.heatSync && G.heatSync(dt);
    for (const w of G.waiters.slice()) {
      if (!G.waiters.includes(w)) continue;
      let ok;
      try { ok = w.fn(dt); } catch (e) { G.waiters.splice(G.waiters.indexOf(w), 1); w.rej(e); continue; }
      if (ok) { G.waiters.splice(G.waiters.indexOf(w), 1); w.res(); }
    }
  },
};
