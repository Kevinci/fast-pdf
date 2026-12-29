# Changelog

All notable changes to this project are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/),
and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

Found by a review of the code that reads files it did not write, done while
setting up permanent security checks. If you pass uploaded PDFs to `append()`
or `pdfInfo()`, or uploaded SVGs to `svg()`, upgrade.

### Security

- **`pdfInfo()` and `append()` could be kept busy for a minute by a 200 kB
  file** (CWE-1333). When a file has no usable cross-reference table, the
  reader scans it for `N G obj`. That scan was a regular expression which
  started over at every digit of a run of digits no header follows: 100 kB of
  digits took 14 s, 200 kB took 57 s. It is now a single pass that looks for
  the keyword and reads backwards (5 ms for the same file). Affected: 0.7.0 to
  1.2.2.
- **A 100 kB PDF could exhaust the heap** (CWE-400). A file may declare
  thousands of objects that all begin inside the same long string; each was
  parsed to the end of the file and kept. 100 kB built that way used up a 4 GB
  heap and took the process down, which no `try`/`catch` prevents. The reader
  now counts the bytes it parses and refuses a file once that passes 16 times
  the file's size plus 1 MB (`INVALID_PDF_FILE`). Objects in a real file do
  not overlap, so reading one costs a small multiple of its size.
- **The 64 MB decompression cap held per stream, not per file** (CWE-400,
  CWE-409). A page listing the same compressed stream a few hundred times as
  its `/Contents` stayed under the cap each time and still asked for
  gigabytes. All streams of one file together may now decode to 256 MB plus 16
  bytes per byte of file.
- **Rebuilding a damaged file tried every `trailer` keyword in it**, and each
  try could read to the end of the file (CWE-400): 400 kB of them took 43 s.
  Only the newest 64 are tried.
- **`append()` let a script through behind a harmless link** (CWE-184). The
  action of an imported link was checked — a plain `/URI` or an in-document
  `/GoTo` — and then copied whole, including a `/Next` entry, which chains a
  second action of any type behind the first. A link to `https://…` could so
  carry `/JavaScript` or `/Launch` into the output, which `SECURITY.md` says
  cannot happen. Actions and destinations that pass the check are now written
  anew from the parts that were checked.
- **Annotation keys are now a whitelist, as subtypes already were.** Until
  now every key was copied except six. That let `/PA` through (an action, like
  `/A`), and `/IRT`, which pulled in whichever object it pointed at —
  unfiltered, so a `/FileAttachment` could ride along as a reply target.
- **A dictionary key `/__proto__` in an imported PDF replaced the prototype of
  the parsed dictionary** instead of becoming an entry (CWE-1321). The action
  check then read `/S /URI` from the prototype while the copy carried the
  entries that were really there. Such a key is now an entry like any other.
  `Object.prototype` itself was never affected.
- **`svg()` could be kept busy for seconds by one tag** (CWE-1333). The
  expression that read attributes started over at every character of a long
  attribute name no `=` follows: 40 kB took 2.6 s, 80 kB took 10.5 s. The
  attributes are now read in one pass; old and new reader were compared on
  300,000 generated tags without a difference. Affected: 0.5.0 to 1.2.2.
- **A deeply nested SVG overflowed the stack** (CWE-674) with a `RangeError`
  instead of a `FastPDFError`. Nesting is now limited to 256 levels
  (`INVALID_ARGUMENT`).

### Changed

- **Imported annotations lose keys that are not about appearance or
  content.** `/IRT` and `/RT` (reply threads), `/PA`, `/OC`, `/AF`,
  `/StructParent` and any key the PDF specification does not define for the
  markup subtypes are no longer copied. A reply still comes over, as a note of
  its own. A destination now comes over as a plain array (page, fit mode,
  numbers), whatever form it had in the source.

### Fixed

- `svg()`: an entity named like a property of `Object.prototype`
  (`&constructor;`) put that property's source text into the drawing, and a
  character reference outside Unicode (`&#x110000;`) threw a `RangeError`. Both
  are now left as written.

### Internal

- `npm run security` — `security:deps` (npm audit for production
  dependencies, plus osv-scanner over the lockfile when it is installed) and
  `security:code` (semgrep: CWE Top 25, JavaScript, TypeScript). Both run in
  CI as their own job.
- ESLint: `eslint-plugin-security` and `eslint-plugin-regexp`, with the rules
  against slow regular expressions as errors — including
  `regexp/no-super-linear-move`, the rule that reports the kind of expression
  fixed above.
- Dev dependencies updated within their ranges for six advisories in
  cross-spawn, minimatch, semver and vite. None of them ships with the
  package, which has no runtime dependencies.
- Size budgets raised for `fast-pdf` (57,500 B) and `fast-pdf/dom`
  (60,900 B): the fixes above add 0.9 KB min+gzip, 55,806 B and 59,148 B now.

## [1.2.2] — 2026-12-28

A follow-up to 1.2.1, which left one slow line in the Markdown parser.

### Security

- **A long run of backticks that nothing closes** still cost the square of
  its length (CWE-1333): ``"`".repeat(64000) + "x`"`` kept `markdown()` busy
  for about 4 s, 128,000 backticks for 18 s. When a run of backticks found no
  closing run of its length, the parser tried again with one backtick fewer,
  searching to the end of the text each time. Much weaker than the heading
  line fixed in 1.2.1 — it takes tens of thousands of characters in one line,
  which a length limit on foreign Markdown stops — but not the linear time
  1.2.1 promised. Affected: 0.5.0 to 1.2.1. Found by F1Security Team HLML
  (@HLMLSAMDO) when they tested 1.2.1.

The runs of backticks in a text are now counted once, and a run looks its
closer up in that count instead of searching for it: a megabyte of backticks
parses in a few milliseconds. The output is unchanged; old and new parser were
compared on 5 million generated documents without a difference.

## [1.2.1] — 2026-12-26

A security release. If you pass Markdown or invoice XML that somebody else
wrote to fast-pdf on a server, upgrade.

### Security

- **`markdown()` could be kept busy for seconds to minutes by one line**
  (CWE-1333, inefficient regular expression). A heading line with a long run
  of spaces or tabs before its last word — `"# a" + "\t".repeat(4000) + "b"` —
  made the heading expression try every way of dividing the blanks between
  its parts: about 0.5 s for 1,000 blanks, 4 s for 2,000, and eight times more
  with every doubling. The call is synchronous, so a server rendering Markdown
  sent by its users answered nothing else meanwhile. Affected: 0.5.0 (which
  added `markdown()`) to 1.2.0. Reported by F1Security Team HLML (@HLMLSAMDO).
