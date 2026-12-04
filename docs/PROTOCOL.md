# Studio Arcade — Canonical Wire Protocol Specification (v1)

This document defines the canonical wire protocol for Studio Arcade across all phases (`P0`–`P11`). Both `server.ts` and browser clients import shared schemas and binary codecs from `src/shared/protocol.ts`.

---

## 1. Transport & Connection Lifecycle

- **Endpoint**: `ws://<host>/ws` (or `wss://<host>/ws` under TLS) on the same HTTP server port (`3000` in development and production).
- **Transport Ceiling**: `WS_MAX_PAYLOAD = 32768` bytes (`32 KB`). Any frame exceeding `WS_MAX_PAYLOAD` is immediately terminated by the WebSocket server with close code `1009` (`Message Too Big`).
- **Heartbeat**: Server sends an RFC 6455 WebSocket `ping` every `15 s` and terminates connections that have not responded within `30 s`.
- **Client Clock Sync & Visibility Liveness Probe**: Clients send `sys:ping` every `5 s` using `performance.now()` timestamps. On `visibilitychange` (to `visible`) or `online`, clients immediately send a `sys:ping` and force-reconnect if no `sys:pong` arrives within `2 s` (detecting Mobile Safari suspended zombie sockets).

---

## 2. Untrusted JSON Pipeline & Per-Type Byte Caps

Every inbound text frame passes strictly through five stages before reaching any room or session handler:

1. **Transport & Per-Type Byte Cap**: Verify UTF-8 byte length against `WS_MAX_PAYLOAD` (`32 KB`) and `MESSAGE_TYPE_CAPS[t]`.
2. **Safe JSON Parse**: Parse inside `try / catch`; malformed JSON returns `sys:error` (`code: "bad_frame"`).
3. **Nesting Depth & Prototype-Pollution Guard**: Reject payloads with nesting depth `> 8` or own properties named `__proto__`, `constructor`, or `prototype` with `bad_frame`.
4. **Protocol Version Check**: Every JSON envelope must carry `v: 1`. Any other version returns `sys:error` (`code: "bad_version"`) and closes the socket with code `4001`.
5. **Strict Zod Schema & Domain Validators**: Parse through `ClientMessageSchema` (`.strict()`) and domain validators (`validateDisplayName`, `validateChatText`, `normalizeRoomCode`). Over-limit chat messages (`> 240` chars) return `invalid_input` and are never silently truncated.

### Per-Type Cap Table (`MESSAGE_TYPE_CAPS`)

| Message Type | Max Bytes | Enabled in P1 | Target Phase |
| :--- | :---: | :---: | :---: |
| `session:hello` | 2,048 B | Yes | P0 |
| `profile:update` | 2,048 B | Yes | P1 |
| `room:create` | 2,048 B | Yes | P0 |
| `room:join` | 2,048 B | Yes | P0 |
| `room:quickplay` | 2,048 B | Yes | P1 |
| `room:leave` | 1,024 B | Yes | P0 |
| `lobby:ready` | 512 B | Yes | P1 |
| `lobby:game` | 512 B | Yes | P1 |
| `lobby:rules` | 4,096 B | Yes | P1 |
| `lobby:start` | 512 B | Yes | P1 |
| `lobby:moderate` | 1,024 B | Yes | P1 |
| `voice:signal` | 16,384 B | Yes | P1 |
| `chat:send` | 512 B | Yes | P0 |
| `sys:ping` | 512 B | Yes | P0 |
| `sketch:ops` | 32,768 B | No (`unsupported_type`) | P3 |
| `sketch:keyframe` | 524,288 B | No (`unsupported_type`) | P3 |
| `track:import` | 32,768 B | No (`unsupported_type`) | P12 |
| `track:submit` | 65,536 B | No (`unsupported_type`) | P14 |

---

## 3. Session Identity, Generation Guards & Close Codes

- **Tab Identity Deduplication**: On boot, each browser tab requests a non-blocking Web Lock `studio-arcade:identity:<playerId>` (`ifAvailable: true`). If another live tab already holds that lock (cloned tab), the new tab mints a fresh `playerId` and clears copied `sessionStorage` tokens.
- **Seat Ownership**: On `session:hello`, the server issues a 128-bit cryptographic `sessionToken`. Reclaiming an existing seat requires matching both `playerId` and `sessionToken`. `sessionToken` is never included in any `room:state` broadcast or log.
- **Connection Generation Guards**: Each socket attachment increments a monotonic server generation counter. When a socket closes, the server compares its generation against `seat.activeGeneration`; stale close events from replaced sockets are ignored so they never trigger grace timers or host migration.
- **Close Codes**:
  - `1009`: Frame exceeds `WS_MAX_PAYLOAD` (`32 KB`).
  - `4001`: Unsupported protocol version (`bad_version`).
  - `4002`: Session superseded by a newer tab/connection (`session_superseded`). Clients MUST NOT auto-reconnect on `4002`.
  - `4008`: Connection closed after `20` protocol violations within `60 s`.

