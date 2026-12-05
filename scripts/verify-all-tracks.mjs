import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pwPaths = [
  '/usr/local/share/bun-global/node_modules/playwright-core',
  '/root/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core',
];

let playwright = null;
for (const p of pwPaths) {
  if (fs.existsSync(p)) {
    playwright = require(p);
    break;
  }
}
if (!playwright) {
  throw new Error('Could not locate playwright-core');
}

const CHROME_EXEC =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const BASE_URL = process.argv[2] || 'http://127.0.0.1:3000';
const SHOTS_DIR = path.resolve(process.cwd(), 'artifacts/screenshots');
const TRACKS_DIR = path.join(SHOTS_DIR, 'tracks');
fs.mkdirSync(TRACKS_DIR, { recursive: true });

const ALL_TRACK_IDS = [
  'ardennes_pines',
  'lombardy_temple',
  'styrian_ring',
  'albert_lakeside',
  'riviera_harbor',
  'sakhir_dunes',
  'austin_mesa',
  'northampton_airfield',
  'north_sea_bowl',
  'mie_figure_eight',
  'marina_nocturne',
  'paulista_bowl',
];

function decodePngPixels(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`Not a valid PNG: ${filePath}`);
  }
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idatChunks = [];
  let offset = 8;
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(height * stride);

  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const outRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x];
      const left = x >= bpp ? pixels[outRow + x - bpp] : 0;
      const up = y > 0 ? pixels[prevRow + x] : 0;
      const upLeft = y > 0 && x >= bpp ? pixels[prevRow + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + left) & 0xff;
      else if (filter === 2) recon = (val + up) & 0xff;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(left, up, upLeft)) & 0xff;
      pixels[outRow + x] = recon;
    }
  }
  return { width, height, bpp, pixels };
}

function analyzeTrackScreenshot(filePath) {
  const { width, height, bpp, pixels } = decodePngPixels(filePath);
  const stride = width * bpp;
  let roadAsphalt = 0;
  let lowerTotal = 0;
  const colorBuckets = new Set();

  for (let y = Math.floor(height * 0.55); y < Math.floor(height * 0.92); y += 3) {
    for (let x = Math.floor(width * 0.2); x < Math.floor(width * 0.8); x += 3) {
      const idx = y * stride + x * bpp;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const maxDiff = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
      const lum = (r + g + b) / 3;
      if (lum >= 18 && lum <= 148 && maxDiff <= 32) {
        roadAsphalt += 1;
      }
      colorBuckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
      lowerTotal += 1;
    }
  }

  const skyLuminances = [];
  for (let y = Math.floor(height * 0.14); y < Math.floor(height * 0.34); y += 4) {
    let rowSum = 0;
    let rowCount = 0;
    for (let x = Math.floor(width * 0.25); x < Math.floor(width * 0.75); x += 10) {
      const idx = y * stride + x * bpp;
      rowSum += (pixels[idx] + pixels[idx + 1] + pixels[idx + 2]) / 3;
      rowCount += 1;
    }
    skyLuminances.push(rowSum / Math.max(1, rowCount));
  }
  const minSky = Math.min(...skyLuminances);
  const maxSky = Math.max(...skyLuminances);

  return {
    asphaltRatio: +(roadAsphalt / Math.max(1, lowerTotal)).toFixed(3),
    distinctColorBuckets: colorBuckets.size,
    skyLumRange: +(maxSky - minSky).toFixed(1),
  };
}

async function waitForTrackId(page, targetId, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const cur = await page.evaluate(
      () => window.__TRACK_VERIFY__?.getMetrics?.()?.trackId ?? null
    );
    if (cur === targetId) return true;
    await page.waitForTimeout(80);
  }
  return false;
}

