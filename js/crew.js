import { Voice } from './voice.js';
import { G, THREE, hyp, clamp, damp, dampAngle, hit, key, sleep, pointBlocked, rng } from './core.js';
import { makeHuman, LOOKS, Vehicle, spawnNPC, Actors, lieDown, getUp } from './actors.js';
import { LM, curbO as curb, curb as curbR, bc, setPhase, makeMarker, groundY } from './world.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Fight } from './fight.js';
import { buildJet } from './plane.js';
import { Net, cleanText } from './net.js';
import { cutscene } from './cutscene.js';
import { Outbreak, GUNS, TOWER, lookFor, KIND } from './outbreak.js';
import { arm, disarm, holdGun, crateMesh, lootIcon, lootBeam } from './gear.js';
import { Interiors, SITE } from './interiors.js';
import { Truck } from './truck.js';
import { Fires } from './fires.js';
import { Runs } from './runs.js';

// ---------- Crew mode: the online co-op story "Velvet Outbreak" ----------
// The host runs the story and the infected; everyone else follows the host's messages.
let scene;
const off = (p, dx, dz) => ({ x: p.x + dx, z: p.z + dz, h: p.h || 0 });
export const CREW_LOOKS = ['yusuf1', 'muhammad', 'zaid', 'tariq', 'leila', 'runner', 'shadow', 'desert'];
export const LOOK_NAMES = { yusuf1: 'Street', muhammad: 'Baker', zaid: 'Medic', tariq: 'Mechanic', leila: 'Driver', runner: 'Runner', shadow: 'Shadow', desert: 'Desert' };
const lineMs = (t) => 1400 + t.length * 48;
const talkMs = (lines) => (lines || []).reduce((a, [, t]) => a + lineMs(t), 0);
const QUICK = ['Follow me!', 'Need help here!', 'On my way.', 'Nice one!'];
const VAN_COL = '#f1e3c4';
// seats relative to the car: [right, forward]. Four inside (driver + three) and two in the trunk.
const CABIN = [[0.42, -0.05], [-0.42, -1.05], [0.42, -1.05]];
const TRUNK_X = [-0.44, 0.44];

// ---- places ----
const PL = {};
function places() {
  PL.mosque = off(LM.mosque, 6, 0);
  PL.clinic = { ...LM.omar };
  PL.bakery = off(LM.karim, 0, -8);
  PL.yard = curb(9, 10, 'n', 0);
  PL.boss = off(PL.yard, 0, 12);
  PL.tower = { x: TOWER.x, z: TOWER.z };
  PL.hospital = curbR(15, 10, 's', 0);
  PL.notes = [curbR(13, 8, 'w', -10), curbR(16, 8, 'n', 0), curbR(15, 10, 's', 0)];
  PL.port = curbR(22, 10, 'w', 0);
  PL.west = [curbR(8, 12, 's', 0), curbR(5, 12, 's', 0), curbR(2, 12, 's', 0)];
  const mb = bc(1, 13); PL.mast = { x: mb.x + 34, z: mb.z - 34 };
  PL.park = bc(7, 12);
  PL.zaid = curbR(12, 19, 'n', 0);
  G.mosqueSpot = off(LM.mosque, 3, 4);
  // the buildings you go into
  const door = (id) => ({ ...SITE[id].doorOut }), top = (id) => Interiors.topFloor(id);
  const inside = (id, f, u, v) => { const q = SITE[id], w = q.toW(q.W * u, q.D * v); return { x: w.x, z: w.z, y: q.floorY(f) }; };
  PL.starter = curbR(11, 13, 'w', 12);
  PL.apts = door('apts'); PL.huda = top('apts'); PL.lobby = inside('apts', 0, 0, 0.3);
  PL.clinicDoor = door('clinic'); PL.clinic = top('clinic'); PL.clinicIn = inside('clinic', 0, 0, 0.3);
  PL.libDoor = door('library'); PL.reading = top('library');
  PL.hospDoor = door('hospital'); PL.generator = inside('hospital', 0, -0.25, 0.75);
  PL.depot = door('depot'); PL.depotIn = inside('depot', 0, 0, 0.5);
  PL.warehouse = door('warehouse'); { const q = SITE.warehouse, w = q.toW(0, q.D + 6); PL.dock = { x: w.x, z: w.z }; }
  PL.relay = door('relay');
  PL.overDoor = door('overlook'); { const q = SITE.overlook; PL.overRoof = { ...q.roofAt, y: q.roofY, site: 'overlook' }; }
  PL.yard = door('hq'); PL.boss = { ...top('hq'), site: 'hq' }; { const w = SITE.hq.toW(9, -10); PL.vanSpot = { x: w.x, z: w.z }; const b = SITE.hq.toW(-3, -4); PL.bombOut = { x: b.x, z: b.z }; }
  PL.notes = [curbR(13, 8, 'w', -10), curbR(13, 9, 'n', 0), door('library')];
}
// pickups for "collect" objectives, spread along the streets of a district (same for everyone)
const AREAS = { oldq: [9, 12, 12, 15], port: [21, 23, 7, 13], west: [0, 3, 10, 15] };
function areaItems(area, count, seed) {
  const [x0, x1, z0, z1] = AREAS[area], r = rng(seed), out = [];
  for (let k = 0; k < 200 && out.length < count; k++) {
    const bx = x0 + Math.floor(r() * (x1 - x0 + 1)), bz = z0 + Math.floor(r() * (z1 - z0 + 1));
    const p = curbR(bx, bz, 'nsew'[Math.floor(r() * 4)], (r() - 0.5) * 50);
    if (pointBlocked(p.x, p.z, 0.8) || out.some((q) => hyp(q[0], q[1], p.x, p.z) < 45)) continue;
    out.push([+p.x.toFixed(1), +p.z.toFixed(1)]);
  }
  return out;
}

// ---- the story: nine chapters, each a few parts long (10 to 20 minutes a chapter) ----
// ch: the chapter number. The big title card and CHAPTER COMPLETE only show when the chapter changes.
// sac: Muhammad can come back and save the crew during this part, if they are all about to go down.
// alt: lines to use instead once Muhammad is gone (Zaid takes over the radio).
export const CHAPTERS = ['', 'Last Light', 'Noor Apartments', 'House Call', "Saba's Notes", 'Cold Storage', 'The Shipment', "Rayyan's Warehouse", 'On the Air', 'The King of Nothing'];
const OUT = { max: 8, rate: 2.4, runners: 0.1 }; // a few in the streets while the fight is inside
const STEPS = [
  // ===== 1 · LAST LIGHT =====
  {
    ch: 1, title: 'Hold the Masjid', phase: 'plague', cut: 'intro', type: 'horde', where: 'mosque', need: (n) => 22 + 8 * n, guide: 'spawn',
    text: 'Hold the masjid with Muhammad · knock down the infected', dir: { max: 14, rate: 1.3, runners: 0.08, at: 'mosque', rMin: 30, rMax: 55 },
    tips: [
      [1.5, [['Muhammad', "Salaam! You made it. I'm Muhammad, Karim's son. From the bakery."], ['Muhammad', "Stick with me tonight. I'll show you how this works."]]],
      [14, [['Muhammad', 'Right click to aim, left click to shoot. 1, 2 and 3 switch guns, R reloads.']]],
      [30, [['Muhammad', 'Want to save bullets? Press 4 and fight with your hands. Click to punch, V to kick. G throws a grenade.']]],
      [48, [['Muhammad', "And remember: they're not monsters. They're our neighbours. Knock them down. Don't give up on them."]]],
    ],
    after: [['Muhammad', 'Alhamdulillah. The doors held.'], ['Muhammad', 'We need medicine and food before anyone else gets here. The shops in the Old Quarter left crates out on the street.']],
  },
  {
    ch: 1, title: 'Stock Up', phase: 'plague', type: 'collect', area: 'oldq', count: (n) => 6 + n, item: 'crate', text: 'Grab the supply crates around the Old Quarter',
    dir: { max: 16, rate: 1.1, runners: 0.12 },
    tips: [
      [2, [['Muhammad', 'Orange rings are guns, yellow is ammo, green is medkits, red is grenades. Most of the good stuff is inside the buildings.']]],
      [18, [['Muhammad', 'See the teal beams? Prayer mats. If one of us goes down, stand on a mat and hold E to make dua for them.']]],
      [36, [['Muhammad', 'Watch the fires. The infected knock things over without knowing it. Do not stand in them.']]],
      [56, [['Muhammad', 'T to chat. X pings the map, so everyone knows where to go.']]],
    ],
    after: [['Muhammad', 'People saw our lights. Families are on their way to the masjid right now.'], ['Muhammad', 'We keep the doors open until they are inside.']],
  },
  {
    ch: 1, title: 'Open Doors', phase: 'plague', type: 'hold', where: 'mosque', r: 26, time: 120, text: 'Keep the masjid doors open until the families are inside',
    dir: { max: 24, rate: 0.6, runners: 0.2, at: 'mosque', rMin: 28, rMax: 52 },
    radio: [['Imam Yusuf', 'Bring them in! Old ones first, then the children. There is room for everyone.']],
    after: [['Imam Yusuf', 'Everyone is inside. May Allah reward you.'], ['Muhammad', "There's one car left that still runs. Baba's old delivery car, behind the shops. Low on fuel, and it coughs. But it's ours."]],
  },
  {
    ch: 1, title: "Baba's Car", phase: 'plague', type: 'reach', where: 'starter', r: 6, text: "Find Karim's old delivery car by the shops", starter: true,
    dir: { max: 16, rate: 1.1, runners: 0.15 },
    after: [['Muhammad', "Be gentle with it. It can't take many hits, and there's barely any fuel. The gas stations still pump if you find one."], ['Muhammad', 'Wait. My phone. Aunt Huda, from Noor Apartments. She is still in there.']],
  },
  // ===== 2 · NOOR APARTMENTS =====
  {
    ch: 2, title: 'Noor Apartments', phase: 'plague', type: 'reach', where: 'apts', r: 7, text: 'Get to Noor Apartments',
    dir: { max: 16, rate: 1, runners: 0.16 },
    radio: [['Aunt Huda', "Muhammad? It's Aunt Huda. I'm on the top floor. They're in the stairwell, I can hear them on the stairs."], ['Muhammad', "Stay where you are, Auntie. We're coming up."]],
    after: [['Muhammad', 'Every floor, every room. We go up together. The stairs are at the back.']],
  },
  {
    ch: 2, title: 'Floor by Floor', phase: 'plague', type: 'clear', site: 'apts', per: (n) => 4 + n, text: 'Clear Noor Apartments floor by floor',
    dir: OUT,
    tips: [[6, [['Muhammad', "Tight rooms. Shotguns are good in here. Or your fists, if you're brave."]]], [40, [['Muhammad', 'Check behind the counters. People hide things.']]]],
    after: [['Aunt Huda', "I hear you! I'm behind the sofa. Don't shoot the sofa!"]],
  },
  {
    ch: 2, title: 'Aunt Huda', phase: 'plague', type: 'reach', where: 'huda', r: 4, text: 'Find Aunt Huda on the top floor', endCut: 'huda',
    dir: OUT,
    after: [['Aunt Huda', "My neighbours left medicine in their flats. Take it. Someone will need it more than me."], ['Muhammad', "Then we take you to the masjid, Auntie. You're not staying here."]],
  },
  {
    ch: 2, title: 'Neighbours', phase: 'plague', type: 'collect', site: 'apts', count: (n) => 3 + n, item: 'crate', text: "Collect the medicine boxes in the neighbours' flats",
    dir: { ...OUT, site: 'apts', max: 10, rate: 3 },
    after: [['Muhammad', "They heard all that shooting. They're coming in through the lobby."]],
  },
  {
    ch: 2, title: 'The Lobby', phase: 'plague', type: 'hold', where: 'lobby', r: 12, time: 90, text: 'Hold the lobby while Aunt Huda gets out the back',
    dir: { max: 24, rate: 0.55, runners: 0.25, at: 'apts', rMin: 24, rMax: 46 },
    after: [['Aunt Huda', "I'm out! I'm going to the masjid. Muhammad, go and see Dr. Saba at the clinic. She was working on something. A cure."]],
  },
  // ===== 3 · HOUSE CALL =====
  {
    ch: 3, title: 'House Call', phase: 'plague', type: 'reach', where: 'clinicDoor', r: 7, text: "Get to Dr. Saba's clinic",
    dir: { max: 16, rate: 1, runners: 0.18 },
    radio: [['Muhammad', "The clinic is just south of here. If the car's still alive, use it. If not, run."]],
    after: [['Muhammad', 'The lights are off. The door is open. Not good.']],
  },
  {
    ch: 3, title: 'Waiting Room', phase: 'plague', type: 'clear', site: 'clinic', per: (n) => 5 + n, text: 'Clear the clinic',
    dir: OUT,
    tips: [[8, [['Muhammad', "Some of these are her patients. Knock them down gently. The cure is for them too."]]]],
    after: [['Muhammad', 'Her office is upstairs. Come on.']],
  },
  {
    ch: 3, title: 'The Recording', phase: 'plague', type: 'reach', where: 'clinic', r: 4, text: "Find Dr. Saba's office upstairs", endCut: 'clinic',
    dir: OUT,
    after: [['Dr. Saba (recording)', "If you're watching this, Rayyan has taken the cure. And me with it."], ['Dr. Saba (recording)', 'There is only one mist bomb. It has to go off from the water tower in the central park, the highest point in the city.'], ['Dr. Saba (recording)', "My notes are in the Central Library. Top floor, the reading room. Rayyan doesn't read, so that is where I hid them."]],
  },
  {
    ch: 3, title: 'They Heard Us', phase: 'plague', type: 'hold', where: 'clinicIn', r: 12, time: 100, text: 'Hold the clinic. They followed the noise',
    dir: { max: 26, rate: 0.5, runners: 0.28, at: 'clinicDoor', rMin: 24, rMax: 48 }, guide: 'leave',
    radio: [['Muhammad', "That recording was loud. They're all coming. Hold the doors!"]],
    after: [['Muhammad', "Baba made her a canister. A tiny one. It's at the bakery. I'll get it and meet you at the library."], ['Muhammad', "Don't wait for me. Go."]],
  },
  // ===== 4 · SABA'S NOTES =====
  {
    ch: 4, title: "Saba's Notes", phase: 'plague', type: 'route', route: 'notes', r: 11, text: "Follow Dr. Saba's trail to the Central Library",
    dir: { max: 18, rate: 1, runners: 0.22 },
    radio: [['Muhammad', "I'm at the bakery. The door's been kicked in. Baba isn't here... but the canister is. I've got it."], ['Muhammad', 'Her lab first, then the library. I will catch up.']],
    after: [['Muhammad', 'The library. Four floors. Her notes are at the very top.']],
  },
  {
    ch: 4, title: 'Quiet Please', phase: 'plague', type: 'clear', site: 'library', per: (n) => 3 + n, text: 'Clear the Central Library, all four floors',
    dir: OUT,
    tips: [[10, [['Muhammad', "Use the shelves as cover. And don't throw grenades near the books. Please."]]], [60, [['Muhammad', 'Keep going up. The stairs are at the back of every floor.']]]],
    after: [['Muhammad', 'The reading room. Find her desk.']],
  },
  {
    ch: 4, title: 'Reading Room', phase: 'plague', type: 'reach', where: 'reading', r: 5, text: 'Find Dr. Saba\'s notes in the reading room on the top floor',
    dir: OUT,
    after: [['Muhammad', "Pages and pages. I'm photographing everything. Give me two minutes."]],
  },
  {
    ch: 4, title: 'Two Minutes', phase: 'plague', type: 'hold', where: 'reading', r: 14, time: 120, text: 'Hold the reading room while Muhammad photographs the notes',
    dir: { ...OUT, site: 'library', max: 18, rate: 1.4 },
    after: [['Muhammad', "Got it. Her cure samples are in the freezer at City Hospital, right next door. If the power dies, they're gone."]],
  },
  // ===== 5 · COLD STORAGE =====
  {
    ch: 5, title: 'Cold Storage', phase: 'plague', type: 'reach', where: 'hospDoor', r: 8, text: 'Get into City Hospital',
    dir: { max: 18, rate: 0.95, runners: 0.24 },
    after: [['Muhammad', 'The emergency lights are already flickering. We need to move fast.']],
  },
  {
    ch: 5, title: 'Wards', phase: 'plague', type: 'clear', site: 'hospital', per: (n) => 4 + n, text: 'Clear the hospital wards',
    dir: OUT,
    tips: [[12, [['Muhammad', "Nurses. Doctors. Patients. They stayed to help people. Don't forget that."]]]],
    after: [['Muhammad', "The generator's dead. It needs fuses. There should be spares on every floor."]],
  },
  {
    ch: 5, title: 'Fuses', phase: 'plague', type: 'collect', site: 'hospital', count: (n) => 3 + n, item: 'fuse', text: 'Find spare fuses around the hospital',
    dir: { ...OUT, site: 'hospital', max: 10, rate: 3 },
    after: [['Muhammad', "Fuses in. It's going to be loud. Everything for a mile will hear it."]],
  },
  {
    ch: 5, title: 'Generator', phase: 'plague', type: 'hold', where: 'generator', r: 14, time: 150, text: 'Hold the generator room while the freezer cools down',
    dir: { max: 28, rate: 0.5, runners: 0.3, at: 'hospDoor', rMin: 26, rMax: 50 },
    after: [['Muhammad', "Samples are safe. Her notes say the bomb needs canisters, and Rayyan has them in his warehouse at the port."], ['Muhammad', "His trucks bring them there every night from his depot. We can't fight our way through the port. But we can ride in."]],
  },
  // ===== 6 · THE SHIPMENT =====
  {
    ch: 6, title: 'The Shipment', phase: 'plague', type: 'reach', where: 'depot', r: 9, text: 'Get to Rayyan Logistics in the south-east',
    dir: { max: 18, rate: 1, runners: 0.26 },
    radio: [['Muhammad', 'One truck leaves tonight. We take it, I drive, you ride in the back. Nobody at the port looks twice at his own truck.']],
    after: [["Rayyan's man", 'Who is that? Hey! Nobody comes in here!']],
  },
  {
    ch: 6, title: 'Guards', phase: 'plague', type: 'clear', site: 'depot', per: (n) => 6 + n, goons: 3, text: "Knock out Rayyan's men guarding the truck",
    dir: OUT,
    tips: [[4, [['Muhammad', "Rayyan's men aren't infected. Just knock them out. Fists work fine."]]]],
    after: [['Muhammad', "The keys. Let's go."]],
  },
  {
    ch: 6, title: 'The Long Way to the Port', phase: 'plague', cut: 'hijack', type: 'truck', text: 'Ride to the port in the back of the truck', endCut: 'arrive',
    after: [['Muhammad', "We're in. Canisters are somewhere in this warehouse. Quietly, if you can. Loudly, if you can't."]],
  },
  // ===== 7 · RAYYAN'S WAREHOUSE =====
  {
    ch: 7, title: "Rayyan's Warehouse", phase: 'plague', type: 'clear', site: 'warehouse', per: (n) => 6 + n, goons: 2, text: 'Clear the warehouse, both floors', sac: true,
    dir: OUT,
    tips: [[10, [['Muhammad', 'Use the containers for cover. Rayyan stores everything here, even people he used to call friends.']]]],
    after: [['Muhammad', 'The canisters have a green band. Find all of them.']],
  },
  {
    ch: 7, title: 'Canisters', phase: 'plague', type: 'collect', site: 'warehouse', count: (n) => 4 + n, item: 'canister', text: 'Find the mist canisters in the warehouse', sac: true,
    dir: { ...OUT, site: 'warehouse', max: 12, rate: 2.5 },
    after: [['Muhammad', "That's all of them. A boat is waiting at the dock behind the warehouse. Zaid sent it."]],
  },
  {
    ch: 7, title: 'The Dock', phase: 'plague', type: 'reach', where: 'dock', r: 10, text: 'Get the canisters to the dock behind the warehouse', sac: true,
    dir: { max: 22, rate: 0.8, runners: 0.32 },
  },
  {
    ch: 7, title: 'Surrounded', phase: 'plague', type: 'last', where: 'dock', r: 30, time: 60, sac: true, skipIfSac: true, text: 'Survive',
    dir: { max: 40, rate: 0.22, runners: 0.6, at: 'dock', rMin: 18, rMax: 40 },
    radio: [['Muhammad', "Too many! I'm coming to you! Just hold on!"]],
  },
  // ===== 8 · ON THE AIR =====
  {
    ch: 8, title: 'For Muhammad', phase: 'plague2', type: 'reach', where: 'zaid', r: 14, text: 'Meet Zaid at the ambulance station in the south',
    dir: { max: 18, rate: 1, runners: 0.3 },
    radio: [['Zaid', "This is Zaid. I'm a paramedic. I heard all of it on the radio."], ['Zaid', 'Muhammad told me about you. He wanted you to finish this. Come to the ambulance station.']],
    after: [['Zaid', 'People are hiding all over the city. They need to know a cure is coming, or they will open their doors to the wrong people.'], ['Zaid', 'There is an old relay station in the west suburbs, with a radio mast. Fix it, and every radio in the city hears us.']],
  },
  {
    ch: 8, title: 'West Tower', phase: 'plague2', type: 'reach', where: 'overDoor', r: 8, text: 'Get to West Tower on the way west',
    dir: { max: 16, rate: 0.9, runners: 0.3 },
    radio: [['Zaid', "The road west runs right under West Tower. Six floors and a flat roof."], ['Zaid', "Get up there with a rifle and you'll see everything coming before it sees us."]],
  },
  {
    ch: 8, title: 'Six Flights', phase: 'plague2', type: 'clear', site: 'overlook', per: (n) => 2 + n, text: 'Fight up West Tower to the roof',
    dir: { max: 10, rate: 0.6, runners: 0.2 },
  },
  {
    ch: 8, title: 'The Roof', phase: 'plague2', type: 'reach', where: 'overRoof', r: 7, text: 'Get onto the roof of West Tower',
    after: [['Zaid', "There's a hunting rifle in the box up there. Press 5 for it, right mouse to look down the scope."], ['Zaid', "I'm driving the ambulance down that road. Keep them off me."]],
    give: 'sniper',
  },
  {
    ch: 8, title: 'Overwatch', phase: 'plague2', type: 'hold', where: 'overRoof', r: 14, time: 120, text: "Overwatch: cover Zaid's ambulance from the roof",
    dir: { max: 26, rate: 1.6, runners: 0.4 },
    radio: [['Zaid', 'Moving now. Watch the crossroads.']],
    after: [['Zaid', "Made it through. Come down, I'll wait at the end of the road."]],
  },
  {
    ch: 8, title: 'The Long Way Round', phase: 'plague2', type: 'route', route: 'west', r: 14, text: 'Cross the whole city to the west suburbs',
    dir: { max: 20, rate: 0.85, runners: 0.3 },
    after: [['Zaid', "The relay station. Two floors. Rayyan's people took it over to listen to everyone."]],
  },
  {
    ch: 8, title: 'Relay Station', phase: 'plague2', type: 'clear', site: 'relay', per: (n) => 5 + n, goons: 1, text: 'Clear the west relay station',
    dir: OUT,
    after: [['Zaid', 'They pulled the fuses out of everything. They must still be in the building.']],
  },
  {
    ch: 8, title: 'Fuses', phase: 'plague2', type: 'collect', site: 'relay', count: (n) => 3 + n, item: 'fuse', text: 'Find the fuses inside the relay station',
    dir: { ...OUT, site: 'relay', max: 10, rate: 3 },
    after: [['Zaid', 'Fuses in. Now hold the mast while it warms up.']],
  },
  {
    ch: 8, title: 'On the Air', phase: 'plague2', type: 'hold', where: 'mast', r: 24, time: 120, text: 'Hold the radio mast while the broadcast goes out',
    dir: { max: 30, rate: 0.5, runners: 0.36, at: 'mast', rMin: 28, rMax: 52 },
    radio: [['Zaid', 'To anyone listening: stay inside. Lock your doors. There is a cure, and it is coming. This is for Muhammad, the baker\'s son.']],
    after: [['Zaid', 'People are answering. Families. Kids.'], ['Zaid', 'And one more. Dr. Saba is alive. Rayyan is keeping her at the top of Rayyan Holdings, with the bomb.']],
  },
  // ===== 9 · THE KING OF NOTHING =====
  {
    ch: 9, title: 'Rayyan Holdings', phase: 'plague2', type: 'reach', where: 'yard', r: 12, text: 'Get to the Rayyan Holdings tower', endCut: 'gate',
    dir: { max: 18, rate: 1, runners: 0.3 },
  },
  {
    ch: 9, title: 'The Gate', phase: 'plague2', type: 'hold', where: 'yard', r: 22, time: 75, text: 'Hold them off while Zaid cuts the chains on the door',
    dir: { max: 28, rate: 0.5, runners: 0.34, at: 'yard', rMin: 26, rMax: 50 },
    radio: [['Zaid', 'Give me a minute on this chain. Keep them off me!']],
    after: [['Zaid', "We're in! Five floors. He's at the top. Be careful."]],
  },
  {
    ch: 9, title: 'Five Floors', phase: 'plague2', type: 'clear', site: 'hq', per: (n) => 3 + n, goons: 2, text: 'Fight your way up Rayyan Holdings',
    dir: OUT,
    tips: [[10, [['Zaid', 'His men are on every floor. Use grenades if you have them.']]]],
  },
  {
    ch: 9, title: 'The King of Nothing', phase: 'plague2', cut: 'rayyan', type: 'boss', where: 'boss', text: 'Take down Rayyan and his men',
    dir: { max: 6, rate: 3, runners: 0.2, site: 'hq' }, endCut: 'fall',
    after: [['Rayyan', 'You think I wanted money? I took Velvet X first. I wanted to feel like a king.'], ['Rayyan', 'The bomb was never for sale. It was for me. I was too scared to share it.'], ['Rayyan', 'Take it. Get it to the tower. ...Tell my mother I tried.'], ['Dr. Saba', "Go! I'll stay with him. If you make it, the mist will reach us here too."]],
  },
  {
    ch: 9, title: 'Six Seats', phase: 'plague2', type: 'carry', where: 'tower', r: 16, text: "Get the mist bomb to the water tower · Zaid's ambulance seats six",
    dir: { max: 22, rate: 0.75, runners: 0.4 }, endCut: 'tower',
    radio: [['Zaid', 'The bomb is by the front door! Take my ambulance, it seats six. Two of you in the back, strap in and shoot. Go, go, go!']],
    after: [['Zaid', "Arm the bomb. I'll keep them off the ladder."], ['Zaid', 'For Muhammad.']],
  },
  {
    ch: 9, title: 'Mist', phase: 'dawn', type: 'arm', where: 'tower', r: 3.2, time: 10, text: 'Hold E at the tower to arm the mist bomb · everyone else, hold the line',
    dir: { max: 30, rate: 0.45, runners: 0.42, at: 'tower', rMin: 30, rMax: 56 }, endCut: 'mist',
    after: [['Karim', 'Where am I? Why is the bakery dark?'], ['Karim', '...Where is my son?'], ['Zaid', "Uncle Karim. Come and sit with us. There's something we need to tell you."]],
  },
];

