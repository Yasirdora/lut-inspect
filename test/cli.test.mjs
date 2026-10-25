import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/lut-inspect.mjs', import.meta.url));
const fixture = name => fileURLToPath(new URL(`./fixtures/${name}.cube`, import.meta.url));
const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8', timeout: 10000 });

for (const [name, code, status] of [['identity-2', 0, 'valid'], ['truncated', 1, 'invalid'], ['resolve-shaper', 3, 'unsupported']]) {
  test(`CLI ${status} produces JSON and exit ${code}`, () => {
    const result = run(['--json', fixture(name)]);
    assert.equal(result.status, code);
    assert.equal(result.stderr, '');
    assert.equal(JSON.parse(result.stdout).status, status);
  });
}

test('CLI supports stdin and reports the original line number', () => {
  const result = run(['--json', '-'], 'LUT_1D_SIZE 2\n0 0 bad\n1 1 1');
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).diagnostic.line, 2);
});

test('CLI human output includes counts and location', () => {
  const result = run([fixture('truncated')]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /:2: invalid \[ROW_COUNT\]/);
  assert.match(result.stdout, /expected 8, observed 1/);
});

test('CLI distinguishes usage errors and IO errors', () => {
  for (const args of [[], ['--unknown'], [fixture('identity-2'), 'second']]) {
    const result = run(['--json', ...args]);
    assert.equal(result.status, 2);
    assert.equal(JSON.parse(result.stdout).diagnostic.code, 'USAGE');
  }
  const result = run(['--json', fixture('does-not-exist')]);
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stdout).diagnostic.code, 'IO_ERROR');
});

test('CLI rejects invalid UTF-8 rather than replacing bytes', () => {
  const result = run(['--json', '-'], Buffer.from([0xff, 0xfe]));
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stdout).diagnostic.code, 'ENCODING');
});

test('CLI enforces encoded input size', () => {
  const result = run(['--json', '-'], Buffer.alloc(16 * 1024 * 1024 + 1, 32));
  assert.equal(result.status, 4);
  assert.equal(JSON.parse(result.stdout).diagnostic.code, 'BYTE_LIMIT');
});

test('CLI reports core limits separately', () => {
  const result = run(['--json', '-'], 'LUT_3D_SIZE 256');
  assert.equal(result.status, 4);
  assert.equal(JSON.parse(result.stdout).diagnostic.code, 'ROW_LIMIT');
});

test('CLI help and option terminator', () => {
  assert.match(run(['--help']).stdout, /Exit codes/);
  assert.equal(run(['--', fixture('identity-2')]).status, 0);
});