async function main() {
  const tStart = Date.now();
  const browser = await playwright.chromium.launch({
    executablePath: CHROME_EXEC,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const trackReports = [];
  const benchmarks = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(700);

    // Hub Desktop Screenshot
    await page.screenshot({
      path: path.join(SHOTS_DIR, 'hub_desktop.png'),
      animations: 'disabled',
    });

    // Launch Quick Race on Track
    await page.locator('text=Quick Race').first().click();
    await page.waitForFunction(() => Boolean(window.__TRACK_VERIFY__), {
      timeout: 15000,
    });
    await page.waitForTimeout(450);

    // Sweep all 14 circuits: Start Line, Mid-Lap, Top-Down
    for (let i = 0; i < ALL_TRACK_IDS.length; i++) {
      const id = ALL_TRACK_IDS[i];
      const curId = await page.evaluate(
        () => window.__TRACK_VERIFY__.getMetrics().trackId
      );
      if (curId !== id) {
        await page.evaluate((tid) => window.__TRACK_VERIFY__.loadTrack(tid), id);
        const loaded = await waitForTrackId(page, id, 12000);
        if (!loaded) throw new Error(`Timed out switching to track: ${id}`);
        await page.waitForTimeout(300);
      }

      // Start Line
      await page.evaluate(() => {
        window.__TRACK_VERIFY__.skipFlyoverAndLights();
        window.__TRACK_VERIFY__.setCamera('chase');
      });
      await page.waitForTimeout(260);
      const startShot = path.join(TRACKS_DIR, `${id}_start.png`);
      await page.screenshot({ path: startShot, animations: 'disabled' });
      const m = await page.evaluate(() => window.__TRACK_VERIFY__.getMetrics());
      const px = analyzeTrackScreenshot(startShot);

      // Mid-Lap
      await page.evaluate(() => {
        window.__TRACK_VERIFY__.teleportToU(0.42);
        window.__TRACK_VERIFY__.setCamera('chase');
      });
      await page.waitForTimeout(240);
      await page.screenshot({
        path: path.join(TRACKS_DIR, `${id}_midlap.png`),
        animations: 'disabled',
      });

      // Top-Down Orbit
      await page.evaluate(() => window.__TRACK_VERIFY__.setCamera('orbit'));
      await page.waitForTimeout(240);
      await page.screenshot({
        path: path.join(TRACKS_DIR, `${id}_topdown.png`),
        animations: 'disabled',
      });

      await page.evaluate(() => window.__TRACK_VERIFY__.setCamera('chase'));

      trackReports.push({
        id,
        drawCalls: m.drawCalls,
        triangles: m.triangles,
        carTriangles: m.carTriangles,
        geometries: m.geometries,
        textures: m.textures,
        tier: m.tier,
        asphaltRatio: px.asphaltRatio,
        distinctColorBuckets: px.distinctColorBuckets,
        skyLumRange: px.skyLumRange,
      });
      console.error(
        `[${i + 1}/12] ${id}: calls=${m.drawCalls} tris=${m.triangles} geo=${m.geometries} tex=${m.textures} asphalt=${px.asphaltRatio}`
      );
    }

    // 4x CDP CPU Throttling Benchmark: Low vs High on ardennes_pines
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => window.__TRACK_VERIFY__.loadTrack('ardennes_pines'));
    await waitForTrackId(page, 'ardennes_pines', 12000);

    for (const tier of ['low', 'high']) {
      await page.evaluate((q) => window.__TRACK_VERIFY__.setQuality(q), tier);
      await page.waitForTimeout(550);
      await page.evaluate(() => {
        window.__TRACK_VERIFY__.skipFlyoverAndLights();
        window.__TRACK_VERIFY__.setCamera('chase');
      });
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(2000);
      await page.keyboard.up('KeyW');
      const m = await page.evaluate(() => window.__TRACK_VERIFY__.getMetrics());
      benchmarks.push({
        trackId: 'ardennes_pines',
        requestedQuality: tier,
        resolvedTier: m.tier,
        cpuThrottleRate: 4,
        isSoftwareGl: m.isSoftwareGl,
        fps: m.fps,
        p50Ms: m.p50Ms,
        p95Ms: m.p95Ms,
        p99Ms: m.p99Ms,
        drawCalls: m.drawCalls,
        triangles: m.triangles,
        effectiveDpr: m.effectiveDpr,
      });
      console.error(
        `[BENCH 4x CPU] tier=${tier} fps=${m.fps} p50=${m.p50Ms}ms p95=${m.p95Ms}ms calls=${m.drawCalls} tris=${m.triangles}`
      );
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await context.close();

    // Mobile Portrait Hub (390x844) + Mobile Landscape Track (844x390)
    const mpCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mpPage = await mpCtx.newPage();
    await mpPage.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await mpPage.waitForTimeout(600);
    await mpPage.screenshot({
      path: path.join(SHOTS_DIR, 'mobile_hub_portrait.png'),
      animations: 'disabled',
    });
    await mpCtx.close();

    const mlCtx = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const mlPage = await mlCtx.newPage();
    await mlPage.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await mlPage.waitForTimeout(600);
    await mlPage.locator('text=Quick Race').first().click();
    await mlPage.waitForFunction(() => Boolean(window.__TRACK_VERIFY__), {
      timeout: 15000,
    });
    await mlPage.waitForTimeout(450);
    await mlPage.evaluate(() => {
      window.__TRACK_VERIFY__.skipFlyoverAndLights();
      window.__TRACK_VERIFY__.setCamera('chase');
    });
    await mlPage.waitForTimeout(300);
    await mlPage.screenshot({
      path: path.join(SHOTS_DIR, 'mobile_track_landscape.png'),
      animations: 'disabled',
    });
    await mlCtx.close();

    const firstMem = trackReports[0];
    const lastMem = trackReports[trackReports.length - 1];
    const maxGeometries = Math.max(...trackReports.map((r) => r.geometries));
    const maxTextures = Math.max(...trackReports.map((r) => r.textures));

    const report = {
      generatedAt: new Date().toISOString(),
      elapsedSec: +((Date.now() - tStart) / 1000).toFixed(1),
      baseUrl: BASE_URL,
      tracksVerified: trackReports.length,
      screenshotsCaptured: trackReports.length * 3 + 3,
      memoryCheck: {
        firstTrackGeometries: firstMem.geometries,
        lastTrackGeometries: lastMem.geometries,
        maxGeometries,
        firstTrackTextures: firstMem.textures,
        lastTrackTextures: lastMem.textures,
        maxTextures,
        bounded: maxGeometries < 250 && maxTextures < 40,
      },
      trackReports,
      benchmarks,
      pageErrors,
      consoleErrorsCount: consoleErrors.length,
    };

    fs.writeFileSync(
      path.resolve(process.cwd(), 'artifacts/verify-report.json'),
      JSON.stringify(report, null, 2)
    );
    console.log(JSON.stringify(report, null, 2));
    if (pageErrors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