export const STEP_CH = STEPS.map((st) => st.ch);
export const STEP_TITLE = STEPS.map((st) => st.title);
// ---- cutscenes (each player plays them locally) ----
const props = [];
function prop(look, x, z, h, o = {}) {
  const hm = makeHuman(look); scene.add(hm.root); hm.root.position.set(x, o.y !== undefined ? o.y : groundY(x, z), z); hm.root.rotation.y = h || 0;
  if (o.zombie) { hm.armL.rotation.x = -1.4; hm.armR.rotation.x = -1.3; hm.body.rotation.x = 0.2; }
  if (o.lie) hm.root.rotation.x = -Math.PI / 2, hm.root.position.y += 0.25;
  props.push(hm); return hm;
}
function clearProps() { for (const p of props) scene.remove(p.root); props.length = 0; }
const at = (p, dx, y, dz) => [p.x + dx, y + (p.y || 0), p.z + dz];
const mist = (x, z, n, r) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, d = Math.random() * r; G.fx && G.fx.emit('mist', x + Math.cos(a) * d, 0.5 + Math.random() * 2.5, z + Math.sin(a) * d, 1, 1.5, 3); } };
const vialMat = new THREE.MeshStandardMaterial({ color: '#8a2be2', emissive: '#6a1bb0', emissiveIntensity: 1.4, roughness: 0.2 });
// purple veins that crawl up the neck and over the face while someone turns
function veinTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.strokeStyle = '#8a24d8'; x.lineCap = 'round'; x.globalAlpha = 0.85;
  const branch = (px, py, a, w, n) => { for (let i = 0; i < n; i++) { const nx = px + Math.cos(a) * 9, ny = py + Math.sin(a) * 9; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); px = nx; py = ny; a += (Math.random() - 0.5) * 0.9; w *= 0.93; if (Math.random() < 0.18 && w > 0.8) branch(px, py, a + (Math.random() < 0.5 ? 0.9 : -0.9), w * 0.7, n - i); } };
  for (let i = 0; i < 16; i++) branch(Math.random() * 256, 256, -Math.PI / 2 + (Math.random() - 0.5) * 0.8, 1.9, 26);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// the turn: veins, eyes, convulsions, then he comes for the camera
