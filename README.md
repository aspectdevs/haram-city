# Haram City

A 3D open-world story game that runs in the browser. No install, no build step.

**Play:** https://aspectdevs.github.io/haram-city/

Yusuf Paracha is the most honest young man in the Old Quarter. He prays on time, runs deliveries for his mother's grocery and has never told a lie. Then an old friend rolls up in a red sports car and offers him five hundred dollars to drop off one package. Just this once.

Over seven chapters Yusuf slides from halal to haram: a shady delivery that turns out to be drugs, a street race, lying to his mother, stealing a car, a Velvet shipment and a car chase for a mob boss, collecting debts. A soul meter tracks how far he has fallen, and the city's colours drain and turn red as it climbs. The last chapter ends in a choice, with two endings.

## Features

- A big procedural city: 18 × 18 blocks (about 1.5 km across). The Old Quarter, downtown, a neon casino strip and the docks sit in the middle, surrounded by the Hills, West Towers, Palm Gardens, the Westside, the South End and the Yards, all ringed by desert and mountains
- Walk, run and drive. Arcade car handling with drifting, a chase camera and eight vehicle types
- Traffic that follows the roads, pedestrians, parked cars you can steal (once Yusuf has fallen far enough) and a police wanted system
- Day-to-night lighting: noon, sunset, night and a rainy midnight, with lit windows, street lamps, neon and bloom
- Seven chapters and ten missions, voiced through dialogue, phone calls and choices, plus a free-roam mode with lost wallets to find (return them or keep the cash)
- Minimap, full city map, autosave, and touch controls for phones
- All sound is synthesised in the browser, with no audio files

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
