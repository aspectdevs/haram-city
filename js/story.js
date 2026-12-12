import { G, THREE, hyp, sleep, rng, clamp, angDiff, mat } from './core.js';
import { LM, curbO as curb, doorO as door, bc, roadX, roadZ, setPhase, Env, makeMarker, N, LANE, onBlock, district, OX, OZ } from './world.js';
import { Vehicle, spawnNPC, Actors, toTraffic } from './actors.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';

const S = G.state;
const KEY = 'haramcity.save.v1';
let cur = null, marker, marker2, scene;
const NAMES = { mom: 'Mom', imam: 'Imam Hamza', rami: 'Rami', rayyan: 'Rayyan', muhammad: 'Muhammad', jinx: 'Jinx', viper: 'Viper', karim: 'Karim', fatima: 'Fatima', omar: 'Omar', tariq: 'Tariq', leila: 'Leila', goon: 'Bodyguard' };
const CAR = { hatch: ['hatch', '#d8c9a3'], comet: ['sports', '#c3162b'], phantom: ['phantom', '#15171b'] };

// ---------- Mission helpers ----------
function fail(reason) {
  if (!cur || cur.failed) return;
  cur.failed = reason;
  G.waiters.splice(0).forEach((w) => w.rej({ fail: true, reason }));
  HUD.cancelDialog();
}
function check() { if (cur && cur.failed) throw { fail: true, reason: cur.failed }; }
function waitUntil(fn) { check(); return new Promise((res, rej) => G.waiters.push({ fn, res, rej })); }
async function say(lines, n) {
  check();
  if (n && !Player.car) {
    G.dialogCam = { a: Player.pos.clone(), b: n.pos.clone() };
    Player.heading = Math.atan2(n.pos.x - Player.pos.x, n.pos.z - Player.pos.z); Player.root.rotation.y = Player.heading;
    n.heading = Math.atan2(Player.pos.x - n.pos.x, Player.pos.z - n.pos.z);
  }
  await HUD.say(lines);
  G.dialogCam = null; check();
}
const narrate = (lines) => say(lines.map((t) => ['', t]));
const think = (t) => say([['Yusuf*', t]]);
async function call(name, lines, o) { check(); await HUD.phone(name, lines, o); check(); }
function npc(key, p, name) { Actors.clearNear(p.x, p.z, 5); const n = spawnNPC(key, p, name || NAMES[key]); cur.npcs.push(n); return n; }
function storyCar(type, color, spot) { Actors.clearNear(spot.x, spot.z, 9); const v = new Vehicle(type, color); v.place(spot.x, spot.z, spot.h); v.story = true; v.kind = 'parked'; cur.cars.push(v); return v; }
const mColor = () => (S.soul > 55 ? '#ff4a5a' : '#ffd23f');
function earn(n, msg) { S.money += n; if (n > 0) Sound.coin(); HUD.toast(msg || (n >= 0 ? `+$${n.toLocaleString('en-US')}` : `-$${(-n).toLocaleString('en-US')}`), n >= 0 ? 'good' : ''); }
function addSoul(d) { S.soul = clamp(S.soul + d, 0, 100); if (d > 0) { HUD.soulPulse(); Sound.sting(); } else if (d < 0) Sound.chime(); }
function setSoul(v) { const d = v - S.soul; S.soul = clamp(v, 0, 100); if (d > 0) HUD.soulPulse(); }
async function fadeSwap(fn, text, ms = 2200) {
  G.lock = true; await HUD.fade(1, 450); fn();
  if (text) { HUD.fadeText(text); await sleep(ms); HUD.fadeText(''); } else await sleep(250);
  await HUD.fade(0, 550); G.lock = false; check();
}
async function prayer(text) { Sound.chime(); await fadeSwap(() => {}, text, 2800); HUD.toast('Prayer complete', 'calm'); }
async function goTo(p, label, o = {}) {
  check();
  const r = o.r || 4;
  marker.set(p.x, p.z, r, o.color || mColor()); G.objective = p; HUD.setObjective(label);
  try {
    await waitUntil(() => {
      if (o.tick) o.tick();
      if (o.carIs && Player.car !== o.carIs) { HUD.setObjective(o.carIsMsg || 'Get back in the car'); if (G.objective !== o.carIs.pos) { G.objective = o.carIs.pos; } marker.set(o.carIs.pos.x, o.carIs.pos.z, 3, mColor()); return false; }
      if (o.car && !Player.car) { HUD.setObjective(o.carMsg || 'Get in a car'); return false; }
      if (o.noWanted && G.wanted > 0) { HUD.setObjective('Lose the police first'); G.objective = null; marker.hide(); return false; }
      if (G.objective !== p) { G.objective = p; marker.set(p.x, p.z, r, o.color || mColor()); }
      HUD.setObjective(label);
      const q = Player.car ? Player.car.pos : Player.pos;
      return hyp(q.x, q.z, p.x, p.z) < r * (Player.car ? 1.8 : 1);
    });
  } finally { marker.hide(); G.objective = null; }
}
async function talk(n, label) {
  check();
  let done = false;
  const it = { getPos: () => n.pos, r: 2.8, carR: 3, label: 'Talk to ' + n.name, act: () => { done = true; } };
  G.interactables.push(it);
  marker.set(n.pos.x, n.pos.z, 1.5, mColor()); G.objective = n.pos; HUD.setObjective(label);
  try { await waitUntil(() => done); }
  finally { marker.hide(); G.objective = null; const i = G.interactables.indexOf(it); if (i >= 0) G.interactables.splice(i, 1); }
}
function giveCar(key, spot) {
  const [type, color] = CAR[key], old = G.ownedCar; Actors.clearNear(spot.x, spot.z, 9);
  if (old && old.alive) { old.owned = false; old.story = false; if (Player.car !== old) old.remove(); }
  const v = new Vehicle(type, color); v.place(spot.x, spot.z, spot.h); v.owned = true; v.story = true; v.kind = 'parked';
  G.ownedCar = v; return v;
}
function claimCar(v) {
  const old = G.ownedCar;
  if (old && old.alive && old !== v) { old.owned = false; old.story = false; if (Player.car !== old) old.remove(); }
  v.owned = true; v.story = true; const i = cur.cars.indexOf(v); if (i >= 0) cur.cars.splice(i, 1);
  G.ownedCar = v;
}
const P = (i, j) => ({ x: roadX(i), z: roadZ(j) });
const off = (p, dx, dz) => ({ x: p.x + dx, z: p.z + dz, h: p.h });