function turnFX(h) {
  const fx = { k: 0 };
  // his own eyes start to glow (the rigged model's eyes, or the simple model's)
  const eyeMats = [];
  const P = h.people;
  if (P && P.model) P.model.traverse((o) => { if (o.isMesh && /eye/i.test(o.name) && !/brow/i.test(o.name)) { o.material = o.material.clone(); o.material.emissive = new THREE.Color('#c070ff'); o.material.emissiveIntensity = 0; eyeMats.push(o.material); } });
  let em = null;
  if (!eyeMats.length) { em = new THREE.MeshBasicMaterial({ color: '#e6c4ff', transparent: true, opacity: 0 }); for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), em); e.position.set(sx * 0.046, 1.706, 0.124); h.body.add(e); } }
  // a violet light on his face, from below
  const glow = new THREE.PointLight('#a040ff', 0, 2.5, 2); scene.add(glow); props.push({ root: glow }); fx.glow = glow;
  fx.follow = () => { const r = h.root, a = r.rotation.y; glow.position.set(r.position.x + Math.sin(a) * 0.35, r.position.y + 1.45, r.position.z + Math.cos(a) * 0.35); };
  fx.set = (k, quiet) => {
    fx.k = k; fx.follow();
    const e = clamp((k - 0.4) * 2.2, 0, 1);
    for (const m of eyeMats) m.emissiveIntensity = e * 4; if (em) em.opacity = e;
    glow.intensity = (0.4 + e * 2.2) * (0.8 + Math.random() * 0.4) * Math.min(1, k * 3);
    if (!quiet) veinOverlay(k);
  };
  return fx;
}
// veins creeping in from the edges of the screen, throbbing with the heartbeat
let vo = null;
function veinOverlay(k) {
  if (!vo && k <= 0) return;
  if (!vo) {
    vo = document.createElement('div'); vo.id = 'turnFX';
    const c = document.createElement('canvas'); c.width = 1024; c.height = 576; const x = c.getContext('2d');
    x.lineCap = 'round';
    const branch = (px, py, a, w, n) => { for (let i = 0; i < n; i++) { const nx = px + Math.cos(a) * 14, ny = py + Math.sin(a) * 14; x.strokeStyle = `rgba(${120 + Math.random() * 40},20,${170 + Math.random() * 60},${0.55 + w / 10})`; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); px = nx; py = ny; a += (Math.random() - 0.5) * 0.7; w *= 0.94; if (Math.random() < 0.16 && w > 0.9) branch(px, py, a + (Math.random() < 0.5 ? 0.9 : -0.9), w * 0.72, n - i); } };
    for (let i = 0; i < 26; i++) { const side = i % 4, t = Math.random(); const [px, py, a] = side === 0 ? [t * 1024, 0, Math.PI / 2] : side === 1 ? [t * 1024, 576, -Math.PI / 2] : side === 2 ? [0, t * 576, 0] : [1024, t * 576, Math.PI]; branch(px, py, a + (Math.random() - 0.5) * 0.6, 5, 30); }
    vo.style.cssText = `position:fixed;inset:0;pointer-events:none;z-index:40;opacity:0;background:url(${c.toDataURL()}) center/cover,radial-gradient(ellipse at center,transparent 35%,rgba(40,0,50,.85) 100%);mix-blend-mode:normal;transition:opacity .2s`;
    document.body.appendChild(vo);
  }
  vo.style.opacity = k <= 0 ? 0 : Math.min(1, k * 1.1) * (0.75 + 0.25 * Math.abs(Math.sin(G.t * (3 + k * 5))));
  vo.style.webkitMaskImage = vo.style.maskImage = `radial-gradient(ellipse at center, transparent ${Math.max(0, 62 - k * 50)}%, #000 ${Math.max(10, 90 - k * 45)}%)`;
}
function heartbeat(v = 0.22) { Sound.tone(52, 0.12, 'sine', v); Sound.tone(46, 0.14, 'sine', v * 0.8, 0.2); }
function montage() {
  const A = { x: bc(9, 14).x + 40, z: bc(9, 14).z - 40 }, mk = {};
  const stall = { x: A.x + 6, z: A.z + 16 }, K = PL.bakery, M = PL.mosque;
  return [
    // ---- before: an ordinary afternoon ----
    { from: at(A, 120, 70, 140), to: at(A, 80, 48, 95), look: at(A, 0, 4, 0), dur: 4.2, text: 'Haram City. Before.',
      onStart: () => setPhase('afternoon', true) },
    { from: at(K, -7, 2.2, -7), to: at(K, -4.6, 1.9, -4.8), look: at(K, 0, 1.3, 0), dur: 4.5, text: "Karim's bakery opened at five every morning. His son Muhammad carried the trays.",
      onStart: () => { const k = prop(LOOKS.karim, K.x - 0.8, K.z, 0.6); k.armR.rotation.x = -0.9; const m = prop(LOOKS.muhammad, K.x + 0.9, K.z + 0.3, -0.5); m.armL.rotation.x = m.armR.rotation.x = -1.1; } },
    { from: at(M, -30, 4, 18), to: at(M, -22, 3, 12), look: at(M, 0, 2, 0), dur: 4.2, text: 'On Fridays the masjid filled all the way to the street.',
      onStart: () => { for (let i = 0; i < 9; i++) prop(lookFor(i), M.x - 14 + (i % 3) * 1.6, M.z + 4 + Math.floor(i / 3) * 1.8, Math.PI / 2); } },
    { from: at(A, 6, 1.9, 5), to: at(A, 4.2, 1.7, 3.6), look: at(A, 0, 1.4, 0), dur: 4.4, fov: 44, text: "And on the corners, Rayyan's men sold Velvet. Then Rayyan made it stronger.",
      onStart: () => { setPhase('dusk', true); const d = prop(LOOKS.jinx, A.x + 0.7, A.z - 0.6, -2.4); d.armR.rotation.x = -1.3; mk.h = prop(LOOKS.tariq, A.x, A.z, Math.PI / 4); } },
    // ---- the turn ----
    { from: at(A, 2.4, 1.7, 2.2), to: at(A, 1.6, 1.62, 1.4), look: at(A, 0, 1.45, 0), dur: 3, fov: 38, text: 'Velvet X. One taste.',
      onStart: () => {
        setPhase('midnight', true); clearProps(); mk.h = prop(LOOKS.tariq, A.x, A.z, Math.PI / 4); mk.h.anim(0, 0.016);
        const v = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 8), vialMat); v.position.set(0, -0.3, 0.06); mk.h.elbowR.add(v);
        mk.h.armR.rotation.x = -2.4; mk.h.armR.rotation.z = -0.3; mk.fx = turnFX(mk.h);
      } },
    { from: at(A, 0.9, 1.6, 0.75), to: at(A, 0.62, 1.58, 0.52), look: at(A, 0, 1.56, 0), dur: 4.6, fov: 30, text: 'Then the heartbeat.',
      onStart: () => { mk.h.armR.rotation.set(0, 0, 0); mk.beat = 0; },
      onUpdate: (k) => {
        mk.fx.set(k * 0.75);
        mk.beat -= 1 / 60; if (mk.beat <= 0) { mk.beat = 0.9 - k * 0.6; heartbeat(0.18 + k * 0.12); Player.shake = Math.max(Player.shake || 0, 0.05 + k * 0.1); }
        const r = mk.h.root, j = k * k * 0.18; r.rotation.z = (Math.random() - 0.5) * j; mk.h.body.rotation.x = 0.15 * k;
        mk.h.armL.rotation.x = -0.3 - Math.random() * 0.8 * k; mk.h.armR.rotation.x = -0.3 - Math.random() * 0.8 * k;
      } },
    { from: at(A, 0.46, 1.6, 0.4), to: at(A, 0.36, 1.58, 0.31), look: at(A, 0, 1.55, 0), dur: 2.8, fov: 26, text: '',
      onUpdate: (k) => {
        mk.fx.set(0.75 + k * 0.25);
        // the head snaps back, the eyes flare, the light stutters
        mk.h.body.rotation.x = -0.35 * Math.min(1, k * 3) + (Math.random() - 0.5) * 0.15; mk.h.root.rotation.z = (Math.random() - 0.5) * 0.2;
        if (Math.random() < 0.25) mk.fx.glow.intensity = Math.random() < 0.5 ? 0 : 8;
        if (k > 0.5 && !mk.scr) { mk.scr = true; Sound.tone(180, 1.2, 'sawtooth', 0.05, 0, 70); Sound.groan(); Player.shake = 0.5; G.fx && G.fx.emit('velvet', A.x, 1.7, A.z, 24, 0.6); }
      } },
    { from: at(A, 2.6, 1.6, 2.2), to: at(A, 2.5, 1.6, 2.1), look: at(A, 0, 1.4, 0), dur: 1.9, fov: 40, text: '',
      onStart: () => { mk.h.body.rotation.x = 0.35; mk.h.armL.rotation.x = mk.h.armR.rotation.x = -1.5; mk.h.root.rotation.z = 0; Sound.tone(90, 0.6, 'sawtooth', 0.08, 0, 220); },
      onUpdate: (k) => {
        // he comes for the camera
        const e = k * k, r = mk.h.root; r.position.x = A.x + 2.0 * e; r.position.z = A.z + 1.7 * e; mk.fx.glow.intensity = 6;
        r.rotation.y = Math.PI / 4; mk.h.anim(4, 1 / 60); mk.h.armL.rotation.x = mk.h.armR.rotation.x = -1.6; mk.fx.follow();
        if (k > 0.85 && !mk.hit) { mk.hit = true; Player.shake = 1; Sound.crash && Sound.crash(14); HUD.flash && HUD.flash('#4a0a3a'); }
      } },
    { from: at(stall, -7, 2.6, -6), to: at(stall, -5, 2.2, -4), look: at(stall, 0, 1, 0), dur: 2.8, text: "They don't mean to. They're still people. A grill tips over. A lamp falls.",
      onStart: () => {
        setPhase('plague', true); clearProps(); veinOverlay(0);
        for (let i = 0; i < 3; i++) { const z = prop(lookFor(i + 4), stall.x - 2 + i * 1.6, stall.z - 1.5, 0.2, { zombie: true }); z.body.rotation.x = 0.4; turnFX(z).set(1, true); }
        mk.f = Fires.add(stall.x, stall.z, 1.3, 'stall'); Sound.crash && Sound.crash();
      } },
    { from: at(A, 140, 90, 120), to: at(A, 110, 75, 95), look: at(A, 0, 10, 0), dur: 3, text: 'By the third night, Haram City was burning.',
      onStart: () => { for (const f of Fires.list.slice(0, 20)) G.fx && G.fx.emit('plume', f.x, 4, f.z, 4, 2); } },
  ];
}
const CUTS = {
  intro() {
    const Y = PL.yard, M = PL.mosque, me = Player.pos;
    return [...montage(),
      { from: at(M, -62, 5, -8), to: at(M, -30, 3.5, -3), look: at(M, 0, 2, 0), dur: 6, text: 'He called it Velvet X. One taste and you never stop wanting. Three days later, Haram City stopped sleeping.',
        onStart: () => { for (let i = 0; i < 7; i++) prop(lookFor(i), M.x - 40 + i * 3.2, M.z - 4 + (i % 3) * 3, Math.PI / 2, { zombie: true }); } },
      { from: at(M, 34, 26, 30), to: at(M, 14, 10, 9), look: at(M, -6, 6, 0), dur: 5, text: "The only lights still on are at the masjid. That's where you found each other." },
      { from: [me.x + 4.5, me.y + 2.2, me.z + 4.5], to: [me.x + 2.6, me.y + 1.8, me.z + 2.6], look: [me.x, me.y + 1.5, me.z], dur: 4.5, fov: 44, text: 'Muhammad, the baker’s son, hands out whatever he could find. One night. One crew. One city left to save.',
        onStart: () => { const m = prop(LOOKS.muhammad, me.x + 1.6, me.z - 1.2, -0.6); m.armR.rotation.x = -1.2; } },
    ];
  },
  // Aunt Huda behind a barricade of furniture on the top floor
  huda() {
    const H = PL.huda;
    return [
      { from: at(H, 6, 2.2, -5), to: at(H, 3.5, 1.8, -3), look: at(H, 0, 1, 0), dur: 4.5, text: 'Behind a wall of sofas and a fridge, an old woman holds a frying pan like a cricket bat.',
        onStart: () => { const h = prop({ ...LOOKS.mom, hijab: '#2f5d62', top: '#5a4a6a', long: '#5a4a6a' }, H.x, H.z, Math.PI * 0.8, { y: H.y }); h.armR.rotation.x = -1.9; } },
      { from: at(H, 2, 1.75, -1.6), to: at(H, 1.5, 1.7, -1.2), look: at(H, 0, 1.6, 0), dur: 4.5, fov: 38, text: '"Muhammad? Karim\'s boy? Ya Allah. I thought you were them."' },
    ];
  },
  // the crew takes Rayyan's shipment truck at the depot
  hijack() {
    const D = PL.depot;
    Truck.build(); if (!Truck.pts) Truck.buildPath(); Truck.place(0); Truck.g.visible = true;
    const T = Truck.pos, h = Truck.heading, bx = T.x - Math.sin(h) * 7, bz = T.z - Math.cos(h) * 7;
    return [
      { from: [T.x + 14, 6, T.z + 10], to: [T.x + 9, 4, T.z + 6], look: [T.x, 1.5, T.z], dur: 4.5, text: "Rayyan's shipment truck. His name on the side, his canisters in the back, his warehouse at the end of the road." },
      { from: [bx + 3, 2, bz - 3], to: [bx + 2, 1.8, bz - 1.5], look: [T.x, 1.6, T.z], dur: 4.5, fov: 44, text: 'Muhammad takes the keys from a goon who will wake up with a headache. "Everyone in the back."',
        onStart: () => { prop(LOOKS.muhammad, bx + 1.2, bz, h); const g = prop(LOOKS.goon, bx - 1.5, bz + 1, 0, { lie: true }); void g; } },
      { from: [bx, 2.6, bz - 2], to: [bx, 2.3, bz - 0.5], look: [T.x, 2, T.z], dur: 4, fov: 50, text: 'The shutter rattles down. The latch is broken. It will not stay shut for long.', onStart: () => { Sound.door(); } },
    ];
  },
  arrive() {
    const W = PL.warehouse;
    return [
      { from: at(W, -30, 18, -24), to: at(W, -18, 10, -14), look: at(W, 6, 3, 0), dur: 5, text: "Bay 9. The guards wave Rayyan's own truck straight through the gate." },
      { from: at(W, -6, 1.8, -5), to: at(W, -4, 1.7, -3.5), look: at(W, 2, 1.6, 0), dur: 4, fov: 44, text: 'Muhammad kills the engine. Inside, something is moving between the shelves.' },
    ];
  },
  clinic() {
    const C = PL.clinic;
    return [
      { from: at(C, 9, 3.2, -9), to: at(C, 5, 2.4, -5), look: at(C, 0, 1.4, 0), dur: 4.5, text: 'The clinic doors hang off their hinges. Dr. Saba is gone.' },
      { from: at(C, 1.8, 1.3, -1.8), to: at(C, 1.2, 1.0, -1.2), look: at(C, 0, 0.4, 0), dur: 4, fov: 38, text: 'A phone on the floor is still recording.' },
    ];
  },
  gate() {
    const Y = PL.yard;
    return [{ from: at(Y, -24, 4, 12), to: at(Y, -12, 3, 6), look: at(Y, 0, 1.5, 0), dur: 5, text: "Siren lights cut through the dark. Zaid pulls up in his ambulance, bolt cutters in hand.",
      onStart: () => { prop(LOOKS.zaid, Y.x + 2, Y.z - 1, -Math.PI / 2); } }];
  },
  rayyan() {
    const B = PL.boss;
    return [
      { from: at(B, 9, 2.8, 7), to: at(B, 6, 2.2, 5), look: at(B, 0, 1.5, 0), dur: 5, text: 'Top floor of Rayyan Holdings. He waits by the window. The mist bomb is chained to his wrist.',
        onStart: () => { prop({ ...LOOKS.rayyan, eye: '#c04dff' }, B.x, B.z, Math.PI / 4, { y: B.y }); for (let i = 0; i < 4; i++) prop(LOOKS.goon, B.x + Math.cos(i * 1.6) * 4, B.z + Math.sin(i * 1.6) * 4, Math.PI / 4, { y: B.y }); } },
      { from: at(B, 2.6, 1.9, 2.6), to: at(B, 1.9, 1.85, 1.9), look: at(B, 0, 1.75, 0), dur: 4.5, fov: 36, text: '"Look at you. The little crew from the masjid. Whoever owns the cure owns the city."' },
      { from: at(B, 1.9, 1.85, 1.9), to: at(B, 1.6, 1.8, 1.6), look: at(B, 0, 1.75, 0), dur: 3, fov: 32, text: '"Come and take it."' },
    ];
  },
  fall() {
    const B = Outbreak.boss ? Outbreak.boss.pos : PL.boss;
    const by = B.y || 0;
    return [{ from: [B.x + 3, by + 1.4, B.z + 3], to: [B.x + 2, by + 1.1, B.z + 2], look: [B.x, by + 0.6, B.z], dur: 5, fov: 40, text: 'Rayyan falls to his knees. His eyes flicker purple. In the corner, Dr. Saba pulls at her ropes.',
      onStart: () => { prop(LOOKS.saba, B.x - 2.5, B.z + 1, Math.PI / 2, { y: by }); } }];
  },
  tower() {
    const T = PL.tower;
    return [{ from: at(T, 14, 2.5, 18), to: at(T, 9, 2, 12), look: at(T, 4, 1.4, 6), dur: 5, text: 'Zaid parks the ambulance across the path and climbs onto its roof to keep watch.',
      onStart: () => { prop(LOOKS.zaid, T.x + 4, T.z + 6, Math.PI); } }];
  },
  mist() {
    const T = PL.tower, M = PL.mosque;
    return [
      { from: at(T, 0, 3, 16), to: at(T, 0, 22, 14), look: at(T, 0, 30, 0), dur: 5, text: 'The mist bomb starts to hum. It climbs the ladder one rung at a time, on a crewmate’s back.' },
      { from: at(T, 120, 90, 120), to: at(T, 80, 70, 70), look: at(T, 0, 20, 0), dur: 6.5, text: 'A wave of white mist rolls off the water tower and over every street in Haram City.',
        onStart: () => { setPhase('dawn'); for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, d = Math.random() * 40; G.fx && G.fx.emit('mist', T.x + Math.cos(a) * d, 30 + Math.random() * 10, T.z + Math.sin(a) * d, 1, 2, 6); } Sound.explode(); Sound.chime(); } },
      { from: at(T, 30, 3, 30), to: at(T, 22, 2.2, 22), look: at(T, 8, 1, 8), dur: 6, text: 'One by one, the infected fall... and stand back up as themselves.', onStart: () => Outbreak.cure() },
      { from: at(T, -6, 1.8, 16), to: at(T, -4, 1.7, 12), look: at(T, 0, 1.5, 8), dur: 5, text: 'Across the park, an old baker is walking home, calling his son’s name.', onStart: () => { prop(LOOKS.karim, T.x - 1, T.z + 10, Math.PI); } },
      { from: at(M, 40, 30, 30), to: at(M, 24, 16, 18), look: at(M, 0, 4, 0), dur: 7, text: 'That Friday, the whole city prayed janazah for Muhammad at the masjid. The line went all the way down the street.' },
    ];
  },
  // Muhammad comes back for the crew
  sacrifice(c) {
    const C = { x: c.x, z: c.z }, ring = [], mu = {}, N = 12;
    const ringAt = (k) => ring.forEach((p, i) => { const a = (i / N) * Math.PI * 2, r = 8 - k * 3; const x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r; p.root.position.set(x, groundY(x, z), z); p.root.rotation.y = Math.atan2(C.x - x, C.z - z); });
    return [
      { from: at(C, 15, 8, 15), to: at(C, 11, 6, 11), look: at(C, 0, 1, 0), dur: 4.5, text: 'Out of bullets. Out of breath. Out of time.',
        onStart: () => { G.pulse = 0; for (const e of Outbreak.ents.values()) e.h.root.visible = false; for (let i = 0; i < N; i++) ring.push(prop(lookFor(i), C.x, C.z, 0, { zombie: true })); ringAt(0); }, onUpdate: (k) => ringAt(k * 0.5) },
      { from: at(C, -16, 1.6, 5), to: at(C, -10, 1.5, 4), look: at(C, -5, 1.3, 0), dur: 3.6, fov: 44, text: 'Then a voice they all know. "Get behind me!"',
        onStart: () => { mu.h = prop(LOOKS.muhammad, C.x - 24, C.z, Math.PI / 2); },
        onUpdate: (k, dt) => { const x = C.x - 24 + k * 20; mu.h.root.position.set(x, groundY(x, C.z), C.z); mu.h.anim(6.5, dt); } },
      { from: at(C, -1.4, 1.7, 2.8), to: at(C, -1.8, 1.7, 2.2), look: at(C, -4, 1.6, 0), dur: 4.5, fov: 36, text: 'Muhammad holds up the canister he saved for his father. "It only works up close."',
        onStart: () => {
          mu.h.root.position.set(C.x - 4, groundY(C.x - 4, C.z), C.z); mu.h.root.rotation.y = Math.atan2(2.6, 2.8); mu.h.anim(0, 0.016);
          mu.h.armR.rotation.x = -2.2; mu.h.armR.rotation.z = -0.25;
          mu.h.elbowR.rotation.x = -0.1; const can = bombMesh(); can.scale.setScalar(0.55); can.position.set(0, -0.3, 0.04); mu.h.elbowR.add(can);
        } },
      { from: at(C, -2.0, 1.75, 1.6), to: at(C, -2.4, 1.75, 1.2), look: at(C, -4, 1.65, 0), dur: 4, fov: 32, text: '"Tell Baba... the bread was always his recipe."' },
      { from: at(C, 24, 16, 24), to: at(C, 17, 11, 17), look: at(C, 0, 1, 0), dur: 6, text: 'He runs into the crowd and opens it by hand. White mist pours over the street.',
        onStart: () => { mu.h.root.position.set(C.x + 2, groundY(C.x + 2, C.z), C.z + 1); mist(C.x, C.z, 50, 14); Sound.explode(); Sound.chime(); },
        onUpdate: (k) => { const f = Math.min(1, k * 1.5); ring.forEach((p) => { p.root.rotation.x = -Math.PI / 2 * f; p.root.position.y = groundY(p.root.position.x, p.root.position.z) + 0.25 * f; }); if (Math.random() < 0.3) mist(C.x, C.z, 3, 16); } },
      { from: at(C, 7, 3.5, 7), to: at(C, 5, 2.5, 5), look: at(C, 0, 0.6, 0), dur: 5, text: 'The infected wake up as themselves, one by one. The crew gets back on its feet.',
        onStart: () => { Outbreak.cureNear(C.x, C.z, 130); for (const e of Outbreak.ents.values()) e.h.root.visible = e.st === 3; ring.forEach((p, i) => { p.root.visible = false; const q = prop(LOOKS[CURE_LOOKS[i % CURE_LOOKS.length]], p.root.position.x, p.root.position.z, p.root.rotation.y); q.armL.rotation.x = -0.4; }); } },
      { from: at(C, 4.6, 1.7, 0.9), to: at(C, 3.9, 1.35, 0.5), look: at(C, 2, 0.3, 0.2), dur: 5.5, fov: 40, text: 'Muhammad does not get up. He gave the only dose to the people around him.',
        onStart: () => { const x = C.x + 2, z = C.z + 1; mu.h.root.position.set(x, groundY(x, z) + 0.25, z); mu.h.root.rotation.set(-Math.PI / 2, 0, 0); mu.h.anim(0, 0.016); mu.h.armR.rotation.set(0, 0, -0.1); mu.h.armL.rotation.set(0, 0, 0.1); } },
      { from: at(C, 0, 3, 12), to: at(C, 0, 16, 18), look: at(C, 0, 1, 0), dur: 6.5, text: 'Inna lillahi wa inna ilayhi raji’un. To Allah we belong, and to Him we return.' },
    ];
  },
};
const CURE_LOOKS = ['tariq', 'omar', 'fatima', 'zaid', 'leila', 'imam', 'karim', 'saba'];

