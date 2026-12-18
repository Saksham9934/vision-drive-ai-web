# Vision Drive AI — Web (Stage 4)

Browser port of the Python/Pygame *AI Car Driving Simulator*: a real 3D (Three.js) highway racer with traffic, police,
checkpoints, damage, weather-dependent grip, keyboard + touch controls, HUD, settings and local high scores.
No backend: it is a static site that runs entirely in the browser.

> **Status: Stage 4 of 5.** Stage 1 = core game, Stage 2 = webcam control, Stage 3 = procedural cars / garage / weather / day-night,
> **Stage 4 = Web Audio engine, turbo, pops, rain, thunder, siren (this release)**. Still to come: responsive / performance polish
> and final QA (Stage 5). The original Python project is untouched.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # 199 unit tests: game logic, vision, day/night, car geometry, garage, audio synthesis + mixing (Node >= 22.6)
npm run setup:vision # (re)copy the MediaPipe WASM + download the 2 model files into public/ (also runs after npm install)
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/ locally
```

## Sound (Stage 4)

Everything is synthesised in the browser (no audio files, nothing to download), in a **Web Worker** so the game never stutters:

* **Engine, 3 profiles** (V8, V10, hybrid V8) from a physical model: every cylinder firing is a pulse, sent down two exhaust banks in the real
  firing order, through minimum-phase exhaust / muffler filters whose pipe resonances stay fixed in Hz while the engine sweeps through them,
  plus combustion crackle and intake roar. 9 RPM loops x on-throttle / off-throttle layers per car (~1.5 s of background work per car, built
  after your first click). Web Audio's `playbackRate` pitches the two neighbouring loops to the *exact* RPM and they are crossfaded
  equal-power, so the pitch glides continuously (measured in an offline render of the same maths: 1.7 cents mean error vs the requested RPM).
  Gear changes cut the engine for 0.12 s with a gearbox clunk.
* **Start-up**: solenoid click, cranking with compression thumps and a starter whine that dips each stroke, catch, flare, settle to idle.
* **Turbo** (hybrid): whistle oscillator with vibrato that follows boost + band-passed hiss; **blow-off** flutter on lift-off.
  Hybrid engine also has an electric whine. **Exhaust pops / crackles** on lift-off at high revs (more on the V10 and hybrid) and on upshifts.
* **Tyre squeal** (stick-slip loop, pitched by speed, panned with the steering), **wind** (low-pass opens with speed), **road noise**
  (louder when wet), **gravel** off-road, **rain** (follows the weather), **nitro** whoosh + roar, pothole thud, crash (scaled by speed),
  roadside crash + creak, near-miss whoosh, checkpoint chime, UI clicks, attention alert.
* **Thunder** plays when the weather's delayed thunder fires (louder for closer strikes). **Siren**: level from distance, panned to the side
  the police car / ambulance is on, **Doppler** from the closing speed. **Passing traffic**: the three nearest cars get an engine voice with
  Doppler, panning and distance level.
* Browsers only allow sound after a click / key press, so the audio context is created on your **first click or key** (the engine set for your
  car starts building then; the engine fades in after the start-up sound if it is not ready yet). Settings → shows the audio status; master,
  engine and effects volumes apply instantly. **There is no music yet** (the slider is a placeholder).

## Cars, garage, weather and day/night (Stage 3)

* **Cars** are generated in code (no model files): each body is a *lofted* mesh (smooth cross-sections along the car, rounded corners,
  tumblehome, wheel arches cut into the underbody) with a glass greenhouse and a painted roof skin. Three different silhouettes:
  **AURORA GT** (long-hood grand tourer), **VORTEX SV** (low cab-forward wedge, side intakes, big wing, diffuser), **APEX ONE** (lowest and
  widest, pointed nose, huge wing). Details: clear-coat paint, head/tail lights (brake lights light up, headlights glow at night),
  splitter, mirrors, exhaust tips, door lines; wheel styles with tyre, dark rim, spokes, hub, brake disc and caliper; steering, wheel spin,
  body pitch / roll. Traffic uses a lighter variant (merged wheels, fewer parts) with sedan / SUV / truck / police (siren lights) / ambulance.
  `docs/car-silhouettes-preview.png` shows the three body shells (body only - no wheels, lights, wings) rendered from the real geometry.
* **Garage** (menu → GARAGE): turntable studio with neon backdrop, orbit camera (drag to rotate, wheel / pinch to zoom, 6 view presets
  incl. wheel close-up, auto-rotate), car switcher with specs and performance bars, **10 paints** (glossy, metallic, matte) and
  **5 wheel designs**. Paint and wheels are saved per car in this browser and used in the race.
* **Day/night**: menu / settings → *DAY/NIGHT CYCLE* (one in-game day = 12 real minutes, 30 s per hour) or fixed DAY / DUSK / NIGHT. Moving sun
  and moon, stars, warm horizon at dusk and dawn, lamp posts and neon switch on, headlights + light beams, dark ground. The NIGHT weather
  preset is always night. Time of day never changes grip.
* **Weather** (5 modes + AUTO): SUNNY, NIGHT, RAIN, FOG, STORM. Rain is a GPU-animated streak system (density follows the graphics
  preset), wet road (lower roughness, more reflection), fog density from the preset, lightning flashes + a jagged bolt on the horizon +
  delayed thunder event, headlight beams that show up in fog / rain / dark, reduced grip in rain and storm (unchanged from the desktop game).

## AI webcam controls (Stage 2)

Menu → **AI VISION SETUP** → *Enable camera & AI controls*. The camera is opened **only after you press that button** (or press START RACE
later with AI controls on), and the video never leaves the tab. Everything runs in the browser (MediaPipe Tasks Vision for JavaScript).

| Gesture | Action |
|---|---|
| Both hands up like holding a wheel | Enables steering; the tilt of the line between your hands is the wheel angle |
| Right hand lower / left hand lower (as you see yourself) | Steer right / left |
| Open palms | Accelerate (one open hand = light throttle, grips only = gentle throttle) |
| Fist, or bring both hands together | Brake |
| Both hands raised high | Nitro (after ~0.35 s) |
| One hand | Steering slowly re-centres |
| Both hands out of view (>0.5 s) | Safety slowdown (brake 45 %), throttle ramps back in when hands return |

* **Calibration** (`C` key, or the button): centre → full left → full right, ~10 s. Stores wheel centre, wheel range and your straight-ahead
  head pose / gaze in this browser. The race pauses while the guide is open; `Esc` cancels.
* **Attention monitor**: head turned (yaw 28° / pitch 24° from your calibrated pose), eyes closed > 1.2 s, gaze far to one side, or face
  lost > 0.4 s counts as "away". After **2 s** you get a red banner, a flashing warning in the vision panel and a repeating alert sound.
  Normal blinks are ignored. Can be switched off in Settings / the panel.
* **Vision panel**: live mirrored camera, hand skeletons, wheel axis, virtual wheel, gesture, gas / brake bars, head pose, gaze, attention
  status, FPS, tracking confidence, latency. Side-by-side on wide screens, small picture-in-picture on narrow ones, collapsible.
* Keyboard / touch always override the camera on the axis they control (like the desktop game), so you can take over at any time.
* Settings: sensitivity, smoothing, mirror, camera device, attention on/off, panel on/off.
* No webcam, permission denied, camera busy, no HTTPS, or models failed to load -> a clear message and the game keeps working with keyboard / touch.

### Model + WASM files

MediaPipe needs a WASM runtime and two model files (~8 MB). `npm install` runs `scripts/setup-vision-assets.mjs`, which copies the WASM
from `node_modules` and downloads the models into `public/` (both git-ignored; they are rebuilt on every Vercel / Render build, so the
build machine needs internet). If a model download fails the game falls back to Google's model CDN at run time; the WASM must be local.

## Controls

| Input | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake |
| `A` `D` / `←` `→` | Steer |
| `Shift` / `Space` | Nitro |
| `Esc` / `P` | Pause |
| Touch | Drag the on-screen wheel, hold GAS / BRAKE / NITRO (shown automatically on touch devices) |

Rules ported from the desktop game: 60 s start clock, a checkpoint every 1.5 km (+25 s, +500 points, +40 nitro),
+100 (scaled by level) per overtake, +50 near miss (>140 km/h), damage grows with speed, police/ambulance hits cost 5 s,
roadside poles hurt when you leave the tarmac, curves push the car outward (steer or lift off), game over at 0 health or 0 s.

## Project layout

```
src/
  config/constants.ts   units, cars, traffic kinds (ported numbers)
  game/                 PURE logic (no DOM, no Three.js) - unit tested in Node
    road.ts player.ts traffic.ts collision.ts weather.ts gameCore.ts autopilot.ts rng.ts
  input/controls.ts     keyboard + touch -> controls (smoothing, merge, camera override rules)
  vision/               hands.ts controlLogic.ts calibration.ts face.ts attention.ts  (pure, tested)
                        VisionEngine.ts (frame pipeline, trackers injected) CameraManager.ts mediapipeTrackers.ts VisionController.ts draw.ts
  audio/alertBeep.ts    attention alert (full audio engine = Stage 4)
  storage/storage.ts    settings + high scores in localStorage (validated, failure-safe)
  render/               Three.js: roadMesh, scenery (instanced), sky, carMesh (procedural cars), Renderer3D
  app/GameHost.ts       game loop, screens, notices, adaptive resolution
  ui/ + App.tsx         React: menu, settings, HUD, pause, game over, touch controls, vision panel, vision setup, calibration guide
