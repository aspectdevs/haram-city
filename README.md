# Haram City

A 3D open-world story game that runs in the browser. No install, no build step.

**Play:** https://aspectdevs.github.io/haram-city/

**Trailers:** [watch the 1-minute trailer](https://aspectdevs.github.io/haram-city/trailer.mp4) · [Velvet Outbreak co-op trailer (30 s)](https://aspectdevs.github.io/haram-city/coop-trailer.mp4) (made with in-game footage, plus AI shots, voices and music from Higgsfield)

Yusuf Paracha is the most honest young man in the Old Quarter. He prays on time, runs deliveries for his mother's grocery and has never told a lie. Then an old friend rolls up in a red sports car and offers him five hundred dollars to drop off one package. Just this once.

Over seven chapters Yusuf slides from halal to haram: a shady delivery that turns out to be drugs, a street race, lying to his mother, stealing a car, a Velvet shipment and a car chase for a mob boss, collecting debts. A soul meter tracks how far he has fallen, and the city's colours drain and turn red as it climbs. The last chapter ends in a choice, with two endings.

## Features

- A big procedural city: 18 × 18 blocks (about 1.5 km across). The Old Quarter, downtown, a neon casino strip and the docks sit in the middle, surrounded by the Hills, West Towers, Palm Gardens, the Westside, the South End and the Yards, all ringed by desert and mountains
- Walk, run and drive. Arcade car handling with drifting, a chase camera and eight vehicle types
- Cars with see-through tinted glass, roof pillars, seats, a dashboard and a steering wheel, and a driver you can see at the wheel. The driver's door swings open when you get in, get out or drag someone out
- Crash damage that builds up: panels dent where you hit, glass cracks, lights break, the engine smokes and then catches fire. Get out in time, because a burning car explodes, flips, throws its wheels and sets off cars nearby
- Jointed characters with bending knees and elbows and a smooth walk-to-run gait, on streets with worn asphalt, paving, kerbs, weathered buildings and leafy trees
- Busy traffic that follows the roads, and pedestrians you can fight: motion-captured punches, kicks, blocks and dodge rolls
- Carjacking with an animation: Yusuf pulls the driver out onto the road, or smashes the window of a parked car, then drives off
- A haram level instead of plain wanted stars, from SUS up to RAYYAN MODE. Police respond after a delay, one car with a cop or two at one star, more cars and drawn guns higher up. They search where you were last seen and check nearby hiding spots, so breaking line of sight, switching cars or hiding gets you away. Pull into a covered parking bay and sit still, or climb into a dumpster on foot (both show on the minimap while you're wanted); a cop has to come right up to the spot to find you. The haram level climbs fast at first and slows as it rises, so maxing it out takes real commitment
- Cops pull over, get out and chase on foot: cuffs at one star, pistols from two
- A police scanner that calls out your car in a few words (colour, model, one thing that stands out) without talking over everything
- Walk-in stores: Quick Mart, Gold Souq jewellers and Phone Plus. Buy things the halal way, or shoplift, rob the till and smash the cases
- Carjacking with a smashed window and the driver dragged out
- Four radio stations, all generated live: Hits 101.7 (pop), Noor FM (nasheeds with voice and daf), Salah 99.1 (calm reflection with dhikr on screen) and Velvet FM (Strip beats). Press R while driving
- Day-to-night lighting: noon, sunset, night and a rainy midnight, with lit windows, street lamps, neon and bloom
- Seven chapters and ten missions with fights, foot chases, car chases, a tail job and timed runs, voiced through dialogue, phone calls and choices, plus a free-roam mode with lost wallets to find (return them or keep the cash)
- The first mission teaches the controls inside the story: walking, driving, the camera, and fighting to protect a neighbour
- First-person driving from the driver's seat (Tab), with a dashboard and hands on the wheel
- Thobes and abayas that move with the legs instead of letting them poke through
- Minimap, full city map, autosave, and touch controls for phones
- Title-screen music: a slow night-drive groove in a Hijaz scale, with hand drums and an oud-like melody
- Short, punchy dialogue, and every line is voice-acted (Kokoro TTS with misaki pronunciation and South Asian voices), phone calls come through a phone speaker, and the police dispatcher talks over a crackly radio. Voices have their own volume slider
- Music and sound effects are synthesised in the browser

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrows | Walk or drive |
| Mouse | Look around (click the game to capture the mouse) |
| Shift | Run |
| Space | Handbrake |
| E | Talk, interact, get in or out of a car |
| C | Call your car to you |
| H | Horn |
| F / click | Punch (tap twice for a combo) |
| V | Kick |
| B / right mouse | Block |
| Q | Dodge roll |
| Tab | Change camera; in a car this includes first-person from the driver's seat |
| M | City map |
| Esc / P | Pause menu (graphics and sound settings, restart mission) |

On a phone: a joystick on the left, drag on the right to look, and buttons for E, run/brake and the menu.

If the game runs slowly it switches itself to low graphics. You can change this in the pause menu.

## Run it locally

The game uses ES modules, so serve the folder instead of opening the file directly:

```
python -m http.server 8000
```

Then open http://localhost:8000.

Built with [three.js](https://threejs.org/), loaded from a CDN.

People use the rigged characters and motion-captured animations from Quaternius's [Universal Base Characters](https://quaternius.itch.io/universal-base-characters) and [Universal Animation Library](https://quaternius.itch.io/universal-animation-library) (both CC0), packed into `models/`.