// ---- riding in the trunk: strapped in, facing out the back ----
const strapMat = new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.6 }), buckleMat = new THREE.MeshStandardMaterial({ color: '#c9ccd1', metalness: 0.7, roughness: 0.3 });
function makeStraps() {
  const g = new THREE.Group(), b = (w, h, d, m, x, y, z, rz = 0, rx = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); g.add(o); };
  b(0.055, 0.62, 0.03, strapMat, -0.02, 1.3, 0.165, 0.6); b(0.055, 0.62, 0.03, strapMat, 0.02, 1.3, 0.165, -0.6); // the X across the chest
  b(0.1, 0.08, 0.04, buckleMat, 0, 1.3, 0.185);
  b(0.4, 0.06, 0.05, strapMat, 0, 1.02, 0.16); // lap belt
  b(0.05, 0.03, 0.62, strapMat, -0.12, 1.52, -0.3, 0, 0.5); b(0.05, 0.03, 0.62, strapMat, 0.12, 1.52, -0.3, 0, 0.5); // tethers back to the car
  return g;
}
const gateMat = new THREE.MeshStandardMaterial({ color: '#2a2b2f', roughness: 0.7, metalness: 0.3 });
function floorOf(car) { let b = car.P.body[0]; for (const q of car.P.body) if (q[0] < b[0]) b = q; return b[1]; }
function setGate(car, on) {
  if (!car || !car.mesh) return;
  if (!car.gate && on) {
    const P = car.P, g = new THREE.Group(), y = floorOf(car);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(P.W * 0.86, 0.06, 0.8), gateMat); plate.position.set(0, y - 0.03, -P.L / 2 - 0.38); g.add(plate);
    for (const sx of [-1, 1]) { const ch = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.9), buckleMat); ch.position.set(sx * P.W * 0.4, y + 0.25, -P.L / 2 - 0.34); ch.rotation.x = -0.6; g.add(ch); }
    // two jump seats bolted to the trunk lip, so the riders sit up high enough to shoot over the road
    for (const sx of TRUNK_X) { const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, SEAT_H, 0.46), crateMat); seat.position.set(sx, y + SEAT_H / 2, -P.L / 2 - 0.08); g.add(seat); }
    car.mesh.add(g); car.gate = g;
  }
  if (car.gate) car.gate.visible = !!on;
}
function trunkSeat(car, i) {
  const s = TRUNK_X[i], back = -car.P.L / 2 - 0.1, rx = car.fz, rz = -car.fx;
  return { x: car.pos.x + rx * s + car.fx * back, z: car.pos.z + rz * s + car.fz * back, y: car.y + floorOf(car) + SEAT_H + 0.02 };
}
const SEAT_H = 0.36, crateMat = new THREE.MeshStandardMaterial({ color: '#3a3f47', roughness: 0.7, metalness: 0.4 });
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// k: 0 = standing behind the car, 1 = seated and strapped in
function seatPose(h, holder, car, i, face, k, armed) {
  const s = trunkSeat(car, i), base = car.heading + Math.PI, off = clamp(wrapA(face - base), -1.3, 1.3);
  if (k >= 1) {
    holder.position.set(s.x, s.y - 0.93, s.z); holder.rotation.set(0, base + off, 0);
    h.legL.rotation.x = -1.45; h.legR.rotation.x = -1.35; h.kneeL.rotation.x = 1.35; h.kneeR.rotation.x = 1.25; h.body.rotation.x = -0.06; h.body.rotation.z = 0; h.body.position.y = 0;
    if (armed && h.gunHeld) holdGun(h, h.gunHeld, 1, 0); else { h.armR.rotation.x = -0.35; h.armL.rotation.x = -0.35; }
    return;
  }
  const ss = (v) => v * v * (3 - 2 * v), a = ss(clamp(k / 0.55, 0, 1)), b = ss(clamp((k - 0.4) / 0.6, 0, 1));
  const sx = s.x - car.fx * 1.5, sz = s.z - car.fz * 1.5, gy = groundY(sx, sz), hop = Math.sin(Math.PI * clamp((k - 0.3) / 0.5, 0, 1)) * 0.18;
  holder.position.set(sx + (s.x - sx) * a, gy + (s.y - 0.93 - gy) * b + hop, sz + (s.z - sz) * a);
  holder.rotation.set(0, car.heading + Math.PI * b, 0);
  h.legL.rotation.x = -1.45 * b + Math.sin(k * 20) * 0.4 * (1 - b); h.legR.rotation.x = -1.35 * b - Math.sin(k * 20) * 0.4 * (1 - b);
  h.armL.rotation.x = h.armR.rotation.x = -1.3 * (1 - b); h.body.rotation.x = 0.3 * (1 - b); h.body.position.y = 0;
  h.kneeL.rotation.x = 1.35 * b + 0.4 * (1 - b); h.kneeR.rotation.x = 1.25 * b + 0.4 * (1 - b);
}

// ---- remote players ----
const remotes = {};
function remote(id) {
  let r = remotes[id];
  if (r) return r;
  const p = Net.players[id] || {};
  const h = makeHuman(LOOKS[p.look] || LOOKS.yusuf1); scene.add(h.root);
  const tag = document.createElement('div'); tag.className = 'ntag'; document.getElementById('bubbles').appendChild(tag);
  r = remotes[id] = { id, h, tag, pos: new THREE.Vector3(), tgt: null, heading: 0, car: null, carKey: '', jet: null, lastT: 0, look: p.look, gun: null, gunKind: '' };
  return r;
}
function dropRemote(id) {
  const r = remotes[id]; if (!r) return;
  scene.remove(r.h.root); r.tag.remove(); if (r.car) { const cv = r.car; cv.remote = false; cv.story = false; cv.kind = 'parked'; cv.unlocked = true; cv.speed = cv.vx = cv.vz = 0; } if (r.jet) scene.remove(r.jet.g); if (r.bombMesh) r.bombMesh.parent && r.bombMesh.parent.remove(r.bombMesh);
  delete remotes[id];
}
function bombMesh() {
  const g = new THREE.Group();
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 16), new THREE.MeshStandardMaterial({ color: '#e9efe9', metalness: 0.4, roughness: 0.35 }));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.12, 16), new THREE.MeshBasicMaterial({ color: '#7dffb0' }));
  g.add(c, band); return g;
}
// prayer poses, used for you and for teammates: standing with hands raised, bowing (ruku),
// prostration (sujood) and sitting back on the heels. The body pivots at the hips, so the legs
// stay planted and only the upper body folds.
function bodyAt(h, a, hipY, hipZ) {
  // rotate the body by a about x, with the hip joint (0.95 up in the body) landing at (hipY, hipZ)
  h.body.rotation.x = a; h.body.rotation.z = 0;
  h.body.position.set(0, hipY - 0.95 * Math.cos(a), hipZ - 0.95 * Math.sin(a));
}
function prayPose(h, p) {
  const legs = (t, k) => { h.legL.rotation.x = h.legR.rotation.x = t; h.kneeL.rotation.x = h.kneeR.rotation.x = k; if (h.ankleL) h.ankleL.rotation.x = h.ankleR.rotation.x = 0; };
  const arms = (x, z, e) => { h.armL.rotation.x = h.armR.rotation.x = x; h.armL.rotation.z = z; h.armR.rotation.z = -z; h.elbowL.rotation.x = h.elbowR.rotation.x = e; };
  if (p < 0.25) { // standing, hands raised beside the ears
    bodyAt(h, 0, 0.95, 0); legs(0, 0); arms(-0.75, 0.3, -1.9);
  } else if (p < 0.45) { // ruku: back flat, hands on the knees
    const a = 1.35; bodyAt(h, a, 0.95, 0); legs(-a + 0.05, 0.05); arms(0.75 - a, 0.08, 0);
  } else if (p < 0.85) { // sujood: knees, hands and forehead on the ground
    const a = 2.05; bodyAt(h, a, 0.5, -0.05); legs(-a + 0.12, 1.55); arms(0.5 - a, 0.35, -2.07);
  } else { // sitting back on the heels, hands on the thighs
    bodyAt(h, 0.05, 0.27, -0.05); legs(-1.25, 2.75); arms(-0.2, 0.05, -0.6);
  }
}

