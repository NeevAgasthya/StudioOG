# Studio Arcade — Phase P0: Foundation, Protocol & Real-Time Server (Revised)

Phase P0 establishes the authoritative real-time foundation for Studio Arcade: a hardened Node + WebSocket server, a strict versioned protocol with 32-byte binary transform framing, canonical protocol documentation, and a minimal Studio Glass room-and-chat workbench with disposable probe-socket verification.

## User Review & Critical Decisions

> [!IMPORTANT]
> All 20 P0 corrections and additions have been incorporated into this revised plan. Review the updated architecture below and click **Proceed** to begin implementation.

- **Confirmed Scope**: Deliver **strict P0 only** (Foundation, Protocol, Server, minimal P0 workbench UI, documentation, and automated Vitest gate suite). P1+ design-system primitives (tabs, drawers, hub screens) remain deferred to P1.
- **Confirmed TFI Slot Handling**: Keep the TFI launcher hidden until TFI modules are added to the workspace, documented in the project audit.
- **Confirmed Persistence Posture**: Run **offline-first** locally while declaring optional Firebase client/admin variables in the environment template for future phases.
- **Revised Identity & Session Discipline**: Deduplicate cloned browser tabs on boot via Web Locks; never auto-reconnect on close code `4002` (`session_superseded`); guard socket close/error handlers with per-connection generation numbers; disambiguate duplicate room display names (`" 2"`, `" 3"`, ...).
- **Revised Transport & Binary Contract**: Enforce a single P0 ceiling `WS_MAX_PAYLOAD` (32 KB) with a per-type cap table declaring future phase caps as disabled entries; upgrade the binary car transform frame from 28 bytes to **32 bytes** (with wrap-aware 16-bit sequence and timestamp comparison, world coordinate bounds, and quaternion norm checks).

---

## 1. Overview & Core Concept