- **The same class of problem in the rest of the Markdown parser**, found
  while fixing the report. These grew with the square of the line length
  (0.5 to 1.4 s for a line of 20,000 characters, four times more with every
  doubling): a heading with a long closing run of `#`, a fence info string, a
  list item holding a U+2028 line separator, a table delimiter row, and lines
  of `_`, `[` or `![` that never close.
- **Deeply nested Markdown no longer overflows the stack.** A list item
  nested in a list item a few thousand times (`"- ".repeat(10000)`), and
  quotes and links likewise, ended in a `RangeError` (maximum call stack
  size exceeded).
- **The XML check of `facturX()`** took as long as the heading did (4 s for
  2,000 blanks) when the `ID` element of the guideline held a long run of
  blanks and was never closed. That XML normally comes from your own
  application, which is why it matters less — but not if you embed uploads.

All of them are now read in time proportional to the input: a hostile line
of one megabyte parses in well under a second. The block starts of the
Markdown parser are scanned by hand instead of by backtracking expressions,
the inline parser remembers what a failed search already established, and
`tests/markdown.test.ts` holds every line that was slow.

### Changed

- **Markdown nests at most 100 levels deep** — quotes and list items on the
  block side, links and emphasis on the inline side. Whatever lies deeper is
  kept as plain text. Nothing else about the parser's output changed: old
  and new were compared on 32 million generated documents without a single
  difference.

## [1.2.0] — 2026-11-27

Typography and forms: embedded fonts are kerned and form ligatures, lines can
be hyphenated, and documents can carry fillable form fields. No API was
removed or changed.

### Added

- **Kerning.** Embedded fonts are now kerned: pair adjustments are read from
  `GPOS` (feature `kern`; pair lookups format 1 and 2, directly or through an
  extension lookup) and from the legacy `kern` table when a font has no `GPOS`
  kerning. Applied to every text fast-pdf draws — `text()`, tables, Markdown,
  headers and footers, the table of contents, SVG text — and to every
  measurement, so `widthOfText()` and `measureText()` agree with the page.
- **Ligatures.** The font's standard ligatures (`GSUB` feature `liga`: fi, fl,
  ffi …) are formed. The ToUnicode map records every character a ligature
  replaced, so copy, search and PDF/A-3u keep working.
- **`registerFont(data, { kerning, ligatures })`** switches either off per
  font. Both default to `true`.
- **`hyphenate` document option** — a function from a word to its syllables.
  fast-pdf marks the break points and its line breaker does the rest, in
  `text()`, `measureText()` and table cells. No patterns are bundled: plug in
  a hyphenation library for your language.

- **Interactive form fields.** `textField()`, `checkbox()`, `radioGroup()` and
  `dropdown()` on `PDFDocument` (types `TextFieldOptions`, `CheckboxOptions`,
  `RadioGroupOptions`, `DropdownOptions`) write AcroForm fields with real
  appearance streams — no `/NeedAppearances`, no ZapfDingbats. Flow or
  absolute placement like `signature()`, optional labels, `readOnly`,
  `required`, multiline, password, `maxLength`, alignment, editable combo
  boxes. Radio export values may be any text (states are indices, values in
  `/Opt`). Field names are unique per document across all field kinds,
  signature fields included.
- `examples/form.ts` (`npm run form`), checked by qpdf in CI.

### Security

- A password field's value is never written into the file — neither as `/V`
  nor in its appearance. All field names, values and options go through the
  existing string escaping. Form fields carry no actions and no scripts.

### Changed

- **The bundle grows**: `fast-pdf` is 54,040 B min+gzip (was 49,078 B) —
  about 2.9 KB for the form fields and 2.0 KB for reading the fonts' kerning
  and ligature tables. The size budgets were raised accordingly.
- PDF/A mode refuses documents with form fields (`PDFA_VIOLATION`); signature
  fields remain allowed.
- **Text set in an embedded font can be narrower than in 1.1**, because
  kerning tightens pairs like "AV" and "To". Line breaks and page breaks can
  therefore move. This is the kind of change the stability promise excludes
  from SemVer ("layout may improve in a minor release"); pass
  `{ kerning: false, ligatures: false }` to `registerFont()` for the old
  metrics. Documents using only the built-in fonts are unaffected.
- Letter-spaced text keeps kerning but forms no ligatures.

## [1.1.0] — 2026-11-27

PDF/A-3 and ZUGFeRD / Factur-X. Purely additive: two new entry points, one new error
code, no change to anything 1.0.0 froze.

### Added

- **PDF/A-3 output — `fast-pdf/pdfa`.** `pdfA(doc)` turns a document into
  PDF/A-3b (or `-3u` with `{ conformance: "U" }`), the ISO 19005-3 archive
  format. It writes what the standard requires and fast-pdf otherwise omits —
  an XMP metadata stream with the PDF/A identification, mirrored from the
  document's `metadata`, and an output intent with an sRGB ICC profile — and
  it refuses, at render time and with a message that says what to change,
  everything that cannot be conforming: the non-embedded built-in fonts, a
  character the font has no glyph for (`.notdef`), `encrypt`, `append()` and
  CMYK JPEGs. Signature fields and PAdES signing keep working.
- **Embedded files.** `pdfA(doc).attach({ filename, data, mimeType,
relationship?, description?, modDate? })` embeds a file as an associated
  file of the document (`/EmbeddedFiles` name tree, `/AF`, `/AFRelationship`).
  This is the only way fast-pdf writes an embedded file, and it is not
  reachable from the main entry.
- **ZUGFeRD / Factur-X — `fast-pdf/zugferd`.** `facturX(doc, xml, { profile })`
  builds the hybrid e-invoice container: PDF/A-3, the XML embedded as
  `factur-x.xml` (`xrechnung.xml` for XRECHNUNG) with MIME type `text/xml`,
  `/AFRelationship` from the specification's profile matrix, and the four
  `fx:` XMP properties with their PDF/A extension schema. All six profiles
  (MINIMUM, BASIC WL, BASIC, EN 16931, EXTENDED, XRECHNUNG). The XML is
  yours: fast-pdf checks that it is a CII invoice whose guideline ID matches
  the profile, and does not create or validate invoice data.