export const Crew = {
  active: false, step: -1, cur: null, startT: 0, marker: null, pings: [], typing: false, sendT: 0,
  init(sc) {
    scene = sc; G.remotes = remotes;
    this.marker = makeMarker(); this.pingMarkers = [makeMarker(), makeMarker(), makeMarker()]; this.bombMarker = makeMarker();
    G.crew = this;
    const inp = document.getElementById('chatIn');
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.closeChat(true); } else if (e.key === 'Escape') { e.preventDefault(); this.closeChat(false); } });
    const q = document.getElementById('quick');
    QUICK.forEach((t) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { this.say(t, true); this.closeChat(false); }; q.appendChild(b); });
    const ping = document.createElement('button'); ping.textContent = 'X · Ping the map'; ping.onclick = () => { this.closeChat(false); this.pingAhead(); }; q.appendChild(ping);
    const tc = document.getElementById('tC'); if (tc) tc.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.typing) this.closeChat(false); else this.openChat(); });
    Net.on('s', (m) => { const r = remote(m.f); r.tgt = m; r.lastT = G.t; });
    Net.on('chat', (m) => {
      const text = cleanText(m.text); if (!text) return;
      if (!this.active) { G.lobbyChat && G.lobbyChat(this.nameOf(m.f), text); return; }
      this.addChat(this.nameOf(m.f), text, m.quick ? 'quick' : '');
      const r = remotes[m.f]; if (r && r.tgt) { HUD.bubble(text, r, 4); r.bubT = 4; }
    });
    Net.on('ping', (m) => this.showPing(m.x, m.z, this.nameOf(m.f)));
    Net.on('obj', (m) => this.applyObj(m));
    Net.on('radio', (m) => this.radio(m.lines));
    Net.on('cut', (m) => this.playCut(m.id, m.a));
    // messages about an objective carry its part number (s), so a late one never counts toward the next part
    const now = (m) => m.s === undefined || m.s === this.step;
    Net.on('wp', (m) => { const c = this.cur; if (Net.isHost() && c && now(m) && !c.done && c.type === 'route' && m.i === c.wi) this.hostWaypoint(); });
    Net.on('got', (m) => { const c = this.cur; if (Net.isHost() && c && now(m) && !c.done && c.type === 'collect' && c.items && c.items[m.k] && !c.got.has(m.k)) this.hostGot(m.k, m.f); });
    Net.on('prog', (m) => {
      if (m.s !== undefined && m.s !== this.step) return;
      this.prog = m; const c = this.cur; if (!c) return;
      if (m.wi !== undefined && c.route && m.wi !== c.wi) { c.wi = m.wi; this.applyWaypoint(); Sound.coin(); HUD.toast(`Checkpoint ${c.wi}/${c.route.length}`, 'good'); }
      if (m.got) { c.got = new Set(m.got); this.syncGot(m.by); }
    });
    Net.on('fail', (m) => this.showFail(m.reason));
    Net.on('done', (m) => { if (!Net.isHost()) { const st = STEPS[m.s]; if (st) this.showDone(st, !!m.end); } });
    Net.on('end', (m) => this.finish(m.secs));
    Net.on('here', (m) => { if (Net.isHost() && this.cur && now(m)) this.cur.hereIds.add(m.f); });
    Net.on('z', (m) => Outbreak.onPacket(m));
    Net.on('trk', (m) => { if (Truck.on) Truck.onPacket(m); });
    Net.on('nade', (m) => Outbreak.throwNade(m));
    Net.on('fire', (m) => Fires.onPacket(m));
    G.crewRadio = (lines) => { Net.send('radio', { lines }); this.radio(lines); };
    Net.on('zd', (m) => { if (Net.isHost()) Outbreak.hurtEnt(Outbreak.ents.get(m.id), m.d, m.kx, m.kz, m.f); });
    Net.on('zhit', (m) => { if (m.to === Net.id) Outbreak.hurtMe(m.d, { x: m.x, z: m.z }); });
    Net.on('revive', (m) => { if (m.to === Net.id) this.revive(m.x, m.z, this.nameOf(m.f)); else this.addChat('', `${this.nameOf(m.f)} made dua for ${this.nameOf(m.to)}. They're back up!`, 'sys'); });
    Net.on('revall', (m) => this.reviveAll(m));
    Net.on('bomb', (m) => this.setBomb(m));
    Net.on('take', (m) => { if (Net.isHost() && this.bomb && this.bomb.st === 'item') this.hostBomb({ st: 'held', by: m.f }); });
    Net.on('drop', (m) => { if (Net.isHost() && this.bomb && this.bomb.by === m.f) this.hostBomb({ st: 'item', x: m.x, z: m.z }); });
    Net.on('armed', (m) => { if (Net.isHost() && this.cur && now(m) && this.cur.type === 'arm') this.stepDone(); });
    Outbreak.onKill = () => {};
    Outbreak.onBossDown = () => { if (this.cur && this.cur.type === 'boss') this.stepDone(); };
  },
  nameOf(id) { const p = Net.players[id]; return id === Net.id ? Net.name : p ? p.name : 'Someone'; },
  // ---- start ----
  begin(slot, resume) {
    places();
    this.active = true; G.crewMode = true;
    // a saved run picks up where it left off: same id, play time carried over, back at the start of the saved part
    this.runId = resume && resume.id ? resume.id : Net.isHost() ? Runs.newId() : null;
    this.startT = Date.now() - (resume && resume.secs ? resume.secs * 1000 : 0); this.elBase = resume ? resume.secs || 0 : 0; this.elAt = Date.now();
    if (resume && resume.sac) this.sacDone = true;
    this.resume = resume || null;
    // who is here and who hosts, so a later host hand-over is noticed (also for players who join mid-mission)
    this.seen = new Set(Net.list().map((p) => p.id)); this._wasHost = Net.isHost();
    const n = Math.max(0, slot);
    const s = off(LM.mosque, 4 + (n % 3) * 1.5, -3 + n * 1.5);
    Player.setOutfit(Net.look); Player.teleport(s.x, s.z, Math.PI / 2);
    if (resume && resume.at) { const a = (n / 6) * Math.PI * 2, x = resume.at[0] + Math.cos(a) * 2.5, z = resume.at[1] + Math.sin(a) * 2.5; if (!pointBlocked(x, z, 0.5)) Player.teleport(x, z, 0); else Player.teleport(resume.at[0], resume.at[1], 0); }
    this.slot = n; this.crewCars = [];
    // the streets are dead: no traffic, and most parked cars are burnt-out shells
    G.fewCars = true;
    for (const t of Actors.traffic.slice()) if (t.alive && t !== Player.car) { if (Math.random() < 0.45) { t.kind = 'parked'; t.ai = null; t.vx = t.vz = t.speed = 0; t.burnOut(); } else t.remove(); }
    for (const v of Actors.parked) if (v.alive && v !== Player.car && !v.wreck) v.burnOut();
    Outbreak.start(); Fires.seed();
    this.buildMast();
    HUD.setChapter('CREW · Velvet Outbreak');
    this.crewPanel = document.getElementById('crewPanel'); this.crewPanel.classList.remove('hide');
    document.getElementById('chatBox').classList.remove('hide');
    G.onKO = () => this.goDown();
    G.onBusted = () => {};
    Player.rideUpdate = (dt) => this.rideUpdate(dt);
    this.addChat('', 'T or Enter to chat · X to ping · Tab for the big map (click it to ping a spot, or type /ping x z) · V changes the car camera · Shift for nitro · 1-3 weapons · 4 fists · G grenade', 'sys');
    // your own kit from that run (each player keeps their own copy of the save)
    const mine = this.runId && Runs.get(this.runId), kit = mine && mine.kit;
    if (kit) setTimeout(() => {
      if (kit.inv) for (const [k, v] of Object.entries(kit.inv)) if (GUNS[k]) Outbreak.inv[k] = { mag: Math.min(GUNS[k].mag, v.mag), res: Math.min(GUNS[k].max, v.res) };
      if (kit.nades !== undefined) Outbreak.nades = kit.nades; if (kit.bat) Outbreak.bat = true;
      const k0 = Object.keys(Outbreak.inv)[0]; if (k0) Outbreak.equip(k0); Outbreak.updateWeaponHud();
    }, 300);
    if (resume) this.addChat('', `Picking up the run at chapter ${STEPS[resume.step] ? STEPS[resume.step].ch : 1}. Welcome back.`, 'sys');
    if (Net.isHost()) setTimeout(() => this.runStep(resume ? Math.min(STEPS.length - 1, Math.max(0, resume.step | 0)) : 0), 1500);
  },
  starterCar(ch, at) {
    const old = this.starter;
    if (old && old.alive && !old.wreck && old.hp > 0) return old;
    if (old && old.alive && old !== Player.car) old.remove();
    const sp = at ? { x: at[0], z: at[1], h: at[2] } : PL.starter;
    Actors.clearNear(sp.x, sp.z, 5);
    const v = new Vehicle('hatch', '#c9b48a'); v.place(sp.x, sp.z, sp.h || 0); v.kind = 'parked'; v.storyAllow = true; v.unlocked = true;
    v.netId = 'starter' + ch; v.hp = 38; v.maxHp = 38; v.fuel = 35; v.weak = true; this.starter = v; this.crewCars = [v];
    v.mapIcon = { x: sp.x, z: sp.z, c: '#c9b48a', r: 2.4 }; G.mapIcons = G.mapIcons || [];
    return v;
  },
  // ================= host: story flow =================
  async runStep(i, o = {}) {
    if (!Net.isHost()) return;
    while (i < STEPS.length && STEPS[i].skipIfSac && this.sacDone) i++;
    if (i >= STEPS.length) { const secs = Math.round((Date.now() - this.startT) / 1000); Net.send('end', { secs }); this.finish(secs); return; }
    const st = STEPS[i];
    this.step = i;
    if (st.cut && !o.noCut) { Net.send('cut', { id: st.cut }); await this.playCut(st.cut); }
    if (!Net.isHost() || this.step !== i) return;
    const n = Net.list().length || 1, where = PL[st.where];
    const msg = { force: true, sac: this.sacDone ? 1 : 0, i, ch: st.ch, title: st.title, phase: st.phase, text: st.text, type: st.type, mark: where && st.type !== 'horde' && st.type !== 'boss' ? { x: where.x, z: where.z, r: st.r || 8, y: where.y } : null, need: st.need ? st.need(n) : 0, time: st.time || 0 };
    if (st.type === 'clear') { const q = SITE[st.site]; msg.site = st.site; msg.mark = { x: q.doorOut.x, z: q.doorOut.z, r: 4 }; }
    if (st.type === 'collect' && st.site) msg.site = st.site;
    if (o.noCut) msg.retry = 1;
    msg.run = this.runId; msg.el = Math.round(this.playSecs()); msg.at = this.lastSafe ? [+this.lastSafe.x.toFixed(1), +this.lastSafe.z.toFixed(1)] : null;
    if (i > 0 && STEPS[i - 1].ch !== st.ch && this.lastSafe && !(this.starter && this.starter.alive && !this.starter.wreck)) msg.car = [+this.lastSafe.x.toFixed(1), +this.lastSafe.z.toFixed(1), +(this.lastSafe.h || 0).toFixed(2)];
    if (st.type === 'route') { msg.route = PL[st.route].map((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]); msg.r = st.r; msg.mark = null; }
    if (st.type === 'collect') { msg.items = st.site ? Interiors.itemPoints(st.site, st.count(n), 786 + i).map(([x, z, y]) => [+x.toFixed(1), +z.toFixed(1), +y.toFixed(2)]) : areaItems(st.area, st.count(n), 786 + i); msg.item = st.item; }
    const keepGot = o.noCut && this.cur && this.cur.i === i && this.cur.got ? [...this.cur.got] : [];
    Net.send('obj', msg); this.applyObj(msg);
    if (keepGot.length) { for (const k of keepGot) this.cur.got.add(k); this.syncGot(); }
    const d = st.dir && { ...st.dir, at: st.dir.at ? PL[st.dir.at] : null };
    Outbreak.setDirector(d); Outbreak.paused = false;
    if (st.type === 'boss') Outbreak.spawnBoss(PL.boss, 2 + 2 * n);
    if (st.type === 'clear') { Outbreak.clearSite && Outbreak.clearSite(st.site); this.cur.need = Outbreak.fillSite(st.site, st.per(n), st.goons || 0); }
    if (st.type === 'carry') this.hostBomb({ st: 'item', x: PL.bombOut.x, z: PL.bombOut.z });
    if (st.guide === 'spawn' && !Outbreak.guide && !this.sacDone) { const g = off(PL.mosque, 3, 2); Outbreak.spawnGuide(g.x, g.z, true); }
    const lines = (k) => (this.sacDone && st.alt && st.alt[k]) || (this.sacDone && (st[k] || []).some((l) => l[0] === 'Muhammad') ? null : st[k]);
    const radio = lines('radio');
    if (radio) setTimeout(() => { if (this.step === i) { Net.send('radio', { lines: radio }); this.radio(radio); } }, 1200);
    if (st.tips && !this.sacDone) for (const [sec, l] of st.tips) setTimeout(() => { if (this.step === i && this.cur && !this.cur.done && Outbreak.guide) { Net.send('radio', { lines: l }); this.radio(l); } }, sec * 1000);
  },
  // the crew reached the next waypoint of a route
  hostWaypoint() {
    const c = this.cur; c.wi++;
    if (c.wi >= c.route.length) { this.stepDone(); return; }
    Net.send('prog', { wi: c.wi, s: this.step }); this.prog = { wi: c.wi }; this.applyWaypoint();
    Sound.coin(); HUD.toast(`Checkpoint ${c.wi}/${c.route.length}`, 'good');
  },
  applyWaypoint() { const c = this.cur, w = c.route[c.wi]; if (!w) return; c.mark = { x: w[0], z: w[1], r: c.r }; this.marker.set(w[0], w[1], c.r, '#ffd23f'); G.objective = c.mark; },
  hostGot(k, by) {
    const c = this.cur; c.got.add(k);
    Net.send('prog', { got: [...c.got], by, s: this.step }); this.syncGot(by);
    if (c.got.size >= c.items.length) this.stepDone();
  },
  syncGot(by) {
    const c = this.cur; if (!c || !c.items) return;
    c.items.forEach((it, k) => { const was = it.got; it.got = c.got.has(k); if (it.mesh) it.mesh.visible = !it.got; if (it.icon) it.icon.r = it.got ? 0 : 3.2; if (it.got && !was && by !== undefined) { Sound.coin(); HUD.toast(`${by === Net.id ? 'You' : this.nameOf(by)} found ${c.itemName} · ${c.got.size}/${c.items.length}`, 'good'); } });
  },
  clearItems() {
    const c = this.cur; if (!c || !c.items) return;
    for (const it of c.items) { if (it.mesh) scene.remove(it.mesh); if (it.icon) { const k = G.mapIcons.indexOf(it.icon); if (k >= 0) G.mapIcons.splice(k, 1); } }
    c.items = null;
  },
  // the radio mast in the west suburbs
  buildMast() {
    if (this.mast) return;
    const p = PL.mast, g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: '#b9bcc0', metalness: 0.6, roughness: 0.4 });
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 34, 5), steel); leg.position.set(Math.cos(a) * 0.9, 17, Math.sin(a) * 0.9); leg.rotation.set(Math.sin(a) * 0.025, 0, -Math.cos(a) * 0.025); g.add(leg); }
    for (let y = 3; y < 34; y += 3) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 - y * 0.012, 0.04, 4, 3), steel); ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring); }
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff3040' })); light.position.y = 34.4; g.add(light); this.mastLight = light;
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.4, 0.4, 16), steel); dish.rotation.z = Math.PI / 2; dish.position.set(0.9, 26, 0); g.add(dish);
    g.position.set(p.x, groundY(p.x, p.z), p.z); scene.add(g); this.mast = g;
  },
  async stepDone() {
    if (!this.cur || this.cur.done) return;
    this.cur.done = true; const st = STEPS[this.step], i = this.step;
    const next = STEPS[i + 1], endCh = !next || next.ch !== st.ch;
    Net.send('done', { s: i, end: endCh ? 1 : 0 }); this.showDone(st, endCh);
    Outbreak.setDirector(endCh ? null : { max: 6, rate: 3, runners: 0.1 });
    await sleep(endCh ? 1800 : 600);
    if (st.endCut) { Net.send('cut', { id: st.endCut }); await this.playCut(st.endCut); }
    const after = (this.sacDone && st.alt && st.alt.after) || (this.sacDone && (st.after || []).some((l) => l[0] === 'Muhammad') ? null : st.after);
    if (after) { Net.send('radio', { lines: after }); this.radio(after); await sleep(talkMs(after) + 600); }
    if (st.guide === 'leave') Outbreak.guideLeave(PL.bakery);
    this.runStep(i + 1);
  },
  showDone(st, endCh) {
    if (endCh) { Sound.win(); HUD.banner('CHAPTER COMPLETE', `${st.ch} · ${CHAPTERS[st.ch]}`, false, 3000); }
    else { Sound.coin(); HUD.toast(`Done · ${st.title}`, 'good'); }
    // a safe place for the starter car to come back to, next to where the crew is
    const me = Player.pos; if (Net.isHost() && !Interiors.siteAt(me.x, me.z) && !Player.cargo) { const c = curbR(clamp(Math.floor((me.x + 960) / 80), 0, 23), clamp(Math.floor((me.z + 960) / 80), 0, 23), 'n', 0); this.lastSafe = c; }
  },
  async playCut(id, arg) {
    const f = CUTS[id]; if (!f) return;
    if (id === 'sacrifice') { this.sacDone = true; Outbreak.removeGuide(); this.marker.hide(); }
    if (this.trunkCut) this.trunkCut.skip = true;
    Outbreak.paused = true;
    try { await Promise.race([cutscene(f(arg)), sleep(60000)]); } finally { clearProps(); Outbreak.paused = false; }
    if (id === 'sacrifice') this.afterSacrifice(arg);
  },
  // everyone is back on their feet, healed and reloaded
  afterSacrifice(a) {
    for (const e of Outbreak.ents.values()) e.h.root.visible = true;
    const c = this.cur; if (c && c.mark && !c.done) this.marker.set(c.mark.x, c.mark.z, c.mark.r, c.type === 'hold' || c.type === 'last' ? '#ff4a5a' : '#ffd23f');
    if (Outbreak.downed) this.revive(a.x + (Math.random() - 0.5) * 4, a.z + (Math.random() - 0.5) * 4, null);
    Fight.hp = 100; for (const k of Object.keys(GUNS)) if (Outbreak.inv[k]) Outbreak.give(k, GUNS[k].mag * 3); if (!Outbreak.inv.pistol) Outbreak.give('pistol', 36);
    Outbreak.updateWeaponHud();
    HUD.banner('MUHAMMAD SAVED YOU', 'Finish what he started', false, 3200);
    if (this.cur) { this.cur.allDown = 0; this.cur.low = 0; }
  },
  // host: Muhammad comes back when the whole crew is about to go down
  async hostSacrifice() {
    if (this.sacDone || this.sacBusy) return; this.sacBusy = true;
    const pts = [Player.pos, ...Object.values(remotes).filter((r) => r.tgt).map((r) => r.pos)];
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
    let at = pts[0]; for (const p of pts) if (hyp(p.x, p.z, cx, cz) < hyp(at.x, at.z, cx, cz)) at = p;
    const a = { x: +at.x.toFixed(1), z: +at.z.toFixed(1) };
    Outbreak.setDirector(null);
    Net.send('cut', { id: 'sacrifice', a }); await this.playCut('sacrifice', a);
    const i = this.step, st = STEPS[i];
    // radio hand-over to Zaid, unless the next part introduces him anyway
    const zl = [['Zaid', "This is Zaid. I'm a paramedic. I heard all of it on the radio."], ['Zaid', "Muhammad told me about you. I'll talk you through the rest. Keep going."]];
    if (st.type !== 'last') { Net.send('radio', { lines: zl }); this.radio(zl); }
    if (st.type === 'last') { this.cur.done = false; this.stepDone(); }
    else {
      // a breather before the next wave: they just watched him die
      const d = st.dir && { ...st.dir, at: st.dir.at ? PL[st.dir.at] : null };
      setTimeout(() => { if (this.step === i && this.cur && !this.cur.done) Outbreak.setDirector(d); }, 12000);
    }
    this.sacBusy = false;
  },
  hostFail(reason) {
    if (!this.cur || this.cur.failed || this.cur.done) return;
    if (this.sacBusy) return;
    if (this.sacOpen()) { this.hostSacrifice(); return; }
    this.cur.failed = true; Net.send('fail', { reason }); this.showFail(reason);
    const i = this.step, st = STEPS[i], c = this.cur;
    if (c.type === 'truck') { setTimeout(() => { const m = { x: Truck.pos.x, z: Truck.pos.z, trk: 1 }; Net.send('revall', m); this.reviveAll(m); c.failed = false; c.allDown = 0; }, 4000); return; }
    const left = c.items && c.items.find((it) => !it.got), wpt = c.route && c.route[Math.min(c.wi, c.route.length - 1)];
    const cp = (st.site && SITE[st.site].doorOut) || PL[st.where] || (wpt && { x: wpt[0] - 10, z: wpt[1] - 10 }) || (left && { x: left.x - 8, z: left.z - 8 }) || PL.mosque;
    setTimeout(() => {
      Outbreak.clearEnts();
      const m = { x: cp.x + 6, z: cp.z + 6 };
      Net.send('revall', m); this.reviveAll(m);
      this.runStep(i, { noCut: true });
    }, 4000);
  },
  sacOpen() { const st = STEPS[this.step]; return !!(st && st.sac && !this.sacDone && !this.sacBusy && Net.isHost()); },
  showFail(reason) { HUD.banner('THE CREW WENT DOWN', reason + ' Trying again…', true, 3500); Sound.fail(); },
  // ================= everyone: current objective =================
  applyObj(m) {
    if (this.cur && m.i === this.step && !m.force) return;
    this.lastObj = m;
    if (m.run) { this.runId = m.run; if (!Net.isHost()) { this.elBase = m.el || 0; this.elAt = Date.now(); } if (m.at) this.runAt = m.at; }
    if (m.sac && !this.sacDone) { this.sacDone = true; if (Outbreak.guide) Outbreak.removeGuide(); }
    this.marker.hide(); G.objective = null; HUD.setTimer(null);
    this.clearItems();
    this.step = m.i; this.prog = null; veinOverlay(0);
    const prev = STEPS[m.i - 1]; if (prev && prev.give && !Outbreak.inv[prev.give]) { Outbreak.give(prev.give, 15); Outbreak.equip(prev.give); HUD.toast('Hunting rifle · 5 to equip · right mouse to scope', 'calm'); }
    this.cur = { ...m, t: 0, hereIds: new Set(), k0: Outbreak.kills, held: 0, arm: 0, done: false, failed: false, wi: 0, got: new Set() };
    setPhase(m.phase);
    const ch = m.ch || 1, newCh = ch !== this.chapter;
    HUD.setChapter(`CHAPTER ${ch} · ${CHAPTERS[ch]}`);
    if (newCh) { this.chapter = ch; HUD.card(`VELVET OUTBREAK · CHAPTER ${ch} OF 9`, CHAPTERS[ch], m.title); this.starterCar(ch, m.car); }
    else if (!m.retry) HUD.toast(`New objective · ${m.title}`, '');
    HUD.setObjective(m.text);
    if (m.run && !m.retry) setTimeout(() => this.saveRun(true), 400);
    if (m.mark) { this.marker.set(m.mark.x, m.mark.z, m.type === 'arm' ? 2.6 : m.mark.r, m.type === 'hold' || m.type === 'last' ? '#ff4a5a' : '#ffd23f', m.mark.y); G.objective = m.mark; }
    if (Truck.on && m.type !== 'truck') { Truck.unboard(this.slot || 0); Truck.stop(); }
    if (m.type === 'truck') { Truck.start(); Truck.board(this.slot || 0); }
    if (m.route) this.applyWaypoint();
    if (m.items) this.makeItems(m.items, m.item);
    Outbreak.padOn = m.type === 'arm';
    if (m.type === 'carry' && !this.van) {
      const s = PL.vanSpot; Actors.clearNear(s.x, s.z, 8);
      const v = new Vehicle('van', VAN_COL); v.place(s.x, s.z, Math.PI / 2); v.kind = 'parked'; v.storyAllow = true; this.van = v;
    }
  },
  makeItems(list, kind) {
    const c = this.cur, col = kind === 'fuse' ? '#ffd23f' : kind === 'canister' ? '#7dffb0' : '#ff9a3d';
    c.itemName = kind === 'fuse' ? 'a fuse' : kind === 'canister' ? 'a canister' : 'a supply crate';
    const ring = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    c.items = list.map(([x, z, fy]) => {
      const g = new THREE.Group(), y = fy !== undefined ? fy : groundY(x, z);
      let item;
      if (kind === 'canister') { item = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.7, 14), new THREE.MeshStandardMaterial({ color: '#e9efe9', metalness: 0.4, roughness: 0.35 })); const band = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.1, 14), new THREE.MeshBasicMaterial({ color: '#2fd17a' })); item.add(band); }
      else if (kind === 'fuse') { item = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.5, 0.22), new THREE.MeshStandardMaterial({ color: '#30343a', metalness: 0.5, roughness: 0.4 })); const cap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.26), new THREE.MeshBasicMaterial({ color: '#ffd23f' })); cap.position.y = 0.25; item.add(cap); }
      else { item = crateMesh('crate'); item.rotation.y = Math.random() * 6.28; item.userData.ground = true; }
      item.position.y = item.userData.ground ? 0 : 0.75; g.add(item);
      const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 40).rotateX(-Math.PI / 2), ring); r.position.y = 0.05; g.add(r);
      g.add(lootBeam(col, 6)); const ic = lootIcon(kind === 'crate' || !kind ? 'crate' : kind, col); ic.position.y = 2.2; ic.scale.setScalar(1.1); g.add(ic);
      g.position.set(x, y, z); scene.add(g);
      const icon = { x, z, c: col, r: 3.2, edge: true }; (G.mapIcons || (G.mapIcons = [])).push(icon);
      return { x, z, y, mesh: g, item, icon, got: false };
    });
  },
  // ================= bomb =================
  hostBomb(b) { this.bomb = b; Net.send('bomb', b); this.setBomb(b); },
  setBomb(b) {
    this.bomb = b;
    if (!this.bombItem) { this.bombItem = bombMesh(); this.bombItem.scale.setScalar(1.4); scene.add(this.bombItem); }
    this.bombItem.visible = b.st === 'item';
    if (b.st === 'item') { this.bombItem.position.set(b.x, groundY(b.x, b.z) + 0.6, b.z); this.bombMarker.set(b.x, b.z, 1.4, '#7dffb0'); }
    else this.bombMarker.hide();
    if (b.st === 'held') this.addChat('', `${this.nameOf(b.by)} has the mist bomb`, 'sys');
    // who wears it on their back
    if (!this.myBomb) { this.myBomb = bombMesh(); this.myBomb.position.set(0, 1.25, -0.28); this.myBomb.rotation.x = 0.15; }
    const holder = b.st === 'held' ? b.by : null;
    if (this.myBomb.parent) this.myBomb.parent.remove(this.myBomb);
    if (holder === Net.id) Player.human.body.add(this.myBomb);
    else if (holder && remotes[holder]) remotes[holder].h.body.add(this.myBomb);
  },
  carrying() { return this.bomb && this.bomb.st === 'held' && this.bomb.by === Net.id; },
  // ================= down, dua and revive =================
  goDown() {
    if (Outbreak.downed) return;
    if (Player.car) Player.leaveCar(); if (Player.rideCar) this.exitRide();
    // your guns and ammo are kept for when you're back up (they're only put away while you're down)
    const inv = {}; for (const [k, v] of Object.entries(Outbreak.inv)) inv[k] = { mag: v.mag, res: v.res };
    this.kept = { inv, cur: Outbreak.cur, fists: !Outbreak.cur };
    Outbreak.downed = true; G.downed = true; Fight.hp = 0; Outbreak.dropAll();
    if (this.carrying()) { Net.send('drop', { x: Player.pos.x, z: Player.pos.z }); if (Net.isHost()) this.hostBomb({ st: 'item', x: Player.pos.x, z: Player.pos.z }); }
    Player.human._down = null; // fall from standing
    document.getElementById('downed').classList.remove('hide');
    Sound.fail(); HUD.toast("You're down. A teammate can make dua for you at a prayer mat.", 'bad');
  },
  revive(x, z, by) {
    Outbreak.downed = false; G.downed = false; Fight.hp = 60;
    getUp(Player.human, Player.human.root); Player.human.root.position.y = 0;
    if (x !== undefined && !pointBlocked(x, z, 0.4)) Player.teleport(x, z, Player.heading);
    if (Truck.on && x !== undefined && Truck.pos && hyp(x, z, Truck.pos.x, Truck.pos.z) < 7) Truck.board(this.slot || 0);
    this.restoreKit();
    document.getElementById('downed').classList.add('hide');
    HUD.banner('BACK ON YOUR FEET', by ? `${by} made dua for you` : 'The crew regroups', false, 2600); Sound.chime();
  },
  restoreKit() {
    const k = this.kept; this.kept = null;
    if (k && Object.keys(k.inv).length) {
      for (const [g, v] of Object.entries(k.inv)) if (GUNS[g]) Outbreak.inv[g] = { mag: v.mag, res: v.res };
      if (k.cur && Outbreak.inv[k.cur]) { Outbreak.equip(k.cur); Outbreak.fistsByChoice = false; } else Outbreak.holster(true);
      // an empty gun still gets a magazine, so you're never back up with nothing
      const c = Outbreak.cur && Outbreak.inv[Outbreak.cur]; if (c && c.mag + c.res === 0) c.mag = GUNS[Outbreak.cur].mag;
    } else { Outbreak.give('pistol', 24); Outbreak.equip('pistol'); }
    Outbreak.updateWeaponHud();
  },
  reviveAll(m) {
    if (m.trk) { if (Outbreak.downed) this.revive(); Truck.board(this.slot || 0); Fight.hp = Math.max(Fight.hp, 70); if (!Outbreak.inv.pistol) Outbreak.give('pistol', 24); return; }
    if (Outbreak.downed) this.revive(m.x + Math.random() * 3, m.z + Math.random() * 3);
    else { Fight.hp = Math.max(Fight.hp, 60); }
    if (!Outbreak.inv.pistol) Outbreak.give('pistol', 24);
  },
  updatePrayer(dt) {
    G.praying = false;
    if (Outbreak.downed || Player.car || Player.rideCar || G.lock || G.cutCam) { this.prayT = 0; return; }
    const down = Object.values(remotes).filter((r) => r.tgt && r.tgt.dn);
    if (!down.length) { this.prayT = 0; return; }
    const { m, d } = Outbreak.nearestMat(Player.pos.x, Player.pos.z);
    if (!m || d > 1.9) { this.prayT = 0; return; }
    const who = down[0], name = this.nameOf(who.id);
    const holding = key('KeyE') || G.tbtn.use;
    if (!holding) { this.prayT = 0; HUD.prompt(`Hold E · Make dua for ${name}`); return; }
    this.prayT = (this.prayT || 0) + dt; G.praying = true;
    const p = Math.min(1, this.prayT / 5);
    HUD.prompt(`Making dua for ${name} · ${Math.round(p * 100)}%`);
    Player.heading = Math.atan2(m.x - Player.pos.x, m.z - Player.pos.z) + Math.PI; prayPose(Player.human, p);
    if (p >= 1) {
      this.prayT = 0; Sound.chime();
      Net.send('revive', { to: who.id, x: +(m.x + 1.4).toFixed(1), z: +(m.z + 0.8).toFixed(1) });
      this.addChat('', `You made dua for ${name}. They're back up!`, 'sys');
      who.tgt.dn = 0;
    }
  },
  // ================= riding as a passenger =================
  updateRideOffer() {
    if (Player.car || Player.rideCar || Outbreak.downed || G.lock || G.t < (this.rideCool || 0)) return false;
    const P = Player.pos;
    for (const r of Object.values(remotes)) {
      if (!r.car || !r.tgt || r.tgt.rd || r.car.bike) continue; // no passengers on bikes
      const c = r.car;
      if (hyp(c.pos.x, c.pos.z, P.x, P.z) > c.P.L / 2 + 2.2 || Math.abs(c.speed) >= 4) continue;
      const riders = Object.values(remotes).filter((o) => o.tgt && o.tgt.rd === r.id);
      const trunkUsed = new Set(riders.filter((o) => o.tgt.tk).map((o) => o.tgt.tk - 1)), inside = riders.filter((o) => !o.tgt.tk).length;
      const freeT = [0, 1].find((k) => !trunkUsed.has(k)), name = this.nameOf(r.id);
      const behind = (P.x - c.pos.x) * c.fx + (P.z - c.pos.z) * c.fz < -c.P.L * 0.32;
      if (behind && freeT !== undefined) {
        HUD.prompt(`E · Climb into ${name}'s trunk · strap in and shoot`);
        if (hit('KeyE')) this.enterTrunk(r, freeT);
      } else if (inside < CABIN.length) {
        HUD.prompt(`E · Ride with ${name}${freeT !== undefined ? ' · or walk round the back for the trunk' : ''}`);
        if (hit('KeyE')) { Player.rideCar = c; Player.rideId = r.id; Player.rideTrunk = 0; Player.rideSeat = CABIN[inside]; Player.vx = Player.vz = 0; Sound.blip && Sound.blip(); }
      } else HUD.prompt(freeT !== undefined ? `The seats are full · walk round the back to ride in ${name}'s trunk` : `${name}'s car is full (6/6)`);
      return true;
    }
    return false;
  },
  // climbing into the trunk is a short cutscene: in, turn round, sit, two clicks of the straps
  enterTrunk(r, seat) {
    Player.rideCar = r.car; Player.rideId = r.id; Player.rideTrunk = seat + 1; Player.rideSeat = null; Player.vx = Player.vz = 0;
    if (!this.straps) this.straps = makeStraps();
    Player.human.body.add(this.straps); this.straps.scale.setScalar(0.001);
    this.trunkK = 0;
    const car = r.car, cut = (this.trunkCut = { t: 0, skip: false }), cam = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, cut: false };
    const wasLock = G.lock; G.lock = true; HUD.letterbox(true);
    let clicks = 0;
    const local = (rx, y, fz) => new THREE.Vector3(car.pos.x + car.fz * rx + car.fx * fz, car.y + y, car.pos.z - car.fx * rx + car.fz * fz);
    const L = car.P.L / 2, sx = TRUNK_X[seat];
    const done = () => {
      this.trunkCut = null; this.trunkK = 1; this.straps.scale.setScalar(1);
      G.cutCam = null; HUD.letterbox(false); HUD.cutText(''); G.lock = wasLock;
      Player._trunkCar = null;
    };
    // one continuous camera move (no hard cuts): every shot is a target the camera glides toward
    const sm = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
    const tPos = new THREE.Vector3(), tLook = new THREE.Vector3();
    let started = false;
    G.waiters.push({
      fn: (dt) => {
        cut.t += dt; const t = cut.t;
        if (cut.skip || (t > 0.4 && hit('Space', 'Enter')) || !Player.rideCar) return true;
        let fovT;
        if (t < 1.9) { // climbing in: a slow push in from the side as he steps up and turns to sit
          const k = sm(t / 1.9);
          this.trunkK = k * 0.999;
          tPos.copy(local(sx * 2 + 3.2 - k * 0.6, 1.55 - k * 0.15, -L - 3.4 + k * 0.9)); tLook.copy(local(sx, 0.95 + k * 0.2, -L - 0.2)); fovT = 46;
          HUD.cutText('You climb onto the tailgate.');
        } else if (t < 3.9) { // the straps: they slide over the shoulders and click home
          this.trunkK = 1;
          const k = clamp((t - 2.0) / 1.1, 0, 1), over = k < 1 ? sm(k) * (1 + 0.08 * Math.sin(k * Math.PI)) : 1;
          this.straps.scale.setScalar(Math.max(0.001, over));
          if (t > 2.5 && clicks === 0) { clicks = 1; Sound.door(); Sound.tone(1900, 0.03, 'square', 0.07); }
          if (t > 3.0 && clicks === 1) { clicks = 2; Sound.tone(2100, 0.03, 'square', 0.07); Sound.tone(900, 0.05, 'square', 0.05, 0.04); }
          const c = sm((t - 1.9) / 2.0);
          tPos.copy(local(sx + 0.3 + (1 - c) * 0.8, 1.3, -L - 1.8 - (1 - c) * 0.6)); tLook.copy(local(sx, 1.15, -L - 0.3)); fovT = 38;
          HUD.cutText(clicks >= 2 ? 'Click. Click. Strapped in tight.' : 'Straps across the chest, a belt across the lap...');
        } else if (t < 5.3) { // rise up and back to the trunk view
          const k = sm((t - 3.9) / 1.4);
          tPos.lerpVectors(local(sx + 0.3, 1.3, -L - 1.8), local(0, 3.2, 0.6), k); tLook.lerpVectors(local(sx, 1.15, -L - 0.3), local(0, 1.2, -L - 8), k); fovT = 38 + k * 24;
          HUD.cutText('Nobody falls out tonight. Shoot anything that follows the car.');
        } else return true;
        if (!started) { started = true; cam.pos.copy(G.camera.position); cam.look.copy(tLook); cam.fov = G.camera.fov; }
        // glide, don't jump (fast enough to keep up with a car that is rolling)
        const r = 1 - Math.exp(-6 * dt);
        cam.pos.lerp(tPos, r); cam.look.lerp(tLook, r); cam.fov += (fovT - cam.fov) * r;
        G.cutCam = cam; return false;
      },
      res: done, rej: done,
    });
  },
  rideUpdate(dt) {
    const r = remotes[Player.rideId];
    if (!r || !r.car || r.car !== Player.rideCar || Outbreak.downed) { this.exitRide(); return; }
    if (Player.rideTrunk) {
      const c = r.car, i = Player.rideTrunk - 1, st = trunkSeat(c, i);
      Player.pos.set(st.x, c.y, st.z); Player.trunkY = st.y; Player.speed = 0;
      const face = Player.camYaw + Math.PI; Player.heading = face;
      Player.human.root.position.set(0, 0, 0); Player.human.root.rotation.set(0, 0, 0);
      seatPose(Player.human, Player.root, c, i, face, this.trunkK === undefined ? 1 : this.trunkK, G.armed);
      if (this.straps && this.straps.parent !== Player.human.body) Player.human.body.add(this.straps);
      if (!this.trunkCut) { HUD.prompt(Math.abs(c.speed) < 3 ? 'E · Unbuckle and climb out' : null); if (hit('KeyE') && Math.abs(c.speed) < 3 && !G.lock) this.exitRide(); }
      return;
    }
    const c = r.car, s = Player.rideSeat || CABIN[0], rx = c.fz, rz = -c.fx;
    Player.pos.set(c.pos.x + rx * s[0] + c.fx * s[1], c.y, c.pos.z + rz * s[0] + c.fz * s[1]);
    Player.root.position.copy(Player.pos); Player.speed = Math.abs(c.speed);
    HUD.prompt(Math.abs(c.speed) < 3 ? 'E · Get out' : null);
    if (hit('KeyE') && Math.abs(c.speed) < 3 && !G.lock) this.exitRide();
  },
  exitRide() {
    const c = Player.rideCar; Player.rideCar = null; Player.rideId = null;
    // the same E press must not climb straight back in
    G.pressed.KeyE = false; this.rideCool = G.t + 0.8;
    if (Player.rideTrunk) {
      Player.rideTrunk = 0; if (this.trunkCut) this.trunkCut.skip = true;
      if (this.straps && this.straps.parent) this.straps.parent.remove(this.straps);
      const h = Player.human; h.legL.rotation.x = h.legR.rotation.x = 0; h.body.rotation.x = 0; Player.root.rotation.x = 0;
      if (c) { const x = c.pos.x - c.fx * (c.P.L / 2 + 1.6), z = c.pos.z - c.fz * (c.P.L / 2 + 1.6); if (!pointBlocked(x, z, 0.4)) { Player.teleport(x, z, c.heading + Math.PI); return; } }
    }
    if (c) { const lx = Math.cos(c.heading), lz = -Math.sin(c.heading); let x = c.pos.x + lx * 2.2, z = c.pos.z + lz * 2.2; if (pointBlocked(x, z, 0.4)) { x = c.pos.x - lx * 2.2; z = c.pos.z - lz * 2.2; } Player.teleport(x, z, c.heading); }
  },
  // ================= every frame =================
  update(dt) {
    if (!G.cutCam && vo && vo.style.opacity !== "0") veinOverlay(0); // a skipped intro never leaves the veins on screen
    if (!this.active) return;
    Truck.update(dt);
    if (this.starter && this.starter.mapIcon) { const v = this.starter, ic = v.mapIcon; ic.x = v.pos.x; ic.z = v.pos.z; if (!G.mapIcons.includes(ic) && v.alive && !v.wreck) G.mapIcons.push(ic); if ((!v.alive || v.wreck) && G.mapIcons.includes(ic)) G.mapIcons.splice(G.mapIcons.indexOf(ic), 1); }
    this.sendState(dt);
    this.updateRemotes(dt);
    this.marker.update && this.marker.update(); this.bombMarker.update && this.bombMarker.update();
    for (const pm of this.pingMarkers) { if (pm.until && G.t > pm.until) { pm.hide(); pm.until = 0; } else if (pm.until) pm.update && pm.update(); }
    if (this.bombItem && this.bombItem.visible) this.bombItem.rotation.y += dt * 2;
    this.updateGates();
    if (this.mastLight) this.mastLight.visible = Math.sin(G.t * 4) > 0;
    if (this.cur && this.cur.items) for (const it of this.cur.items) if (!it.got && hyp(it.x, it.z, Player.pos.x, Player.pos.z) < 120) { if (!it.item.userData.ground) { it.item.rotation.y += dt * 1.5; it.item.position.y = 0.75 + Math.sin(G.t * 2.5 + it.x) * 0.08; } }
    this.updateChatInput();
    this.updateCrewPanel(dt);
    if (Outbreak.downed) lieDown(Player.human, Player.human.root, dt, 0, 0, 0, 0);
    let prompted = false;
    if (!G.cutCam) { this.updatePrayer(dt); prompted = G.praying || this.prayT > 0; if (!prompted) prompted = this.updateRideOffer(); }
    const c = this.cur; if (!c || c.done || c.failed) return;
    c.t += dt;
    const host = Net.isHost(), n = Net.list().length || 1, me = Player.car ? Player.car.pos : Player.pos;
    const alive = (Outbreak.downed ? 0 : 1) + Object.values(remotes).filter((r) => r.tgt && !r.tgt.dn).length;
    // the whole crew down
    if (host && !G.cutCam) { if (alive === 0) { c.allDown = (c.allDown || 0) + dt; if (c.allDown > 2) this.hostFail('The whole crew is down.'); } else c.allDown = 0; }
    // about to go down: most of the crew is down and everyone left is badly hurt. Muhammad comes back.
    if (host && !G.cutCam && this.sacOpen()) {
      const ups = [...(Outbreak.downed ? [] : [Fight.hp]), ...Object.values(remotes).filter((r) => r.tgt && !r.tgt.dn).map((r) => r.tgt.hp || 0)];
      const downs = n - ups.length, worst = ups.length && ups.every((h) => h <= (n === 1 ? 22 : 35)) && downs >= Math.floor(n / 2);
      c.low = worst ? (c.low || 0) + dt : 0;
      if (c.low > 1.2) this.hostSacrifice();
    }
    if (G.cutCam) return;
    const sendProg = (p) => { this.progT = (this.progT || 0) - dt; if (this.progT <= 0 || p.done) { this.progT = 0.4; Net.send('prog', { ...p, s: this.step }); } this.prog = p; };
    if (c.type === 'horde') {
      if (host) { const k = Outbreak.kills - c.k0; sendProg({ n: k, need: c.need }); if (k >= c.need) this.stepDone(); }
      const p = this.prog; HUD.setObjective(`${c.text} · ${p ? Math.min(p.n, p.need) : 0}/${c.need}`);
    } else if (c.type === 'reach') {
      const inside = hyp(me.x, me.z, c.mark.x, c.mark.z) < c.mark.r * (Player.car ? 1.6 : 1) && !Outbreak.downed && (c.mark.y === undefined || Math.abs(Player.pos.y - c.mark.y) < 1.8);
      if (inside && (!c.sentHere || c.t - c.sentHere > 2)) { c.sentHere = c.t || 0.01; Net.send('here', { s: this.step }); if (host) c.hereIds.add(Net.id); }
      if (host && c.hereIds.size > 0) this.stepDone();
      const up = c.mark.y > 1 ? Math.round((c.mark.y - Player.pos.y) / 4.2) : 0;
      HUD.setObjective(`${c.text} · ${Math.round(hyp(me.x, me.z, c.mark.x, c.mark.z))} m${up > 0 ? ` · ${up} floor${up > 1 ? 's' : ''} up` : ''}`);
    } else if (c.type === 'hold') {
      if (host) {
        const inZone = (p) => hyp(p.x, p.z, c.mark.x, c.mark.z) < c.mark.r;
        const any = (!Outbreak.downed && inZone(me)) || Object.values(remotes).some((r) => r.tgt && !r.tgt.dn && inZone(r.pos));
        if (any) c.held += dt;
        sendProg({ n: Math.floor(c.held), need: c.time, away: !any });
        if (c.held >= c.time) this.stepDone();
      }
      const p = this.prog, left = p ? Math.max(0, p.need - p.n) : c.time;
      HUD.setObjective(`${c.text} · ${left}s${p && p.away ? ' · get back to the gate!' : ''}`);
    } else if (c.type === 'clear') {
      if (host && c.need !== undefined && c.t > 1.5) { const left = Outbreak.leftIn(c.site); sendProg({ n: left, need: c.need }); if (left === 0) this.stepDone(); }
      const p = this.prog, left = p ? p.n : c.need || 0, q = SITE[c.site], inB = Interiors.siteAt(Player.pos.x, Player.pos.z) === q;
      if (inB) { this.marker.hide(); G.objective = null; } else if (c.mark) { this.marker.set(c.mark.x, c.mark.z, c.mark.r, '#ffd23f'); G.objective = c.mark; }
      const fl = inB ? ` · you are on floor ${Interiors.floorOf(q, Player.pos.y) + 1} of ${q.floors}` : ' · go inside';
      HUD.setObjective(`${c.text} · ${left} left${fl}`);
    } else if (c.type === 'truck') {
      if (host && Truck.arrived) { c.arrT = c.arrT || c.t; if (c.t - c.arrT > 2.5) this.stepDone(); }
      if (Player.cargo !== Truck && !Outbreak.downed && Truck.on && !Truck.arrived) Truck.board(this.slot || 0);
    } else if (c.type === 'boss') {
      HUD.setObjective(c.text);
    } else if (c.type === 'route') {
      const w = c.route[c.wi];
      if (w) {
        const d = hyp(me.x, me.z, w[0], w[1]);
        HUD.setObjective(`${c.text} · checkpoint ${c.wi + 1}/${c.route.length} · ${Math.round(d)} m`);
        if (d < c.r * (Player.car ? 1.6 : 1) && !Outbreak.downed && (c.sentWp !== c.wi || c.t - c.sentWpT > 2)) { c.sentWp = c.wi; c.sentWpT = c.t; if (host) this.hostWaypoint(); else Net.send('wp', { i: c.wi, s: this.step }); }
      }
    } else if (c.type === 'collect') {
      if (c.items && !Outbreak.downed && !Player.rideTrunk) c.items.forEach((it, k) => {
        if (it.got || c.sent === k + '@' + Math.floor(c.t) || hyp(it.x, it.z, me.x, me.z) > (Player.car ? 3.2 : 1.9) || Math.abs((it.y || 0) - (Player.car ? it.y || 0 : Player.pos.y)) > 1.7) return;
        c.sent = k + '@' + Math.floor(c.t);
        if (host) this.hostGot(k, Net.id); else Net.send('got', { k, s: this.step });
      });
      let near = null, nd = 1e9; if (c.items) for (const it of c.items) { if (it.got) continue; const d = hyp(it.x, it.z, me.x, me.z) + Math.abs((it.y || 0) - Player.pos.y) * 3; if (d < nd) { nd = d; near = it; } }
      G.objective = near ? { x: near.x, z: near.z } : null;
      const fl = near && near.y > 1 ? ` · floor ${Math.round((near.y - 0.25) / 4.2) + 1}` : '';
      HUD.setObjective(`${c.text} · ${c.got.size}/${c.items ? c.items.length : 0}${near ? ` · nearest ${Math.round(nd)} m${fl}` : ''}`);
    } else if (c.type === 'last') {
      if (host && c.t > c.time && this.sacOpen()) this.hostSacrifice();
      HUD.setObjective(this.sacDone ? c.text : `${c.text} · Muhammad is on his way`);
    } else if (c.type === 'carry') {
      const b = this.bomb;
      if (b && b.st === 'item' && !Outbreak.downed && !Player.car && !Player.rideCar && hyp(Player.pos.x, Player.pos.z, b.x, b.z) < 1.8) {
        if (!prompted) HUD.prompt('E · Pick up the mist bomb');
        if (hit('KeyE')) { if (host) this.hostBomb({ st: 'held', by: Net.id }); else Net.send('take', {}); }
      }
      if (host && b && b.st === 'held') {
        const hp = b.by === Net.id ? me : remotes[b.by] && remotes[b.by].pos;
        if (hp && hyp(hp.x, hp.z, c.mark.x, c.mark.z) < c.mark.r) this.stepDone();
      }
      const who = b && b.st === 'held' ? (b.by === Net.id ? 'You have the bomb' : `${this.nameOf(b.by)} has the bomb`) : 'The bomb is on the ground';
      HUD.setObjective(`${c.text} · ${who}`);
      G.objective = b && b.st === 'item' ? { x: b.x, z: b.z } : c.mark;
    } else if (c.type === 'arm') {
      const near = !Outbreak.downed && !Player.car && hyp(Player.pos.x, Player.pos.z, c.mark.x, c.mark.z) < c.mark.r;
      if (near && (key('KeyE') || G.tbtn.use) && !G.lock) {
        c.arm = Math.min(1, c.arm + dt / c.time); G.praying = false; HUD.prompt(`Arming the mist bomb · ${Math.round(c.arm * 100)}%`);
        Player.human.armL.rotation.x = Player.human.armR.rotation.x = -1.1; Player.human.body.rotation.x = 0.5;
        if (c.arm >= 1 && !c.sentArm) { c.sentArm = true; if (host) this.stepDone(); else Net.send('armed', { s: this.step }); }
      } else if (near && !prompted) HUD.prompt('Hold E · Arm the mist bomb');
      const others = Object.values(remotes).filter((r) => r.tgt && r.tgt.ar > 0).map((r) => `${this.nameOf(r.id)} ${Math.round(r.tgt.ar * 100)}%`);
      HUD.setObjective(`${c.text}${c.arm > 0 ? ` · you ${Math.round(c.arm * 100)}%` : ''}${others.length ? ' · ' + others.join(', ') : ''}`);
    }
  },
  sendState(dt) {
    this.sendT -= dt; if (this.sendT > 0) return; this.sendT = 0.1;
    const Pl = Player, c = Pl.car, j = Pl.plane, src = j ? j.pos : c ? c.pos : Pl.pos, m = { x: +src.x.toFixed(2), y: +(j || c ? 0 : Pl.pos.y).toFixed(2), z: +src.z.toFixed(2), h: +Pl.heading.toFixed(3), sp: +Pl.speed.toFixed(1), jy: +Pl.jy.toFixed(2), mv: Fight.move ? Fight.move.type : Fight.roll ? 'roll' : '' };
    // every car a player drives gets a shared id, so all screens move the same car (not a look-alike nearby)
    if (c && !c.netId) c.netId = Net.id + '.' + (this.carN = (this.carN || 0) + 1);
    if (c) m.c = { id: c.netId, ty: c.type, co: c.color, h: +c.heading.toFixed(3), s: +c.speed.toFixed(1), w: c.wreck ? 1 : 0, hp: Math.round(c.hp), f: c.fuel !== undefined ? +c.fuel.toFixed(1) : undefined };
    if (j) m.j = { y: +j.yaw.toFixed(3), p: +j.pitch.toFixed(3), r: +j.roll.toFixed(3), py: +j.pos.y.toFixed(1) };
    m.hp = Math.max(0, Math.round(Fight.hp)); if (Outbreak.downed) m.dn = 1;
    if (G.armed && Outbreak.cur) m.wp = Outbreak.cur;
    if (Pl.rideCar) { m.rd = Pl.rideId; if (Pl.rideTrunk) m.tk = Pl.rideTrunk; }
    if (G.cutCam) m.ct = 1;
    if (Pl.cargo && Pl.cargoUV) m.cg = [+Pl.cargoUV.u.toFixed(2), +Pl.cargoUV.v.toFixed(2)];
    if (G.praying) m.pr = +Math.min(1, (this.prayT || 0) / 5).toFixed(2);
    if (this.cur && this.cur.arm > 0 && !this.cur.done) m.ar = +this.cur.arm.toFixed(2);
    Net.send('s', m);
  },
  updateRemotes(dt) {
    const cam = G.camera, v = this._v || (this._v = new THREE.Vector3()), W = innerWidth, H = innerHeight;
    for (const id of Object.keys(remotes)) if (!Net.players[id]) dropRemote(id);
    G.crewDots = Object.values(remotes).filter((r) => r.tgt).map((r) => r.pos);
    for (const r of Object.values(remotes)) {
      const m = r.tgt; if (!m) continue;
      // a teammate changed skin: rebuild their model
      const pl = Net.players[r.id];
      if (pl && pl.look && pl.look !== r.look && LOOKS[pl.look]) {
        const old = r.h; scene.remove(old.root); old.root.traverse((o) => { if (o.isMesh && !o.geometry.userData.shared) o.geometry.dispose(); });
        r.h = makeHuman(LOOKS[pl.look]); scene.add(r.h.root); r.look = pl.look; r.gun = null; r.gunKind = '';
        if (this.myBomb && this.bomb && this.bomb.st === 'held' && this.bomb.by === r.id) this.setBomb(this.bomb);
      }
      const first = r.pos.lengthSq() === 0;
      r.pos.set(first ? m.x : damp(r.pos.x, m.x, 12, dt), first ? m.y : damp(r.pos.y, m.y, 12, dt), first ? m.z : damp(r.pos.z, m.z, 12, dt));
      if (m.cg && Truck.on && Truck.pos) { const w = Truck.world(m.cg[0], m.cg[1]); r.pos.set(w.x, Truck.y + 1.05, w.z); }
      // car
      const key = m.c ? m.c.id || m.c.ty + m.c.co : '';
      if (key !== r.carKey) {
        // they got out: the car stays where they left it, unlocked for the whole crew
        if (r.car) { const cv = r.car; cv.remote = false; cv.story = false; cv.kind = 'parked'; cv.unlocked = true; cv.speed = cv.vx = cv.vz = 0; r.car = null; }
        if (m.c) {
          // the same car on every screen, found by its shared id. Never take over the car we are in ourselves.
          let same = m.c.id ? G.vehicles.find((v) => v.netId === m.c.id && v.alive) : null;
          if (same && (same === Player.car || same === Player.rideCar)) same = null;
          if (same && same.kind === 'racer' && same.remote) same = null; // someone else already has it on our screen
          r.car = same || new Vehicle(m.c.ty, m.c.co);
          if (!same) { r.car.netId = m.c.id; r.car.place(m.x, m.z, m.c.h); }
          r.car.kind = 'racer'; r.car.story = true; r.car.remote = true; r.car.ai = null;
        }
        r.carKey = key;
      }
      if (r.car && m.c && m.c.hp !== undefined) { r.car.hp = Math.min(r.car.hp, m.c.hp); if (m.c.f !== undefined) r.car.fuel = m.c.f; }
      if (r.car) { const cv = r.car; cv.pos.x = r.pos.x; cv.pos.z = r.pos.z; cv.heading = dampAngle(cv.heading, m.c.h, 12, dt); cv.speed = m.c.s; cv.vx = Math.sin(cv.heading) * m.c.s; cv.vz = Math.cos(cv.heading) * m.c.s; cv.sync(dt); }
      // someone is driving Muhammad's van: our parked copy goes away
      if (m.c && m.c.co === VAN_COL && this.van && Player.car !== this.van) { this.van.remove(); this.van = null; }
      // jet
      if (m.j && !r.jet) { r.jet = buildJet(); scene.add(r.jet.g); }
      if (!m.j && r.jet) { scene.remove(r.jet.g); r.jet = null; }
      if (r.jet) { const g = r.jet.g; g.position.set(r.pos.x, m.j.py, r.pos.z); g.rotation.order = 'YXZ'; g.rotation.set(-m.j.p, m.j.y, -m.j.r); }
      // their gun
      const wk = m.wp && !m.dn ? m.wp : '';
      if (wk !== r.gunKind) {
        disarm(r.h); r.gun = null; r.gunKind = wk;
        if (wk) { r.gun = Outbreak.gunFor(wk); arm(r.h, r.gun); }
      }
      // body
      const tCar = m.rd && m.tk ? (m.rd === Net.id ? Player.car : remotes[m.rd] && remotes[m.rd].car) : null;
      r.h.root.visible = !m.c && !m.j && (!m.rd || !!tCar);
      if (tCar) {
        // strapped into someone's trunk
        seatPose(r.h, r.h.root, tCar, m.tk - 1, m.h, 1, !!wk);
        if (!r.straps) { r.straps = makeStraps(); }
        if (r.straps.parent !== r.h.body) r.h.body.add(r.straps);
      } else if (r.straps && r.straps.parent) { r.straps.parent.remove(r.straps); r.h.legL.rotation.x = r.h.legR.rotation.x = 0; }
      if (r.h.root.visible && !tCar) {
        r.heading = dampAngle(r.heading, m.h, 14, dt);
        r.h.aimWant = m.sp > 4.2 ? 0 : 1; r.h.aimPitch = 0.05;
        r.h.anim(m.jy > 0 || m.dn ? 0 : m.sp, dt);
        if (m.dn) lieDown(r.h, r.h.root, dt, r.pos.x, r.pos.y, r.pos.z, r.heading);
        else { if (r.h._down) getUp(r.h, r.h.root); r.h.root.position.set(r.pos.x, r.pos.y + (m.jy || 0), r.pos.z); r.h.root.rotation.y = r.heading; r.h.root.rotation.x = 0; }
        if (r.h.body.position.y < -0.2) r.h.body.position.y = 0;
        if (m.pr) prayPose(r.h, m.pr);
        else if (m.mv === 'jab' || m.mv === 'cross' || m.mv === 'upper') { r.h.armR.rotation.x = -1.6; r.h.armL.rotation.x = -0.9; }
        else if (m.mv === 'kick' || m.mv === 'flykick') r.h.legR.rotation.x = -1.4;
        else if (m.mv === 'roll') r.h.body.rotation.x = (G.t * 12) % (Math.PI * 2);
        else if (Math.abs(r.h.body.rotation.x) > 0.5) r.h.body.rotation.x = 0;
      }
      // name tag (with health, or DOWN)
      const p = Net.players[r.id] || {}; const ty = (m.j ? m.j.py + 5 : r.pos.y + (m.c || m.rd ? 2.6 : m.dn ? 1 : 2.3));
      v.set(r.pos.x, ty, r.pos.z).project(cam);
      const vis = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      r.bubT = Math.max(0, (r.bubT || 0) - dt);
      r.tag.style.display = vis && !(r.bubT > 0) ? '' : 'none';
      if (vis) { r.tag.style.left = ((v.x + 1) / 2 * W).toFixed(0) + 'px'; r.tag.style.top = ((1 - v.y) / 2 * H).toFixed(0) + 'px'; }
      const label = (p.name || '?') + (p.id === Net.hostId() ? ' ★' : '') + (m.dn ? ' · DOWN' : m.hp !== undefined ? ` · ${m.hp}` : '');
      if (r.tag.textContent !== label) { r.tag.textContent = label; r.tag.classList.toggle('dn', !!m.dn); }
    }
  },
  // tailgates drop open on any car with someone in the trunk
  updateGates() {
    const on = new Set();
    for (const r of Object.values(remotes)) {
      const t = r.tgt; if (!t || !t.rd || !t.tk) continue;
      const car = t.rd === Net.id ? Player.car : remotes[t.rd] && remotes[t.rd].car; if (car) on.add(car);
    }
    if (Player.rideTrunk && Player.rideCar) on.add(Player.rideCar);
    for (const v of G.vehicles) if (v.gate || on.has(v)) setGate(v, on.has(v));
  },
  onPlayersChanged() {
    if (!this.active) return;
    const wasHost = this._wasHost, nowHost = Net.isHost();
    if (nowHost && !wasHost) { this.addChat('', 'You are now the host.', 'sys'); Outbreak.clearEnts(); this.runStep(Math.max(0, this.step), { noCut: true }); }
    this._wasHost = nowHost;
    const ids = Net.list().map((p) => p.id), seen = this.seen || (this.seen = new Set(ids));
    for (const id of ids) if (!seen.has(id)) {
      seen.add(id); this.addChat('', `${this.nameOf(id)} joined the crew`, 'sys');
      if (nowHost) { Net.send('start', { to: id, slot: ids.indexOf(id) }); setTimeout(() => {
          if (this.lastObj) Net.send('obj', { ...this.lastObj, force: false, sac: this.sacDone ? 1 : 0, el: Math.round(this.playSecs()) });
          if (this.bomb) Net.send('bomb', this.bomb);
          const c = this.cur; if (c && !c.done) setTimeout(() => { if (c.route) Net.send('prog', { wi: c.wi, s: this.step }); if (c.items) Net.send('prog', { got: [...c.got], s: this.step }); }, 600);
        }, 2500); }
    }
    for (const id of [...seen]) if (!ids.includes(id)) { seen.delete(id); this.addChat('', 'A crewmate left', 'sys'); if (nowHost && this.bomb && this.bomb.by === id) { const r = remotes[id]; this.hostBomb({ st: 'item', x: r ? r.pos.x : PL.boss.x, z: r ? r.pos.z : PL.boss.z }); } }
  },
  // ---- crew radio ----
  async radio(lines) {
    if (!lines || !lines.length) return;
    const tok = (this.radioTok = {}), el = HUD.el;
    HUD.ph = null; el.phName.textContent = 'Crew radio'; el.phSub.textContent = 'Channel 7';
    el.phone.classList.remove('decl'); el.phone.classList.remove('hide');
    Sound.tone(1300, 0.06, 'square', 0.03); Sound.tone(1700, 0.06, 'square', 0.03, 0.07);
    for (const [sp, text] of lines) {
      if (this.radioTok !== tok) return;
      el.subs.textContent = '';
      if (sp) { const b = document.createElement('b'); b.textContent = sp + ': '; el.subs.appendChild(b); }
      el.subs.appendChild(document.createTextNode(text));
      // the recorded Kokoro line, through the radio's speaker; the subtitle waits for it
      if (Voice.has(sp, text)) { const t0 = performance.now(); await Voice.play(sp, text, { phone: true }); if (this.radioTok !== tok) return; await sleep(Math.max(350, 900 - (performance.now() - t0))); }
      else await sleep(lineMs(text));
    }
    if (this.radioTok === tok) { el.phone.classList.add('hide'); el.subs.textContent = ''; }
  },
  // ---- crew panel ----
  updateCrewPanel(dt) {
    this.panelT = (this.panelT || 0) - dt; if (this.panelT > 0) return; this.panelT = 0.4;
    const me = Player.car ? Player.car.pos : Player.pos, rows = Net.list().map((p) => {
      const r = remotes[p.id], mine = p.id === Net.id, t = r && r.tgt;
      const hp = mine ? Math.round(Fight.hp) : t ? t.hp : null, dn = mine ? Outbreak.downed : t && t.dn;
      const rp = r && (r.car ? r.car.pos : r.pos), what = dn ? 'DOWN' : mine ? 'you' : t ? (t.rd ? 'riding' : t.c ? 'driving' : 'on foot') + ` · ${Math.round(hyp(rp.x, rp.z, me.x, me.z))} m` : 'connecting…';
      return `<div class="cr${dn ? ' dn' : ''}"><i style="background:${lookColor(p.look)}"></i><b>${esc(p.name)}${p.id === Net.hostId() ? ' ★' : ''}</b><span>${what}</span>${hp !== null && !dn ? `<em><u style="width:${hp}%"></u></em>` : ''}</div>`;
    }).join('');
    if (rows !== this._rows) { this._rows = rows; this.crewPanel.innerHTML = rows; }
  },
  // ---- chat, quick messages and pings ----
  addChat(name, text, cls = '') {
    const box = document.getElementById('chatLog'); if (!box) return;
    const d = document.createElement('div'); d.className = 'cm ' + cls;
    if (name) { const b = document.createElement('b'); b.textContent = name + ': '; d.appendChild(b); }
    d.appendChild(document.createTextNode(text)); box.appendChild(d);
    while (box.children.length > 8) box.firstChild.remove();
    setTimeout(() => d.classList.add('old'), 12000);
    if (cls !== 'sys') Sound.tone(1100, 0.05, 'triangle', 0.04);
  },
  say(text, quick) {
    text = cleanText(text); if (!text) return;
    if (G.t - this.lastSay < 0.7) return; this.lastSay = G.t;
    Net.send('chat', { text, quick: !!quick }); this.addChat(Net.name, text, quick ? 'quick' : 'me');
  },
  updateChatInput() {
    if (this.typing) return;
    if (G.mode !== 'play' || G.paused || G.cutCam) return;
    if (hit('KeyT', 'Enter') && !G.lock) { this.openChat(); return; }
    if (hit('KeyX') && !G.lock) this.pingAhead();
  },
  openChat() {
    const inp = document.getElementById('chatIn');
    this.typing = true; G.typing = true; G.keys = {};
    if (document.pointerLockElement) document.exitPointerLock();
    document.getElementById('chatRow').classList.remove('hide'); document.getElementById('chatBox').classList.add('open');
    inp.value = ''; setTimeout(() => inp.focus(), 0);
  },
  closeChat(send) {
    const inp = document.getElementById('chatIn');
    const pm = send && /^\s*\/ping\s+(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)\s*$/i.exec(inp.value);
    if (pm) { this.pingAt(+pm[1], +pm[2]); inp.value = ''; } else if (send) this.say(inp.value);
    this.typing = false; inp.blur();
    document.getElementById('chatRow').classList.add('hide'); document.getElementById('chatBox').classList.remove('open');
    document.getElementById('c').focus(); G.lockPointer && G.lockPointer();
    setTimeout(() => { G.typing = false; }, 250);
  },
  pingAhead() {
    const cam = G.camera, d = new THREE.Vector3(); cam.getWorldDirection(d);
    let x, z;
    if (d.y < -0.02) { const t = Math.min(250, cam.position.y / -d.y); x = cam.position.x + d.x * t; z = cam.position.z + d.z * t; }
    else { x = cam.position.x + d.x * 120; z = cam.position.z + d.z * 120; }
    this.pingAt(x, z);
  },
  // ping any spot (from the big map, or typed as /ping x z in chat)
  pingAt(x, z) {
    x = clamp(x, -1100, 1100); z = clamp(z, -1100, 1100);
    Net.send('ping', { x: +x.toFixed(1), z: +z.toFixed(1) }); this.showPing(x, z, Net.name);
  },
  showPing(x, z, who) {
    const pm = this.pingMarkers[this.pingI = ((this.pingI || 0) + 1) % this.pingMarkers.length];
    pm.set(x, z, 2.2, '#3fd8ff'); pm.until = G.t + 8;
    G.mapPings = (G.mapPings || []).filter((p) => G.t < p.until); G.mapPings.push({ x, z, who, until: G.t + 12 });
    this.addChat('', `${who} pinged the map at X ${Math.round(x)} · Z ${Math.round(z)} (${Math.round(hyp(x, z, Player.pos.x, Player.pos.z))} m away)`, 'sys'); Sound.tone(1500, 0.12, 'sine', 0.05); Sound.tone(1900, 0.12, 'sine', 0.05, 0.1);
  },
  // ---- the end ----
  playSecs() { return Net.isHost() || !this.elAt ? (Date.now() - this.startT) / 1000 : this.elBase + (Date.now() - this.elAt) / 1000; },
  // write this run to the save list on this computer (auto: at every new objective; otherwise from the pause menu)
  saveRun(auto, status) {
    if (!this.runId || this.step < 0) return null;
    const old = Runs.get(this.runId) || {}, hid = Net.hostId(), st = STEPS[Math.max(0, Math.min(STEPS.length - 1, this.step))];
    // everyone who has ever played this run with you, newest first
    const crew = Net.list().map((p) => ({ name: p.name, look: p.look, host: p.id === hid, me: p.id === Net.id }));
    if (!crew.some((c) => c.me)) crew.unshift({ name: Net.name, look: Net.look, host: !crew.length, me: true });
    for (const c of old.crew || []) if (!crew.some((x) => x.name === c.name)) crew.push({ ...c, host: false, me: false, away: true });
    const me = Player.pos, out = !Interiors.siteAt(me.x, me.z) && !Player.cargo && !Player.car;
    const at = (Net.isHost() && this.lastSafe ? [+this.lastSafe.x.toFixed(1), +this.lastSafe.z.toFixed(1)] : this.runAt) || (out ? [+me.x.toFixed(1), +me.z.toFixed(1)] : old.at || null);
    const inv = {}; for (const [k, v] of Object.entries(Outbreak.inv)) inv[k] = { mag: v.mag, res: v.res };
    const run = {
      id: this.runId, created: old.created || Date.now(), updated: Date.now(), status: status || 'saved',
      step: status === 'finished' ? STEPS.length : this.step, total: STEPS.length, ch: status === 'finished' ? 9 : st.ch, title: status === 'finished' ? 'The city is cured' : st.title,
      secs: Math.round(this.playSecs()), crew, hostName: (crew.find((c) => c.host) || {}).name || Net.name, code: Net.code, sac: this.sacDone ? 1 : 0, at,
      kit: { inv, nades: Outbreak.nades, bat: !!Outbreak.bat }, saves: (old.saves || 0) + (auto ? 0 : 1),
    };
    Runs.put(run);
    if (!G.cutCam && HUD.saved) HUD.saved(auto);
    if (!auto) HUD.toast(`Progress saved · Chapter ${run.ch}, ${run.title}. Find it under Runs on the Crew Online screen.`, 'good');
    return run;
  },
  finish(secs) {
    this.saveRun(true, 'finished');
    this.marker.hide(); G.objective = null; this.cur = null; Outbreak.setDirector(null); HUD.setObjective(''); HUD.setTimer(null);
    const names = Net.list().map((p) => p.name);
    const mm = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const el = document.getElementById('crewEnd'); el.classList.remove('hide');
    document.getElementById('ceTime').textContent = mm;
    document.getElementById('ceCrew').textContent = names.join(' · ');
    if (document.pointerLockElement) document.exitPointerLock();
    G.lock = true;
    G.onCrewEnd && G.onCrewEnd({ names, secs, host: Net.isHost() });
  },
};
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export function lookColor(k) { const L = LOOKS[k] || {}; return L.jacket || L.hood || L.top || '#888'; }
export { esc };
