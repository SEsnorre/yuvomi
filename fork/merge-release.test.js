/**
 * Tests of fork/merge-release.sh against real git repositories.
 * Run: node --test fork/merge-release.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./merge-release.sh', import.meta.url));

/** @param {string} dir @param {...string} args */
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();

/** @param {string} dir @param {Record<string, string>} files @param {string} message */
function commit(dir, files, message) {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  git(dir, 'add', '--all');
  git(dir, 'commit', '--quiet', '--message', message);
}

/**
 * An original project with v1 and v2, and a fork that started at v1.
 * @param {Record<string, string>} own what the fork changed
 * @param {(world: { fork: string, run: (tag: string) => { code: number | null, out: string, result: Record<string, string> } }) => void} body
 */
function world(own, body) {
  const root = mkdtempSync(join(tmpdir(), 'fork-merge-'));
  try {
    const upstream = join(root, 'upstream');
    const fork = join(root, 'fork');
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', upstream]);
    commit(upstream, { 'a.txt': 'one\ntwo\nthree\n', 'b.txt': 'b\n' }, 'v1');
    git(upstream, 'tag', 'v1.0.0');
    execFileSync('git', ['clone', '--quiet', '-c', 'core.autocrlf=false', upstream, fork]);
    commit(fork, own, 'own change');
    commit(upstream, { 'a.txt': 'one\nTWO\nthree\n' }, 'v2');
    git(upstream, 'tag', 'v2.0.0');
    const run = (/** @type {string} */ tag) => {
      const output = join(root, 'output');
      writeFileSync(output, '');
      const { status, stdout, stderr } = spawnSync('bash', [SCRIPT, tag, upstream], { cwd: fork, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output } });
      const result = Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
      return { code: status, out: stdout + stderr, result };
    };
    body({ fork, run });
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}

test('a new release is merged on a branch of its own; both changes are there, main stays', () => {
  world({ 'own.txt': 'mine\n' }, ({ fork, run }) => {
    const main = git(fork, 'rev-parse', 'main');
    const { code, out, result } = run('v2.0.0');
    assert.equal(code, 0, out);
    assert.deepEqual([result.state, result.branch], ['merged', 'update/v2.0.0']);
    assert.equal(result.commit, git(fork, 'rev-parse', 'update/v2.0.0'));
    assert.equal(git(fork, 'show', 'update/v2.0.0:a.txt'), 'one\nTWO\nthree');
    assert.equal(git(fork, 'show', 'update/v2.0.0:own.txt'), 'mine');
    assert.equal(git(fork, 'rev-parse', 'main'), main);
    assert.equal(git(fork, 'rev-parse', 'update/v2.0.0^1'), main, 'a merge commit on top of main');
  });
});

test('a release that is already in main changes nothing', () => {
  world({ 'own.txt': 'mine\n' }, ({ fork, run }) => {
    const { code, result } = run('v1.0.0');
    assert.deepEqual([code, result], [0, { state: 'current' }]);
    assert.equal(git(fork, 'branch', '--list', 'update/*'), '');
  });
});

test('a conflict names its files and leaves nothing half merged', () => {
  world({ 'a.txt': 'one\nmine\nthree\n' }, ({ fork, run }) => {
    const { code, out, result } = run('v2.0.0');
    assert.equal(code, 0, out);
    assert.deepEqual(result, { state: 'conflict', files: 'a.txt' });
    assert.equal(git(fork, 'status', '--porcelain'), '');
  });
});

test('a tag that does not exist, or is no version, is an error and not "nothing to do"', () => {
  world({ 'own.txt': 'mine\n' }, ({ run }) => {
    for (const tag of ['v9.0.0', '', 'null', '--help']) {
      const { code, result } = run(tag);
      assert.notEqual(code, 0, tag);
      assert.deepEqual(result, {}, tag);
    }
  });
});
