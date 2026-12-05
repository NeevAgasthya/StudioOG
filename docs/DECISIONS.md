# Studio Arcade — Engineering & Design Decisions

## D1. Vertex-Colored Geometry Merging for Open-Wheel Cars
- **Problem:** Initial multi-mesh open-wheel car (`~38` child meshes × 6 cars) produced `313` draw calls on Low quality.
- **Decision:** Merged all 24 static chassis, wing, sidepod, halo, and helmet meshes into 1 vertex-colored `BufferGeometry` per car, and merged each wheel's tyre + rim + compound sidewall ring into 1 mesh per wheel. Also converted the 5 Start Gantry light pods to a single `InstancedMesh` with per-instance colors.
- **Result:** Cut live 6-car grid draw calls from `313` to `82–88` while keeping `< 1,600` triangles per car and full wheel steering/spinning, DRS flap animation, and brake lamp glow.

## D2. Single Source of Truth for 14 Circuits (`circuitBlueprints.ts` -> `trackRegistry.ts`)
- **Decision:** Authored all 14 distinct circuit layouts in pure TypeScript with zero Three.js imports so Hub, Lobby, `TrackCarousel`, server validation, and 3D compilation share identical circuit IDs, lengths, elevation profiles, corner callouts, medal brackets, and SVG minimap outlines.
- **Safety:** Removed trademarked racing terms (`Grand Prix`, `F1`, `FIA`) from user-facing strings while keeping unmistakable circuit flow archetypes.

## D3. Upward-Only Winding & Carved Terrain Clearance
- **Decision:** Enforced counter-clockwise upward triangle winding (`normal.y > 0`) on all road and kerb ribbons in `trackGeometry.ts` verified by automated Vitest assertions across all 14 circuits. Lowered carved heightfield terrain clearance to `-0.52 m` under the roadbed (dropping further under bridge decks) so zero grass triangles clip inner kerbs on steep crests even at Low terrain grid resolution.

## D4. Modern Three.js Pipeline & Zero Per-Frame Allocations
- **Decision:** Used `THREE.PCFShadowMap` with texel-snapped car-following shadow frustum (avoiding deprecated `PCFSoftShadowMap`), `performance.now()` fixed-step 120 Hz accumulator (avoiding `THREE.Clock`), `RoomEnvironment` PMREM reflections on hardware GPUs (skipped automatically on software SwiftShader), pre-allocated scratch `Vector3`/`Quaternion` instances, and `12 Hz` throttled React HUD snapshots with zero `backdrop-filter` over the WebGL canvas.

## D5. Lazy Code Splitting for `< 200 KB` Hub Entry
- **Decision:** Loaded `TrackGame` and `SketchGame` via `React.lazy` and isolated Three.js in `vendor-three` via Vite `manualChunks`. This reduced initial Hub entry JS from `342.57 kB` gzipped to under `200 kB` gzipped.

## D6. Server-Authoritative Sketch Engine (`server/sketchEngine.ts`)
- **Decision:** Kept the secret word strictly server-side, sending the plaintext word only to the active drawer (`sketch:drawer_word`) and masked underscores (`_ _ _`) to guessers (`sketch:round_state`). Room chat messages are intercepted during active Sketch rounds to detect exact matches (awarding speed-scaled points to guesser and drawer) and near-matches (`Levenshtein <= 1`, sending a private "Close guess" hint) without leaking the answer into public chat.

## D7. Deterministic 120 Hz Raycast Suspension + Welded Ribbon Solver (`F1PhysicsEngine.ts` & `LoopController.ts`)
- **Choice:** Implemented a pure-TypeScript deterministic 4-wheel raycast suspension, Pacejka-inspired lateral slip, and speed-squared aerodynamic downforce solver directly coupled to the welded `PhysicsRibbonData` (`sampleSurfaceAt`) rather than loading `@dimforge/rapier3d-compat` WASM.
- **Rationale:**
  1. **Zero WASM cold-start penalty:** Avoids ~2.5 MB WASM bundle download and async init stall on mobile networks while keeping Hub entry JS under 200 KB gzipped.
  2. **100% cross-device & headless Node determinism:** Identical 120 Hz `FIXED_DT = 1/120` stepping across Chrome, Safari, mobile GPUs, and Vitest Node automated physics tests with zero per-frame allocations (`MAX_SUBSTEPS = 8` + `alpha` transform interpolation).
  3. **Zero seam/tunneling artifacts:** Direct continuous clamping against the welded ribbon prevents kerb-seam snags and 200+ km/h barrier tunneling while enabling frictionless wall-flow (`friction = 0.0`, `restitution = 0.08`), banked bowl clamping (`North Sea Bowl`), and decoupled sprung visual weight transfer (squat/dive/roll).

