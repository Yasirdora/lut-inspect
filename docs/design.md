# Scope and evidence

## Why this package

A parser returning a numeric grid already exists. This package focuses on the
boundary before import: a small structured report usable by a CLI, upload form,
or build check. It deliberately does not interpolate, resample, or generate LUTs.
This is a usefulness hypothesis, not a claim that no competing tool exists.

## References consulted

- [parse-cube-lut](https://github.com/thibauts/parse-cube-lut): existing JavaScript
  parsing API; reason not to present basic parsing as a new capability.
- [Colour's Iridas reader/writer](https://github.com/colour-science/colour/blob/develop/colour/io/luts/iridas_cube.py):
  reference for standalone tables, domains, table sizes and red-fastest ordering.
- [OpenColorIO format support](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/main/docs/guides/using_ocio/using_ocio.rst):
  distinguishes Iridas and Resolve variants. Combined and Resolve range handling
  are explicitly unsupported here, rather than guessed.
- [dwm_lut_fixed releases](https://github.com/ed1ii/dwm_lut_fixed/releases):
  documented parser repair for negative values and headers. Our regression tests
  include negative values, exponent notation and domain metadata.
- [OpenColorIO parser advisory](https://github.com/AcademySoftwareFoundation/OpenColorIO/security/advisories/GHSA-28jr-x9w2-5pc4):
  an unbounded C token parsing bug. This implementation does not share that C
  vulnerability; it separately bounds text, lines and declared rows.
- [Prism](https://github.com/djieff/prism): an existing inspection application.
  Output statistics alone are not a distinguishing capability.

The research used repository documentation, indexed source and release/advisory
text. Some direct GitHub source requests were unavailable. No independent
cross-implementation conformance run has been performed. The implementation and
small fixtures in this repository were written locally; no third-party LUT pack
or upstream implementation has been copied.

## Decisions

- Return one blocking diagnostic. Avoid cascades caused by guessing how to recover
  from a malformed header or an unsupported dialect.
- Keep resource limits distinct from format errors.
- Report only measurements supported by the data. A color-space name, perceptual
  quality score or clipping verdict requires additional assumptions.
- Do not expose a partially parsed table or allocate a grid from an untrusted size.
- Keep CLI byte limits separate from the library's decoded-string limits.
- Keep validity separate from target capabilities. Darkroom currently supports
  only 3D input with its own size and title restrictions. A valid report does not
  replace its importer validation.

## Before a public release

- Review package name, license and publication metadata with the owner.
- Compare licensed real-world fixtures and malformed variants with an independent
  reference implementation; document disagreements rather than hiding them.
- Run a browser integration check before advertising browser support.
- Try the diagnostics in an actual upload interface and check whether users can
  resolve failures from the message and source line.

Resolve shaper support, sampled comparisons, and additional formats should follow
real use cases. None are required to make the supported inspection contract honest.
