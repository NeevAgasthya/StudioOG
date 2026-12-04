# Studio Arcade — Phase Status & Verification Report (`docs/STATUS.md`)

## Current Phase: P1 + 3D Track Racing Engine (COMPLETE & VERIFIED)

### What Was Built & Verified
- **3D Track Racing Engine (`src/games/track/trackData.ts`, `src/games/track/trackPhysics.ts`, `src/games/track/TrackGame.tsx`)**:
  - **Instant Hub & Room Launch**: Fixed the issue where Track remained stuck on the Lobby `"Launching..."` banner by routing `activeRoom.phase === 'IN_GAME' && activeRoom.selectedGame === 'track'` in `App.tsx` directly into `<TrackGame />`, allowing `1–8` players to start Track from a Room Lobby (`server/rooms.ts` + `Lobby.tsx`) and adding a 1-click `"Launch 3D Track Now →"` button directly on the Hub card (`GameSelector.tsx`).
  - **12 Official Circuits & 4 Natural-Light Biomes (`trackData.ts`)**: `Alpine`, `Desert`, `Nordic`, and `Twilight` biomes with closed centripetal Catmull-Rom 3D splines, banked turns, viaduct piers, alternating red/white curbs, `asphalt` / `dirt` / `boost` surfaces, 6 ordered checkpoints per circuit, and Author/Gold/Silver/Bronze medal thresholds.
  - **120 Hz 4-Wheel Raycast Suspension Physics (`trackPhysics.ts`)**: Fixed `120 Hz` timestep (`1 / 120` s) with 4-wheel spring-damper suspension compression, speed-sensitive steering envelope, Pacejka-lite lateral grip, handbrake drift (`Space`), aerodynamic drag/downforce, ordered checkpoint validation, instant checkpoint respawn (`R`), and full restart (`Backspace`).
  - **Three.js PBR Renderer & 10-Part Composite Sports Prototype (`TrackGame.tsx`)**: `ACESFilmicToneMapping`, `RoomEnvironment` PMREM reflections, software-WebGL (`isSoftwareGl`) `afterDraw` `fenceSync` frame pacing, 10-part procedural sports prototype (`THREE.Group`) with articulating steered front wheels and active brake light bar, `THREE.InstancedMesh` foliage and rock outcrops (`computeBoundingSphere()`), Personal Best (`PB`) translucent ghost car recording/playback, 20 Hz 32-byte binary multiplayer car transform sync (`server/rooms.ts` + `src/services/wsClient.ts`), procedural dual-oscillator Web Audio engine synth (`src/services/soundFx.ts`), and collapsible bottom HUD dock (`H`).
- **Zero-Flash Theme & Studio Glass Design Tokens (`index.html`, `src/index.css`, `src/services/theme.ts`)**:
  - Inline `<head>` script applies Light (`#F5F5F7` canvas, `#FFFFFF` surface, `#E8E8ED` secondary, `#1D1D1F` ink) or Obsidian Dark (`#000000` canvas, `#1C1C1E` surface, `#2C2C2E` secondary, `#F5F5F7` ink) before first paint, with optional OS `auto` mode.
- **Entry, Game Selector, Lobby & Dynamic Island Voice (`src/components/EntryScreen.tsx`, `src/components/GameSelector.tsx`, `src/components/Lobby.tsx`, `src/components/DynamicVoicePill.tsx`)**:
  - Complete P0 + P1 Studio Hub, Avatar customizer, streamer-safe Lobby, Votekick, and WebRTC mesh voice Dynamic Island.

### Executed Verification Commands & Real Output
1. `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors)
2. `npm test` (`vitest run`): **PASS** (`1 passed` test file, `18 passed` unit & live WebSocket server integration tests in `5.10 s`, total duration `6.49 s`)
3. `npm run build` (`vite build`): **PASS** (built in `1.23 s`; `dist/assets/index-CS117zv3.js` `1,203.00 kB` raw / `340.72 kB` gzipped; `dist/assets/index-DAHSdygT.css` `37.98 kB` raw / `7.74 kB` gzipped)

### Transparent Tooling & Scope Notes
- `src/games/tfi/*` is absent in the workspace; TFI launcher card is wrapped in `GameErrorBoundary` and remains hidden (`tfiAvailable = false`) until TFI files are added.
- Sketch Spoiler Shield is explicitly documented in the Dynamic Island UI and docs as cooperative and client-enforced.
- ESLint is not installed in the base project; `npm run lint` runs `tsc --noEmit` to remain compatible with platform verification.
