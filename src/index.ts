export type RGB = readonly [number, number, number];
export type DiagnosticCode =
  | 'TEXT_LIMIT' | 'LINE_LIMIT' | 'ROW_LIMIT'
  | 'UNKNOWN_DIRECTIVE' | 'UNSUPPORTED_COMBINED' | 'UNSUPPORTED_RANGE'
  | 'DUPLICATE_HEADER' | 'HEADER_AFTER_DATA' | 'INVALID_TITLE'
  | 'INVALID_SIZE' | 'INVALID_NUMBER' | 'INVALID_ROW' | 'INVALID_DOMAIN'
  | 'MISSING_SIZE' | 'ROW_COUNT';

export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly message: string;
  /** One-based source line, or null for a whole-input limit. */
  readonly line: number | null;
  readonly expected?: number;
  readonly actual?: number;
}

export interface CubeSummary {
  readonly kind: '1D' | '3D';
  readonly size: number;
  readonly title: string | null;
  readonly domainMin: RGB;
  readonly domainMax: RGB;
  readonly rows: number;
  readonly outputMin: RGB;
  readonly outputMax: RGB;
  /** Per-channel counts. These are observations, not format errors. */
  readonly belowZero: RGB;
  readonly aboveOne: RGB;
}

export type Inspection =
  | { readonly status: 'valid'; readonly summary: CubeSummary }
  | { readonly status: 'invalid' | 'unsupported' | 'limited'; readonly diagnostic: Diagnostic };

export interface InspectOptions {
  /** Decoded UTF-16 code units, not encoded file bytes. */
  readonly maxTextLength?: number;
  readonly maxLineLength?: number;
  readonly maxRows?: number;
}

export const DEFAULT_LIMITS = Object.freeze({
  maxTextLength: 16 * 1024 * 1024,
  maxLineLength: 4096,
  maxRows: 1_000_000,
});

const FLOAT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const HEADERS = new Set(['TITLE', 'LUT_1D_SIZE', 'LUT_3D_SIZE', 'DOMAIN_MIN', 'DOMAIN_MAX']);
const RANGES = new Set(['LUT_1D_INPUT_RANGE', 'LUT_3D_INPUT_RANGE']);

function stripComment(line: string): string {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (line[i] === '#' && !quoted) return line.slice(0, i).trim();
  }
  return line.trim();
}

function triplet(fields: string[]): [number, number, number] | null {
  if (fields.length !== 3 || fields.some(field => !FLOAT.test(field))) return null;
  const values = fields.map(Number);
  if (values.some(value => !Number.isFinite(value))) return null;
  return values as [number, number, number];
}

/** Inspect a standalone Iridas-style table without allocating a grid or changing values.
 * Returns the first blocking diagnostic. Unsupported means validation was not completed.
 */