- **The sRGB profile is bundled** — `sRGB-v2-micro.icc`, 456 bytes, CC0 — as
  data in the code, not as a file beside it, so PDF/A works in browsers, on
  edge runtimes and under every bundler.
- **New error code `PDFA_VIOLATION`**, thrown by `render()` when PDF/A mode is
  on and the document contains something PDF/A does not allow.
- **`markdown(source, { codeFont })`** — the family for inline code and code
  blocks (default `"courier"`). Needed in PDF/A documents, where the built-in
  Courier cannot be used.
- **Two independent validators in CI.** veraPDF, the reference PDF/A
  validator, must report three documents compliant — the example invoice
  (PDF/A-3b, 146/146 rules), a document using every feature PDF/A mode allows
  at level U (148/148), and a PAdES-signed PDF/A-3b — and must report an
  ordinary document as non-compliant, so a misconfigured validator cannot
  pass for a green one. Mustang, the reference ZUGFeRD implementation, must
  report the example invoice valid, including its XML.
- `examples/zugferd.ts` (`npm run zugferd`): a complete Factur-X invoice.

### Changed

- The core grows by 145 bytes min+gzip (`fast-pdf` 49,078 B) for the seam the
  new entry points attach to. Next to the core, `fast-pdf/pdfa` adds 3.3 KB
  and `fast-pdf/zugferd` 4.2 KB; a document that imports neither pays nothing
  more. Both have their own size budget.
- The security promise is restated for the new entry points (`SECURITY.md`):
  nothing in the main entry embeds a file; the opt-in entries store exactly
  the bytes the caller passes.

### Not included

- **No bundled font.** PDF/A needs every font embedded, and fast-pdf ships
  none: register a TrueType font for all text.
- **No invoice XML generation or validation.**
- PDF/A-1, PDF/A-2 and level A (tagged PDF).

## [1.0.0] — 2026-11-27

The stability release. **No breaking changes against 0.9.0** — code that runs
on 0.9.0 runs on 1.0.0 unchanged. What changes is the promise: from this
version on the public API is frozen under SemVer, and the claims this project
makes about itself are re-measured by CI instead of being trusted.

Coming from 0.8.x? The one breaking change was made in 0.9.0, deliberately
_before_ the promise: see the migration table under 0.9.0 below. It is an
import-path change and nothing else.

### The 1.0 promise

- **`fast-pdf`, `fast-pdf/dom` and `fast-pdf/browser` are stable.** No export
  is removed, renamed or changed incompatibly without a major release. This
  covers exported names, signatures, types, and the `code` values of
  `FastPDFError`.
- **Not covered: the bytes of the generated PDF.** Layout and rendering may
  improve in a minor release; compare rendered documents, not file hashes.
- **Not covered: `fast-pdf/internal`.** It may change in any release.

