// The gametypes importer (port/web/site/gametypes-worker.js): checks
// filename slug syntax, .toml suffix, and 256 KB cap matching server_toml.c.
// node --test "port/web/tests/*.test.js"

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const gt = require('../site/gametypes-worker.js');

test('valid .toml gametype files normalize cleanly', () => {
  const entries = gt.validateGametypeFiles([
    { name: 'prop_hunt.toml', size: 12000 },
    { name: 'gun_game-v2.TOML', size: 4096 },
  ]);
  assert.deepStrictEqual(
    entries.map((e) => e.filename),
    ['prop_hunt.toml', 'gun_game-v2.toml']
  );
});

test('invalid extensions, bad slugs, traversal, and oversized bundles are rejected', () => {
  assert.throws(() => gt.validateGametypeFiles([]), /No valid \.toml/);
  assert.throws(() => gt.normalizeGametypeFile({ name: 'script.lua', size: 100 }), /only \.toml/);
  assert.throws(() => gt.normalizeGametypeFile({ name: '../escape.toml', size: 100 }), /path separators/);
  assert.throws(() => gt.normalizeGametypeFile({ name: 'sub\\escape.toml', size: 100 }), /path separators/);
  assert.throws(() => gt.normalizeGametypeFile({ name: 'bad space.toml', size: 100 }), /filename stem/);
  assert.throws(() => gt.normalizeGametypeFile({ name: `${'a'.repeat(59)}.toml`, size: 100 }), /filename stem/);
  assert.throws(
    () => gt.normalizeGametypeFile({ name: 'huge.toml', size: gt.MAXIMUM_GAMETYPE_BYTES + 1 }),
    /256 KB/
  );
});
