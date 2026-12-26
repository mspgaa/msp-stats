// The offline copy (sw.js) must list every app file, and its VERSION must
// match the files, or an iPad could keep running an old or broken copy.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT, swFiles, currentVersion, computeVersion } from '../scripts/sw-version.js';

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
}

test('every app file is in the offline copy', () => {
  const listed = new Set(swFiles());
  const needed = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'icons'))]
    .map((f) => relative(ROOT, f).split('\\').join('/'))
    .concat(['index.html', 'manifest.webmanifest', 'vendor/jspdf/jspdf.umd.min.js', 'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/pdf.worker.min.js']);
  for (const f of needed) assert.ok(listed.has(f), `${f} missing from FILES in sw.js`);
});

test('every listed file exists', () => {
  for (const f of swFiles()) if (f !== './') assert.ok(existsSync(join(ROOT, f)), `${f} listed in sw.js but not found`);
});

test('sw.js VERSION is up to date (run `npm run sw` if this fails)', () => {
  assert.equal(currentVersion(), computeVersion());
});

test('manifest and icons are linked from index.html', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /rel="manifest" href="manifest.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon"/);
  const m = JSON.parse(readFileSync(join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
});
