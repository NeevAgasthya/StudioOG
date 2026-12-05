# Studio Arcade — Workspace Audit (`docs/AUDIT.md`)

## 1. Phase 0 Full Repository Audit

### Inspected Core Tooling & Config
- `package.json`: React `19.0.1`, Vite `8.3.0`, Tailwind CSS `4.3.3` (`@tailwindcss/vite`), Express `4.21.2`, Three.js `0.187.0`, `ws` `8.23.1`, `zod` `4.6.7`, `lucide-react` `0.546.0`, `motion` `12.23.24`, `vitest` `5.1.2`, TypeScript `7.0.2`, `tsx` `4.21.0`.
- `vite.config.ts`: React + Tailwind v4 plugins, `copy-unbundled-src-assets` plugin for `src/assets`, manual chunking (`vendor-three`, `vendor-motion`), `DISABLE_HMR` toggle.
- `tsconfig.json`: `ES2022` target, `bundler` resolution, `react-jsx`, `allowImportingTsExtensions: true`, `noEmit: true`.

### Inspected Server & Shared Protocol
- `server.ts`: Express + `ws` HTTP upgrade server on port `3000`, origin validation, per-IP and total socket caps, heartbeat ping/pong, sliding-window violation limiter, `/healthz`, JSON and binary frame dispatch.
- `server/rooms.ts`: `RoomRegistry`, `LobbyChatAdapter`, `TestBinaryRelayAdapter`, seat grace periods, moderation/votekick, chat rate limiting, Sketch session orchestration, and Track binary frame relay.
  - **Audit Finding (Post-Leave `bad_frame` Root Cause):** `room.lastLeftInGameAtMs` only covered host `lobby:start` `'cancel'` back to `LOBBY`. When a player left an active Track match via `room:leave`, `session.roomCode` was cleared immediately so any stale in-flight 32-byte binary car frame hit `if (!roomCode || !playerId)` in `handleBinaryFrame` and triggered a `bad_frame` error + violation penalty. Fixed in Phase 0 with a per-connection 1,500 ms `lastLeftTrackAtMs` grace window + monotonic `matchSeq` + synchronous client pre-leave stop hooks.
- `src/shared/protocol.ts`: Zod v1 schemas for all client/server messages, strict JSON depth/prototype checks, and 32-byte binary car transform encoder/decoder (`Number.isFinite`, world bounds, unit-quaternion norm, wrap-aware `u16` sequence/timestamp checks).
- `src/shared/circuitBlueprints.ts` & `src/shared/trackRegistry.ts`: Single source of truth for 14 procedural circuits across 7 biomes, elevation profiles, banking, corner callouts, medal targets, and normalized SVG minimaps (zero Three.js imports).

### Inspected Client Services, Track Modules & Verification Scripts
- `src/services/tabIdentity.ts`: Verified `playerId`, `sessionToken`, and `roomCode` are isolated in `window.sessionStorage` with `navigator.locks` Web Locks deduplication so 2 local browser tabs never hijack each other's seat (`localStorage` stores only non-identifying `displayName` and `avatar`).
- `src/services/wsClient.ts`: Reconnect backoff, monotonic clock sync, voice/binary/sketch subscriptions, and car frame transmission.
- `src/games/track/`:
  - `TrackGame.tsx` (~86 KB monolith targeted for clean modular decomposition across upcoming phases)
  - `f1CarMesh.ts`, `qualityTiers.ts`, `trackBot.ts`, `trackData.ts`, `trackGeometry.ts`, `trackPhysics.ts`, `trackWorld.ts`
  - **Phase 0 Modular Scaffold Added:** `engine/`, `world/`, `physics/`, `race/`, `garage/`, `hud/` boundary modules + `window.__TRACK_VERIFY__.getStats()` (`{ drawCalls, triangles, geometries, textures, trackId }`).
- `scripts/verify-screenshots.mjs` & `scripts/verify-all-tracks.mjs`: Headless Chromium + SwiftShader screenshot and telemetry harnesses.

### `public/` Hygiene Audit
- Verified all scratch/reference attachments previously placed under `public/assets/aistudio/` are moved out of `public/` into `docs/archive/aistudio/` and `public/` contains zero `aistudio` files so Vite production builds (`dist/`) never serve internal reference documents.

### `src/games/tfi/*` Integrity Check
- **Verified:** `/src/games/tfi/` does not exist in the repository (`src/games/` contains only `sketch/` and `track/`). Zero TFI files were created or modified, and the TFI card stays hidden in the Hub.

## 2. Reuse vs. Phase 0 Additions
- **Reused Intact:** `vite.config.ts`, `tsconfig.json`, `src/main.tsx`, `src/services/tabIdentity.ts`, `src/shared/circuitBlueprints.ts`, `src/shared/trackRegistry.ts`, `src/games/sketch/*`, existing Track physics/world/geometry modules.
- **Hardened / Added in Phase 0:**
  - `docs/archive/aistudio/` hygiene relocation + `public/` cleanup.
  - Monotonic `matchSeq` on `RoomSnapshot` (`src/shared/protocol.ts`, `server/rooms.ts`).
  - Per-connection 1,500 ms post-leave binary car frame grace window (`ConnectedClientSession.lastLeftTrackAtMs` in `server.ts` + `server/rooms.ts`) + synchronous pre-leave hook (`StudioWsClient.registerBeforeLeaveHook` in `src/services/wsClient.ts` + `TrackGame.tsx`).
  - Modular Track folder scaffold (`src/games/track/{engine,world,physics,race,garage,hud}/index.ts`) and `window.__TRACK_VERIFY__.getStats()`.
  - Automated Vitest regression test for rapid `join -> start Track -> send binary frames -> leave -> send 5 stale binary frames -> rejoin` asserting 0 `bad_frame` violations.
