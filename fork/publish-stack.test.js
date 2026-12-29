/**
 * Tests of fork/publish-stack.sh against a real git repository and Yuvomi's own compose file.
 * Run: node --test fork/publish-stack.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = 'docs/docker-compose.portainer.yml';
const ORIGINAL = readFileSync(join(ROOT, SOURCE), 'utf8').replaceAll('\r\n', '\n');
const TAG = '2.0.0-abcdef1';

/**
 * A checkout of the fork with this compose file, and the repository it publishes to.
 * @param {string} compose
 * @param {(world: { root: string, target: string, publish: (tag?: string, address?: string, commit?: string) => number | null, head: string, git: (...args: string[]) => string, live: () => string }) => void} body
 */
function world(compose, body) {
  const root = mkdtempSync(join(tmpdir(), 'fork-stack-'));
  try {
    const target = join(root, 'target.git');
    const checkout = join(root, 'checkout');
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', target]);
    mkdirSync(join(checkout, 'docs'), { recursive: true });
    mkdirSync(join(checkout, 'fork'));
    for (const name of ['publish-stack.sh', 'stack-network.yml']) cpSync(join(ROOT, 'fork', name), join(checkout, 'fork', name));
    writeFileSync(join(checkout, SOURCE), compose);
    // What main holds there; a deployment belongs to one commit of it.
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', join(root, 'main')]);
    const main = (/** @type {string[]} */ ...args) => execFileSync('git', ['-C', join(root, 'main'), '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { encoding: 'utf8' }).trim();
    main('commit', '--quiet', '--allow-empty', '--message', 'main');
    main('push', '--quiet', target, 'main');
    const head = main('rev-parse', 'HEAD');
    const git = (/** @type {string[]} */ ...args) => execFileSync('git', ['--git-dir', target, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    body({
      root,
      target,
      head,
      publish: (tag = TAG, address = target, commit = head) => spawnSync('bash', ['fork/publish-stack.sh', address, tag, commit], { cwd: checkout, encoding: 'utf8' }).status,
      git,
      live: () => `${git('show', 'live:docker-compose.yml')}\n`,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Nothing was published. @param {(...args: string[]) => string} git */
const untouched = (git) => assert.equal(git('branch', '--list', 'live'), '');

test('the stack is Yuvomi\'s own file with this image and the tunnel network', () => {
  world(ORIGINAL, ({ publish, git, live }) => {
    assert.equal(publish(), 0);
    const text = live();
    assert.deepEqual(text.match(/^ *image: .*$/gm), [`    image: ghcr.io/sesnorre/yuvomi:${TAG}`]);
    assert.ok(text.endsWith('\nnetworks:\n  default:\n    name: tunnel\n    external: true\n'));
    const kept = ORIGINAL.split('\n').filter((line) => line && !line.includes('image: '));
    const lines = new Set(text.split('\n'));
    assert.deepEqual(kept.filter((line) => !lines.has(line)), [], 'every other line stays');
    assert.equal(git('ls-tree', '--name-only', '-r', 'live'), 'docker-compose.yml', 'nothing else is on the branch');
  });
});

// If this fails after an update, the server would start with empty volumes: move the data first.
test('Yuvomi still keeps its data in the volumes the server has', () => {
  for (const line of ['      - oikos_data:/data', '      - oikos_backups:/backups', '      - oikos_modules:/app/modules', '      - DB_PATH=/data/yuvomi.db']) {
    assert.ok(ORIGINAL.split('\n').includes(line), line);
  }
  assert.match(ORIGINAL, /^volumes:\n {2}oikos_data:\n {4}driver: local\n {2}oikos_backups:\n {4}driver: local\n {2}oikos_modules:\n {4}driver: local\n/m);
});

test('the next version is a commit on top, the same version is none', () => {
  world(ORIGINAL, ({ publish, git, live }) => {
    assert.equal(publish(), 0);
    assert.equal(publish(), 0);
    assert.equal(git('rev-list', '--count', 'live'), '1');
    assert.equal(publish('2.1.0-1234567'), 0);
    assert.equal(git('rev-list', '--count', 'live'), '2');
    assert.equal(git('log', '-1', '--format=%s', 'live'), 'Deploy Yuvomi 2.1.0-1234567');
    assert.match(live(), /yuvomi:2\.1\.0-1234567$/m);
  });
});

// "Re-run failed jobs" on an old run must not put an older version over a newer one.
test('a deployment main has moved on from publishes nothing', () => {
  world(ORIGINAL, ({ publish, git, live, head }) => {
    assert.equal(publish('1.9.0-0000000', undefined, head.replace(/^./, (c) => (c === '0' ? '1' : '0'))), 0);
    untouched(git);
    assert.equal(publish(), 0);
    assert.match(live(), /yuvomi:2\.0\.0-abcdef1$/m);
  });
});

test('a compose file it does not understand is refused', () => {
  const image = '    image: ghcr.io/ulsklyc/yuvomi:latest\n';
  assert.ok(ORIGINAL.includes(image));
  for (const compose of [ORIGINAL.replace(image, ''), ORIGINAL.replace(image, image + image), `${ORIGINAL}\nnetworks:\n  own:\n`, ORIGINAL.replace(image, `${image}    networks:\n      - own\n`)]) {
    world(compose, ({ publish, git }) => {
      assert.notEqual(publish(), 0);
      untouched(git);
    });
  }
});

test('a version that is none is refused', () => {
  world(ORIGINAL, ({ publish, git }) => {
    for (const tag of ['', 'null-abcdef1', '2.0.0', '2.0.0-abcdef1\n    privileged: true']) assert.notEqual(publish(tag), 0, tag);
    untouched(git);
  });
});

test('an address that cannot be reached is an error', () => {
  world(ORIGINAL, ({ root, publish }) => assert.notEqual(publish(TAG, join(root, 'nowhere.git')), 0));
});

const noDocker = spawnSync('docker', ['compose', 'version']).status !== 0;
test('Docker accepts the stack', { skip: noDocker && 'needs Docker' }, () => {
  world(ORIGINAL, ({ root, publish, live }) => {
    assert.equal(publish(), 0);
    const file = join(root, 'docker-compose.yml');
    writeFileSync(file, live());
    const { status, stdout, stderr } = spawnSync('docker', ['compose', '--project-name', 'yuvomi', '--file', file, 'config', '--format', 'json'], { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    const { services, networks, volumes } = JSON.parse(stdout);
    assert.deepEqual(Object.keys(services), ['yuvomi']);
    assert.deepEqual(Object.keys(services.yuvomi.networks), ['default']);
    assert.deepEqual(networks, { default: { name: 'tunnel', ipam: {}, external: true } });
    assert.equal(volumes.oikos_data.name, 'yuvomi_oikos_data');
  });
});
