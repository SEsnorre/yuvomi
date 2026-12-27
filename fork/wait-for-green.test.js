/**
 * Tests of fork/wait-for-green.sh: which run of a workflow counts as green for a commit.
 * `gh` is replaced by a small script that answers from files; everything else is real.
 * Run: node --test fork/wait-for-green.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./wait-for-green.sh', import.meta.url));
const SHA = 'a'.repeat(40);
const GH = `#!/usr/bin/env bash
cd "$FAKE" || exit 9
case "$1 $2" in
  "run list") cat runs ;;
  "run view") cat "gate-$3" 2>/dev/null || true ;;
  "workflow run") echo "$*" >> started; [ -f runs-after ] && cp runs-after runs; true ;;
  "api "*) cat head ;;
  *) echo "unexpected: $*" >&2; exit 9 ;;
esac
`;

/**
 * @param {Record<string, string>} files what gh answers
 * @param {string[]} [args]
 */
function check(files, args = ['ci.yml', 'main', SHA]) {
  const dir = mkdtempSync(join(tmpdir(), 'fork-wait-'));
  try {
    for (const [name, text] of Object.entries({ runs: '', head: `${SHA}\n`, gh: GH, ...files })) writeFileSync(join(dir, name), text);
    chmodSync(join(dir, 'gh'), 0o755);
    const run = spawnSync('bash', [SCRIPT, ...args], {
      encoding: 'utf8',
      timeout: 20_000,
      env: { ...process.env, FAKE: dir, PATH: `${dir}${delimiter}${process.env.PATH}`, POLL_SECONDS: '0.1', GRACE_SECONDS: '1', WAIT_SECONDS: '4' },
    });
    return { code: run.status, out: run.stdout + run.stderr, started: existsSync(join(dir, 'started')) ? readFileSync(join(dir, 'started'), 'utf8') : '' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a green gate counts although the run itself is red (the restore drill has no releases in a fork)', () => {
  const { code, out, started } = check({ runs: '11 completed\n', 'gate-11': 'success\n' });
  assert.equal(code, 0, out);
  assert.equal(started, '', 'no second run');
});

for (const result of ['failure', 'cancelled', 'skipped', '']) {
  test(`a finished run with the gate "${result || 'missing'}" is not green`, () => {
    const { code, out } = check({ runs: '11 completed\n', 'gate-11': `${result}\n` });
    assert.equal(code, 1, out);
    assert.match(out, /11/, 'names the run');
  });
}

test('one green run is enough, whatever an older one says', () => {
  assert.equal(check({ runs: '12 completed\n11 completed\n', 'gate-12': 'cancelled\n', 'gate-11': 'success\n' }).code, 0);
});

test('without a run it starts one on the branch and takes its result', () => {
  const { code, out, started } = check({ 'runs-after': '13 completed\n', 'gate-13': 'success\n' }, ['fork-checks.yml', 'update/v1', SHA]);
  assert.equal(code, 0, out);
  assert.match(started, /^workflow run fork-checks\.yml .*update\/v1/);
});

test('it starts nothing when the branch has moved on: that run would test another commit', () => {
  const { code, started } = check({ head: `${'b'.repeat(40)}\n` });
  assert.equal(code, 1);
  assert.equal(started, '');
});

test('a run that never ends is not green', () => {
  const { code, out } = check({ runs: '11 in_progress\n' });
  assert.equal(code, 1);
  assert.match(out, /not finished/);
});

test('an unknown workflow is refused', () => {
  assert.equal(check({}, ['other.yml', 'main', SHA]).code, 2);
});
