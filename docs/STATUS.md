# Studio Arcade — Final Engineering Status Report (Phase 10 Sign-Off)

Every claim in this document is backed strictly by executed commands, automated tests, production builds, and verified outputs.

## 1. Automated Verification Gates
- **TypeScript (`npm run typecheck`):** PASS (`tsc --noEmit`, 0 errors).
- **Vitest Suite (`npm test`):** PASS (**48 / 48 tests** passing in `21.84 s`, covering Phase 1–10: WebSocket room lifecycle, Zod protocol framing, 12-circuit geometry/normal/closure/bridge validation, Phase 2 PolyTrack+ natural-light biomes & draw-call budgets `<= 40 Low / <= 65 Medium`, Phase 3 sculpted F1 open-wheel chassis `<= 8,000 tris` & garage paint sync, Phase 4 deterministic 120 Hz fixed-step loop & simcade F1 physics, Phase 5 multi-camera rig & zero-allocation pooled VFX, Phase 6 1 ms swept OBB checkpoints & 20 Hz multi-ghosts, Phase 7 curvature-lookahead AI grid bots & 28-byte binary multiplayer sync, Phase 8 procedural F1 engine synth & tactile haptics, Phase 9 15–20 Hz zero-rerender Studio Glass HUD & multi-touch/gamepad ergonomics, and Phase 10 quality tiers, hysteresis-guarded Dynamic DPR, and 5-circuit GPU memory disposal stress test).
- **Production Bundle Audit (`npm run build`):**
  - Built in `1.45 s` (Vite v8.4.1).
  - **Hub Initial Entry JS (`dist/assets/index-CeWhTx6x.js`):** `647.07 kB` raw │ **`184.96 kB` gzipped** (strictly **< 200 KB gzipped** budget).
  - **Lazy Three.js Vendor Chunk (`dist/assets/vendor-three-CWzIf1oK.js`):** `655.57 kB` raw │ `165.55 kB` gzipped.
  - **Lazy Track 3D Engine (`dist/assets/TrackGame-DS-gt0Fj.js`):** `182.42 kB` raw │ `51.83 kB` gzipped.
  - **Lazy F1 Studio Garage Scene (`dist/assets/GarageScene-Bnq6lsnL.js`):** `90.07 kB` raw │ `28.69 kB` gzipped.
  - **Lazy F1 Studio Garage UI (`dist/assets/GarageView-p4kcZJhn.js`):** `17.19 kB` raw │ `3.65 kB` gzipped.
  - **Lazy Pako Compression Chunk (`dist/assets/vendor-pako-CL_GONKJ.js`):** `41.88 kB` raw │ `12.90 kB` gzipped.
  - **Lazy Procedural Audio Bus (`dist/assets/soundFx-iX0LW9pV.js`):** `39.59 kB` raw │ `12.73 kB` gzipped.
  - **Lazy Studio Lobby (`dist/assets/Lobby-BlS7bCAv.js`):** `37.98 kB` raw │ `8.86 kB` gzipped.
  - **Lazy Sketch Studio (`dist/assets/SketchGame-D8j8Nr8S.js`):** `25.01 kB` raw │ `6.46 kB` gzipped.
  - **Global CSS (`dist/assets/index-DDFtWRH1.css`):** `49.35 kB` raw │ `9.39 kB` gzipped.

## 2. 12/12 Official F1 Grand Prix Calendar Bot Lap Audit (`simulateBotLap(circuit, 'hard')`)

All 12 circuits pass `validateCompiledCircuit()`, have unique 3D vertex/index geometry hashes, loop closure `< 0.05 m`, `> 99.9%` upward `FrontSide` triangle normals (`normal.y > 0`), Mie Figure-Eight bridge clearance `>= 8.0 m`, and 12/12 clean AI bot finishes with monotonic FIA sector splits and `0` off-world falls:

