#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { inspectCube, DEFAULT_LIMITS } from '../dist/index.js';

const HELP = `Usage: lut-inspect [--json] <file.cube|->

Inspect one .cube file, or read UTF-8 from stdin with -.
  --json  Write a structured report to stdout
  --help  Show this help
  --      End options (for filenames starting with a dash)

Exit codes: 0 valid, 1 invalid, 2 usage/read error, 3 unsupported, 4 resource limit.
Input limit: 16 MiB of encoded bytes. No files are modified.
`;
const args = process.argv.slice(2);
let json = false;
let path;
let positional = false;
let argumentError;
for (const arg of args) {
  if (!positional && arg === '--') { positional = true; continue; }
  if (!positional && arg === '--json') { json = true; continue; }
  if (!positional && arg === '--help') {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (!positional && arg.startsWith('-') && arg !== '-') {
    argumentError = `Unknown option: ${arg}`;
  } else if (path !== undefined) {
    argumentError = 'Expected exactly one input file.';
  } else path = arg;
}

function writeReport(report) {
  if (json) process.stdout.write(JSON.stringify(report) + '\n');
  else if (report.status === 'valid') {
    const s = report.summary;
    process.stdout.write(`${JSON.stringify(report.file)}: valid ${s.kind}, size ${s.size}, ${s.rows} rows\n` +
      `Input domain: [${s.domainMin.join(', ')}] to [${s.domainMax.join(', ')}]\n` +
      `Output range: [${s.outputMin.join(', ')}] to [${s.outputMax.join(', ')}]\n` +
      `Values below 0 (R/G/B): ${s.belowZero.join('/')}\n` +
      `Values above 1 (R/G/B): ${s.aboveOne.join('/')}\n`);
  } else {
    const d = report.diagnostic;
    const location = d.line === null ? '' : `:${d.line}`;
    const counts = d.expected === undefined ? '' : ` (expected ${d.expected}, observed ${d.actual})`;
    const message = `${JSON.stringify(report.file)}${location}: ${report.status} [${d.code}] ${d.message}${counts}\n`;
    (report.status === 'error' ? process.stderr : process.stdout).write(message);
  }
}

if (argumentError || path === undefined) {
  writeReport({ file: path ?? null, status: 'error', diagnostic: {
    code: 'USAGE', line: null, message: argumentError ?? 'Provide a file or - for stdin. Use --help for usage.',
  } });
  process.exitCode = 2;
} else {
  const stream = path === '-' ? process.stdin : createReadStream(path);
  const chunks = [];
  let bytes = 0;
  let limited = false;
  try {
    for await (const chunk of stream) {
      bytes += chunk.length;
      if (bytes > DEFAULT_LIMITS.maxTextLength) { limited = true; break; }
      chunks.push(chunk);
    }
    if (limited) {
      writeReport({ file: path, status: 'limited', diagnostic: {
        code: 'BYTE_LIMIT', line: null, message: 'Input exceeds the 16 MiB byte limit.',
        expected: DEFAULT_LIMITS.maxTextLength, actual: bytes,
      } });
      process.exitCode = 4;
    } else {
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes));
      } catch {
        writeReport({ file: path, status: 'error', diagnostic: {
          code: 'ENCODING', line: null, message: 'Input is not valid UTF-8.',
        } });
        process.exitCode = 2;
      }
      if (text !== undefined) {
        const result = inspectCube(text);
        writeReport({ file: path, ...result });
        process.exitCode = { valid: 0, invalid: 1, unsupported: 3, limited: 4 }[result.status];
      }
    }
  } catch (error) {
    writeReport({ file: path, status: 'error', diagnostic: {
      code: 'IO_ERROR', line: null, message: `Cannot read input (${error.code ?? 'unknown error'}).`,
    } });
    process.exitCode = 2;
  }
}
