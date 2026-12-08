// Recompute the service worker VERSION from the content of every app file.
// Run after any change: `npm run sw`. Use --check to only compare (tests do).

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SW = join(ROOT, 'sw.js');

export function swFiles(src = readFileSync(SW, 'utf8')) {
  const list = src.match(/const FILES = \[([\s\S]*?)\];/)[1];
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

export function currentVersion(src = readFileSync(SW, 'utf8')) {
  return src.match(/const VERSION = '([^']+)'/)[1];
}

// Hash of every cached file plus sw.js itself (minus the VERSION line).
export function computeVersion(src = readFileSync(SW, 'utf8')) {
  const h = createHash('sha256');
  h.update(src.replace(/const VERSION = '[^']+'/, ''));
  for (const f of swFiles(src)) if (f !== './') h.update(f).update(readFileSync(join(ROOT, f)));
  return `v-${h.digest('hex').slice(0, 12)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const src = readFileSync(SW, 'utf8');
  const want = computeVersion(src);
  if (process.argv.includes('--check')) {
    if (currentVersion(src) !== want) { console.error(`sw.js VERSION is stale. Run: npm run sw`); process.exit(1); }
  } else {
    writeFileSync(SW, src.replace(/const VERSION = '[^']+'/, `const VERSION = '${want}'`));
    console.log(`sw.js VERSION = ${want}`);
  }
}
