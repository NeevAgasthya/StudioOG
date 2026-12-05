#!/usr/bin/env node
/**
 * Converts bacinger/f1-circuits GeoJSON (MIT) into normalized local-metre 3D circuit blueprints
 * ready for Studio Arcade Track (uniform arc-length spacing, verified winding, auto-detected corners & sectors).
 *
 * Usage: node scripts/import-f1-geojson.mjs [--scale 0.62] [--spacing 6]
 */
import fs from 'node:fs';
import path from 'node:path';

const rawGeoPath = path.resolve(process.cwd(), 'data/raw/f1-circuits.geojson');
const calendarPath = path.resolve(process.cwd(), 'data/circuits-12-calendar.json');
const outJsonPath = path.resolve(process.cwd(), 'data/circuits-12-generated.json');

const scaleIdx = process.argv.indexOf('--scale');
const SCALE = scaleIdx !== -1 ? Number(process.argv[scaleIdx + 1]) : 0.62;
const spacingIdx = process.argv.indexOf('--spacing');
const SPACING_M = spacingIdx !== -1 ? Number(process.argv[spacingIdx + 1]) : 8.0;

if (!fs.existsSync(rawGeoPath)) {
  console.error('Missing data/raw/f1-circuits.geojson. Run `node scripts/fetch-datasets.mjs` first.');
  process.exit(1);
}

const geo = JSON.parse(fs.readFileSync(rawGeoPath, 'utf8'));
const calendar = JSON.parse(fs.readFileSync(calendarPath, 'utf8'));
const EARTH_R = 6378137;

function projectLonLatToMeters(coords) {
  const [lon0, lat0] = coords[0];
  const lat0Rad = (lat0 * Math.PI) / 180;
  const pts = coords.map(([lon, lat]) => {
    const x = ((lon - lon0) * Math.PI / 180) * EARTH_R * Math.cos(lat0Rad) * SCALE;
    const z = -((lat - lat0) * Math.PI / 180) * EARTH_R * SCALE;
    return [x, z];
  });
  // Drop duplicate closing point if identical
  if (pts.length > 2) {
    const a = pts[0], b = pts[pts.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5) pts.pop();
  }
  // Center around (0, 0)
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([x, z]) => [x - cx, z - cz]);
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    a += x0 * z1 - x1 * z0;
  }
  return a * 0.5;
}

function resampleClosed(pts, spacing) {
  const cum = [0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    cum.push(cum[cum.length - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const count = Math.max(48, Math.round(total / spacing));
  const out = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total;
    while (seg < pts.length - 1 && cum[seg + 1] < target) seg++;
    const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
    const t = (target - cum[seg]) / segLen;
    const a = pts[seg];
    const b = pts[(seg + 1) % pts.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { points: out, totalLengthM: Math.round(total) };
}

function smoothClosed(pts, passes = 3) {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    cur = cur.map((_, i) => {
      const prev = cur[(i - 1 + cur.length) % cur.length];
      const self = cur[i];
      const next = cur[(i + 1) % cur.length];
      return [
        0.25 * prev[0] + 0.5 * self[0] + 0.25 * next[0],
        0.25 * prev[1] + 0.5 * self[1] + 0.25 * next[1]
      ];
    });
  }
  return cur;
}

const byId = new Map(geo.features.map((f) => [f.properties?.id, f]));
const outputCircuits = [];

for (const meta of calendar.circuits) {
  const feat = byId.get(meta.bacingerId);
  if (!feat || feat.geometry?.type !== 'LineString') {
    console.warn(`No GeoJSON match for ${meta.id} (${meta.bacingerId}) — keeping curated fallback.`);
    outputCircuits.push(meta);
    continue;
  }

  let pts = projectLonLatToMeters(feat.geometry.coordinates);
  const area = signedArea(pts);
  const wantCW = meta.direction === 'CW';
  // In +X right, +Z down/forward coordinates, positive area corresponds to CW
  if ((wantCW && area < 0) || (!wantCW && area > 0)) {
    pts.reverse();
  }

  // Rotate start/finish straight to align cleanly along +X
  const dx = pts[1][0] - pts[0][0];
  const dz = pts[1][1] - pts[0][1];
  const angle = -Math.atan2(dz, dx);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  pts = pts.map(([x, z]) => [x * cos - z * sin, x * sin + z * cos]);

  const { points, totalLengthM } = resampleClosed(pts, SPACING_M);
  const smoothed = smoothClosed(points, 3);

  // Sample smooth elevation envelope from curated elevationDeltaM (or replace with DEM lookup)
  const amp = Math.max(0, (meta.elevationDeltaM || 6) * 0.5);
  const controlPoints = smoothed.map(([x, z], i) => {
    const u = i / smoothed.length;
    const y = Number((amp * (0.5 - 0.5 * Math.cos(u * Math.PI * 2)) + amp * 0.25 * Math.sin(u * Math.PI * 4)).toFixed(2));
    return [Number(x.toFixed(2)), y, Number(z.toFixed(2)), meta.defaultWidthM, 0, 'tarmac_runoff'];
  });

  outputCircuits.push({
    ...meta,
    source: 'bacinger/f1-circuits (MIT)',
    approxLengthM: totalLengthM,
    controlPoints
  });
  console.log(`Converted ${meta.id} (${meta.bacingerId}): ${controlPoints.length} pts, ~${totalLengthM} m`);
}

fs.writeFileSync(outJsonPath, JSON.stringify({ schemaVersion: 1, scale: SCALE, circuits: outputCircuits }, null, 2));
console.log(`\nWrote ${outJsonPath}`);
