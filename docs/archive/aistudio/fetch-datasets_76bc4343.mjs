#!/usr/bin/env node
/**
 * One-command downloader for open F1 circuit datasets and CC0 racing reference assets.
 * Usage: node scripts/fetch-datasets.mjs [--with-tumftm] [--with-kenney-starter]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const rawDir = path.resolve(process.cwd(), 'data/raw');
fs.mkdirSync(rawDir, { recursive: true });

async function downloadFile(url, dest) {
  console.log(`Downloading ${url} -> ${dest}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`  Saved ${(buf.length / 1024).toFixed(1)} KB`);
}

function cloneShallow(repoUrl, destDir) {
  if (fs.existsSync(destDir)) {
    console.log(`Already exists: ${destDir} (skipping clone)`);
    return;
  }
  console.log(`Cloning ${repoUrl} -> ${destDir}`);
  execSync(`git clone --depth 1 ${repoUrl} "${destDir}"`, { stdio: 'inherit' });
}

async function main() {
  // 1. Primary MIT-licensed F1 circuit centrelines (GeoJSON)
  await downloadFile(
    'https://raw.githubusercontent.com/bacinger/f1-circuits/master/f1-circuits.geojson',
    path.join(rawDir, 'f1-circuits.geojson')
  );
  await downloadFile(
    'https://raw.githubusercontent.com/bacinger/f1-circuits/master/f1-locations.json',
    path.join(rawDir, 'f1-locations.json')
  );

  // 2. Optional TUMFTM racetrack-database (LGPL-3.0, offline reference only)
  if (args.has('--with-tumftm')) {
    cloneShallow('https://github.com/TUMFTM/racetrack-database.git', path.join(rawDir, 'tumftm-racetrack-database'));
  } else {
    console.log('Tip: Pass --with-tumftm to also clone TUMFTM/racetrack-database (LGPL-3.0 reference for widths & racelines).');
  }

  // 3. Optional Kenney Starter-Kit-Racing (MIT / CC0 GLB cars + CC0 tire skid audio)
  if (args.has('--with-kenney-starter')) {
    cloneShallow('https://github.com/KenneyNL/Starter-Kit-Racing.git', path.join(rawDir, 'kenney-starter-kit-racing'));
  }

  console.log('\nManual 1-click CC0 asset packs (download & unzip into data/raw/assets/ if using external props):');
  console.log('  - Kenney Nature Kit (329 GLBs, CC0):  https://kenney.nl/assets/nature-kit');
  console.log('  - Kenney Car Kit (50 GLBs, CC0):      https://kenney.nl/assets/car-kit');
  console.log('  - Kenney Racing Kit (CC0):            https://kenney.nl/assets/racing-kit');
  console.log('  - Quaternius Stylized Nature (CC0):   https://quaternius.com/packs/ultimatestylizednature.html');
  console.log('  - Poly Haven 1K Skies/Textures (CC0): https://polyhaven.com/hdris');
  console.log('\nNext step: run `node scripts/import-f1-geojson.mjs`');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
