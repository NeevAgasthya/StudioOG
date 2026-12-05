# Master Resources, Datasets, Repos & CC0 Asset Links

## 1. Real F1 Circuit Data & Elevation Sources
| Resource | URL | Format & License | Role |
| :--- | :--- | :--- | :--- |
| **bacinger/f1-circuits** | https://github.com/bacinger/f1-circuits | GeoJSON (`f1-circuits.geojson`) · **MIT** | Cleanest-licensed source for 35+ real F1 circuit centrelines. |
| **TUMFTM/racetrack-database** | https://github.com/TUMFTM/racetrack-database | CSV (`[x_m, y_m, w_tr_right_m, w_tr_left_m]`) + racelines · **LGPL-3.0** | Best offline reference for real widths & minimum-curvature AI racing lines. |
| **OpenStreetMap Overpass** | https://overpass-turbo.eu/ | OSM / GeoJSON (`highway=raceway`) · **ODbL-1.0** | Optional pit lanes, grandstands, and coastal geometry. |
| **Copernicus GLO-30 DEM** | https://portal.opentopography.org/ | 30m GeoTIFF · **Copernicus Open** | Real elevation sampling along circuit lat/lon (requires spline smoothing). |

## 2. Core Libraries & Open-Source Reference Engines
* **Rapier3D WASM (`@dimforge/rapier3d-compat`):** https://github.com/dimforge/rapier — Deterministic 120 Hz physics.
* **Raycast Vehicle Reference (`icurtis1/raycast-vehicle`):** https://github.com/icurtis1/raycast-vehicle — Clean Three.js raycast car, **shadow texel snapping**, skidmarks, FOV boost, touch joystick, live tuning GUI.
* **Three.js Racing Reference (`pmndrs/racing-game`):** https://github.com/pmndrs/racing-game — Drift trails, dust particles, arcade racing feel.
* **Fast BVH Raycasting (`gkjohnson/three-mesh-bvh`):** https://github.com/gkjohnson/three-mesh-bvh — Ultra-fast spatial queries for height probes & Track Editor snapping.
* **glTF Transform (`@gltf-transform/cli`):** https://gltf-transform.dev/ — Meshopt/Draco geometry compression + WebP/KTX2 VRAM compression.

## 3. Curated Free CC0 Asset Packs (Optional Hybrid Mode)
* **Kenney Nature Kit (329 low-poly GLBs, ~2 MB):** https://kenney.nl/assets/nature-kit
* **Kenney Car Kit (50 GLBs):** https://kenney.nl/assets/car-kit
* **Kenney Racing Kit:** https://kenney.nl/assets/racing-kit
* **Kenney Starter-Kit-Racing (CC0 GLBs + CC0 tire skid audio):** https://github.com/KenneyNL/Starter-Kit-Racing
* **Quaternius Ultimate Stylized Nature:** https://quaternius.com/packs/ultimatestylizednature.html
* **Poly Haven (1K CC0 Skies & Seamless Textures):** https://polyhaven.com/
* **ambientCG (1K CC0 Asphalt/Gravel/Grass Maps):** https://ambientcg.com/

## 4. Trademark-Safe 12-Circuit Naming Map
Never use `F1`, `Formula 1`, `Grand Prix`, `FIA`, official team/sponsor names, or trademarked circuit titles in UI strings.

| Original Safe Name | Inspired Geometry | Biome | Direction |
| :--- | :--- | :--- | :--- |
| **Ardennes Pines** | Spa-Francorchamps | `ALPINE_STUDIO` | CW |
| **Lombardy Temple** | Monza | `ALPINE_STUDIO` | CW |
| **Styrian Ring** | Red Bull Ring | `ALPINE_STUDIO` | CW |
| **Albert Lakeside** | Melbourne (Albert Park) | `ALPINE_STUDIO` | CW |
| **Riviera Harbor** | Monaco | `DESERT_PAVILION` | CW |
| **Sakhir Dunes** | Bahrain | `DESERT_PAVILION` | CW |
| **Austin Mesa** | COTA | `DESERT_PAVILION` | CCW |
| **Northampton Airfield** | Silverstone | `NORDIC_GLACIER` | CW |
| **North Sea Bowl** | Zandvoort | `NORDIC_GLACIER` | CW |
| **Mie Figure-Eight** | Suzuka (with 10m overpass) | `NORDIC_GLACIER` | CW |
| **Marina Nocturne** | Singapore (Marina Bay) | `TWILIGHT_ARCHITECTURE` | CCW |
| **Paulista Bowl** | Interlagos | `TWILIGHT_ARCHITECTURE` | CCW |