// ---------- Race ----------
async function race(car, rivals, names) {
  const cps = [P(9, 11), P(12, 11), P(12, 7), P(9, 7), P(9, 3), P(5, 3), P(5, 11), P(6, 11)];
  const cum = [0]; let last = { x: LM.raceStart.x, z: LM.raceStart.z };
  for (const c of cps) { cum.push(cum[cum.length - 1] + hyp(last.x, last.z, c.x, c.z)); last = c; }
  const prog = (cp, pos) => cum[cp + 1] - hyp(pos.x, pos.z, cps[Math.min(cp, cps.length - 1)].x, cps[Math.min(cp, cps.length - 1)].z);
  const rs = rivals.map((v, i) => ({ v, cp: 0, done: false, name: names[i], base: v.spec.max, skill: [1.0, 0.95][i], rev: 0, stuck: 0 }));
  rs.forEach((r) => (r.v.kind = 'racer'));
  G.racers = rivals;
  Actors.clearNear(LM.raceStart.x, LM.raceStart.z, 90);
  G.lock = true;
  for (const n of ['3', '2', '1']) { HUD.banner(n, 'Get ready', false, 900); Sound.beep(false); await sleep(1000); check(); }
  HUD.banner('GO!', '', false, 900); Sound.beep(true); G.lock = false;
  let pcp = 0; const order = [];
  try {
    await waitUntil(() => {
      const dt = G.dt;
      const pp = Player.car ? Player.car.pos : Player.pos;
      if (Player.car === car && hyp(pp.x, pp.z, cps[pcp].x, cps[pcp].z) < 15) { pcp++; Sound.blip(); if (pcp >= cps.length) { order.push('you'); return true; } }
      marker.set(cps[pcp].x, cps[pcp].z, 7, '#ffd23f'); G.objective = cps[pcp];
      if (pcp + 1 < cps.length) { marker2.set(cps[pcp + 1].x, cps[pcp + 1].z, 4, '#ff9a3d'); G.objective2 = cps[pcp + 1]; } else { marker2.hide(); G.objective2 = null; }
      const mine = prog(pcp, pp);
      for (const r of rs) {
        if (r.done) { r.v.drive(dt, 0, 0, true); continue; }
        const v = r.v, t = cps[r.cp], dcp = hyp(v.pos.x, v.pos.z, t.x, t.z);
        const want = Math.atan2(t.x - v.pos.x, t.z - v.pos.z), diff = angDiff(v.heading, want);
        const lead = prog(r.cp, v.pos) - mine;
        v.spec.max = r.base * clamp(r.skill - lead / 2600, 0.78, 1.1);
        if (r.rev > 0) { r.rev -= dt; v.drive(dt, -1, -Math.sign(diff), false); }
        else {
          const sp = Math.abs(v.speed), corner = r.cp + 1 < cps.length && dcp < sp * 1.4 && sp > 17;
          const brake = corner || (Math.abs(diff) > 0.55 && sp > 15);
          v.drive(dt, brake ? -0.6 : 1, clamp(diff * 2.6, -1, 1), Math.abs(diff) > 1.0 && sp > 10);
          if (sp < 1.5) { r.stuck += dt; if (r.stuck > 1.4) { r.rev = 1.1; r.stuck = 0; } } else r.stuck = 0;
        }
        if (dcp < 15) { r.cp++; if (r.cp >= cps.length) { r.done = true; order.push(r.name); } }
      }
      if (order.length && order[0] !== 'you') fail(`${order[0]} won the race. Rami just lost two thousand dollars.`);
      if (Player.car !== car) { HUD.setObjective('Get back in the Comet!'); return false; }
      const place = 1 + rs.filter((r) => r.done || prog(r.cp, r.v.pos) > mine).length;
      HUD.setObjective(`Street race · checkpoint ${pcp + 1}/${cps.length} · ${['1st', '2nd', '3rd'][place - 1]} place`);
      return false;
    });
  } finally { marker.hide(); marker2.hide(); G.objective = G.objective2 = null; G.racers = []; rs.forEach((r) => (r.v.kind = 'parked')); }
}

