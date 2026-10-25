import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectCube } from '../dist/index.js';

const fixture = name => readFileSync(new URL(`./fixtures/${name}.cube`, import.meta.url), 'utf8');
const identity = fixture('identity-2');
const one = 'LUT_1D_SIZE 2\n0 0 0\n1 1 1';
const diagnostic = (text, status, code, line, options) => {
  const result = inspectCube(text, options);
  assert.equal(result.status, status);
  assert.equal(result.diagnostic.code, code);
  if (line !== undefined) assert.equal(result.diagnostic.line, line);
  assert.equal('summary' in result, false);
  return result.diagnostic;
};

test('3D identity reports exact table statistics and quoted hash', () => {
  assert.deepEqual(inspectCube(identity), { status: 'valid', summary: {
    kind: '3D', size: 2, title: 'Identity #2', rows: 8,
    domainMin: [0, 0, 0], domainMax: [1, 1, 1],
    outputMin: [0, 0, 0], outputMax: [1, 1, 1],
    belowZero: [0, 0, 0], aboveOne: [0, 0, 0],
  } });
});

test('negative and HDR-range outputs remain valid and are not clamped', () => {
  const result = inspectCube(fixture('extended-1d'));
  assert.equal(result.status, 'valid');
  assert.deepEqual(result.summary.outputMin, [-0.25, 0, 0.5]);
  assert.deepEqual(result.summary.outputMax, [1.25, 1, 2]);
  assert.deepEqual(result.summary.belowZero, [1, 0, 0]);
  assert.deepEqual(result.summary.aboveOne, [1, 0, 1]);
  assert.deepEqual(result.summary.domainMin, [-1, -2, -3]);
});

test('input domain does not constrain output values', () => {
  assert.equal(inspectCube('DOMAIN_MIN 10 20 30\nDOMAIN_MAX 11 22 33\n' + one).status, 'valid');
});

for (const ending of ['\n', '\r\n', '\r']) {
  test(`line endings ${JSON.stringify(ending)}, BOM, tabs and trailing comments`, () => {
    assert.equal(inspectCube('\uFEFF' + one.replaceAll(' ', '\t').replaceAll('\n', ending) + ' # end').status, 'valid');
    diagnostic(['# first', 'LUT_1D_SIZE 2', '0 0 bad'].join(ending), 'invalid', 'INVALID_NUMBER', 3);
  });
}

test('decimal grammar supports signs and scientific notation', () => {
  assert.equal(inspectCube('LUT_1D_SIZE 2\n+.5 -1. 2E-1\n+1e2 -2E+2 0').status, 'valid');
});

for (const token of ['NaN', 'Infinity', '-Infinity', '1e309', '1oops', '0x10', '1e', '--1']) {
  test(`rejects numeric token ${token}`, () => diagnostic(`LUT_1D_SIZE 2\n${token} 0 0\n1 1 1`, 'invalid', 'INVALID_NUMBER', 2));
}

for (const row of ['0 0', '0 0 0 0']) {
  test(`rejects ${row.split(' ').length}-channel rows`, () => diagnostic(`LUT_1D_SIZE 2\n${row}`, 'invalid', 'INVALID_ROW', 2));
}

test('truncation reports declared and observed row counts', () => {
  const d = diagnostic(fixture('truncated'), 'invalid', 'ROW_COUNT', 2);
  assert.equal(d.expected, 8);
  assert.equal(d.actual, 1);
});

test('excess rows report the first extra row', () => {
  const d = diagnostic(one + '\n0 0 0', 'invalid', 'ROW_COUNT', 4);
  assert.equal(d.expected, 2);
  assert.equal(d.actual, 3);
});

for (const text of ['', '# only a comment', '0 0 0']) {
  test(`missing size: ${JSON.stringify(text)}`, () => diagnostic(text, 'invalid', 'MISSING_SIZE', 1));
}

for (const size of ['1', '257', '2.5', '-2', '2junk', '9007199254740992']) {
  test(`invalid 3D size ${size}`, () => diagnostic(`LUT_3D_SIZE ${size}`, 'invalid', 'INVALID_SIZE', 1));
}

