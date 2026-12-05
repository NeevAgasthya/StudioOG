#!/usr/bin/env node
/**
 * Batch-optimizes raw .glb models from data/raw/models -> public/assets/models
 * using @gltf-transform/cli (prune, dedup, quantize, meshopt/draco, WebP texture resize).
 *
 * Prerequisites: npm i -D @gltf-transform/cli sharp
 * Usage: node scripts/optimize-assets.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const inDir = path.resolve(process.cwd(), 'data/raw/models');
const outDir = path.resolve(process.cwd(), 'public/assets/models');

if (!fs.existsSync(inDir)) {
  console.log(`Create ${inDir} and place raw .glb files there first.`);
  process.exit(0);
}
fs.mkdirSync(outDir, { recursive: true });

const files = fs.readdirSync(inDir).filter((f) => f.toLowerCase().endsWith('.glb'));
if (files.length === 0) {
  console.log('No .glb files found in data/raw/models.');
  process.exit(0);
}

for (const file of files) {
  const src = path.join(inDir, file);
  const dst = path.join(outDir, file);
  console.log(`Optimizing ${file}...`);
  execSync(
    `npx gltf-transform optimize "${src}" "${dst}" --compress meshopt --texture-compress webp --texture-size 1024`,
    { stdio: 'inherit' }
  );
  const beforeKb = (fs.statSync(src).size / 1024).toFixed(1);
  const afterKb = (fs.statSync(dst).size / 1024).toFixed(1);
  console.log(`  ${beforeKb} KB -> ${afterKb} KB`);
}
