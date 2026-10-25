import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspectCube } from '../dist/index.js';

// Pass an installed package name or an absolute path to a built Darkroom entry.
const { parseCube, formatCube } = await import(process.argv[2] ?? '@coloristic.org/darkroom');
const identity = await readFile(new URL('../test/fixtures/identity-2.cube', import.meta.url), 'utf8');
const report = inspectCube(identity);
assert.equal(report.status, 'valid');
assert.equal(report.summary.kind, '3D');

// The inspector does not resample. Darkroom owns that policy and transformation.
for (const size of [17, 33, 65]) {
  const imported = parseCube(identity, { size });
  const exported = inspectCube(formatCube(imported));
  assert.equal(exported.status, 'valid');
  assert.equal(exported.summary.size, size);
  assert.equal(exported.summary.rows, size ** 3);
  assert.deepEqual(exported.summary.outputMin, [0, 0, 0]);
  assert.deepEqual(exported.summary.outputMax, [1, 1, 1]);
}

// Valid file and supported by a particular importer are separate questions.
const oneD = await readFile(new URL('../test/fixtures/extended-1d.cube', import.meta.url), 'utf8');
assert.equal(inspectCube(oneD).status, 'valid');
assert.throws(() => parseCube(oneD), /1D and combined LUTs are not supported/);

const truncated = await readFile(new URL('../test/fixtures/truncated.cube', import.meta.url), 'utf8');
assert.equal(inspectCube(truncated).diagnostic.code, 'ROW_COUNT');
assert.throws(() => parseCube(truncated));
console.log('Darkroom: 17³, 33³ and 65³ exports inspected; 1D capability and truncation checks passed.');
