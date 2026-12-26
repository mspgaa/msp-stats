// The laptop scripts skip match files in a format they don't know. This fails
// when DATA_FORMAT_VERSION is bumped here but not in analysis/stats.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';

test('laptop analysis reads the format the app writes', () => {
  const py = readFileSync(new URL('../analysis/stats.py', import.meta.url), 'utf8');
  const known = py.match(/^KNOWN_FORMAT_VERSIONS = \{([^}]*)\}/m)[1].split(',').map(Number);
  assert.ok(known.includes(CONFIG.DATA_FORMAT_VERSION),
    `add ${CONFIG.DATA_FORMAT_VERSION} to KNOWN_FORMAT_VERSIONS in analysis/stats.py, after checking its numbers`);
});