tests/                  node:test suites for everything in game/, input/, storage/
```

Design notes: gameplay runs in road coordinates (normalised x, metres along the road) exactly like the desktop game; the
renderer then bends the road with real heading + elevation and places everything relative to the player. Segments are 4 m
(the desktop game's pseudo-3D segments were ~1.1 m), road length is the same 1340 segments.

## Deploy (static site, no server)

**Vercel** — push this folder to GitHub, then *Add New → Project → import the repo*. Framework: Vite (auto-detected, see `vercel.json`),
build `npm run build`, output `dist`. Deploy.

**Render** — *New → Static Site*, connect the repo, build command `npm install && npm run build`, publish directory `dist`
(or *New → Blueprint* to use `render.yaml`). Do **not** create a "Web Service".

Both serve over HTTPS, which browsers require for webcam access in Stage 2.

## What has and has not been tested (honest status)

| Area | How verified |
|---|---|
| Road, physics, traffic AI, collisions, scoring, checkpoints, weather, input, settings storage | Automated tests in Node (`npm test`) |
| **Stage 4 logic**: FFT, the whole offline synthesis (every sound finite, unclipped, loops seamless, engine firing frequency present, three profiles different, speed), RPM -> loops / playbackRate / equal-power crossfade, Doppler, the AudioManager against a **fake Web Audio** (context + one-shot buffers, engine gains / rates, shift cut, start-up fade, turbo, pops, blow-off, ambience, siren, traffic voices, volumes, car switch, errors, dispose) | Automated tests (199 total); the host + audio integration in the fake-DOM smoke test |
| **Stage 3 logic**: day/night maths (sun, night factor, dusk glow), weather + time-of-day composition (incl. clouds, NIGHT preset, no double darkening), lightning strike data, rain / bolt generators, **car geometry** (every body / cabin / roof mesh is closed, outward-wound, finite, correct dimensions, symmetric, arches clear the wheels), garage orbit camera, settings validation | Automated tests (156 total) + I rendered the lofted meshes to an image and inspected them |
| **Stage 2 logic**: hand pose classification, wheel-angle steering, calibration offsets/range, brake/nitro/safety rules, glitch filter, head pose, blink, gaze, attention timer, frame pipeline (incl. mirror, errors, missing models, timing), camera error messages, settings validation | Automated tests with **synthetic hands and faces** (119 tests total) |
| Game host + vision controller + engine wiring (enable on click, race waits for camera, calibration pauses the race, attention alert, keyboard override, disable) | Integration smoke test against a **fake camera, fake DOM and a stub of MediaPipe** (not part of `npm test`) |
| **Real MediaPipe models on a real webcam** (detection quality, real-world head-pose / gaze accuracy, latency, GPU delegate) | **NOT tested** — no camera, browser or internet in the build environment |
| Real MediaPipe JS API calls | Written from the public API, only exercised against a stub: if `detectForVideo` / option names differ in your installed version, the panel will show the error |
| **How it actually SOUNDS** in a browser (realism, loudness balance, the compressor, Web Audio timing / glitches, the worker under Vite, Safari quirks) | **NOT tested** — I cannot listen, and no browser was available. I rendered the same DSP + mixing maths offline to WAV files so you can judge the sound without the game (`audio_preview_web/`) |
| **Real Three.js rendering**: how the cars, garage, rain, sky shader (sun / moon / stars), lightning, light beams actually look, shader compile errors, FPS, React UI, touch, fullscreen | **NOT tested** — needs a real browser. The shaders are hand-written GLSL: if one fails to compile the browser console says which |
| **`npm install`, `tsc` typecheck, `vite build`** | **NOT run** (no internet in the build environment). Please run `npm run build` and report errors |

Deviations from the desktop game (on purpose): head pose comes from the 3-D face landmarks (no OpenCV `solvePnP` in the browser);
the gaze ratio is corrected (the desktop formula cancelled sideways gaze out, so its gaze check could never fire); the face is analysed
every frame while no face is known. MediaPipe runs on the main thread with the GPU delegate and one callback per new camera frame (not in a
Web Worker: MediaPipe Tasks' worker support with bundled ES modules is unreliable), and the game loop never waits for it.

Known simplifications: cars are procedural (not scanned GLB models: they will look like stylised low-poly cars, not photo-real), no tunnels /
bridges / mini-map yet, building windows do not light up at night, blob shadows instead of shadow maps, no game audio yet (only the attention
alert), antialiasing fixed at start-up, no music.

## Graphics, performance and robustness (Stage 5)

- **Graphics presets**: `AUTO` (default), `LOW`, `MEDIUM`, `HIGH`, `ULTRA` (Settings). AUTO picks a preset from the device (touch / memory / CPU cores / pixel count) and never chooses Ultra. If the frame rate stays poor even at the lowest render scale, AUTO drops one preset and shows a notice. Preset table: `src/render/graphics.ts`.
- **Dynamic resolution**: the render scale steps down when frames are slow and back up when there is headroom.
- **Portrait / small screens**: the camera widens its vertical FOV so the road stays visible; panels use `dvh` and safe-area insets. Fullscreen also tries to lock landscape where the browser allows it.
- **Robustness**: WebGL context loss pauses the race and resumes automatically (with a reload fallback); a React error boundary replaces a blank page with a recovery screen; `prefers-reduced-motion` calms camera shake and lightning flashes.
- **Debug**: press `F3` (or open the site with `?debug`) for FPS / draw calls / triangles / pixel ratio / scale.
- **Reset**: Settings → *Reset all saved data* (two clicks) erases settings, calibration and high score.