The README section [Stability](README.md#stability) spells this out.

### Added

- **The frozen surface is pinned by a test, types included.**
  `tests/api-surface.test.ts` asks the TypeScript compiler for the complete
  export list of `fast-pdf` and `fast-pdf/dom` — 66 and 9 names, values _and_
  types — and for the public methods of `PDFDocument`, and compares them with
  an explicit list. Removing or renaming any of them now fails CI.
  (`tests/entry-points.test.ts` already pinned the runtime values; types
  vanish at runtime and were unguarded.)
- **Bundle-size budget as a CI gate.** `npm run size`
  (`scripts/check-size.mjs`) measures min+gzip per entry point the way the
  README documents it and fails when an entry outgrows its budget (about 3 %
  above today's value). The README once claimed 13 KB when the truth was
  52 KB, because nothing re-measured the number; now something does. It also
  runs in `prepublishOnly`.
- **Release workflow with npm provenance.** Pushing a `v*.*.*` tag builds the
  tagged commit on a clean runner, checks that tag, `package.json` and
  changelog agree, runs the full gate plus `qpdf --check` over the example
  documents, and publishes with `--provenance`. Verify a published version
  with `npm audit signatures`.

### Fixed

- Link annotations now carry `/F 4` (annotation flag bit 3, "Print"), like the
  signature widgets already did. PDF/A requires the key on every annotation
  that is not a `/Popup` and requires Print set with Hidden, Invisible,
  ToggleNoView and NoView clear (ISO 19005-3 `[6.3.2-1]`, `[6.3.2-2]`), so
  every document with a link, a button, a table of contents or an outline jump
  used to fail validation. The flag is a constant, so `deterministic` output
  stays byte-identical across runs. Annotations copied from an appended PDF are
  left exactly as they were found.

### Changed

- Bundle figures re-measured after the fix above: `fast-pdf` **48,933 B**
  min+gzip, `fast-pdf/dom` 52,263 B, `fast-pdf/internal` 6,949 B.
- The README's coverage thresholds now state what `vitest.config.ts` enforces
  (92 % statements, 93 % lines, 95 % functions, 83 % branches).
- Dev dependencies updated; `npm audit` reports no known vulnerabilities.
  fast-pdf itself still has **zero** runtime dependencies.

## [0.9.0] — 2026-10-31

The release that makes the documentation true and cuts the public API down to
what 1.0.0 should freeze. **One breaking change**, mechanical: sixteen names
moved out of the main entry into two subpaths.

### Breaking changes

`tableToPDF()` and friends need a DOM, and the low-level engine was never
meant to be a stable contract — keeping both in the main entry would have
frozen them in 1.0.0. They move now, **without a deprecated re-export**: a
compatibility alias would have to be carried through all of 1.x, which is the
opposite of the point. Change the import; nothing else changes.

| Was                                                     | Now                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| `import { tableToPDF } from "fast-pdf"`                 | `import { tableToPDF } from "fast-pdf/dom"`                 |
| `import { tableToRows } from "fast-pdf"`                | `import { tableToRows } from "fast-pdf/dom"`                |
| `import { downloadTablePDF } from "fast-pdf"`           | `import { downloadTablePDF } from "fast-pdf/dom"`           |
| `import { attachTablePdfButton } from "fast-pdf"`       | `import { attachTablePdfButton } from "fast-pdf/dom"`       |
| `import type { TableSource } from "fast-pdf"`           | `import type { TableSource } from "fast-pdf/dom"`           |
| `import type { TablePDFOptions } from "fast-pdf"`       | `import type { TablePDFOptions } from "fast-pdf/dom"`       |
| `import type { TablePdfButtonOptions } from "fast-pdf"` | `import type { TablePdfButtonOptions } from "fast-pdf/dom"` |
| `import type { TablePdfButtonHandle } from "fast-pdf"`  | `import type { TablePdfButtonHandle } from "fast-pdf/dom"`  |
| `import type { StyleReader } from "fast-pdf"`           | `import type { StyleReader } from "fast-pdf/dom"`           |
| `import { PDFWriter } from "fast-pdf"`                  | `import { PDFWriter } from "fast-pdf/internal"`             |
| `import { ContentStream } from "fast-pdf"`              | `import { ContentStream } from "fast-pdf/internal"`         |
| `import { Ref } from "fast-pdf"`                        | `import { Ref } from "fast-pdf/internal"`                   |
| `import { Name } from "fast-pdf"`                       | `import { Name } from "fast-pdf/internal"`                  |
| `import { PDFString } from "fast-pdf"`                  | `import { PDFString } from "fast-pdf/internal"`             |
| `import { serialize } from "fast-pdf"`                  | `import { serialize } from "fast-pdf/internal"`             |
| `import type { PDFValue } from "fast-pdf"`              | `import type { PDFValue } from "fast-pdf/internal"`         |
| `import { deflate } from "fast-pdf"`                    | `import { deflate } from "fast-pdf/internal"`               |
| `import { inflate } from "fast-pdf"`                    | `import { inflate } from "fast-pdf/internal"`               |
| `import { createSecurityHandler } from "fast-pdf"`      | `import { createSecurityHandler } from "fast-pdf/internal"` |
| `import { EmbeddedFont } from "fast-pdf"`               | `import { EmbeddedFont } from "fast-pdf/internal"`          |
| `import { TTFFont } from "fast-pdf"`                    | `import { TTFFont } from "fast-pdf/internal"`               |

**Unchanged** — and this is most codebases: `PDFDocument` and all its option
and result types, `FastPDFError`/`FastPDFErrorCode`, the table types, `Font`,
`PAGE_FORMATS`, `parseColor`, `parseCssColor`, `pdfInfo`/`PDFInfo`,
`supportsCompression`, `supportsEncryption`, `EncryptionOptions`,
`DocumentPermissions`, `SigningOptions`. `fast-pdf/browser` is unchanged too.

`supportsCompression` and `supportsEncryption` stay in the main entry on
purpose: feature detection is the caller's business, while `deflate`/`inflate`
are engine parts.

**`fast-pdf/internal` is not covered by SemVer.** It exists so that a PDF
construct fast-pdf does not offer can be written without forking the package.
Its names, signatures and behaviour may change in any release, including a
patch, and it writes PDF syntax verbatim — the escaping that protects `text()`
and `table()` lives above it.

### Added

- **`fast-pdf/dom`** and **`fast-pdf/internal`** as subpath exports, each with
  its own `.d.ts` and its own `browser` condition. `fast-pdf/dom` needs the
  browser build in particular: it builds a `PDFDocument`, which pulls in the
  file adapter, and a client bundle must never see `node:fs/promises`.
- `dist/` is now built with ESM code splitting, so the core that `fast-pdf`
  and `fast-pdf/dom` share lives in one chunk instead of being duplicated.
  **The layout changed** — `dist/` holds `chunk-*.js` files beside the
  entry points. Nothing outside the `exports` map should be imported directly.

### Changed

- Dropping the DOM reader from the main entry makes it smaller: `fast-pdf` is
  **48,907 B min+gzip** (was 52,152 B). `fast-pdf/dom` is 52,231 B — the core
  plus the reader — and `fast-pdf/internal` on its own is 6,972 B.

### Documentation

- **PAdES-B signing is documented for the first time.** `signature({ sign })`
  has produced a detached PAdES-B (CAdES) signature since 0.8.0, but the README
  claimed the opposite ("fast-pdf does not cryptographically sign the document
  itself"). The README now has a _Digital signatures (PAdES-B)_ section with an
  example and the real limits: one signed field per document, no RFC 3161
  timestamp, RSASSA-PKCS1-v1_5 + SHA-256 only. SECURITY.md no longer calls
  signatures "outside the scope of this library"; ZUGFeRD/XRechnung still are.
- **"No forms" is gone.** Signature fields are form fields: fast-pdf writes an
  `/AcroForm` with `/Widget` entries when `signature()` is called, and
  README §Security and SECURITY.md said otherwise.
- **The "no embedded files" promise is now a property of the generated
  document**, not of the library: fast-pdf embeds a file only when the caller
  explicitly asks, and an imported third-party PDF never contributes one.
- **Corrected bundle figures.** The headline said ~13 KB min+gzip and ~94 KB
  ESM; measured values are 52,152 B min+gzip and 300,575 B ESM. "Tree-shakeable"
  is now qualified honestly — a minimal document saves ~7 %.
- Corrected the coverage thresholds in §Development (four thresholds, not one)
  and documented the Node requirement for contributors (≥ 20) versus consumers
  (≥ 18).

### Tests

- `tests/security.test.ts` now pins the passive-document invariant: a broad
  document (text, table, image, link, outline, signature field) is rendered and
  scanned for `/EmbeddedFiles`, `/FileAttachment`, `/JavaScript`, `/JS`,
  `/Launch`, `/AA`, `/OpenAction` and friends, with a second test proving the
  scan catches each of them.

## [0.8.1] - 2026-10-22

### Security

- Updated development dependencies to address known security vulnerabilities.
- Resolved dependency audit issues.

### Maintenance

- Updated Vitest and related testing dependencies.
- Improved TypeScript configuration and compatibility.
- Verified the release with the full test suite, linting, formatting, and production build checks.
- `npm audit` reports zero vulnerabilities.

## [0.8.0] — 2026-09-23

The table is already on the page. Now it can leave as a PDF.

No breaking changes: existing documents render as before.

### Added

- **`tableToPDF(table, options)` — an HTML table becomes a PDF.** The case that
  keeps pulling a second library into a project: a report, an invoice preview or
  a dashboard grid is already rendered in the browser, and somebody wants it as
  a file. Until now that meant a screenshot library, a headless browser on the
  server, or a second data path that rebuilds the same rows by hand.

  ```ts
  import { attachTablePdfButton } from "fast-pdf";

  attachTablePdfButton("#revenue", {
    label: "Download PDF",
    title: "Revenue 2026",
    header: "Acme GmbH", // running header on every page
    footer: "Confidential",
    pageNumbers: true,
    skip: ".no-print",
  });
  ```

  The output is **real PDF text** — selectable, searchable, a few kilobytes
  rather than a megabyte-sized image — and it looks like what the reader is
  looking at, because the appearance is read from the browser's own layout
  rather than guessed: cell backgrounds, text colors, per-side borders, font
  sizes, weights, italics, padding, horizontal and vertical alignment and the
  column proportions all come from `getComputedStyle()`.

  `<thead>` repeats at the top of every page, `<tfoot>` is drawn once,
  `colspan`/`rowspan` carry over, rows hidden by CSS stay out, `skip` drops
  whatever else does not belong in the file, and a table whose columns genuinely
  cannot be squeezed into the text column turns the page to landscape on its own
  — the decision rests on the narrowest the table could be, not on how wide the
  surrounding layout happens to render it.

  Four entry points, depending on how much you hand over:
  `attachTablePdfButton()` creates the button, places it next to the table and
  wires the click (or takes one you built via `button`); `downloadTablePDF()`
  renders and hands the browser the file; `tableToPDF()` returns the
  `PDFDocument`, so it can still be drawn on, appended to, encrypted or signed;
  and `tableToRows()` returns just the rows plus matching `table()` options, to
  drop an on-screen table into a document that is being built anyway.

  The created button goes where you want it: `position` takes the four corners
  — `"top-left"`, `"top-right"`, `"bottom-left"`, `"bottom-right"` — which put
  it in a `<div class="fast-pdf-download-row">` above or below the table,
  pushed to the left or right edge, or the plain placements `"after"` /
  `"before"` (sibling) and `"append"` / `"prepend"` (inside). `mount` points
  all of that at any other element or selector, so the button can live in a
  toolbar or a card header rather than next to the table. `icon` replaces the
  caption with the built-in glyph or markup of your own — combined with `label`
  the icon leads the text, on its own the button is icon-only and takes its
  accessible name from `ariaLabel`, because an icon button without one is
  invisible to a screen reader.

  The surface counts as much as the cells. A row without its own background is
  transparent in the browser and shows the card or page behind it, so the
  reader walks up from the table until it finds a real colour and paints the
  PDF page in it — otherwise a table from a dark interface would arrive as
  light text on white paper, which is exactly where "looks like the screen"
  usually breaks. The heading follows the table's own text colour for the same
  reason. `background` overrides it with a colour of your own, or `false`
  keeps the paper white.

  One thing deliberately does not come along: web font **files**. CSS names a
  font, it never hands over its bytes, so an unregistered family maps onto the
  closest built-in one — register the file with `registerFont()` and pass it as
  `table.font` when the typeface has to match exactly. `styles: false` skips
  the CSS entirely and renders the structure in fast-pdf's own table style.

- **CSS colors everywhere.** `parseColor()` — and with it every `color`, `fill`
  and `borderColor` option in the library — now understands what a browser hands
  back: the 148 named colors, `rgb()`/`rgba()` in both the legacy and the modern
  syntax, `hsl()`, `hwb()`, the perceptual spaces `oklab()`, `oklch()`, `lab()`
  and `lch()`, and `color(srgb …)`/`color(display-p3 …)`, all converted to sRGB
  and clipped to gamut. Exported as `parseCssColor()` for reading alpha, which a
  fill color has no room for.

- **`pageBackground(color)`** — paint every page in one colour, underneath
  everything else. Appended pages keep their own look, because painting over a
  document someone else signed would hide the content it was appended for.

- **Per-cell styling in `table()`.** `TableCell` gained `fontSize`, `padding`
  (one value, or separate `{ x, y }` insets) and `borders` — per side, each with
  its own width and color, where a side left out is simply not painted. This is
  what carries CSS into the table engine, and it is just as usable by hand.

### Changed

- **`parseColor()` accepts more than it did.** Strings that previously threw
  `INVALID_COLOR` — `"red"`, `"rgb(0 0 0)"` — are now valid colors. Anything
  that is genuinely not a color still throws `INVALID_COLOR`.

## [0.7.1] — 2026-08-05

### Changed

- **A `/Link` left without a destination by the annotation filter is now dropped**
  instead of being copied as an inert rectangle. Its behaviour had sat in `/AA`
  (mouse-enter JavaScript), which is never copied — so the action was already
  gone in 0.7.0 and clicking did nothing. But the link rectangle survived, and
  viewers still show a hand cursor over it, which reads as "the filter did not
  work". A link with no destination has no purpose, so it goes too. Purely a
  clarity fix: no security-relevant behaviour changed between 0.7.0 and 0.7.1.

### Added

- **`docs/APPEND-SECURITY.md`** — technical report on what `append()` reads,
  copies and discards, why it is a whitelist rather than a blocklist, and how to
  verify it independently. Includes the three observations that regularly look
  like a broken filter and are not: visible page text that spells out payload
  names (page content is copied verbatim by design), a deliberately harmless
  control link, and an in-document `/GoTo` jump that is retargeted rather than
  removed.
- **`scripts/audit-pdf.mjs`** (`npm run audit -- file.pdf …`) — lists the
  security-relevant structures of any PDF. Deliberately dependency-free and
  independent of fast-pdf, so it can be used as a second opinion. Strips stream
  payloads before scanning, so visible page text cannot produce false hits.

## [0.7.0] — 2026-08-05

Appending existing PDFs — the last thing that forced a second library into a
fast-pdf project — plus clickable buttons.

No breaking changes: existing documents render as before.

### Added

- **`append(pdfBytes, options)` — attach the pages of an existing PDF.** The
  most common reason to run fast-pdf next to a second library: a CV builder
  whose applicants upload a reference letter or a certificate and want it
  attached to the generated résumé.

  ```ts
  await pdf.append(certificateBytes); // original size, 1:1
  await pdf.append(letterBytes, { fit: "page" }); // scaled to A4
  await pdf.append(scanBytes, { pages: [1, 3] }); // a selection
  await pdf.append(refBytes, { overlay: true }); // and stamp it
  ```

  Pages are **copied, not re-rendered**: their content streams, fonts and
  images move into the output byte-for-byte with their filters intact, so an
  appended page looks exactly like the original, stays as small as it was, and
  no filter beyond `/FlateDecode` has to be understood. Objects shared by
  several pages of one file are written once.

  `fit: "keep"` (default) copies the page dictionary, so the page keeps its
  size, rotation and annotations; `fit: "page"` wraps it in a form XObject
  scaled onto this document's format (`padding`, `autoRotate`). `overlay` opens
  imported pages to `header()`, `footer()`, `pageNumbers()`, `watermark()`,
  `onPage()` and direct drawing — via a form XObject whose `/Matrix` undoes the
  source page's rotation and box offset, so a stamp lands upright even on a
  page scanned sideways. Without `overlay` the flow continues on a fresh page,
  and drawing on an appended page is a typed error rather than silently
  dropped content.

  Reading covers classic cross-reference tables, cross-reference streams and
  object streams (PDF 1.5+) with PNG/TIFF predictors, inherited page
  attributes, `/Rotate` and `/CropBox`. A file whose cross-reference table is
  damaged or stale — a truncated upload, a hand-edited file — is recovered by
  scanning it for objects. Encrypted sources are rejected with
  `ENCRYPTED_PDF`; source form fields, bookmarks and tagged structure are not
  carried over, and neither are annotations holding an action other than a
  plain web link or a jump inside the imported pages, so a `/Launch` or
  `/JavaScript` action cannot travel out of an upload and into the output.
  Decompression is bounded at 64 MB per stream.

- **`pdfInfo(pdfBytes)`** → `{ version, pageCount, pageSizes, encrypted }`.
  Inspect an upload — reject a 500-page file, show "3 pages", detect a
  password-protected file — without importing anything.
- New error codes: `INVALID_PDF_FILE`, `ENCRYPTED_PDF`, `UNSUPPORTED_PDF`,
  `DECOMPRESSION_UNSUPPORTED`.
- **`button(label, options)`** — a clickable button: a filled (optionally
  bordered) rounded box with an optically centred label, covered by a link
  annotation. `link`, `fill`, `borderColor`, `borderWidth`, `color`, `width`
  (points or `"60%"`), `height`, `radius`, `paddingX`/`paddingY`, `font`,
  `size`, `bold`, `letterSpacing`, `textAlign`, `align`, `opacity`,
  `x`/`y`, `spacingBefore`/`spacingAfter`.

  Flows by default and breaks the page when it no longer fits; `y` switches
  to absolute placement. Without `width` the box sizes itself to the label;
  a label wider than the box is truncated with an ellipsis rather than
  allowed to spill out. Deliberately a link annotation and not an AcroForm
  `/Btn` widget: it needs no form support, renders in every viewer and can
  do nothing but follow its target. Targets go through the same
  `UNSAFE_LINK` check as `link()`.

## [0.6.0] — 2026-08-01

Driven almost entirely by a field report from a production application that
builds six CV designs, a skill matrix, invoices and CLI documents with
fast-pdf — in the browser, on a Node server and in scripts. Every item below
removes something that project had to build or work around by hand.

No breaking changes: existing documents render as before.

### Added

- **Measurement — `measureText()`, `measureBlock()`, `lastBlockHeight`.**
  The single largest gap: `text()` returned `this`, and with `y` set the
  cursor did not move at all, so any absolutely positioned design had to
  predict its own line counts. Applications ended up reimplementing the line
  breaker — two greedy implementations that must agree exactly or blocks
  overlap.

  `measureText(content, options)` wraps through the _same_ engine `text()`
  draws with and returns `{ lines, width, height, lineHeight, baseline }`.
  `measureBlock(fn, { width })` lays arbitrary flow content out on a
  throwaway page and reports its height, rolling back anchors, bookmarks and
  images the dry run created. `lastBlockHeight` reports what the previous
  block consumed — including for absolute blocks, where the cursor stands
  still. Together they make a duplicate layout engine unnecessary.

- **`fontMetrics({ font, size, … })`** → `{ baseline, ascent, descent,
capHeight, lineGap, lineHeight }` in points. Optical alignment (centring a
  bullet against a text line) no longer needs a reverse-engineered constant.
- **Browser build behind the `browser` export condition.** `save()` used a
  dynamic `import("node:fs/promises")` guarded by a runtime check. Bundlers
  resolve imports statically, so Turbopack, Vite and webpack still pulled a
  Node resolution into client builds and broke them — every browser user paid
  for it with a resolve alias plus a stub module. `dist/index.browser.js`
  contains no `fs` reference at all and is selected automatically; also
  reachable as `fast-pdf/browser`.
- **Clipping in the public API — `clip()`, `image({ radius, shape })`.**
  The renderer clipped internally for `container()` and `image({fit:"cover"})`
  but exposed none of it, so a round avatar could only be produced by punching
  alpha through a `<canvas>` — impossible on a server or in an edge function.
  `image({ shape: "circle" })` and `image({ radius })` clip with a real vector
  path in every runtime; `clip({ x, y, width, height, radius }, fn)` does the
  same for arbitrary drawing.
- **`opacity` on every primitive** — `line`, `rect`, `circle`, `ellipse`,
  `text`, `image`, `svg` and `container` backgrounds. The `ExtGState` alpha
  machinery existed for watermarks and SVG but was unreachable, so a
  translucent overlay or a greyed-out preview could not be built.
- **Flow control for absolute layouts** — `ensureSpace(needed)`,
  `remainingHeight`, `keepTogether(fn)`, plus `spacingBefore` and
  `keepWithNext` on `text()`. Absolute blocks never break by themselves, which
  had every template hand-rolling its own `reserve()` helper with its own idea
  of the bottom edge. `spacingBefore` collapses at the top of a page, column
  or region — the behaviour `spacingAfter` cannot express in flowing documents.
- **`region({ x, y, width, height, clip }, fn)`** — flow content with its own
  cursor inside any rectangle, _including inside `onPage()` decorators_, where
  no flow cursor exists. Returns `{ usedHeight, remaining, overflow }`, so a
  sidebar that no longer fits says so instead of quietly dropping blocks.
- **`flowColumns(items, options)`** — newspaper-style multi-column flow.
  `columns()` places content side by side on one page and `grid()` works
  row-wise; neither can let content run from column 1 into column 2 and onto
  the next page. Items are measured at column width first (never split),
  support `spacingBefore`/`keepWithNext`, and `balance: true` evens out the
  final page. Items taller than a whole column are reported in `dropped`
  rather than overflowing silently.
- **`pdf.x` and `pdf.width`** — the active flow area's left edge and width.
  `x` is the documented bridge between the two coordinate modes: `text({ x })`
  is a flow offset, `text({ x, y })` and `rect(x, …)` are absolute page
  coordinates, and `pdf.x + offset` converts between them.
- **Rotated text** — `text({ rotate })` for vertical marginalia, turned column
  heads and spine labels. Previously only `watermark()` could rotate.
- **Table `valign` and self-drawing cells.** Cells take `valign: "top" |
"middle" | "bottom"` (per cell or per table) and a `render: (doc, box) => …`
  callback for progress bars, badges or logos. The row is sized from the
  measured content or an explicit `height`, and the callback runs with its own
  cursor, so moving `doc.y` inside a cell cannot shift the rows below it.
- **`language` document option** → the catalog's `/Lang`, plus
  `ViewerPreferences /DisplayDocTitle` when a title is set. Screen readers,
  ATS parsers and PDF/UA baselines all want it; it is one line.
- **Synthetic italic.** A family registered without an italic cut used to
  render italic text silently upright. Missing italics are now slanted by the
  standard 12° oblique shear. Bold still falls back to the regular cut.
- **Permissions-only encryption.** `encrypt: { permissions: {…} }` no longer
  requires inventing a dummy owner password: the document opens without a
  prompt and fast-pdf generates a random owner password so the restrictions
  stay binding.
- **`encrypt.onUnsupported: "throw" | "skip"`.** Callers in runtimes without
  Web Crypto (insecure browser contexts) had to branch on
  `supportsEncryption()` themselves; `"skip"` now falls back to an unencrypted
  document. Default remains `"throw"`.

### Fixed

- **`widthOfText()` ignored `letterSpacing`.** The option pick was
  `font | size | bold | italic` while the wrapper measured with letter
  spacing internally, so every letterspaced heading had to be corrected by
  hand at the call site. It is now part of the signature and shares one
  measurement function with the renderer.
- **SVG arc flags were mis-parsed.** `large-arc-flag` and `sweep-flag` are
  single digits that minifiers run into the following number (`a5 5 0 0150 0`
  means `0, 1, 50, 0`). Reading them with the generic number rule corrupted
  practically every icon set that uses `a`/`A` — Lucide, Feather, Heroicons —
  which is why those icons had to be rebuilt from `circle`/`path` by hand.
  Arc parameters now have a dedicated flag reader.
- **Zero-length SVG arcs emitted `NaN`.** An arc whose endpoints coincide
  divided by zero in the centre parameterisation and poisoned the rest of the
  path. Such arcs are now dropped, per SVG 1.1 F.6.2.
- **Line breaking only considered spaces and soft hyphens.** Real hyphens,
  dashes and slashes are break opportunities now (UAX #14 classes HY/BA), so
  "Full-Stack-Entwickler" wraps inside a 104pt column instead of running over
  the edge. Digit groups are protected: `2026-08-01` and `3/4` stay whole.
- Table row heights are derived from measured content height rather than line
  count, so rows containing rendered cells size correctly.

### Changed

- `wrapLines()` is documented and enforced as the single line-breaking
  implementation: drawing and measuring cannot diverge by construction.
- `Font` implementations expose `capHeight` and `lineGap`; real cap heights
  are recorded for the standard 14 fonts and read from `OS/2` / `hhea` for
  embedded ones.
- Shapes emit their colour and line-width operators _before_ the path is
  constructed, matching PDF's graphics object model (only construction and
  painting operators belong between `re`/`m` and `f`/`S`/`B`). Rendered
  output is visually identical, but the operator order inside content
  streams changed — if you hash `deterministic: true` output, expect new
  digests for documents containing `rect()`, `circle()` or `ellipse()`.
- `npm run build` clears `dist/` itself — tsup runs the two build configs
  concurrently, so its own `clean` would race them.

### Documentation

- README: measurement, regions, multi-column flow, clipping, opacity,
  self-drawing table cells, the browser condition, and a new **Limitations**
  table stating plainly what fast-pdf does not do (reading/merging PDFs,
  tagged PDF, non-signature form fields, WOFF2, shaping, gradients).
- Encryption is documented for the first time, including the advisory nature
  of PDF permissions.
- The font section now names `.ttf` as the required format and gives a
  one-line WOFF2 conversion command.

## [0.5.0] — 2026-07-23

### Added

- WebP images (lossless): `image()` now accepts lossless WebP (the VP8L
  profile), decoded in-house to a DeviceRGB image plus, when the picture has
  transparency, an 8-bit `/SMask`. The decoder implements the complete VP8L
  feature set — the four inverse transforms (predictor, cross-color,
  subtract-green, colour-indexing with pixel bundling), the colour cache,
  meta-Huffman code groups and LZ77 with 2-D distance mapping — with no
  dependency, and is validated bit-exact against libwebp. Lossy WebP (VP8) is
  intentionally not decoded and is rejected with the `UNSUPPORTED_IMAGE` error
  code.
- GIF images: `image()` accepts GIF and renders the first frame, compositing it
  onto the logical screen; the palette is decoded to DeviceRGB and a transparent
  colour index becomes an `/SMask`. Dependency-free LZW decoder.
- SVG rendering: a new `svg()` method renders a practical SVG subset as native
  PDF vector graphics — `rect`, `circle`, `ellipse`, `line`, `polyline`,
  `polygon`, `path`, `text`, groups (`g`) with fills, strokes and opacity, and
  the full transform list (`translate`, `rotate`, `scale`, `skewX/Y`, `matrix`).
- Markdown rendering: a new `markdown()` method renders a CommonMark subset —
  headings, paragraphs, ordered/unordered lists, tables, code blocks,
  blockquotes, horizontal rules, and inline emphasis, links and images.
- Digital signatures (Enterprise Roadmap Phase 5): `signature({ sign: … })`
  now cryptographically signs the document with a detached **PAdES-B (CAdES)**
  signature — SubFilter `ETSI.CAdES.detached`, RSA + SHA-256, with the ESS
  signing-certificate-v2 attribute. The signer key and certificate are passed
  as PEM (PKCS#8 + X.509); the CMS SignedData is built in-house and the digest
  is signed via the Web Crypto API (no dependency). Validated end-to-end
  against `openssl cms -verify` and macOS Quartz. One signed field per
  document; signing an encrypted document is rejected.
- Document encryption (Enterprise Roadmap Phase 5): a new `encrypt` document
  option protects the file with the AES-256 standard security handler
  (revision 6 / AESV3, ISO 32000-2). Supports a user password (open password),
  an owner password (full rights) and granular permissions (printing, copying,
  modifying, annotating, form filling, assembling, accessibility). Only the
  modern R6 handler is implemented — all cryptography runs through the Web
  Crypto API (SHA-256/384/512 + AES-256), with no RC4/MD5 and no dependency.
  Both strings and streams are encrypted. New `ENCRYPTION_UNSUPPORTED` error
  code for runtimes without Web Crypto.
- Deterministic output (Enterprise Roadmap Phase 4): a new `deterministic`
  document option produces byte-identical PDFs for identical input. In that
  mode no wall-clock timestamp is embedded (unless `metadata.creationDate` is
  set explicitly), making output reproducible for hashing, archiving and
  signatures. An explicit `creationDate` is always honoured.
- Every document now carries a file `/ID` in the trailer, derived from a
  128-bit digest of the file body — stable for stable input, distinct for
  distinct documents. `ModDate` is now written alongside `CreationDate`.

### Security

- Numeric input hardening (Enterprise Roadmap Phase 3): the public drawing and
  text entry points (`line()`, `rect()`, `circle()`, `ellipse()`, `text()`)
  now reject `NaN`, `±Infinity` and out-of-range magnitudes (≥ 1e21) at the
  call site with a new stable `INVALID_NUMBER` error code, instead of letting a
  bad value leak into the serializer.
- `fmtNumber()` now throws a typed `FastPDFError` (`INVALID_NUMBER`) as a
  last-line-of-defence guard, rather than a generic `Error`, so no code path
  can emit a corrupt PDF number.

## [0.4.0] — 2026-07-19

### Added

- The `fast-pdf-designer` Claude Code skill ships with the package: palettes,
  layout recipes and a visual validation loop for building designed documents
  with AI coding agents. Install into a project with `npx fast-pdf-skill`.
- The example templates (`examples/*.ts`) are now part of the npm package
  (`node_modules/fast-pdf/examples/`), and the README links them as
  copy-and-adapt starting points.

- `signature()` — empty AcroForm signature fields (`/FT /Sig`) for contracts:
  the recipient clicks the field in their PDF viewer, signs and sends the
  document back. Draws a signature line and optional label, participates in
  the flow layout (or absolute via `x`/`y`), auto-names fields
  `Signature1`, `Signature2`, … with uniqueness enforced.

### Security

- Link targets (`link()`, `text({ link })`) now reject `javascript:`,
  `vbscript:`, `data:` and `file:` URI schemes — including variants disguised
  with control characters — with a new `UNSAFE_LINK` error code.
- The PNG alpha decode path is hardened against decompression bombs: the
  decompressed IDAT size is capped at the size implied by the declared
  dimensions, and the pixel count is capped at 2²⁷ (~134 MP).
  `inflate()` gained an optional `maxBytes` limit.
- Truncated or malformed PNG/JPEG files now fail with typed
  `FastPDFError`s (`INVALID_IMAGE_FILE`, `IMAGE_TOO_LARGE`) instead of
  crashing with `RangeError`s deep in the parser; the same normalization
  applies to corrupt fonts in `registerFont()` (`INVALID_FONT_FILE`).
- Numbers ≥ 1e21 are rejected instead of silently serializing in exponent
  notation (invalid PDF syntax); PDF names with characters beyond U+00FF are
  now escaped as UTF-8 byte sequences per ISO 32000-1.
- Added `SECURITY.md` (threat model, reporting) and a README security section.

## [0.3.0] — 2026-07-18

### Added

- `objectTable(records, { columns })` — render an array of records (e.g. a JSON
  REST response) straight into a table. Columns default to the keys of the first
  record, or you pick order, headers, widths, alignment and a per-column
  `format(value, record)` function.
- `examples/report.ts` — a design-forward two-page report (full-bleed color,
  a vector bar chart, big type) showing fast-pdf beyond invoices.

### Fixed

- Stroke-only shapes (`circle`/`ellipse`/`rect` with `stroke` but no `fill`)
  were always drawn in black — the requested stroke color was reset to black
  right before stroking. They now use the color you pass.
- `pageBreak({ y?, format?, landscape?, margins? })` — explicit page break with a
  controllable start position and per-page setup. Throws inside
  `container()`/`columns()`/`grid()`, which keep their content on one page.
- Trilingual demo page (English/German/Chinese) at
  <https://kevinci.github.io/fast-pdf/> with a language selector.
- The package builds itself on install from GitHub (`prepare` script), so
  `npm install github:Kevinci/fast-pdf` works without a published release.

## [0.2.0] — 2026-07-17

### Added

- **Shapes**: `circle()`, `ellipse()`, rounded rectangles (`rect(..., { radius })`),
  plus Bézier/clip/transform operators in the content stream.
- **Layout engine**: `container()` (padding, margin, background, border, radius,
  minHeight), `columns()`, `grid()`, relative sizes (`"50%"`), block alignment.
- **Typography**: underline, strikethrough, letter spacing, justified text, and
  soft-hyphen (U+00AD) hyphenation.
- **Tables**: footer rows, `colSpan`/`rowSpan` (span groups never straddle page
  breaks).
- **Images**: `fit: contain | cover`, `crop`, `rotate`, `align`.
- **Document features**: `header()`, `footer()`, `pageNumbers()`, `watermark()`,
  `outline()` bookmarks, link annotations (URLs + `#anchor`), and a linked
  table of contents via `toc()`.
- `toStream()` output (ReadableStream), and `FastPDFError` with stable codes.

## [0.1.0] — 2026-07-14

### Added

- Initial engine: `PDFDocument`/`Page`, multi-page documents, page formats
  (A3–A5, Letter, Legal), landscape, margins.
- Standard-14 fonts with real AFM metrics, WinAnsi encoding, TrueType embedding
  with subsetting.
- Text with word wrap, alignment and colors; automatic page breaks; tables with
  header repetition and zebra rows; JPEG/PNG images; vector primitives.
- Output as `Uint8Array`, `toBuffer()`, `toBlob()`, `save()` across
  Node/Bun/Deno/browser.

[0.5.0]: https://github.com/Kevinci/fast-pdf/releases/tag/v0.5.0
[0.4.0]: https://github.com/Kevinci/fast-pdf/releases/tag/v0.4.0
[0.3.0]: https://github.com/Kevinci/fast-pdf/releases/tag/v0.3.0
[0.2.0]: https://github.com/Kevinci/fast-pdf/releases/tag/v0.2.0
[0.1.0]: https://github.com/Kevinci/fast-pdf/releases/tag/v0.1.0