// ---------- The story ----------
// Rayyan's big moments flash an AURA banner. Positive for him on the way up, very negative at the end.
async function aura(n, who) {
  HUD.banner(`${n > 0 ? '+' : '-'}${Math.abs(n).toLocaleString('en-US')} AURA`, who, n < 0, 2600);
  if (n > 0) Sound.sting(); else Sound.fail();
  await sleep(1900); check();
}
function guards(p) { return [npc('goon', off(p, -2.2, -1.5)), npc('goon', off(p, 2.2, -1.5))]; }
const MISSIONS = [
  {
    ch: 1, title: 'Groceries for the Neighbours', phase: 'noon', outfit: 0, car: 'hatch', start: () => LM.home, carSpot: () => LM.homeCar,
    card: ['CHAPTER ONE', 'The Good Son', 'The Old Quarter · 12:40'],
    async run() {
      await narrate(['Yusuf Paracha was the most halal man in the Old Quarter.', "He prayed on time, worked his family's grocery, and had never once told a lie.", 'This is the story of how he lost all of it.']);
      const mom = npc('mom', LM.shop);
      await talk(mom, "Walk to Mom's grocery shop (follow the marker)");
      await say([['Mom', 'Yusuf, habibi! Three deliveries today, and the van is broken again.'], ['Yusuf', "No problem, Mama. I'll take Dad's old car."], ['Mom', 'Drive it gently. Your father loved that car more than he loved me.'], ['Mom', 'And come straight back, you hear me? Dhuhr is soon.'], ['Yusuf', 'Yes, Mama.']], mom);
      HUD.toast('Your car is marked blue on the map. Press E next to it to get in.', 'calm');
      const fatima = npc('fatima', LM.fatima);
      await talk(fatima, 'Deliver groceries to Auntie Fatima');
      await say([['Fatima', 'JazakAllah khair, Yusuf! Tell your mother she owes me a visit.'], ['Fatima', 'Every time I see you, I see Mr. Paracha. Same smile. Same terrible parking.'], ['Yusuf', 'I will tell her, Auntie.']], fatima);
      const karim = npc('karim', LM.karim);
      const muhammad = npc('muhammad', off(LM.karim, 1.8, 0));
      await talk(karim, "Deliver flour to Uncle Karim's bakery");
      await say([['Karim', 'Ah, the flour! Your father, Mr. Paracha, sold me my very first sack. Your family keeps this bakery alive.'], ['Karim', 'Here, a fresh loaf for the road. No, no, I insist!'], ['Muhammad', 'Yusuf! Baba gave you the GOOD loaf? He gives me the burnt ones.'], ['Karim', 'Because you eat the good ones before they cool!'], ['Muhammad', 'Fair. Race you to Dhuhr. Loser buys karak chai.'], ['Yusuf', 'You always lose, Muhammad.'], ['Muhammad', "And I always pay. That's called character."]], muhammad);
      const omar = npc('omar', LM.omar);
      await talk(omar, 'Deliver vegetables to Brother Omar');
      await say([['Omar', "Yusuf! Did you hear Rami's back in town? Drives a car worth more than this whole street."], ['Yusuf', 'Rami from school? Good for him, I guess.'], ['Omar', "They say he works for Rayyan now. Nobody knows where Rayyan's money comes from. Be careful."]], omar);
      earn(40, 'Mom pays you $40. Honest money.');
    },
  },
  {
    ch: 1, title: 'The Call to Prayer', phase: 'noon', outfit: 0, car: 'hatch', start: () => LM.omar, carSpot: () => curb(2, 11, 'n', -6),
    async run() {
      Sound.chime(); HUD.toast("It's time for Dhuhr. The adhan carries over the rooftops.", 'calm');
      const imam = npc('imam', LM.mosque);
      npc('muhammad', off(LM.mosque, 0, 1.9));
      await talk(imam, 'Go to Masjid an-Noor for Dhuhr');
      await say([['Imam Hamza', 'Assalamu alaikum, Yusuf. Early, as always. And Muhammad... also here. A miracle.'], ['Muhammad', 'I ran, Imam. Yusuf owes me karak.'], ['Imam Hamza', 'Mr. Paracha would be proud of you, Yusuf. Remember what I always tell the young ones.'], ['Imam Hamza', 'The haram never knocks loudly. It whispers. And it always says the same three words: just this once.'], ['Muhammad', "He told me that last week. Then I ate my brother's samosa. Just this once."], ['Muhammad', 'Never again. That samosa haunts me.']], imam);
      await prayer('Yusuf and Muhammad pray Dhuhr side by side.');
    },
  },
  {
    ch: 1, title: 'An Old Friend', phase: 'noon', outfit: 0, car: 'hatch', start: () => LM.mosque, carSpot: () => curb(1, 7, 'e', 14),
    async run() {
      const rc = storyCar('sports', '#c3162b', curb(1, 7, 'e', -8));
      const rami = npc('rami', off(LM.mosque, 0.4, -6));
      Sound.tone(392, 0.25, 'square', 0.06); Sound.tone(494, 0.25, 'square', 0.06);
      await talk(rami, 'Someone is honking outside the mosque');
      await say([['Rami', 'Yusuf?! Akhi! Look at you, still in the thobe!'], ['Yusuf', 'Rami? Is that... your car?'], ['Rami', 'Paid cash. You like her?'], ['Yusuf', 'How does anyone pay cash for that?'], ['Rami', "Come by my garage at the docks and I'll show you."], ['Yusuf', "I've got the shop, Rami."], ['Rami', "Just come and look, bro. Looking isn't haram, right?"]], rami);
      rami.remove(); toTraffic(rc);
      await think("Just to look. What's the harm?");
      await goTo(LM.garage, "Drive to Rami's garage at the docks", { r: 5 });
    },
  },
  {
    ch: 2, title: 'Just This Once', phase: 'afternoon', outfit: 0, car: 'hatch', start: () => LM.garage, carSpot: () => curb(11, 2, 'w', 14),
    card: ['CHAPTER TWO', 'Just This Once', 'The Docks · 16:10'],
    async run() {
      const rami = npc('rami', off(LM.garage, -0.3, 2));
      await talk(rami, 'Talk to Rami');
      await say([['Rami', 'Welcome to my little empire.'], ['Yusuf', "It's a garage, Rami."], ['Rami', "It's a garage with opportunities. Five hundred dollars. One package, across town. No questions."], ['Yusuf', "What's in it?"], ['Rami', "That's a question."], ['Yusuf*', "Mom's rent is due on Friday. The shop barely made anything this month..."], ['Yusuf*', 'Just this once.']], rami);
      addSoul(12);
      await say([['Rami', 'Good man. But lose the thobe, bro. You stick out like a lighthouse. Take my hoodie.']], rami);
      await fadeSwap(() => Player.setOutfit(1), 'Yusuf folds his thobe and puts it in the car.', 1800);
      addSoul(4); rami.remove();
      HUD.toast('You picked up an unmarked package.', 'bad');
      const jinx = npc('jinx', LM.drop);
      HUD.setTimer(130, 'Delivery');
      G.onTimerOut = () => fail('Too slow. The package was late.');
      const t0 = G.t; let rang = false, adhan = false, bro = false;
      await goTo(LM.drop, 'Deliver the package to the Strip', {
        r: 5, car: true, carMsg: 'Get in your car', tick: () => {
          if (!rang && G.t - t0 > 12) { rang = true; HUD.phone('Mom', [], { decline: true }).then(() => { HUD.toast("You declined Mom's call.", 'bad'); addSoul(4); }); }
          if (!adhan && G.t - t0 > 34) { adhan = true; Sound.chime(); HUD.toast('The adhan for Asr echoes across the city. Yusuf keeps driving.', 'bad'); addSoul(6); }
          if (!bro && G.t - t0 > 50) { bro = true; HUD.phone('Muhammad', [['Muhammad', 'Bro, where are you? Your mom called MY mom. That is a code red.'], ['Yusuf', "I'm busy, Muhammad."], ['Muhammad', 'Busy? You missed Asr. You NEVER miss Asr.'], ['Muhammad', '...Just be careful, okay? Love you, bro. Not in a weird way.']]); }
        },
      });
      HUD.setTimer(null); G.onTimerOut = null;
      await talk(jinx, 'Hand over the package');
      await say([['Jinx', "You're Rami's new guy? Huh. Thought you'd be scarier."], ['Yusuf', 'Here. Take it.'], ['Jinx', "Easy, easy. Here's your five hundred. Welcome to the other side of town."]], jinx);
      earn(500, '+$500. It was that easy.');
      await call('Rami', [['Rami', 'Told you! Easiest money of your life.'], ['Rami', "Tonight there's a street race on the south side. Meet me at the start line."]]);
    },
  },
  {
    ch: 3, title: 'Fast Money', phase: 'sunset', outfit: 1, car: 'hatch', start: () => LM.drop, carSpot: () => curb(8, 8, 'e', 6),
    card: ['CHAPTER THREE', 'Fast Money', 'The South Side · 18:25'],
    async run() {
      const st = LM.raceStart, side = roadZ(11) - 9.8;
      const comet = storyCar('sports', '#c3162b', st); comet.storyAllow = true;
      const viperCar = storyCar('sports', '#1f9a5a', { x: st.x, z: st.z - 2 * LANE, h: st.h });
      const dukeCar = storyCar('sports', '#6a3fb5', { x: st.x - 9, z: roadZ(11), h: st.h });
      const rami = npc('rami', { x: st.x + 2, z: side, h: 0 });
      const viper = npc('viper', { x: st.x - 1.5, z: side, h: 0 });
      const muhammad = npc('muhammad', { x: st.x + 6, z: side, h: 0 });
      await talk(rami, 'Meet Rami at the race start');
      await say([['Rami', "There he is! I put two thousand on you, so don't embarrass me."], ['Viper', 'This is your driver? The mosque boy?'], ['Yusuf', 'Yusuf. My name is Yusuf.'], ['Viper', 'Whatever. First to the finish takes the pot.'], ['Rami', "Take my Comet. She's faster than your dad's old car."]], rami);
      await say([['Muhammad', 'YUSUF?! I tracked your phone. Get in my car. MY car. Not that car.'], ['Yusuf', 'Go home, Muhammad.'], ['Muhammad', 'Racing for money is gambling, bro. You taught ME that. In year six.'], ['Yusuf', "I'm not betting. Rami is."], ['Muhammad', "Fine. Then I'm standing right here until you come with me."]], muhammad);
      await think("Gambling is haram. But I'm not the one betting. Rami is. Right?");
      addSoul(8); rami.remove(); viper.remove();
      await goTo(comet.pos, "Get in Rami's red Comet", { r: 3, carIs: comet, carIsMsg: "Get in Rami's red Comet" });
      Player.car.place(st.x, st.z, st.h);
      await race(comet, [viperCar, dukeCar], ['Viper', 'Duke']);
      HUD.banner('YOU WIN!', 'First place', false, 2600); Sound.win();
      muhammad.remove();
      const rami2 = npc('rami', { x: roadX(6) - 4, z: side, h: 0 });
      await goTo(off(rami2.pos, 0, 6), 'Pull over next to Rami', { r: 6 });
      await say([['Rami', "YUSUF! Four thousand dollars, bro! Half of it's yours."], ['Rami', 'And keep the Comet. You earned her.'], ['Yusuf', 'I... I won. Where is Muhammad?'], ['Rami', 'Your friend in the green hoodie? He waited the whole race. Left when you crossed the line.'], ['Rami', "Forget him. Rayyan heard about you. RAYYAN, bro. He'll want to meet. But first go see your mom. She's been calling everyone."]], rami2);
      earn(2000); addSoul(6); claimCar(comet);
    },
  },
  {
    ch: 4, title: 'The Lie', phase: 'dusk', outfit: 1, car: 'comet', start: () => door(6, 10, 's', -4), carSpot: () => curb(6, 10, 's', 4),
    card: ['CHAPTER FOUR', 'The Lie', 'The Old Quarter · 19:50'],
    async run() {
      await call('Mom', [['Mom', 'Yusuf. Come home. Now.']]);
      const mom = npc('mom', off(LM.home, 0.6, 0));
      await talk(mom, 'Go home. Mom is waiting outside');
      await say([['Mom', "You missed Asr. You missed Maghrib. You didn't answer my calls. Where were you?"], ['Yusuf', 'I... got a job, Mama. At a bank. Downtown.'], ['Mom', 'A bank? Since when?'], ['Yusuf', 'Since today. Good money, too. Here, for the rent.'], ['Mom', 'A thousand dollars? From one day?'], ['Yusuf', 'It was a... signing bonus.'], ['Mom', 'Your hands smell of engine oil, Yusuf.'], ['Yusuf', "Long day, Mama. I'm tired."], ['Mom', 'Imam Hamza asked about you today. So did Muhammad. Three times.'], ['Yusuf', "Tell them I'm busy."]], mom);
      earn(-1000, 'You gave Mom $1,000 for the rent.');
      addSoul(10);
      await call('Muhammad', [['Muhammad', "I heard what you told your mom. A BANK, bro? You can't even split a restaurant bill."], ['Muhammad', "I won't tell her. That's not my job. But you have to. Soon."], ['Yusuf', '...Thanks, Muhammad.'], ['Muhammad', "Thank me by coming to Fajr. I'll save your spot. I always do."]]);
    },
  },
  {
    ch: 4, title: 'The Sultan GT', phase: 'dusk', outfit: 1, car: 'comet', start: () => LM.home, carSpot: () => LM.homeCar,
    async run() {
      await call('Rami', [['Rami', 'Rayyan wants to see you. The Velvet Casino, on the Strip. Bro, do NOT keep him waiting.']]);
      const ray = npc('rayyan', LM.casino); guards(LM.casino);
      await talk(ray, 'Meet Rayyan at the Velvet Casino');
      await say([['', "The bodyguards step aside. Rayyan doesn't look up. A gold coin rolls across his knuckles, back and forth."], ['Rayyan', 'They said a mosque boy beat Viper on the south side. Viper has never lost.'], ['Rayyan', 'So I came down to see you with my own eyes.'], ['', 'He catches the coin without looking at it.']], ray);
      await aura(1000, 'Rayyan');
      await say([['Yusuf', 'Rami said you had work.'], ['Rayyan', "I don't chase money, Yusuf. I stand still, and it comes to me. Tonight it comes in a gold Sultan GT."], ['Rayyan', "It's parked downtown. Its owner owes me. Bring it to Rami's garage."], ['Yusuf', 'You want me to steal a car.'], ['Rayyan', 'I want you to collect a debt. Words matter, Yusuf.']], ray);
      addSoul(6);
      const gt = storyCar('gt', '#d4a537', LM.gt); gt.storyAllow = true;
      await goTo(gt.pos, 'Steal the gold Sultan GT downtown', { r: 3, carIs: gt, carIsMsg: 'Steal the gold Sultan GT downtown' });
      G.wanted = 2; addSoul(8); HUD.toast('Car theft reported! The police are coming.', 'bad');
      const drop = curb(11, 2, 'w', 0);
      await goTo(drop, "Lose the police, then deliver the GT to Rami's garage", { r: 6, carIs: gt, noWanted: true });
      const rami = npc('rami', LM.garage);
      Player.leaveCar(); gt.storyAllow = false;
      await say([['Rami', 'You actually did it. Yusuf. THE Yusuf. In a stolen car.'], ['Yusuf', "Don't make it weird, Rami."]], rami);
      await call('Rayyan', [['Rayyan', 'Five thousand dollars is on its way. Buy yourself something nice.'], ['Rayyan', 'And Yusuf? Dress like you work for me now.']]);
      earn(5000);
      await fadeSwap(() => Player.setOutfit(2), 'Yusuf buys a leather jacket, a gold chain and a pair of sunglasses.', 2200);
      addSoul(6);
    },
  },
  {
    ch: 5, title: 'Collections', phase: 'night', outfit: 2, car: 'comet', start: () => LM.garage, carSpot: () => curb(11, 2, 'w', 14),
    card: ['CHAPTER FIVE', 'The Deep End', 'The Strip · 23:15'],
    async run() {
      await call('Rayyan', [['Rayyan', 'Three people owe me money. You will collect tonight.'], ['Rayyan', 'Smile when you knock. People pay faster for a smile.']]);
      const debts = [
        [LM.tariq, 'tariq', 'Collect from Tariq in the suburbs', 1000, 5, [['Tariq', "Please, tell Rayyan I'll have the rest next week!"], ['Yusuf', "Next week isn't my problem. Tonight is."], ['Tariq', 'Fine! Take it. Take it...']]],
        [LM.leila, 'leila', "Collect from Leila's salon", 800, 6, [['Leila', "I borrowed for my daughter's hospital bill. The interest doubled in a month!"], ['Yusuf', "That's how Rayyan's loans work."], ['Leila', 'You look like a good boy. What happened to you?']]],
      ];
      for (const [p, key, label, amt, ds, lines] of debts) {
        const n = npc(key, p); await talk(n, label); await say(lines, n);
        earn(amt, `Collected $${amt} for Rayyan`); addSoul(ds); n.remove();
      }
      const karim = npc('karim', LM.karim);
      const muhammad = npc('muhammad', off(LM.karim, 1.8, 0));
      await talk(karim, 'Collect from the last name on the list');
      await say([['Karim', 'Yusuf? Little Yusuf? You brought me flour last week...'], ['Yusuf', 'Uncle Karim? You owe Rayyan?'], ['Karim', 'The bakery was failing. He said the loan was a favour.']], karim);
      await say([['Muhammad', 'Baba? Who is at the door this late... Yusuf?'], ['Muhammad', "Bro. Tell me you're not here for Rayyan's money."], ['Yusuf*', 'Walk away. Just walk away.'], ['Yusuf', '...Business is business, Muhammad.'], ['Muhammad', "That's the flour money. That's next week's bread for half the street."], ['Muhammad', "Take it. Take all of it. But don't come back here pretending you're still my brother."]], muhammad);
      earn(600, 'Collected $600 for Rayyan'); addSoul(12); karim.remove(); muhammad.remove();
      const imam = npc('imam', LM.imamStreet);
      await talk(imam, 'Someone is calling your name');
      await say([['Imam Hamza', 'Yusuf? Is that you, son?'], ['Yusuf', "Imam. You shouldn't be out this late."], ['Imam Hamza', 'Neither should you. Muhammad came to the masjid crying. He would not say why.'], ['Imam Hamza', 'Listen to me. The door is still open. It is never too late to come back.'], ['Yusuf', 'Some doors close, Imam.']], imam);
      addSoul(4); imam.remove();
      const ray = npc('rayyan', LM.casino); guards(LM.casino);
      await talk(ray, 'Bring the money to Rayyan');
      await say([['Rayyan', "Every last dollar. You're my best earner, Yusuf."], ['Rayyan', 'In this city there are two kinds of people. The ones who owe me. And the ones who work for me.'], ['Rayyan', 'Tonight you picked a side.']], ray);
      await aura(5000, 'Rayyan');
      await say([['Rayyan', 'Take the Phantom. And buy a real suit. My people do not dress like schoolboys.'], ['Rayyan', 'Tomorrow there is one last job. Do it, and the Strip is yours.']], ray);
      earn(-2400, 'You handed $2,400 to Rayyan.');
      earn(3000, 'Your cut: $3,000');
      await fadeSwap(() => { Player.setOutfit(3); giveCar('phantom', curb(9, 7, 's', 14)); }, 'A black suit. A black car. Yusuf barely recognises himself.', 2400);
      addSoul(5);
    },
  },
  {
    ch: 6, title: 'The Deed', phase: 'midnight', outfit: 3, car: 'phantom', start: () => off(LM.casino, 3, 0), carSpot: () => curb(9, 7, 's', 14),
    card: ['CHAPTER SIX', 'Haram City', 'Everywhere · 03:05'],
    async run() {
      const ray = npc('rayyan', LM.casino); guards(LM.casino);
      await talk(ray, 'Talk to Rayyan');
      await say([['', 'Rain hammers the Strip. Rayyan stands in it without an umbrella, like the rain asked his permission first.']], ray);
      await aura(10000, 'Rayyan');
      await say([['Rayyan', 'Do you know what I see when I look at the Old Quarter? A parking lot. With my new casino on top.'], ['Rayyan', "Everyone has sold me their shops. Everyone except Mr. Paracha's widow."], ['Yusuf', '...My mother.'], ['Rayyan', 'Bring me the deed before sunrise. Or I send someone who does not love her.']], ray);
      addSoul(4);
      await goTo(LM.shop, "Go to Mom's shop", { r: 3 });
      const mom = npc('mom', off(LM.shop, 2.4, 1.2));
      const muhammad = npc('muhammad', off(LM.shop, -2.4, 1.2));
      await say([['', 'The shop is dark. The deed is in the drawer where Mr. Paracha always kept it: PARACHA GROCERY, signed in his own hand.'], ['Mom', "Yusuf? It's three in the morning. What are you doing?"], ['Mom', "Is that... your father's deed?"], ['Mom', 'He built this shop with his own two hands. Who are you now, Yusuf?']], mom);
      await say([['Muhammad', 'I saw the Phantom outside. Nobody in the Old Quarter parks like that at 3 a.m.'], ['Muhammad', "I'm not here to fight you, bro. I'm here so you're not alone when you decide."]], muhammad);
      const c = await HUD.choose('What does Yusuf do?', ['Take the deed to Rayyan', 'Put the deed back'], ['', 'halal']);
      check();
      if (c === 0) {
        await say([['Yusuf', "I'm sorry, Mama. It's just business."], ['Mom', "Then go. Go to your Rayyan. And don't come back."], ['Muhammad', "...I'll still save your spot at Fajr. I always do."]], mom);
        setSoul(100); Sound.sting();
        G.wanted = 3; HUD.toast("The police are raiding Rayyan's people tonight!", 'bad');
        HUD.setTimer(170, 'Sunrise'); G.onTimerOut = () => fail('The sun came up. Rayyan found someone else.');
        await goTo(LM.casino, 'Bring the deed to Rayyan before sunrise', { r: 5 });
        HUD.setTimer(null); G.onTimerOut = null; Actors.clearPolice();
        const r2 = npc('rayyan', LM.casino); guards(LM.casino);
        await say([['Rayyan', "The deed. Signed in Mr. Paracha's own ink."], ['Rayyan', 'Welcome to the top, Yusuf. Come here. Let me shake the hand of the man who—'], ['', 'Rayyan steps forward. His Italian shoes meet the wet marble. His sunglasses go one way. Rayyan goes the other.'], ['', 'He lands flat in a puddle. The whole casino entrance goes silent.']], r2);
        await aura(-1000000, 'Rayyan');
        await say([['Rayyan', '...Nobody saw that.'], ['Bodyguard', 'Saw what, boss.'], ['Yusuf*', "I traded my father's shop for this guy?"], ['Yusuf*', 'Then why does the top feel so empty?']], r2);
        earn(50000, '+$50,000');
        await HUD.phone('Muhammad', [], { decline: true });
        await ending('A');
      } else {
        await say([['Yusuf', '...No.'], ['Yusuf', "I'm sorry, Mama. I'm so sorry."], ['Mom', 'Come here, habibi. Come here.'], ['Muhammad', 'Took you long enough.'], ['Muhammad', "It's almost Fajr. Come on. I'll drive. You drive like a criminal now."]], mom);
        setSoul(55); Sound.chime();
        setPhase('dawn');
        call('Rayyan', [['Rayyan', 'Sunrise came and went, Yusuf. I am coming to collect. Personally.'], ['Yusuf', 'Then come to the masjid.']]);
        const imam = npc('imam', LM.mosque);
        await talk(imam, 'Go to Masjid an-Noor for Fajr');
        await say([['Imam Hamza', 'Yusuf.'], ['Yusuf', "I don't know if I'm allowed back in, Imam."], ['Imam Hamza', 'The door was always open, son. Muhammad saved your spot. Come. Make wudu.']], imam);
        await prayer('Yusuf prays Fajr next to Muhammad. Like before.');
        imam.remove(); mom.remove(); muhammad.remove();
        const M = LM.mosque;
        const ray3 = npc('rayyan', off(M, 0, -7)); npc('goon', off(M, -1.6, -9)); npc('goon', off(M, 1.6, -9));
        npc('imam', off(M, -0.6, 0.4));
        await say([['', 'Yusuf steps out of the masjid. A black car idles at the curb. Rayyan leans on it, two bodyguards behind him.'], ['Rayyan', 'Sunrise came and went, Yusuf.'], ['Rayyan', 'Nobody walks away from me. I came myself so you would understand that.']], ray3);
        await aura(10000, 'Rayyan');
        await say([['Rayyan', 'The deed. Now.']], ray3);
        const bro = npc('muhammad', off(M, 0.9, 1.6));
        await say([['Muhammad', 'Nah.']], bro);
        npc('karim', off(M, 1.8, 3.2)); npc('omar', off(M, 0.3, 4.2)); npc('fatima', off(M, 1.5, 5.4)); npc('mom', off(M, 0.4, 6.4));
        await say([['', 'Muhammad steps out beside Yusuf. Then Uncle Karim. Then Brother Omar, Auntie Fatima, and finally Mom, still in her slippers.']], bro);
        await aura(1000000, 'Muhammad');
        await say([['Muhammad', 'You came to a masjid at Fajr to fight the whole Old Quarter? Bro, these uncles have been awake since four.'], ['Bodyguard', 'Boss... that is Uncle Karim. He gives me free bread.'], ['Bodyguard', 'We are going to go.'], ['Rayyan', 'Fine. FINE. Yusuf, give me the keys to the Phantom.'], ['Yusuf', 'You gave it to me, Rayyan. Remember? Words matter.'], ['', 'Rayyan opens his mouth. Nothing comes out. He takes out his phone and books a taxi.'], ['Muhammad', 'Bro is waiting for a taxi. At Fajr. In front of everyone.']], ray3);
        await aura(-1000000, 'Rayyan');
        await say([['Mom', 'Come home, habibi. Breakfast.'], ['Muhammad', "I'm coming too. Auntie makes the good parathas."]], bro);
        setSoul(20);
        await ending('B');
      }
    },
  },
];

