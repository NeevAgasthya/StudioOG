import fs from 'node:fs';
import path from 'node:path';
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

const outDir = path.resolve(process.cwd(), 'artifacts/screenshots');
fs.mkdirSync(outDir, { recursive: true });

const mode = process.argv[2] || 'phase1';
const baseUrl = process.argv[3] || 'http://127.0.0.1:3000';

async function main() {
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

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(800);

    // Click launch button
    const launchBtn = page.locator('text=Launch 3D Track Now').first();
    if (await launchBtn.isVisible()) {
      await launchBtn.click();
    } else {
      const altBtn = page.locator('text=Time Trial').first();
      if (await altBtn.isVisible()) await altBtn.click();
    }

    await page.waitForSelector('canvas', { timeout: 15000 });
    await page.waitForTimeout(1600);

    const shotPath = path.join(outDir, `${mode}_start.png`);
    await page.screenshot({ path: shotPath });

    // Check asphalt-coloured pixels in lower half of the canvas
    const asphaltStats = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      if (!canvas) return { ok: false, reason: 'no canvas' };
      const w = canvas.width;
      const h = canvas.height;
      // Read via 2D drawImage from WebGL canvas (or check preserveDrawingBuffer)
      const tmp = document.createElement('canvas');
      tmp.width = 160;
      tmp.height = 90;
      const ctx = tmp.getContext('2d');
      if (!ctx) return { ok: false, reason: 'no 2d ctx' };
      ctx.drawImage(canvas, 0, 0, 160, 90);
      const data = ctx.getImageData(0, 45, 160, 45).data;
      let asphaltPixels = 0;
      let total = 160 * 45;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const maxDiff = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
        const lum = (r + g + b) / 3;
        if (lum >= 22 && lum <= 135 && maxDiff <= 28) {
          asphaltPixels += 1;
        }
      }
      return {
        ok: true,
        w,
        h,
        asphaltPixels,
        asphaltRatio: +(asphaltPixels / total).toFixed(3),
      };
    });

    console.log(JSON.stringify({ mode, shotPath, asphaltStats, errors }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