- **What It Does**: Provides the live multiplayer backbone shared by all Studio Arcade games. Browser tabs connect over a single WebSocket endpoint to create or join 6-character rooms, synchronize monotonic clocks against the server, exchange sanitized real-time chat, and survive disconnects with cryptographic seat reclamation—protected by strict payload validation, capacity limits, proxy-aware rate limiting, and violation cutoffs.
- **Target Audience / Persona**: Players joining instant browser multiplayer rooms across desktop and mobile Safari/Chrome, and engineers validating protocol safety, reconnect ordering, and capacity boundaries before building game layers in P1+.
- **Key Value**: Locks down tricky real-world multiplayer failure modes in P0—duplicated tabs sharing storage, race conditions when an old socket closes after a new socket authenticates, mobile Safari zombie sockets, room-code brute-forcing, and prototype-pollution payloads—so later phases build on an airtight transport layer.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **Tab Boot & Identity Deduplication**: On boot, the client requests a non-blocking Web Lock (`studio-arcade:identity:<playerId>` with `ifAvailable: true`). If another live tab already holds that lock (cloned tab), this tab generates a fresh `playerId`, clears any copied session token and room code, and acquires a lock on the new identity for its lifetime. If `navigator.locks` is absent, close code `4002` safely resolves collisions.
2. **Create or Join Room**: Users enter a sanitized display name (1–16 chars; duplicate names in the same room receive `" 2"`, `" 3"` suffixes from the server) and either create a new 6-character room or join via code / `?room=CODE`.
3. **Live Multi-Tab Roster & Chat**: Connected tabs render the live room roster (Host badge, online/grace-period state, copy code button), monotonic server clock offset, and real-time sanitized chat. Over-limit chat messages are rejected cleanly by the server with `invalid_input` rather than silently truncated.
4. **Superseded Session Recovery (`4002`)**: If the same session opens elsewhere, the replaced socket closes with `4002`. The client suppresses auto-reconnect and displays `"This session is open in another tab"` with a `"Use this tab"` action button.
5. **Disposable-Probe Protocol Checks**: A native `<details>/<summary>` disclosure lets anyone trigger six live protocol verification checks over a disposable probe socket (never touching the user's active socket or violation budget), showing **Expected**, **Observed**, and **Pass/Fail** (3-second timeout = Fail) from real server replies:
   1. Malformed JSON → `bad_frame`
   2. 33 KB text frame → close code `1009`
   3. `hello` with wrong protocol version → `bad_version`, then close `4001`
   4. Binary frame with unknown opcode → `bad_frame`
   5. `chat:send` before joining a room → `not_in_room`
   6. Join with a forged token → `unauthorized`

### Visual Identity & Theme
- **Aesthetic Direction**: Calm Apple-grade **Studio Glass** restraint—generous whitespace, single-elevation surfaces, hairline dividers, solid monochrome primary actions, and zero neon, gradients, decorative blobs, or static pill clutter.
- **Color Palette & Mood**: Light default (`#F5F5F7` canvas, `#FFFFFF` elevated surfaces, `#E8E8ED` secondary surfaces, `#1D1D1F` ink, `#6E6E73` secondary ink, `rgba(60,60,67,0.12)` hairlines). Solid monochrome `#1D1D1F` primary buttons, `#007AFF` focus rings, and semantic status accents (`#34C759` success, `#FF9500` warning, `#FF3B30` danger) always paired with text and icons.
- **Typography & Layout**: System Apple/Sans stack with `-0.03em` headline tracking and strict `tabular-nums` for room codes, timestamps, RTT/clock offset, and probe results.
- **Strict P0 Layout Discipline**: Two-column desktop workbench (`Roster` on the left, `Chat` + `<details>` `Protocol Checks` on the right). Below `768 px`, collapse into **one stacked column** (`Roster`, `Chat`, `Protocol Checks`) with a sticky chat composer respecting `env(safe-area-inset-*)`—no mobile tab bar or drawer (those design-system primitives belong to P1).

### Interactive Feedback & Motion
- **Micro-Interactions**: Crisp `120 ms` press feedback (`active:scale-[0.97]`) and `240 ms` transform/opacity transitions, honoring `prefers-reduced-motion`.
- **Complete States**: Explicit connecting, empty-room, active-room, session-superseded (`4002`), offline/reconnecting, rate-limited, and error states with calm, plain-language copy (zero exclamation marks).

---

## 3. Key Product Decisions & Trade-Offs

- **Connection Generation Guards & Cloned-Tab Web Locks**:
  - *Chosen Approach*: Tag every server-side socket attachment with a monotonic connection generation so stale close/error callbacks are ignored; acquire per-tab Web Locks on client boot.
  - *Why*: Prevents late close events from a superseded socket from triggering grace timers, ejecting an active player, or erroneously migrating host, and prevents browser-cloned tabs from colliding on copied `sessionStorage`.
- **Single P0 Payload Ceiling & Untrusted JSON Pipeline**:
  - *Chosen Approach*: Enforce `WS_MAX_PAYLOAD = 32 KB` in P0 alongside a centralized per-type cap table that declares future phase ceilings (`sketch:keyframe` 512 KB, `track:submit` 64 KB) as disabled entries. Parse inbound text strictly in order: byte cap → `JSON.parse` in `try/catch` → max nesting depth (8) check → strict Zod schema producing fresh objects.
  - *Why*: Eliminates prototype-pollution vectors and deeply nested DoS payloads without writing a custom JSON parser, while making future ceiling increases explicit and auditable.
- **32-Byte Aligned Binary Car Transform Frame**:
  - *Chosen Approach*: Upgrade the binary car frame from 28 bytes to 32 bytes to carry an explicit 1-byte opcode, 1-byte player index, 1-byte flags (bits 0–1 dropped quaternion index, bits 2–5 brake/boost/drift/airborne, bits 6–7 zero), 1-byte reserved zero byte, 16-bit sequence, 16-bit sender simulation timestamp (`ms mod 65536`), 3× `float32` position, 3× `int16` smallest-three quaternion, `uint16` speed, checkpoint, lap, steer, and packed throttle/brake. Enforce world bounds (`X/Z ±2000 m`, `Y -50..500 m`), quaternion squared-length ceiling (`1.0005`, then normalize), and wrap-aware 16-bit ordering (`1 ≤ ((a - b) & 0xFFFF) ≤ 32767`).
  - *Why*: Achieves natural 4-byte alignment, prevents out-of-order replay or NaN/out-of-world teleport injection, and cleanly separates P0's `LobbyChatAdapter` (which rejects binary frames with `bad_frame`) from a test-only binary relay adapter verifying player-index overwrite and tier-1 backpressure.
- **Monotonic `performance.now()` Clock & Mobile Safari Zombie Detection**:
  - *Chosen Approach*: Compute client clock samples solely from `performance.now()` using the median of the 3 lowest-RTT samples among the last 5, clamping `estimatedServerTime()` to never decrease. On `visibilitychange` (to visible) or `online`, send an immediate ping and force-reconnect if no pong arrives within `2 s`.
  - *Why*: Immune to wall-clock jumps and detects half-open sockets left behind when Mobile Safari suspends background tabs.
- **Honest Tooling & Unified Protocol Reference**:
  - *Chosen Approach*: Publish a single canonical protocol specification document linked from the master spec (with all 28-byte references updated to 32 bytes and logged in decisions). Only configure real linting if ESLint is available and working—never substitute a fake lint script.

---

## 4. Technical Architecture & Data Strategy

### Architecture & Component Diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                         Browser Client (React + Vite)                        │
│  ┌───────────────────────┐   ┌────────────────────────┐   ┌───────────────┐  │
│  │ P0 Workbench UI       │◄─►│ Reconnecting WS Client │◄─►│ Tab Identity  │  │
│  │ • Name & Room Entry   │   │ • performance.now()    │   │ • Web Lock    │  │
│  │ • Roster & Live Chat  │   │   Monotonic Clock Sync │   │   Dedup       │  │
│  │ • 4002 Superseded UI  │   │ • stateSeq Reset/Guard │   │ • sessionStore│  │
│  │ • <details> 6 Checks  │   │ • 2s Visibility Probe  │   │ • localStore  │  │
│  │   (Disposable Probe)  │   │ • No Auto-Reconn 4002  │   │   (Name Only) │  │
│  └───────────────────────┘   └───────────┬────────────┘   └───────────────┘  │
└──────────────────────────────────────────┼───────────────────────────────────┘
                                           │ WS (/ws) + GET /healthz
┌──────────────────────────────────────────▼───────────────────────────────────┐
│                     Node Server (Express + ws on :3000)                      │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Capacity, Proxy IP & Inbound Guard Pipeline                            │  │
│  │ 1. Trusted Proxy IP (Nth from right of X-Forwarded-For, N=hops)        │  │
│  │ 2. Limits: MAX_TOTAL_SOCKETS (1500), MAX_SOCKETS_PER_IP (16)           │  │
│  │ 3. Origin Allow-List & WS_MAX_PAYLOAD (32 KB -> close 1009)            │  │
│  │ 4. JSON: Per-Type Cap -> JSON.parse -> Depth <= 8 -> Strict Zod        │  │
│  │ 5. Sliding-Window Rate Limits & 20-Violation/min Cutoff                │  │
│  └───────────────────────────────────┬────────────────────────────────────┘  │
│                                      ▼                                       │
│  ┌────────────────────────┐   ┌───────────────────────┐   ┌───────────────┐  │
│  │ Room Registry          │   │ Room Adapters         │   │ Ops & Health  │  │
│  │ • MAX_ROOMS (200)      │   │ • LobbyChatAdapter    │   │ • /healthz    │  │
│  │ • MAX_PLAYERS (12)     │   │   (rejects binary)    │   │ • 15s/30s Ping│  │
│  │ • Generation Guards    │   │ • Test Relay Adapter  │   │ • 256KB Shed  │  │
│  │ • 4002 Supersede Flow  │   │   (tests-only: idx    │   │ • JSON Logs   │  │
│  │ • Name Deduplication   │   │    overwrite & tier1) │   │ • SIGTERM/INT │  │
│  └────────────────────────┘   └───────────────────────┘   └───────────────┘  │
└──────────────────────────────────────────┬───────────────────────────────────┘
                                           ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Shared Pure Modules (Client & Server)                    │
│  • Versioned Protocol (v: 1), Error/Close Codes & Per-Type Cap Table         │
│  • 32-Byte Binary Car Frame Codec (Wrap-Aware u16, Bounds, Quat Norm <=1.0005)│
│  • Unambiguous 6-Char Room Codes, Name/Chat Sanitizer & Depth Validator      │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State
- **Tab Identity & Session**: Each tab holds a Web Lock for its `playerId` (`sessionStorage`) plus `sessionToken` and active `roomCode`, while preferred display name persists in `localStorage`. On `welcome`, the server issues a 128-bit hex `sessionToken` and the client resets its `lastStateSeq` to discard out-of-order snapshots strictly within the active connection.
- **Room & Seat State**: Tracks `code`, `hostId`, monotonic `stateSeq`, `players` (public profile, deduplicated `displayName`, connection generation, online/grace status, private `sessionToken`), and bounded recent chat messages. Empty rooms expire after `60 s`; disconnected players have a `30 s` reclaim window.
- **32-Byte Binary Car Frame**:
  - Byte `0`: `u8 opcode` (`0x01` = car transform)
  - Byte `1`: `u8 playerIdx` (overwritten server-side on relay)
  - Byte `2`: `u8 flags` (bits 0–1 dropped quaternion component `0=x, 1=y, 2=z, 3=w`; bit 2 brake; bit 3 boost; bit 4 drift; bit 5 airborne; bits 6–7 must be `0`)
  - Byte `3`: `u8 reserved` (must be `0`)
  - Bytes `4..5`: `u16 seq` (little-endian, wrap-aware)
  - Bytes `6..7`: `u16 timestamp` (sender sim time in `ms mod 65536`, wrap-aware)
  - Bytes `8..19`: `3 × f32 position` (`X/Z ∈ [-2000, 2000]`, `Y ∈ [-50, 500]`)
  - Bytes `20..25`: `3 × i16 smallest-three quaternion` (`scale 32767 / 0.7071`; reject if reconstructed squared norm `> 1.0005`, then normalize)
  - Bytes `26..27`: `u16 speed` (`0.01 m/s`)
  - Byte `28`: `u8 checkpoint`
  - Byte `29`: `u8 lap`
  - Byte `30`: `i8 steer`
  - Byte `31`: `u8 throttleBrake` (4+4 bits)

### Interactive Component & State Mapping
- **Identity & Room Controls**: Validates display name (`1–16` chars) and 6-char room code; sends `session:hello` (receiving `session:welcome` and resetting `stateSeq`), then `room:create` or `room:join`; syncs URL `?room=CODE`.
- **Superseded Session Banner (`4002`)**: Triggered strictly on WebSocket close code `4002`; disables automatic reconnection and provides a `"Use this tab"` button that initiates a fresh reconnect and reclaims the session.
- **Room Roster & Chat Feed**: Renders authoritative `room:state` updates (including deduplicated names and host migration) and `chat:message` broadcasts; displays inline validation feedback when over-limit chat returns `invalid_input` or rapid messages return `rate_limited`.
- **Protocol Checks Disclosure (`<details>`)**: Opens a disposable probe WebSocket per check (isolated from the active session), performs the required handshake (valid `hello` for checks 1, 2, 4, 5, 6; wrong-version `hello` for check 3), enforces a `3 s` timeout per check, and renders a tabular Expected / Observed / Pass-Fail summary.

### Verified Security Safeguards
- **Layered Capacity & Proxy-Aware Rate Limits**: Extracts client IP as the Nth entry from the right of `X-Forwarded-For` (`TRUST_PROXY_HOPS`, default `0` → socket address; logs raw header once at boot in deployment), enforces env-overridable caps (`MAX_ROOMS=200`, `MAX_PLAYERS_PER_ROOM=12`, `MAX_SOCKETS_PER_IP=16`, `MAX_TOTAL_SOCKETS=1500`) returning `server_busy` or `too_many_connections`, separates room creation (`5/min/IP`) from room joins (`5/10s/IP`), throttles room-code guessing (`10/min/IP` → `60 s` lockout), and closes sockets after `20` protocol violations in `60 s`.
- **Strict Parsing & Prototype-Pollution Immunity**: Enforces `WS_MAX_PAYLOAD` (`32 KB` in P0) and per-type byte limits prior to `JSON.parse`, rejects payloads deeper than `8` nesting levels, parses through strict Zod schemas returning clean objects, rejects over-limit chat with `invalid_input` (never silent truncation), and renders all untrusted strings through React text bindings.
- **Session Isolation & Zero Secret Leakage**: Enforces cryptographic 128-bit `sessionToken` ownership on seat reclaim, strips tokens from all room snapshots and logs, guards lifecycle callbacks with socket generation numbers, and isolates probe checks onto disposable sockets.

### Verification Plan (P0 Gate)
1. **Typecheck & Build**: Run `npm run typecheck` and `npm run build` cleanly; confirm real linting status transparently (never fabricate a lint script).
2. **Automated Vitest Suite (`npm test`)**:
   - **Unit Tests**: Zod protocol schemas & error codes, per-type cap table & depth limit (including prototype-pollution keys), 32-byte binary codec (round-trip precision, wrap-aware `seq`/`timestamp`, world bounds, quaternion norm `> 1.0005` rejection, nonzero reserved/flag bits), monotonic `performance.now()` clock sync, trusted proxy IP parser, room codes, name deduplication, and rate limiters.
   - **Live Server Integration Tests**: Multi-client room create/join/chat; duplicate display name suffixing; stale-generation close ordering (old socket closes after new socket authenticates without triggering grace timer or host migration); close code `4002` supersede flow; all 6 Protocol Checks; `LobbyChatAdapter` binary rejection; test-only binary relay adapter proving `playerIdx` overwrite and tier-1 backpressure shedding; capacity limit rejections (`server_busy`, `too_many_connections`); `/healthz` accuracy.
3. **Documentation Deliverables**: Publish unified protocol reference (`PROTOCOL.md`) linked from `SPEC.md` (with all 28-byte references updated to 32 bytes), initial workspace audit, decision log, and verified P0 status report.
