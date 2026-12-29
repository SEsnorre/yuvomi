/**
 * Tests of fork/known-releases.mjs: which releases the old-database check may use.
 * Run: node --test fork/known-releases.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./known-releases.mjs', import.meta.url));

/** @param {string} version @param {string[]} tags */
function known(version, tags) {
  const input = tags.map((tag) => JSON.stringify({ tag, assets: [`${tag}.db`] })).join('\n');
  const { status, stdout } = spawnSync(process.execPath, [SCRIPT, version], { input, encoding: 'utf8' });
  return { code: status, tags: stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line).tag) };
}

test('a release newer than this version is left out, its own and older ones stay', () => {
  assert.deepEqual(known('2.102.0', ['v2.104.0', 'v2.102.1', 'v2.102.0', 'v2.98.0']), { code: 0, tags: ['v2.102.0', 'v2.98.0'] });
});

test('versions are compared as numbers', () => {
  assert.deepEqual(known('2.9.0', ['v2.10.0', 'v2.9.0', 'v1.99.9']), { code: 0, tags: ['v2.9.0', 'v1.99.9'] });
});

test('a tag that is no plain version is left out', () => {
  assert.deepEqual(known('2.0.0', ['v1.0.0-rc.1', 'nightly', 'v1.0.0']), { code: 0, tags: ['v1.0.0'] });
});

test('each line keeps its files', () => {
  const { stdout } = spawnSync(process.execPath, [SCRIPT, '1.0.0'], { input: '{"tag":"v1.0.0","assets":["a.db","a.sha256"]}\n', encoding: 'utf8' });
  assert.deepEqual(JSON.parse(stdout), { tag: 'v1.0.0', assets: ['a.db', 'a.sha256'] });
});

test('a version of its own that is none is an error', () => {
  for (const version of ['', 'null', '2.0']) assert.notEqual(known(version, ['v1.0.0']).code, 0, version);
});