test('1D upper size bound is separate from 3D', () => {
  diagnostic('LUT_1D_SIZE 65537', 'invalid', 'INVALID_SIZE', 1);
  diagnostic('LUT_1D_SIZE 65536', 'invalid', 'ROW_COUNT', 1);
});

for (const header of ['TITLE "One"', 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1', 'LUT_1D_SIZE 2']) {
  test(`duplicate ${header.split(' ')[0]}`, () => diagnostic(`${header}\n${header}`, 'invalid', 'DUPLICATE_HEADER', 2));
}

test('headers cannot appear after data', () => diagnostic(one + '\nTITLE "Late"', 'invalid', 'HEADER_AFTER_DATA', 4));
test('title requires balanced quotes', () => diagnostic('TITLE "Broken\n' + one, 'invalid', 'INVALID_TITLE', 1));
test('empty quoted title is preserved', () => assert.equal(inspectCube('TITLE ""\n' + one).summary.title, ''));

test('invalid domains include their source line', () => {
  diagnostic('DOMAIN_MAX 0 1 1\n' + one, 'invalid', 'INVALID_DOMAIN', 1);
  diagnostic('DOMAIN_MIN 0 NaN 0\n' + one, 'invalid', 'INVALID_DOMAIN', 1);
  diagnostic('DOMAIN_MIN 1 0 0\nDOMAIN_MAX 0 1 1\n' + one, 'invalid', 'INVALID_DOMAIN', 2);
});

test('combined tables and range extensions are explicitly unsupported', () => {
  diagnostic(fixture('resolve-shaper'), 'unsupported', 'UNSUPPORTED_COMBINED', 2);
  diagnostic('LUT_3D_INPUT_RANGE 0 1\n' + one, 'unsupported', 'UNSUPPORTED_RANGE', 1);
  diagnostic('LUT_1D_INPUT_RANGE 0 1\n' + one, 'unsupported', 'UNSUPPORTED_RANGE', 1);
});

test('unknown directives cannot be silently ignored', () => diagnostic('FOO 1\n' + one, 'unsupported', 'UNKNOWN_DIRECTIVE', 1));
test('lowercase directives are outside the documented grammar', () => diagnostic('lut_1d_size 2', 'unsupported', 'UNKNOWN_DIRECTIVE', 1));

test('limits are separate from format validity and reject before grid allocation', () => {
  diagnostic(one, 'limited', 'TEXT_LIMIT', null, { maxTextLength: one.length - 1 });
  assert.equal(inspectCube(one, { maxTextLength: one.length }).status, 'valid');
  diagnostic(one, 'limited', 'LINE_LIMIT', 1, { maxLineLength: 12 });
  diagnostic(identity, 'limited', 'ROW_LIMIT', 2, { maxRows: 7 });
  diagnostic('LUT_3D_SIZE 256', 'limited', 'ROW_LIMIT', 1);
  assert.equal(inspectCube(identity, { maxRows: 8 }).status, 'valid');
});

test('programmer errors throw instead of looking like malformed files', () => {
  assert.throws(() => inspectCube(null), TypeError);
  for (const value of [0, -1, NaN, Infinity, 1.5]) {
    assert.throws(() => inspectCube(one, { maxRows: value }), RangeError);
  }
});

test('deterministic generated tables agree with an independent statistics oracle', () => {
  for (const size of [2, 3, 5, 17, 33]) {
    let seed = 42;
    const rows = Array.from({ length: size ** 3 }, () => Array.from({ length: 3 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed % 2001 - 500) / 1000;
    }));
    const text = `LUT_3D_SIZE ${size}\n` + rows.map(row => row.join(' ')).join('\n');
    const result = inspectCube(text);
    assert.equal(result.status, 'valid');
    for (let c = 0; c < 3; c++) {
      const values = rows.map(row => row[c]);
      assert.equal(result.summary.outputMin[c], Math.min(...values));
      assert.equal(result.summary.outputMax[c], Math.max(...values));
      assert.equal(result.summary.belowZero[c], values.filter(v => v < 0).length);
      assert.equal(result.summary.aboveOne[c], values.filter(v => v > 1).length);
    }
    diagnostic(text.slice(0, text.lastIndexOf('\n')), 'invalid', 'ROW_COUNT');
  }
});
