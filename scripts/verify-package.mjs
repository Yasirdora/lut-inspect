import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'lut-inspect-package-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
try {
  execFileSync(npm, ['run', 'build'], { cwd: root, stdio: 'pipe' });
  const packed = JSON.parse(execFileSync(npm, ['pack', '--ignore-scripts', '--json', '--pack-destination', scratch], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0];
  assert.deepEqual(packed.files.map(file => file.path).sort(), ['README.md', 'bin/lut-inspect.mjs', 'dist/index.d.ts', 'dist/index.js', 'docs/design.md', 'package.json']);
  const consumer = join(scratch, 'consumer');
  mkdirSync(consumer);
  writeFileSync(join(consumer, 'package.json'), '{"private":true,"type":"module"}\n');
  execFileSync(npm, ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(scratch, packed.filename)], { cwd: consumer, stdio: 'pipe' });
  writeFileSync(join(consumer, 'consumer.mts'), `import { inspectCube, type Inspection } from '@yasirdora/lut-inspect';
const result: Inspection = inspectCube('LUT_1D_SIZE 2\\n0 0 0\\n1 1 1');
if (result.status !== 'valid' || result.summary.rows !== 2) throw new Error('Unexpected report');
`);
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--target', 'ES2022', '--module', 'NodeNext', '--outDir', 'out', 'consumer.mts'], { cwd: consumer, stdio: 'pipe' });
  execFileSync(process.execPath, ['out/consumer.mjs'], { cwd: consumer, stdio: 'pipe' });
  const bin = join(consumer, 'node_modules/@yasirdora/lut-inspect/bin/lut-inspect.mjs');
  const report = JSON.parse(execFileSync(process.execPath, [bin, '--json', '-'], {
    input: 'LUT_1D_SIZE 2\n0 0 0\n1 1 1', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  }));
  assert.equal(report.status, 'valid');
  console.log('Packed files, offline consumer install, ESM import, TypeScript declarations and CLI passed.');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