---

## 4. Lobby Rules, Moderation & WebRTC Mesh Voice Signaling (P1)

- **Quick-Play (`room:quickplay`)**: Searches for an open room in `LOBBY` phase (optionally matching `game?: "sketch" | "track"`) where the caller is not in `bannedPlayerIds` and `seats.size < effectiveMaxPlayers`. If none exists, creates a new room.
- **Dynamic Host Rules (`lobby:rules` & `lobby:game`)**:
  - Sketch rules (`2–12` players): `rounds` (`1..10`), `drawTimeSec` (`15..240`), `mode` (`CLASSIC | HIDDEN | COMBO | BLIND_INK | SPEED_BLITZ`), `customWordsMode` (`OFF | MIX | CUSTOM_ONLY`), `customWords` (up to `60` words, `1..20` chars each), `maxPlayers` (`2..12`).
  - Track rules (`2–8` players): `mode` (`TIME_ATTACK_LIVE | GRAND_PRIX_CUP | KNOCKOUT`), `trackId`, `sessionMinutes` (`3 | 5`), `laps` (`1..10`), `maxPlayers` (`2..8`).
- **Start Countdown & Spectator Late-Join (`lobby:start`)**:
  - Host `action: "start"` transitions `phase` from `LOBBY` to `COUNTDOWN` with `countdownEndsAtMs = now + 3000`, then automatically transitions to `IN_GAME`.
  - Any player joining while `phase === "IN_GAME"` is marked `isSpectator: true`.
- **Host & Guest Moderation (`lobby:moderate`)**:
  - Host actions: `promote` (transfers host role), `kick` (evicts seat and sends `room:kicked` with `reason: "kicked"`), `ban` (adds `playerId` to `room.bannedPlayerIds` and sends `room:kicked` with `reason: "banned"`; subsequent `room:join` returns `room_banned`).
  - Guest action: `votekick` opens a `20 s` voting window against a non-host player (`requires >= 3` connected players in room). When a strict majority of other connected players (`floor(otherConnected / 2) + 1`) vote within `20 s`, the target is evicted with `reason: "votekicked"`.
- **WebRTC Mesh Voice (`voice:signal`)**:
  - Signal types: `join`, `leave`, `speaking`, `offer`, `answer`, `ice`.
  - Enforces an 8-peer mesh ceiling (`MAX_VOICE_PEERS = 8`). When `room.seats.size > 8`, `room.voiceLockedByCapacity` is `true` and non-leave `voice:signal` messages return `sys:error` (`code: "voice_capacity_exceeded"`).

---

## 5. 32-Byte Aligned Binary Car Transform Frame

Upgraded from the legacy 28-byte draft to an aligned **32-byte little-endian binary frame**:

| Byte Offset | Type | Field | Description & Validation Rules |
| :---: | :---: | :--- | :--- |
| `0` | `u8` | `opcode` | Must be `0x01` (`BINARY_OPCODE_CAR_TRANSFORM`). |
| `1` | `u8` | `playerIdx` | `0..255`. Overwritten server-side with `seat.playerIdx` before relay. |
| `2` | `u8` | `flags` | Bits `0–1`: dropped quaternion index (`0=x, 1=y, 2=z, 3=w`); Bit `2`: braking; Bit `3`: boosting; Bit `4`: drifting; Bit `5`: airborne; Bits `6–7`: reserved, **must be `0`**. |
| `3` | `u8` | `reserved` | Alignment padding, **must be `0`**. |
| `4..5` | `u16` | `seq` | Little-endian sequence number. Wrap-aware comparison: `1 <= ((next - prev) & 0xFFFF) <= 32767`. |
| `6..7` | `u16` | `timestamp` | Sender simulation time in `ms mod 65536` (little-endian, wrap-aware). |
| `8..19` | `3 × f32` | `position` | `x, y, z` in meters (little-endian). Must be finite with `X, Z ∈ [-2000, 2000]` and `Y ∈ [-50, 500]`. |
| `20..25` | `3 × i16` | `quaternion` | Smallest-three kept components scaled by `round(32767 / 0.70710678)`. Rejected if reconstructed kept squared norm `> 1.0005`, then normalized. |
| `26..27` | `u16` | `speed` | Speed in `0.01 m/s` units (`0..65535`). |
| `28` | `u8` | `checkpoint` | Current checkpoint index (`0..255`). |
| `29` | `u8` | `lap` | Current lap (`0..255`). |
| `30` | `i8` | `steer` | Quantized steering input (`-127..127` mapped to `[-1, 1]`). |
| `31` | `u8` | `throttleBrake` | High nibble (`bits 4–7`): throttle `0..15`; Low nibble (`bits 0–3`): brake `0..15`. |
