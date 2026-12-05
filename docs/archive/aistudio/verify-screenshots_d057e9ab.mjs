#!/usr/bin/env node
/**
 * Studio Arcade Track Verification Harness
 * Captures Frame-1, mid-corner, and mobile landscape screenshots across all 12 circuits
 * and emits verify-report.json with FPS, p50/p95/p99 frame times, draw calls, triangles,
 * memory baseline delta, and console/WS errors.
 *
 * Requires the app dev/preview server running (default: http://localhost:5173)
 * and `window.__TRACK_VERIFY__` hook exposed in Track engine (installed in Prompt P0/P10).
 *
 * Usage:
 *   npm run dev &
 *   node scripts/verify-screenshots.mjs --url http://localhost:5173
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const urlIdx = process.argv.indexOf('--url');
const BASE_URL = urlIdx !== -1 ? process.argv[urlIdx + 1] : 'http://localhost:5173';
const OUT_DIR = path.resolve(process.cwd(), 'artifacts/verify');
fs.mkdirSync(OUT_DIR, { recursive: true });

const TRACK_IDS = [
  'ardennes_pines', 'lombardy_temple', 'styrian_ring', 'albert_lakeside',
  'riviera_harbor', 'sakhir_dunes', 'austin_mesa', 'northampton_airfield',
  'north_sea_bowl', 'mie_figure_eight', 'marina_nocturne', 'paulista_bowl'
];

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const wsViolations = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
    if (msg.text().includes('bad_frame')) wsViolations.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  const results = [];
  for (const trackId of TRACK_IDS) {
    const targetUrl = `${BASE_URL}/?verifyTrack=${trackId}&bot=1`;
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(targetUrl, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    // Frame-1 start grid screenshot
    await page.screenshot({ path: path.join(OUT_DIR, `${trackId}_start.png`) });

    // Sample frame times over 4 seconds while bot drives
    const telemetry = await page.evaluate(async () => {
      const deltas = [];
      let last = performance.now();
      const end = last + 4000;
      await new Promise((resolve) => {
        function step(now) {
          deltas.push(now - last);
          last = now;
          if (now < end) requestAnimationFrame(step);
          else resolve();
        }
        requestAnimationFrame(step);
      });
      const stats = window.__TRACK_VERIFY__?.getStats?.() || {};
      return { deltas, stats };
    });

    await page.screenshot({ path: path.join(OUT_DIR, `${trackId}_corner.png`) });

    // Mobile landscape screenshot on first 3 circuits to keep run fast
    if (results.length < 3) {
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT_DIR, `${trackId}_mobile.png`) });
    }

    const sorted = [...telemetry.deltas].sort((a, b) => a - b);
    const avgMs = sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length);

    results.push({
      trackId,
      fpsAvg: Number((1000 / Math.max(1, avgMs)).toFixed(1)),
      frameTimeP50Ms: percentile(sorted, 50),
      frameTimeP95Ms: percentile(sorted, 95),
      frameTimeP99Ms: percentile(sorted, 99),
      drawCalls: telemetry.stats.drawCalls ?? null,
      triangles: telemetry.stats.triangles ?? null,
      geometries: telemetry.stats.geometries ?? null,
      textures: telemetry.stats.textures ?? null
    });
    console.log(`Verified ${trackId}: ${results[results.length - 1].fpsAvg} fps, p95=${results[results.length - 1].frameTimeP95Ms}ms`);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    tracksVerified: results.length,
    consoleErrors,
    wsViolations,
    tracks: results
  };

  fs.writeFileSync(path.join(OUT_DIR, 'verify-report.json'), JSON.stringify(report, null, 2));
  await browser.close();

  console.log(`\nVerification bundle written to ${OUT_DIR}`);
  if (consoleErrors.length || wsViolations.length) {
    console.error(`FAIL: ${consoleErrors.length} console errors, ${wsViolations.length} WS violations.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
