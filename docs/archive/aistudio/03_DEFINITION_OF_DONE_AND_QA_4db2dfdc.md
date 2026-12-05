# Definition of Done & Local Device Profiling Playbook

## Measurable Acceptance Criteria (Gate for Shipping)
| Metric | Target | How Verified |
| :--- | :--- | :--- |
| **Visual Integrity (Frame 1)** | Road, kerbs, barriers, car, sky & scenery visible on **12/12 circuits** | `scripts/verify-screenshots.mjs` PNG review |
| **Unique Circuits** | 12 distinct circuit geometry hashes, 3 sectors, elevation & corner lists | Unit test + `verify-report.json` |
| **Bot Completion** | `trackBot.ts` completes 1 clean lap on **12/12 circuits** (0 tunneling / 0 falls) | Automated Vitest / Node bot suite |
| **Laptop FPS (Medium/High)** | ≥ 60 fps (`p95 frame time ≤ 18 ms`) | DevTools trace + `F3` HUD + `verify-report.json` |
| **Mobile FPS (Mid-Range Phone)** | ≥ 60 fps on Medium / ≥ 30 fps floor on Low; ≤ 75 / ≤ 45 draw calls | Android `chrome://inspect` / iOS HUD capture |
| **Bundle & Download Budget** | Hub initial JS `< 200 KB` gzip; Track total download ≤ `6–12 MB` | `npm run build` + `rollup-plugin-visualizer` |
| **Stability & Netcode** | `0` console errors; `0` `bad_frame` server violations across join→leave→rejoin | Playwright 2-tab stress test |
| **Memory Hygiene** | `renderer.info.memory` returns to baseline after 5–10 consecutive track switches | Automated Playwright memory probe |
| **Build Gates** | `npm run typecheck`, `npm test`, `npm run build` all green | Local CLI |

## How to Profile on Your Own Devices
1. **In-Game Telemetry HUD (`F3` or tap Debug pill on mobile):** Shows live `FPS`, `p95 ms`, `Draw Calls`, `Triangles`, `Geometries`, `Textures`, and current `Tier`.
2. **Laptop (Chrome/Edge):** DevTools → Performance → set CPU `4x slowdown` to emulate mid-range phone → record 10s driving → verify zero long frames > 16.6 ms and zero GC sawtooth spikes.
3. **Android Phone:** Enable USB Debugging → connect via USB → open `chrome://inspect/#devices` on laptop → inspect your local Vite URL (`npm run dev -- --host`).
4. **iPhone (Safari):** Settings → Safari → Advanced → Web Inspector → inspect via Mac Safari, or screenshot the on-screen mobile Telemetry pill while driving.
