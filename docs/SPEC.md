# Studio Arcade — Master Specification (`docs/SPEC.md`)

> Canonical Wire Protocol Reference: See [`docs/PROTOCOL.md`](./PROTOCOL.md) for the authoritative envelope schema, per-type byte cap table, close codes, and the **32-byte aligned binary car transform frame** (upgraded from 28 bytes in P0; see `docs/DECISIONS.md`).

## B1 Architecture, Protocol and Infrastructure
- **Layout**: `server.ts` (HTTP + WS entry, `/healthz`, graceful shutdown) and `server/` (`rooms.ts`, `sketch.ts`, `track.ts`, `voiceSignal.ts`, `rateLimit.ts`, `firebaseAdmin.ts`, `antiCheat.ts`); `src/shared/` (`protocol.ts`, `constants.ts`, `scoring.ts`, `fuzzyMatch.ts`, `trkCodec.ts`, `validators.ts`: pure modules imported by both sides); `src/ui/` (design-system primitives); `src/components/`, `src/services/`, `src/data/`, `src/games/{sketch,track,tfi}/`.
- **Envelope**: Every message is `{ v: 1, t: '<domain>:<event>', ... }` inside one Zod discriminated union. Binary frames start with a 1-byte opcode. Unknown, malformed, deeply nested (`> 8` levels), or oversized frames are dropped and counted per connection; 20 violations in a minute close the socket (`4008`).
- **Size Caps by Type**: Single P0 transport ceiling `WS_MAX_PAYLOAD = 32 KB` (`32768 B`), with per-type caps enforced via `MESSAGE_TYPE_CAPS` (`chat:send` 512 B; `session:hello`, `room:create`, `room:join` 2 KB; future phase entries `sketch:ops` 32 KB, `sketch:keyframe` 512 KB, `track:submit` 64 KB, `track:import` 32 KB declared as disabled P0 entries; binary car transform frames 32 bytes each).
- **Rate Limits (Sliding Window)**: Chat 3 per 2 s; sketch ops 40 messages/s per drawer; car frames 25/s per car; room creates 5 per 60 s per IP; room joins 5 per 10 s per IP; room-code guesses 10 per minute per IP, then a 60 s lockout.
- **Binary Car Frame (32 bytes, little-endian, 4-byte aligned)**: `u8 opcode` (`0x01`); `u8 playerIdx` (overwritten server-side); `u8 flags` (bits 0–1 index of dropped quaternion component, bit 2 brake, bit 3 boost, bit 4 drift, bit 5 airborne, bits 6–7 must be 0); `u8 reserved` (must be 0); `u16 seq` (wrap-aware); `u16 timestamp` (`ms mod 65536`, wrap-aware); `3 x f32 position` (`X/Z ∈ [-2000, 2000]`, `Y ∈ [-50, 500]`); `3 x i16 smallest-three quaternion` (scale `32767 / 0.7071`, squared norm `<= 1.0005`); `u16 speed` in `0.01 m/s`; `u8 checkpoint index`; `u8 lap`; `i8 steer`; `u8 throttle and brake` packed 4+4 bits.
- **Identity & Cloned-Tab Deduplication**: Per-tab `playerId` deduplicated on boot via non-blocking Web Lock (`studio-arcade:identity:<playerId>`) plus a server-issued 128-bit `sessionToken` in `sessionStorage`, and preferred display name in `localStorage`. Reclaiming a seat requires both `playerId` and `sessionToken`. Superseded sockets close with `4002` (`session_superseded`) and never auto-reconnect.
- **Clock Sync**: `sys:ping`/`sys:pong` every 5 s using `performance.now()`; offset = median of the 3 lowest-RTT samples among the last 5 samples of `serverTime - (t0 + rtt / 2)`, clamped so `estimatedServerTime()` is strictly monotonic. Immediate liveness ping on `visibilitychange` / `online` with a 2 s pong timeout.
- **Server Hardening**: In-memory room registry with per-connection generation guards; ping every 15 s and terminate at 30 s; tier-1 backpressure shedding when `ws.bufferedAmount > 256 KB`; proxy-aware IP extraction (`TRUST_PROXY_HOPS` Nth from right of `X-Forwarded-For`); capacity limits (`MAX_ROOMS=200`, `MAX_PLAYERS_PER_ROOM=12`, `MAX_SOCKETS_PER_IP=16`, `MAX_TOTAL_SOCKETS=1500`); strict Origin allow-list; `/healthz` with uptime, room count, socket count, and memory; graceful `SIGTERM`/`SIGINT`; structured JSON logs; empty rooms deleted after 60 s.
- **Firebase**: Offline-first by default when env vars are omitted; dynamically imported in P1+ after first interactive paint.
- **Voice**: WebRTC mesh for up to 8 peers (Phase P2).
- **Bundles**: Hub at most 200 KB gzipped JS.

## B2 Design-System Details ("Studio Glass")
- **Light (Default)**: Canvas `#F5F5F7`, Surface `#FFFFFF`, Secondary `#E8E8ED`, Ink `#1D1D1F`, Ink-2 `#6E6E73`, Hairline `rgba(60,60,67,0.12)`, Glass `rgba(255,255,255,0.72)` with `backdrop-filter: blur(24px) saturate(180%)`.
- **Obsidian (Dark)**: Canvas `#000000`, Surface `#1C1C1E`, Tertiary `#2C2C2E`, Ink `#F5F5F7`, Ink-2 `#8E8E93`, Hairline `rgba(255,255,255,0.12)`, Glass `rgba(28,28,30,0.72)`.
- **Accents**: Solid monochrome primary buttons (`#1D1D1F` in light, `#FFFFFF` in dark). Focus ring Apple Blue `#007AFF` / `#0A84FF`. Semantic status: Success `#34C759`, Warning `#FF9500`, Danger `#FF3B30` always paired with text and icon.

## B3–B7 Phase Specifications
- **P1**: Design system primitives (`src/ui/`), zero-flash theme toggle, `EntryScreen.tsx`, `GameSelector.tsx`, TFI launcher card & Error Boundary (hidden until TFI files are added).
- **P2**: `Lobby.tsx`, `voiceEngine.ts`, `voiceSignal.ts`, `DynamicVoicePill.tsx`, `soundFx.ts` core.
- **P3–P6**: Sketch authoritative server, 400+ word bank, fuzzy matcher, competitive scoring, dual-layer 1200×900 canvas engine, and iPadOS Freeform UI.
- **P7–P14**: Track 120 Hz Three.js + Rapier3D engine, RaycastCar physics, 22 modular pieces, 4 natural-light biomes, 12 official tracks + headless bot driver, swept-OBB checkpoints, 20 Hz multi-ghosts, 3D editor + `TRK1` share codec, cyclorama garage, and live multiplayer (`32-byte` binary transform relay).
- **P15–P17**: Procedural Web Audio synthesizer, quality presets, adaptive DPR, QA matrix, and Stretch goals.