const ENDINGS = {
  A: ['ENDING A', 'King of Haram City', "The Old Quarter was bulldozed by spring, and a casino rose where Paracha Grocery used to stand. Yusuf had the money, the cars and the whole Strip, and Rayyan never lived down the night he slipped on his own front steps. Yusuf's mother moved away and never called. Every morning Muhammad still saves him a spot at Fajr. It stays empty. Yusuf got everything he wanted, and lost everything he had."],
  B: ['ENDING B', 'The Way Back', "Yusuf sold the Phantom and paid back Uncle Karim, Tariq and Leila, every dollar. He worked off the rest at Karim's bakery beside Muhammad, before dawn, every day for a year. Rayyan's casino was never built, and the Strip still talks about the morning he waited forty minutes for a taxi in front of the whole Old Quarter. Some nights the Strip still calls Yusuf's name. He doesn't answer. Haram City almost had him. Almost."],
};

async function ending(kind) {
  G.lock = true;
  await HUD.fade(1, 1400);
  const [sm, title, text] = ENDINGS[kind];
  document.getElementById('eSmall').textContent = sm; document.getElementById('eTitle').textContent = title; document.getElementById('eText').textContent = text;
  const box = document.getElementById('ending'); box.classList.remove('hide');
  if (document.pointerLockElement) document.exitPointerLock();
  S.ending = kind; S.roam = true; S.mission = MISSIONS.length; save();
  const choice = await new Promise((res) => {
    document.getElementById('eRoam').onclick = () => res('roam');
    document.getElementById('eAgain').onclick = () => res('again');
  });
  box.classList.add('hide');
  if (choice === 'again') { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); return; }
  Player.teleport(LM.home.x, LM.home.z, LM.home.h); Player.setOutfit(kind === 'B' ? 0 : 3); setPhase('afternoon');
  if (kind === 'B') giveCar('hatch', LM.homeCar); else if (G.ownedCar && G.ownedCar.alive && Player.car !== G.ownedCar) G.ownedCar.place(LM.homeCar.x, LM.homeCar.z, LM.homeCar.h);
  await HUD.fade(0, 900); G.lock = false;
}