export function inspectCube(text: string, options: InspectOptions = {}): Inspection {
  if (typeof text !== 'string') throw new TypeError('Expected .cube text');
  const limits = { ...DEFAULT_LIMITS, ...options };
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`${key} must be a positive safe integer`);
  }
  const fail = (
    status: 'invalid' | 'unsupported' | 'limited', code: DiagnosticCode,
    message: string, line: number | null, counts?: { expected: number; actual: number },
  ): Inspection => ({ status, diagnostic: { code, message, line, ...counts } });
  if (text.length > limits.maxTextLength) {
    return fail('limited', 'TEXT_LIMIT', 'Text exceeds the configured code-unit limit.', null,
      { expected: limits.maxTextLength, actual: text.length });
  }

  let kind: '1D' | '3D' | null = null;
  let size = 0;
  let title: string | null = null;
  let domainMin: RGB = [0, 0, 0];
  let domainMax: RGB = [1, 1, 1];
  let rows = 0;
  let dataStarted = false;
  let lineNumber = 0;
  const seen = new Map<string, number>();
  const outputMin: [number, number, number] = [Infinity, Infinity, Infinity];
  const outputMax: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const belowZero: [number, number, number] = [0, 0, 0];
  const aboveOne: [number, number, number] = [0, 0, 0];

  // Scan lines individually; never split the entire file or allocate size³ entries.
  const lines = /([^\r\n]*)(?:\r\n|\n|\r|$)/g;
  for (const match of text.matchAll(lines)) {
    if (match[0] === '') break;
    lineNumber++;
    const raw = match[1]!;
    if (raw.length > limits.maxLineLength) {
      return fail('limited', 'LINE_LIMIT', 'Line exceeds the configured code-unit limit.', lineNumber,
        { expected: limits.maxLineLength, actual: raw.length });
    }
    const line = stripComment(raw);
    if (!line) continue;
    const fields = line.split(/\s+/);
    const key = fields[0]!;
    if (HEADERS.has(key) || RANGES.has(key)) {
      if (dataStarted) return fail('invalid', 'HEADER_AFTER_DATA', 'Headers must precede table data.', lineNumber);
      if (seen.has(key)) return fail('invalid', 'DUPLICATE_HEADER', `${key} was already declared on line ${seen.get(key)}.`, lineNumber);
      seen.set(key, lineNumber);
      if (RANGES.has(key)) return fail('unsupported', 'UNSUPPORTED_RANGE', 'Resolve input-range directives are not supported.', lineNumber);
      if (key === 'TITLE') {
        const titleMatch = /^TITLE\s+"([^"]*)"$/.exec(line);
        if (!titleMatch) return fail('invalid', 'INVALID_TITLE', 'TITLE must contain one quoted string.', lineNumber);
        title = titleMatch[1]!;
      } else if (key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX') {
        const value = triplet(fields.slice(1));
        if (!value) return fail('invalid', 'INVALID_DOMAIN', `${key} requires three finite decimal numbers.`, lineNumber);
        if (key === 'DOMAIN_MIN') domainMin = value;
        else domainMax = value;
      } else {
        if (kind !== null) return fail('unsupported', 'UNSUPPORTED_COMBINED', 'Combined 1D shaper and 3D tables are not supported.', lineNumber);
        kind = key === 'LUT_1D_SIZE' ? '1D' : '3D';
        size = Number(fields[1]);
        const maximum = kind === '1D' ? 65536 : 256;
        if (fields.length !== 2 || !/^\d+$/.test(fields[1]!) || !Number.isInteger(size) || size < 2 || size > maximum) {
          return fail('invalid', 'INVALID_SIZE', `${key} requires an integer from 2 to ${maximum}.`, lineNumber);
        }
        const expected = kind === '1D' ? size : size ** 3;
        if (expected > limits.maxRows) return fail('limited', 'ROW_LIMIT', 'Declared table exceeds the configured row limit.', lineNumber,
          { expected: limits.maxRows, actual: expected });
      }
      continue;
    }
    if (/^[A-Za-z_]/.test(key) && !/^[+-]?(?:nan|inf(?:inity)?)$/i.test(key)) {
      return fail('unsupported', 'UNKNOWN_DIRECTIVE', `Unrecognized directive: ${key}. Validation stopped.`, lineNumber);
    }
    if (kind === null) return fail('invalid', 'MISSING_SIZE', 'Declare LUT_1D_SIZE or LUT_3D_SIZE before table data.', lineNumber);
    dataStarted = true;
    if (fields.length !== 3) return fail('invalid', 'INVALID_ROW', 'A table row requires exactly three numbers.', lineNumber,
      { expected: 3, actual: fields.length });
    const values = triplet(fields);
    if (!values) return fail('invalid', 'INVALID_NUMBER', 'Each channel must be a finite decimal number; partial numeric tokens are not accepted.', lineNumber);
    rows++;
    const expected = kind === '1D' ? size : size ** 3;
    if (rows > expected) return fail('invalid', 'ROW_COUNT', 'Table contains more rows than declared.', lineNumber, { expected, actual: rows });
    for (const channel of [0, 1, 2] as const) {
      const value = values[channel];
      outputMin[channel] = Math.min(outputMin[channel], value);
      outputMax[channel] = Math.max(outputMax[channel], value);
      if (value < 0) belowZero[channel]++;
      if (value > 1) aboveOne[channel]++;
    }
  }
  if (kind === null) return fail('invalid', 'MISSING_SIZE', 'Missing LUT_1D_SIZE or LUT_3D_SIZE.', Math.max(1, lineNumber));
  for (const channel of [0, 1, 2] as const) {
    if (domainMin[channel] >= domainMax[channel]) {
      return fail('invalid', 'INVALID_DOMAIN', `DOMAIN_MIN must be below DOMAIN_MAX for channel ${'RGB'[channel]}.`,
        Math.max(seen.get('DOMAIN_MIN') ?? 0, seen.get('DOMAIN_MAX') ?? 0));
    }
  }
  const expected = kind === '1D' ? size : size ** 3;
  if (rows !== expected) return fail('invalid', 'ROW_COUNT', 'Table ended before all declared rows were read.', Math.max(1, lineNumber), { expected, actual: rows });
  return { status: 'valid', summary: { kind, size, title, domainMin, domainMax, rows, outputMin, outputMax, belowZero, aboveOne } };
}
