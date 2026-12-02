# Crimson Coast Grand Prix

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/alprasta/makefun-racing-game-20261202/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/alprasta/makefun-racing-game-20261202/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

A complete top-down 2D racing game that runs offline in a desktop browser
from its own files — no network requests, no external assets. Race 7 AI
rivals around a coastal cliff circuit: a long straight beside the sea, a
hairpin, S-curves and a last corner that decides the race.

Built for [make.fun's racing game bounty](https://make.fun/bounty/best-racing-game-20261202-2000) — $100 in USDC.

## The race

- **8 cars, 3 laps.** You start at the back of the grid (P8) and fight
  through the field. Position, lap times and best lap are tracked live.
- **A track you can recognise from one screenshot.** The Crimson Coast
  circuit: sea and cliffs along the top straight, kerbed corners,
  grandstands by the start/finish line, trees and run-off all around.
- **Corners that reward braking early.** Full speed will not make the
  S-curves or the hairpin — brake, turn in, and power out.
- **Handbrake drift.** Hold Space through a corner to break the rear loose:
  drift smoke, tyre screech sparks and a DRIFT! callout, at the cost of speed.
- **Off-track slowdown.** Run wide onto grass or gravel and the car bogs
  down to a crawl until you get back on the asphalt.
- **A start that feels like a start.** 3-2-1 lights, engine note rising
  with speed (generated WebAudio — no audio files), and a results table
  with every driver's best lap when you cross the line on lap 3.
- **Minimap** of the whole circuit with every car's position, live.

## Controls

| Key | Action |
| --- | --- |
| ↑ / W | Accelerate |
| ↓ / S | Brake |
| ← → / A D | Steer |
| Space | Handbrake (drift) |
| Enter | Start race / race again |
| Esc | Pause / resume |
| R | Restart race |
| T | Respawn on track |
| M | Mute |

Menus (title, pause, results) are clickable with the mouse.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 — or just open `game/index.html` directly.

## Files

- `game/index.html` — the page (canvas + script tags, nothing else)
- `game/track.js` — the circuit: Catmull-Rom centreline, curvature,
  off-track tests, scenery (sea, cliff, stands, trees)
- `game/cars.js` — car physics (grip, drift, off-track) and the AI drivers
- `game/audio.js` — generated WebAudio engine hum, skid noise, beeps
- `game/game.js` — race states, camera, particles, HUD, minimap, menus
- `main.ts` — hands the entry in: copies `game/` + `screenshots/` to
  `/output` and writes `dossier.json` (see `MAKEFUN_OUTPUT_DIR` to run it
  locally)

## Screenshots

Staged renders of the game's own code (`?shot=title|race|battle|finish`):

1. Title screen over the start grid
2. Mid-race in the S-curves, lap 2
3. Nose-to-tail through the hairpin, drifting
4. Results table after lap 3

## License

MIT — see [LICENSE](LICENSE). Original game, art, names and sounds;
no commercial game was copied.
