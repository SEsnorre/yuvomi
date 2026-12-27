/**
 * Tests of fork/set-image.sh: writes the new image version into the stack's compose file.
 * Run: node --test fork/set-image.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./set-image.sh', import.meta.url));
const IMAGE = 'ghcr.io/sesnorre/yuvomi';

/** @param {string} text @param {string} [tag] */
function set(text, tag = '2.0.0-abcdef1') {
  const dir = mkdtempSync(join(tmpdir(), 'fork-image-'));
  const file = join(dir, 'compose.yml');
  try {
    writeFileSync(file, text);
    const { status } = spawnSync('bash', [SCRIPT, file, IMAGE, tag], { encoding: 'utf8' });
    return { code: status, text: readFileSync(file, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('only the version of this image changes', () => {
  const before = `services:\n  db:\n    image: postgres:17\n  yuvomi:\n    image: ${IMAGE}:1.0.0-1111111\n    restart: always\n`;
  assert.deepEqual(set(before), { code: 0, text: before.replace('1.0.0-1111111', '2.0.0-abcdef1') });
});

test('no such image, or two of them: an error, and the file stays as it was', () => {
  for (const before of ['    image: ghcr.io/ulsklyc/yuvomi:latest\n', `    image: ${IMAGE}:1\n    image: ${IMAGE}:2\n`, `    # image: ${IMAGE}:1\n`]) {
    const { code, text } = set(before);
    assert.notEqual(code, 0, before);
    assert.equal(text, before);
  }
});

test('a version that is none is refused', () => {
  const before = `    image: ${IMAGE}:1.0.0-1111111\n`;
  for (const tag of ['', 'null-abcdef1', '2.0.0', '2.0.0-abcdef1\n    privileged: true']) {
    const { code, text } = set(before, tag);
    assert.notEqual(code, 0, tag);
    assert.equal(text, before);
  }
});
