# APEX VELOCITY

A browser hypercar racing game built around the **Yangwang U9 Xtreme** — the world's fastest production car, officially recorded at **503.17 km/h (312.65 mph)** on 1 November 2026 on the E11 highway in Abu Dhabi (driver Marc Basseng, FIA-recognised).

Everything is procedural: the car mesh, tracks, skies, lighting, textures and sound are generated at runtime with Three.js and the Web Audio API. No network connection is needed once the game is built.

![Four circuits](src/assets/thumbs/desert.jpg)

## Play it

**Easiest:** double-click `START_GAME.bat` (or open `dist\index.html` directly in Chrome, Edge or Firefox). The whole game is a single self-contained HTML file.

If you want to run it from source:

```bash
npm install
npm run dev      # local dev server with hot reload
npm run build    # rebuilds the single-file game into dist\index.html
```

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Accelerate | `W` / `↑` | RT (axis 7) | GAS |
| Brake / reverse | `S` / `↓` | LT (axis 6) | BRAKE |
| Steer | `A` / `D` or `←` / `→` | Left stick / D-pad | ◀ ▶ |
| Xtreme Boost | `Shift` | RB / LB | XTREME |
| Drift / handbrake | `Space` | A / B | DRIFT |
| Camera (Chase / Close / Hood) | `C` | Y | — |
| Reset to track | `R` | — | — |
| Pause | `P` / `Esc` | Start | — |
| Mute sound | `M` | — | — |
| Start race / confirm | `Enter` or `Space` | Start | START RACE |

In the menu you can drag the car to rotate it, pick one of six hero paints, and choose a circuit. Hold **Shift** to release all 3,019 PS: boost pushes the U9 Xtreme to its 503.17 km/h record speed, then regenerates while you drive clean.

## The car

| | |
| --- | --- |
| Record top speed | **503.17 km/h** (312.65 mph), 1 Nov 2026, E11 Abu Dhabi |
| Power | 3,019 PS (2,220 kW) |
| Drivetrain | Four motors, 555 kW each, 1,200 V platform, 30,000 rpm |
| Production run | 30 units worldwide |

The in-game physics are tuned so that the normal top speed is ~480 km/h and the Xtreme Boost reaches 503.17 km/h exactly. A fully charged boost lasts about 7 seconds and regenerates at 2.8% per second.

## The four circuits

| Circuit | Setting | Length | Laps | Flavour |
| --- | --- | --- | --- | --- |
| **Liwa Desert Highway** | Al Dhafra, Abu Dhabi — sunset | 4.23 km | 2 | Long, flat-out sweepers; the closest thing to the E11 record run |
| **Stelvio Alpine Pass** | Italian Alps — dawn | 4.34 km | 3 | Switchbacks, a mirror lake, snow-capped peaks, falling snow |
| **Neon Tokyo Circuit** | Shinjuku 2099 — midnight rain | 3.58 km | 3 | Wet neon streets, glowing arches, megatowers, a landmark tower |
| **Costa Azure** | Amalfi Coast — midday sun | 3.41 km | 3 | Cliff road above a turquoise sea, pastel villages and palms |

Each circuit has its own sky shader, environment reflections, lighting, fog, scenery, weather particles and 5 AI rivals (K. Voss, A. Moretti, R. Sato, L. Bruno, M. Keller) in a 6-car grid.

## HUD & race flow

- 3… 2… 1… GO start-light gantry countdown.
- Live position, lap counter, race time, last and best lap, speedometer with kW readout, boost bar and a live circuit minimap.
- Wrong-way warning, off-track slowdown, wall sparks, damage shake, speed lines and chromatic aberration at high speed.
- Pause menu with resume / restart / quit, and a full results screen with standings, top speed and a "500+ Club" badge if you break 500 km/h.

## Project structure

```
ApexVelocity/
├─ START_GAME.bat        double-click launcher for the built game
├─ dist/index.html       single-file production build (self-contained)
├─ index.html            source HTML shell
├─ src/
│  ├─ main.js            renderer, post-processing, input, menus, game loop
│  ├─ race.js            driving physics, AI, cameras, HUD, race flow
│  ├─ car.js             procedural U9 Xtreme model, paints, lights, wheels
│  ├─ tracks.js          track layouts, road/kerbs/barriers, sky and env maps
│  ├─ scenery.js         per-map landmarks, buildings, vegetation, weather
│  ├─ showroom.js        main-menu studio and rotating hero car
│  ├─ shaders.js         sky and high-speed post effect shaders
│  ├─ textures.js        procedural canvas textures
│  ├─ audio.js           procedural engine / wind / effects (Web Audio)
│  ├─ utils.js           math and geometry helpers
│  ├─ style.css          full UI styling (responsive + touch)
│  └─ assets/thumbs/     in-game circuit previews used on the track cards
├─ scripts/              Playwright test + screenshot helpers
├─ vite.config.mjs
└─ package.json
```

## Notes

- Built and tested in headless Chrome (WebGL2) at 1600×900: menu, all four circuits, countdown, driving, boost, cameras, pause, restart, results, returning to menu and starting another race.
- If the frame rate drops, the renderer automatically lowers its resolution scale to keep input responsive.
- `dist/index.html` works offline and from any folder; if you rebuild, the new file replaces it.
