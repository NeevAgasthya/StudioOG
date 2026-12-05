import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pwPaths = [
  '/usr/local/share/bun-global/node_modules/playwright-core',
  '/root/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core',
  path.resolve(process.cwd(), 'node_modules/playwright-core'),
  path.resolve(process.cwd(), 'node_modules/playwright'),
];

let playwright = null;
for (const p of pwPaths) {
  if (fs.existsSync(p)) {
    playwright = require(p);
    break;
  }
}
if (!playwright) {
  try {
    playwright = require('playwright-core');
  } catch {
    throw new Error('Could not locate playwright-core');
  }
}

const CHROME_CANDIDATES = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);

const chromeExec = CHROME_CANDIDATES.find((p) => fs.existsSync(p));

const verifyDir = path.resolve(process.cwd(), 'artifacts/verify');
fs.mkdirSync(verifyDir, { recursive: true });

const trackId = process.argv[2] || 'ardennes_pines';
const baseUrl = process.argv[3] || 'http://127.0.0.1:3000';

const FIVE_CIRCUIT_STRESS_SEQUENCE = [
  'ardennes_pines',
  'lombardy_temple',
  'riviera_harbor',
  'mie_figure_eight',
  'marina_nocturne',
  'ardennes_pines',
];

async function main() {
  const launchOpts = {
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  };
  if (chromeExec) {
    launchOpts.executablePath = chromeExec;
  }

  const browser = await playwright.chromium.launch(launchOpts);

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    const directUrl = `${baseUrl.replace(/\/$/, '')}/?verifyTrack=${encodeURIComponent(trackId)}&bot=1`;
    await page.goto(directUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });

    await page.waitForSelector('canvas', { timeout: 20000 });
    await page.waitForFunction(() => Boolean(window.__TRACK_VERIFY__), null, {
      timeout: 15000,
    });

    // 1. Frame-1 Start Grid Screenshot
    await page.evaluate(() => {
      window.__TRACK_VERIFY__?.setAutoPilotBot?.(false);
      window.__TRACK_VERIFY__?.teleportToU(0.0);
    });
    await page.waitForTimeout(350);
    const frame1Shot = path.join(verifyDir, `${trackId}_frame1.png`);
    await page.screenshot({ path: frame1Shot });

    // 2. Bot Driving into Corner Screenshot (?bot=1 active)
    await page.evaluate(() => {
      window.__TRACK_VERIFY__?.teleportToU(0.22);
      window.__TRACK_VERIFY__?.setAutoPilotBot?.(true);
    });
    await page.waitForTimeout(1400);
    const cornerShot = path.join(verifyDir, `${trackId}_corner.png`);
    await page.screenshot({ path: cornerShot });

    const desktopMetrics = await page.evaluate(() =>
      window.__TRACK_VERIFY__?.getMetrics()
    );

    // 3. Mobile Landscape (844x390) Screenshot
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(600);
    const mobileShot = path.join(verifyDir, `${trackId}_mobile.png`);
    await page.screenshot({ path: mobileShot });

    // Restore desktop viewport for 5-circuit GPU memory disposal stress test
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    const memorySnapshots = [];
    for (const nextId of FIVE_CIRCUIT_STRESS_SEQUENCE) {
      await page.evaluate((id) => {
        window.__TRACK_VERIFY__?.loadTrack(id);
      }, nextId);
      await page.waitForTimeout(650);
      const stats = await page.evaluate(() =>
        window.__TRACK_VERIFY__?.getStats()
      );
      if (stats) {
        memorySnapshots.push(stats);
      }
    }

    const baselineSnap = memorySnapshots[0] || { geometries: 0, textures: 0 };
    const finalSnap =
      memorySnapshots[memorySnapshots.length - 1] || baselineSnap;
    const geometryDelta = Math.abs(
      finalSnap.geometries - baselineSnap.geometries
    );
    const textureDelta = Math.abs(finalSnap.textures - baselineSnap.textures);

    const report = {
      timestamp: new Date().toISOString(),
      directUrl,
      trackId,
      botEnabled: true,
      screenshots: {
        frame1: frame1Shot,
        corner: cornerShot,
        mobile: mobileShot,
      },
      desktopMetrics,
      gpuMemoryDisposalAudit: {
        sequence: FIVE_CIRCUIT_STRESS_SEQUENCE,
        snapshots: memorySnapshots,
        baselineGeometries: baselineSnap.geometries,
        finalGeometries: finalSnap.geometries,
        geometryDelta,
        baselineTextures: baselineSnap.textures,
        finalTextures: finalSnap.textures,
        textureDelta,
        passedWithinPlusMinus2: geometryDelta <= 2 && textureDelta <= 2,
      },
      pageErrors: errors,
    };

    const reportPath = path.join(verifyDir, 'verify-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