// ---------- Wallets (side activity) ----------
function initWallets() {
  const r = rng(77), list = [];
  const geo = new THREE.BoxGeometry(0.34, 0.07, 0.24), m = mat('#5a3a22', { roughness: 0.5 });
  const glow = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const gg = new THREE.RingGeometry(0.35, 0.5, 24).rotateX(-Math.PI / 2);
  let id = 0;
  while (list.length < 22) {
    const bx = Math.floor(r() * N), bz = Math.floor(r() * N), k = bc(bx, bz), d = district(bx, bz);
    if ((bx === 1 + OX && bz === 7 + OZ) || (bx === 9 + OX && bz === 7 + OZ)) continue;
    const side = Math.floor(r() * 4), o = (r() - 0.5) * 50;
    const p = side === 0 ? { x: k.x + o, z: k.z - 29.6 } : side === 1 ? { x: k.x + o, z: k.z + 29.6 } : side === 2 ? { x: k.x - 29.6, z: k.z + o } : { x: k.x + 29.6, z: k.z + o };
    const w = { id: id++, x: p.x, z: p.z, found: !!S.wallets[id - 1] };
    const g = new THREE.Group(); const b = new THREE.Mesh(geo, m); b.position.y = 0.9; b.castShadow = true; const ring = new THREE.Mesh(gg, glow); ring.position.y = 0.3;
    g.add(b, ring); g.position.set(p.x, 0.25, p.z); scene.add(g); w.g = g; w.b = b; g.visible = !w.found;
    list.push(w);
    G.interactables.push({ getPos: () => w, r: 1.8, carR: 0.01, label: 'Pick up the wallet', active: () => !w.found && !G.lock, act: () => pickWallet(w) });
  }
  G.wallets = list;
}
async function pickWallet(w) {
  Sound.blip();
  const c = await HUD.choose("Someone dropped a fat wallet. There's an ID card inside.", ['Return it to the owner', 'Keep the cash ($150)'], ['halal', '']);
  if (c < 0) return;
  w.found = true; w.g.visible = false; S.wallets[w.id] = c === 0 ? 'returned' : 'kept';
  if (c === 0) { addSoul(-3); HUD.toast('You dropped it at the address on the ID. The owner made dua for you.', 'calm'); }
  else { earn(150); addSoul(3); }
  const left = G.wallets.filter((x) => !x.found).length;
  HUD.toast(`${left} lost wallets left in the city.`);
  if (S.roam) HUD.setObjective(`Explore the city. ${left} lost wallets are still out there.`);
  save();
}