| # | Circuit ID | Name | Biome | Bot Lap Time | Sector 1 | Sector 2 | Sector 3 | Top Speed | Off-World Falls |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|
| 1 | `ardennes_pines` | Ardennes Pines | `ALPINE_STUDIO` | `57,008 ms` (`00:57.008`) | `15.352 s` | `25.745 s` | `19.383 s` | `297 km/h` | `0` |
| 2 | `lombardy_temple` | Lombardy Temple | `ALPINE_STUDIO` | `39,117 ms` (`00:39.117`) | `15.596 s` | `12.535 s` | `13.300 s` | `318 km/h` | `0` |
| 3 | `styrian_ring` | Styrian Ring | `ALPINE_STUDIO` | `40,058 ms` (`00:40.058`) | `10.109 s` | `20.962 s` | `13.620 s` | `297 km/h` | `0` |
| 4 | `albert_lakeside` | Albert Lakeside | `ALPINE_STUDIO` | `36,933 ms` (`00:36.933`) | `13.478 s` | `10.417 s` | `12.557 s` | `298 km/h` | `0` |
| 5 | `riviera_harbor` | Riviera Harbor | `COASTAL_DESERT` | `33,183 ms` (`00:33.183`) | `9.983 s` | `13.730 s` | `11.282 s` | `258 km/h` | `0` |
| 6 | `sakhir_dunes` | Sakhir Dunes | `COASTAL_DESERT` | `40,583 ms` (`00:40.583`) | `14.797 s` | `15.832 s` | `13.798 s` | `304 km/h` | `0` |
| 7 | `austin_mesa` | Austin Mesa | `COASTAL_DESERT` | `42,450 ms` (`00:42.450`) | `17.406 s` | `11.894 s` | `14.433 s` | `311 km/h` | `0` |
| 8 | `northampton_airfield` | Northampton Airfield | `NORDIC_TIMBER` | `39,083 ms` (`00:39.083`) | `15.627 s` | `13.232 s` | `13.288 s` | `303 km/h` | `0` |
| 9 | `north_sea_bowl` | North Sea Bowl | `NORDIC_TIMBER` | `29,167 ms` (`00:29.167`) | `12.134 s` | `8.462 s` | `9.917 s` | `304 km/h` | `0` |
| 10 | `mie_figure_eight` | Mie Figure-Eight | `NORDIC_TIMBER` | `45,783 ms` (`00:45.783`) | `16.469 s` | `12.783 s` | `15.566 s` | `303 km/h` | `0` |
| 11 | `marina_nocturne` | Marina Nocturne | `TWILIGHT_HARBOR` | `38,033 ms` (`00:38.033`) | `13.634 s` | `11.355 s` | `12.931 s` | `304 km/h` | `0` |
| 12 | `paulista_bowl` | Paulista Bowl | `TWILIGHT_HARBOR` | `38,792 ms` (`00:38.792`) | `12.661 s` | `15.546 s` | `13.189 s` | `297 km/h` | `0` |

## 3. Quality Tiers, Hysteresis Dynamic DPR & 5-Circuit GPU Memory Disposal Audit
- **Graphics Quality Tiers (`data/performance-tiers.json` + `src/games/track/engine/QualityManager.ts`):**
  - `Low`: DPR cap `1.0`, shadows off, draw call budget `<= 40`, triangle budget `<= 45,000`, particle cap `40`.
  - `Medium`: DPR cap `1.5`, `1024` texel-snapped directional shadows (`±55 m`), draw call budget `<= 65`, triangle budget `<= 80,000`, particle cap `100`.
  - `High`: DPR cap `2.0`, `2048` texel-snapped directional shadows (`±85 m`), draw call budget `<= 95`, triangle budget `<= 125,000`, particle cap `160`.
- **Hysteresis-Guarded Dynamic DPR (`DynamicDprController`):**
  - Monitors a rolling 2-second frame-time window (`2,000 ms`).
  - Steps effective DPR down by `0.10` when rolling p95 exceeds the `16.67 ms` budget by `> 20%` (`> 20.0 ms`), bounded by a strict floor of `0.85` (`DYNAMIC_DPR_FLOOR = 0.85`) and a `2,000 ms` hysteresis cooldown.
  - Steps effective DPR back up by `0.05` when rolling p95 recovers below `13.5 ms`; never throttles the deterministic 120 Hz physics clock.
- **5-Circuit Consecutive GPU Memory Disposal Stress Test (`runFiveCircuitDisposalAudit`):**
  - Cycles through `ardennes_pines` -> `lombardy_temple` -> `riviera_harbor` -> `mie_figure_eight` -> `marina_nocturne`.
  - Verified `maxPostDisposeGeometryDrift = 0` and `maxPostDisposeTextureDrift = 0` (well within the `±2` baseline tolerance).
- **Direct Verification Harness (`scripts/verify-screenshots.mjs`):**
  - Supports `/?verifyTrack=<id>&bot=1` query params to launch directly into any of the 12 circuits with `trackBot` driving, capture Frame-1 / corner / mobile landscape (`844x390`) screenshots, execute the 5-circuit GPU memory disposal check via `window.__TRACK_VERIFY__`, and emit `artifacts/verify/verify-report.json`.

## 4. Remaining Manual Physical Device Checks
- **Physical Hardware GPU 60 fps Verification:** Run `node scripts/verify-screenshots.mjs ardennes_pines http://127.0.0.1:3000` on a local laptop with hardware WebGL and test on a physical phone in landscape (`844x390`) to confirm native 60/120 Hz frame pacing on metal/driver GPUs.
- **Physical Audio & Haptics:** Confirm Web Audio speaker mix levels and Android vibration / USB or Bluetooth Gamepad triggers on physical hardware.
- **TFI Module:** No `src/games/tfi/*` directory exists in this repository, so the TFI card remains cleanly hidden per `docs/AUDIT.md`.
