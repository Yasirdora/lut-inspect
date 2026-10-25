# lut-inspect

Line-level diagnostics for `.cube` lookup tables.

Inspect a file before handing it to an image-processing engine. Get the first
blocking diagnostic, or a summary of its dimensions, input domain and output
ranges. The core has no runtime dependencies and does not allocate a LUT grid.

This is an unpublished first version. It supports standalone Iridas-style 1D
and 3D tables. Resolve range extensions and combined shaper tables are explicitly
reported as unsupported.

## Try it locally

```sh
npm ci
npm test
node bin/lut-inspect.mjs test/fixtures/identity-2.cube
node bin/lut-inspect.mjs --json test/fixtures/truncated.cube
```

The truncated-fixture command exits with code 1 and returns:

```json
{
  "file": "test/fixtures/truncated.cube",
  "status": "invalid",
  "diagnostic": {
    "code": "ROW_COUNT",
    "message": "Table ended before all declared rows were read.",
    "line": 2,
    "expected": 8,
    "actual": 1
  }
}
```

## Library

After installing a local tarball (`npm pack`):

```ts
import { inspectCube } from '@yasirdora/lut-inspect';

const report = inspectCube(text);
if (report.status === 'valid') {
  console.log(report.summary.kind, report.summary.size);
  console.log(report.summary.outputMin, report.summary.outputMax);
} else {
  console.log(report.status, report.diagnostic.code, report.diagnostic.line);
}
```

| Status | Meaning |
| --- | --- |
| `valid` | Passed the supported grammar and structural checks. |
| `invalid` | A supported construct is malformed or the table is incomplete. |
| `unsupported` | Encountered a feature or directive this inspector cannot validate. |
| `limited` | Inspection stopped at a configured resource budget. |

Inspection stops at the first blocking diagnostic. `unsupported` and `limited`
do not establish whether the remainder of the file is valid. No partial summary
is returned. A valid report is not a guarantee that a particular renderer accepts
that file or produces the intended colors.

### Summary

- `kind`: `1D` or `3D`; `size`: declared table size; `rows`: validated row count.
- `title`: quoted title, or `null` if absent.
- `domainMin`, `domainMax`: RGB input bounds; default to `[0, 0, 0]` and `[1, 1, 1]`.
- `outputMin`, `outputMax`: observed RGB extrema.
- `belowZero`, `aboveOne`: per-channel counts outside the unit interval.

Negative and above-one output values are preserved in the statistics. They are
not format errors. Input domains are not output bounds. The inspector does not
infer color spaces, certify HDR compatibility, or treat non-neutral colors as a
problem. It does not detect incorrect axis ordering from arbitrary numeric data.

### Supported grammar

Uppercase `TITLE`, `LUT_1D_SIZE`, `LUT_3D_SIZE`, `DOMAIN_MIN`, and `DOMAIN_MAX`;
quoted titles; full-line and trailing `#` comments outside quotes; decimal and
scientific notation; LF, CRLF, or CR line endings; and an optional leading BOM.
Each data row must have exactly three finite numbers. Headers precede data and
may not repeat. Each input-domain minimum must be below its maximum.

1D sizes range from 2 to 65,536; 3D sizes from 2 to 256. Resource budgets may
reject a structurally permitted size. A 3D table requires `size³` rows; 1D requires
`size` rows. Unknown directives (including lowercase spellings) are reported as
unsupported rather than ignored. Quoted titles do not support escaped quotes.

Numeric conversion uses JavaScript's IEEE-754 numbers: decimal precision can
round and extremely small magnitudes can underflow to zero. Numeric overflow to
infinity is rejected. No Float32 conversion or output clamping occurs.

### Diagnostics and limits

Diagnostic `code` values are typed; `message` is for people. `line` is one-based,
or `null` for a whole-input budget. End-of-file failures point to the final
physical line read, with line 1 used for empty input. Optional `expected` and
`actual` fields describe row counts, field counts, or limits. For excess data,
`actual` is the count at the first extra row, not the total length of the file.

```ts
inspectCube(text, {
  maxTextLength: 16 * 1024 * 1024,
  maxLineLength: 4096,
  maxRows: 1_000_000,
});
```

These are the defaults. Lengths count decoded UTF-16 code units. The input string
already exists in memory; scanning avoids a second array containing every line
and does not retain table data. Budget options must be positive safe integers.
Passing a non-string or invalid options throws a programmer-facing exception.
Malformed file content returns a report.

## CLI

```sh
lut-inspect look.cube
lut-inspect --json look.cube
cat look.cube | lut-inspect --json -
lut-inspect -- --filename.cube
```

The CLI accepts one UTF-8 file or stdin, with a fixed 16 MiB encoded byte limit.
Invalid UTF-8 is rejected. Input files are never modified. JSON goes to stdout,
including usage and read errors. Human-readable usage/read errors go to stderr;
inspection reports go to stdout.

| Exit | Meaning |
| --- | --- |
| 0 | Valid within the supported scope |
| 1 | Invalid |
| 2 | Usage, read, or encoding error |
| 3 | Unsupported |
| 4 | Resource limit |

CLI-only diagnostic codes are `USAGE`, `IO_ERROR`, `ENCODING`, and `BYTE_LIMIT`.

## Development and checks

```sh
npm test
npm run verify
```

Tests cover the diagnostic contract, numeric grammar, limits, line endings,
summary statistics, and CLI exit behavior. Generated tables use a fixed seed.
The package check builds a tarball, installs it into an isolated consumer, checks
TypeScript declarations and ESM imports, and executes the packaged CLI.

An optional integration check uses an existing Darkroom build:

```sh
node examples/check-darkroom.mjs /absolute/path/to/darkroom/dist/index.js
```

It inspects actual 17³, 33³ and 65³ Darkroom exports and distinguishes a valid 1D
file from one that Darkroom can import. It does not add a dependency on Darkroom
or change its importer. Browser execution and independent OpenColorIO comparisons
have not yet been verified.

See [design notes](docs/design.md) for sources, scope and release gates.
`private: true` blocks accidental npm publication while the package is reviewed.