// ---------- Runner ----------
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
export function loadSave() { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s.mission === 'number') return s; } catch (e) {} return null; }
function setup(m, teleport) {
  setPhase(m.phase, teleport);
  Player.setOutfit(m.outfit);
  G.clockText = null;
  if (teleport) { Actors.clearPolice(); const st = m.start(); Player.teleport(st.x, st.z, st.h ?? 0); }
  const [type, color] = CAR[m.car], spot = m.carSpot(), oc = G.ownedCar;
  if (!(oc && oc.alive && oc.type === type && oc.color === color)) giveCar(m.car, spot);
  else if (teleport && Player.car !== oc) oc.place(spot.x, spot.z, spot.h);
  if (teleport) Actors.respawnAll(Player.pos);
  HUD.setChapter(`Chapter ${m.ch} · ${m.title}`);
}
function cleanup() {
  G.waiters.length = 0;
  HUD.cancelDialog(); HUD.setTimer(null); G.onTimerOut = null; G.lock = false; G.dialogCam = null;
  marker.hide(); marker2.hide(); G.objective = G.objective2 = null; G.racers = [];
  if (cur) {
    for (const n of cur.npcs) n.remove();
    for (const v of cur.cars) if (v.alive && Player.car !== v && !v.owned) v.remove();
    for (const v of cur.cars) if (Player.car === v && !v.owned) { v.story = false; v.storyAllow = false; }
  }
}
const PHASE_CYCLE = ['noon', 'afternoon', 'sunset', 'dusk', 'night', 'midnight', 'dawn'];
export const Story = {
  running: false,
  init(sc) {
    scene = sc; marker = makeMarker(); marker2 = makeMarker();
    G.canSteal = () => S.mission >= 6 || S.roam;
    G.onSteal = (v) => { G.wanted = Math.max(G.wanted, 1); addSoul(2); HUD.toast('Car stolen. The police are on their way.', 'bad'); };
    G.onBusted = () => this.busted();
  },
  async start(fresh) {
    if (fresh) { Object.assign(S, { mission: 0, money: 0, soul: 0, ending: null, wallets: {}, roam: false }); }
    G.soulShown = S.soul; HUD.moneyShown = S.money;
    initWallets();
    this.running = true;
    let teleport = true;
    while (S.mission < MISSIONS.length) {
      const m = MISSIONS[S.mission], snap = { money: S.money, soul: S.soul };
      save();
      cur = { failed: null, npcs: [], cars: [] };
      setup(m, teleport);
      if (m.card && teleport) await HUD.fade(0, 10);
      if (m.card) await HUD.card(...m.card);
      try {
        await m.run();
        cleanup(); cur = null; teleport = false;
        if (S.mission < MISSIONS.length) {
          const dm = S.money - snap.money, ds = Math.round(S.soul - snap.soul);
          HUD.banner('MISSION COMPLETE', `${m.title}  ·  ${dm >= 0 ? '+' : '-'}$${Math.abs(dm).toLocaleString('en-US')}  ·  Soul ${ds > 0 ? '+' + ds + ' toward haram' : ds < 0 ? ds + ' toward halal' : 'unchanged'}`);
          Sound.win(); S.mission++;
          await sleep(1200);
        }
      } catch (e) {
        if (!e || !e.fail) console.error(e);
        const reason = (e && e.reason) || 'Something went wrong.';
        cleanup(); cur = null;
        if (reason !== '__restart') await HUD.failScreen(reason);
        await HUD.fade(1, 400);
        Object.assign(S, snap); G.soulShown = S.soul; teleport = true;
        Actors.clearPolice();
        await HUD.fade(0, 400);
      }
    }
    this.freeRoam(teleport);
  },
  freeRoam(fresh) {
    S.roam = true; save();
    if (fresh) {
      setPhase('afternoon', true); Player.setOutfit(S.ending === 'B' ? 0 : 3);
      Player.teleport(LM.home.x, LM.home.z, LM.home.h); Actors.respawnAll(Player.pos);
    }
    HUD.setChapter('Free roam · Haram City'); HUD.setObjective(`Explore the city. ${G.wallets.filter((w) => !w.found).length} lost wallets are still out there.`);
    if (!G.ownedCar || !G.ownedCar.alive) giveCar(S.ending === 'B' ? 'hatch' : 'phantom', LM.homeCar);
    if (Env.phase === 'midnight') setPhase('night');
    this.roamT = 0;
    this.roamMuhammad();
  },
  // Muhammad hangs out outside the bakery after the story, with something to say every time
  roamMuhammad() {
    if (this.bro) return;
    const n = this.bro = spawnNPC('muhammad', off(LM.karim, 1.8, 0), 'Muhammad');
    const lines = S.ending === 'B'
      ? ['Karak chai is on me. Like always.', 'Rayyan? Last I heard he is STILL waiting for that taxi.', 'You found any wallets? Give them back. My mom will know. Moms always know.', 'Baba says you knead dough like you are angry at it. Keep doing that, the bread is better.', 'You are the main character, bro. I am the fan favourite. Different job.']
      : ['I still save you a spot at Fajr. Every day.', 'Nice car. Does it come with a mom who talks to you?', 'Baba says you can have bread for free. He is a better man than both of us.', 'The door is still open, bro. The Imam said it. I am saying it too.'];
    let i = 0;
    G.interactables.push({ getPos: () => n.pos, r: 2.8, carR: 3, label: 'Talk to Muhammad', active: () => S.roam && !G.lock && !cur, act: () => HUD.say([['Muhammad', lines[i++ % lines.length]]]) });
  },
  restart() { if (cur) fail('__restart'); },
  busted() {
    if (cur && !cur.failed) { fail('Busted! The police caught you.'); return; }
    const fine = Math.min(S.money, Math.max(100, Math.round(S.money * 0.1)));
    S.money -= fine; Actors.clearPolice();
    HUD.banner('BUSTED', `You paid a $${fine.toLocaleString('en-US')} fine`, true);
    Player.teleport(LM.home.x, LM.home.z, LM.home.h);
  },
  update(dt) {
    for (const w of G.waiters.slice()) {
      if (!G.waiters.includes(w)) continue;
      let ok;
      try { ok = w.fn(dt); } catch (e) { G.waiters.splice(G.waiters.indexOf(w), 1); w.rej(e); continue; }
      if (ok) { G.waiters.splice(G.waiters.indexOf(w), 1); w.res(); }
    }
    marker.update(); marker2.update();
    if (G.wallets) for (const w of G.wallets) if (!w.found && hyp(w.x, w.z, Player.pos.x, Player.pos.z) < 90) { w.b.rotation.y += dt * 2; w.b.position.y = 0.9 + Math.sin(G.t * 3 + w.id) * 0.08; }
    if (S.roam) {
      this.roamT = (this.roamT || 0) + dt;
      if (this.roamT > 80) { this.roamT = 0; setPhase(PHASE_CYCLE[(PHASE_CYCLE.indexOf(Env.phase) + 1) % PHASE_CYCLE.length]); }
    }
  },
};
