# The 15 Easily Forgotten Details That Make a Browser Racer 1000% Better

1. **Fix Triangle Winding at the Generator Level:** Verify ribbon triangle normal dot-product against track up-vector (`dot(cross(v1-v0, v2-v0), up) > 0`). Never slap `DoubleSide` onto road meshes as a band-aid—it doubles fragment overdraw and hides inverted normals.
2. **Decouple Physics Mesh from Visual Mesh:** Never feed decorative kerbs, trees, grandstands, or tire walls into Rapier's trimesh collider. Weld a clean smooth asphalt + barrier physics ribbon and evaluate `ASPHALT | KERB | GRASS | GRAVEL | OFFROAD` surface grip via fast spline distance `(s, lateralOffset)` lookup.
3. **Shadow-Map Texel Snapping:** Snap the car-following directional shadow camera's light-space center to whole shadow-texel units every frame (`texelSize = (frustumWidth) / shadowMapSize`) to eliminate shimmering/crawling shadow edges.
4. **Pre-Compile Shaders Before Countdown:** Call `renderer.compile(scene, camera)` and pre-allocate pooled skidmarks, tire smoke, sparks, and hologram ghosts during `LOADING` so frame 1 of drifting/boosting never stalls 200 ms.
5. **F1 Scale Calibration:** A 5.5 km circuit at 180 km/h feels slow and boring. Either run F1 speeds (`300–330 km/h`, `85–92 m/s`) with tuned braking/downforce OR scale real layouts to `0.62×` length (`2.8–3.8 km`) with generous `14–16 m` widths so laps take a punchy 55–75 seconds.
6. **High-Speed Corner Readability on Small Phone Screens:** Place `150m`, `100m`, and `50m` brake-marker boards before every heavy braking zone, high-contrast crimson/porcelain FIA apex kerbs, colored runoff aprons, and horizon landmarks behind turn-in points.
7. **Zero Heap Allocations Per Frame:** Pre-allocate `THREE.Vector3`, `Quaternion`, `Matrix4`, and `Color` scratch objects outside `requestAnimationFrame`. Zero `new` calls and zero React `setState` calls inside the render/physics loop.
8. **True WebGL Disposal Across Track Switches:** Dispose every `BufferGeometry`, `Material`, `Texture`, and `InstancedMesh` when switching tracks. Verify `renderer.info.memory.geometries` and `.textures` return to baseline across 10 switches.
9. **Fix `bad_frame` Post-Leave Race Condition Cleanly:** Include `matchId` / `roomStateSeq` in the client lifecycle, flush/stop the 20 Hz car-frame interval synchronously before sending `leave`, and add a 1.5 s server-side post-leave ignore window for stale in-flight binary frames so legitimate players never accrue violation strikes.
10. **Multi-Tab Identity Isolation:** Store `playerId` and `sessionToken` in `sessionStorage` (per-tab) so opening two tabs locally to test multiplayer never hijacks Player 1's seat.
11. **Mobile Safari Survival Kit:**
    * Resume `AudioContext` on the first `pointerdown` gesture.
    * Track multi-touch by independent `pointerId` (left thumb steer + right thumb throttle/brake simultaneously).
    * Apply `touch-action: none`, `user-select: none`, and `env(safe-area-inset-*)`.
    * Listen for `webglcontextlost` and `visibilitychange` to pause cleanly and recover without a black screen.
12. **Sensory Depth Beyond Engine Pitch:** Add kerb rumble vibration (audio + subtle `navigator.vibrate` on Android), wind rush above `150 km/h`, gravel-trap spray hiss, brake-disc glow under heavy braking, and subtle chassis weight transfer (squat/dive/roll).
13. **Zero-Reload Instant Restart (<50 ms):** Pressing `R` or `Enter` resets car transform, velocities, suspension compression, timer, checkpoints, ghosts, and VFX pools in place—never rebuild the scene.
14. **Clean `public/` Hygiene:** Move raw planning/reference files (`public/assets/aistudio/*`) out of `public/` into `docs/archive/` so Vite never ships internal prompt notes to production `dist/`.
15. **Strict Anti-AI-Slop Visual Guardrail:** Zero neon glows, zero purple/cyan gradients, zero emoji icons in HUD buttons—rely on crisp natural-light biomes, baked vertex AO, SF Pro `tabular-nums`, and frosted Studio Glass pills.
