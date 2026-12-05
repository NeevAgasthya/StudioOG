# Studio Arcade

A real-time multiplayer browser arcade built with React 19, TypeScript, Vite 8, Tailwind CSS 4, Node `ws`, and Three.js.

## Experiences
- **Track (3D Open-Wheel Circuit Racing):** 14 distinct procedural circuits across 7 natural-light biomes (`forest`, `alpine`, `coastal`, `desert`, `nordic`, `urban`, `twilight`) and 6 time-of-day presets, sculpted heightfield terrain carved to road elevation, procedural open-wheel racing cars (`1,504` triangles), 120 Hz fixed-step vehicle physics, AI Quick Race grids, Time Trial with localStorage Personal Best ghosts, 5-red-light gantry starts with jump-start detection, 4 camera presets (`chase`, `hood`, `tv`, `orbit`), multi-touch mobile controls, Gamepad API support, procedural Web Audio engine/tyre/wind synthesis, and 32-byte binary WebSocket multiplayer telemetry.
- **Sketch (Multiplayer & Solo Drawing):** Server-authoritative multiplayer drawing and guessing studio (live stroke broadcast via `sketch:ops`, word selection, round timer, exact/close guess scoring, plus Solo Free-Draw practice mode).
- **TFI:** Preserved in-repo archive (kept untouched byte-for-byte when present).

## Quick Start

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000`. The Express + WebSocket + Vite middleware server exposes `GET /healthz`.

## Verification Commands

```bash
npm run typecheck   # Strict TypeScript check (tsc --noEmit)
npm test            # Vitest unit + live WebSocket + 14-circuit physics & bot suite
npm run build       # Production Vite build + gzipped bundle breakdown
node scripts/verify-all-tracks.mjs http://127.0.0.1:3000
```

## 14-Circuit Calendar (Measured via `compileTrackCircuit` & `simulateBotLap('hard')`)

| # | ID | Circuit Name | Biome / Time | Length (m) | Corners | Elev. Δ (m) | Hard Bot Lap | Author | Gold | Silver | Bronze |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | `lightning-park` | Lightning Park | Forest · Noon | 3,490 | 7 | 2 | 1:13.25 | 1:09.0 | 1:15.5 | 1:24.5 | 1:36.5 |
| 2 | `ardennes-ridge` | Ardennes Ridge | Alpine · Morning | 3,588 | 7 | 35 | 1:26.58 | 1:21.0 | 1:29.0 | 1:39.0 | 1:54.0 |
| 3 | `ring-of-eight` | Ring of Eight | Forest · Overcast | 3,540 | 7 | 12 | 1:31.01 | 1:25.5 | 1:34.0 | 1:44.5 | 2:00.0 |
| 4 | `harbour-streets` | Harbour Streets | Coastal · Golden Hour | 2,014 | 7 | 17 | 0:59.67 | 0:56.0 | 1:01.5 | 1:08.5 | 1:18.5 |
| 5 | `airfield-flow` | Airfield Flow | Alpine · Overcast | 3,325 | 7 | 2 | 1:23.82 | 1:19.0 | 1:26.5 | 1:36.5 | 1:50.5 |
| 6 | `senna-s-bowl` | Senna S Bowl | Forest · Noon | 2,716 | 7 | 26 | 1:11.38 | 1:07.0 | 1:13.5 | 1:22.0 | 1:34.0 |
| 7 | `old-town-sprint` | Old Town Sprint | Urban · Golden Hour | 3,339 | 6 | 16 | 1:09.46 | 1:05.5 | 1:11.5 | 1:20.0 | 1:31.5 |
| 8 | `neon-strip` | Neon Strip | Urban · Night | 3,270 | 6 | 1 | 1:12.80 | 1:08.5 | 1:15.0 | 1:23.5 | 1:36.0 |
| 9 | `dune-bowl` | Dune Bowl | Coastal · Morning | 2,363 | 6 | 17 | 1:02.36 | 0:58.5 | 1:04.5 | 1:12.0 | 1:22.5 |
| 10 | `alpine-sprint` | Alpine Sprint | Alpine · Noon | 2,208 | 5 | 38 | 0:50.88 | 0:48.0 | 0:52.5 | 0:58.5 | 1:07.0 |
| 11 | `switchback-stadium` | Switchback Stadium | Desert · Golden Hour | 3,290 | 6 | 28 | 1:20.33 | 1:15.5 | 1:23.0 | 1:32.5 | 1:46.0 |
| 12 | `twilight-marina` | Twilight Marina | Desert · Dusk | 2,774 | 6 | 4 | 1:12.56 | 1:08.0 | 1:15.0 | 1:23.5 | 1:36.0 |
| 13 | `super-ring` | Super Ring | Nordic · Noon | 2,829 | 2 | 4 | 0:47.85 | 0:45.0 | 0:49.5 | 0:55.0 | 1:03.0 |
| 14 | `kart-garden` | Kart Garden | Nordic · Morning | 1,022 | 4 | 3 | 0:44.19 | 0:41.5 | 0:45.5 | 0:51.0 | 0:58.5 |

## Architecture Overview
- `src/shared/circuitBlueprints.ts` & `src/shared/trackRegistry.ts`: Zero-Three.js single source of truth for all 14 circuit layouts, elevation profiles, corner callouts, medal brackets, and normalized SVG minimaps.
- `src/games/track/trackGeometry.ts`, `trackWorld.ts`, `f1CarMesh.ts`, `qualityTiers.ts`: Upward-normal road & kerb mesh builders, carved heightfield terrain, procedural architectural landmarks, vertex-color merged open-wheel cars, and adaptive quality/DPR management.
- `src/games/track/trackPhysics.ts` & `trackBot.ts`: 120 Hz fixed-step raycast vehicle model and lookahead AI racing driver.
- `server.ts`, `server/rooms.ts`, `server/sketchEngine.ts`: Express + `ws` authoritative room server with Zod validation, per-type rate limiting, session-token reconnect, 32-byte binary car frame relay, and Sketch round engine.
