# fast-pdf

**Fast, dependency-free, direct-to-PDF generation** — for Node.js, Bun, Deno, browsers and
edge/serverless runtimes. Think _esbuild for PDFs_: no Chromium, no native binaries,
no runtime dependencies, ~54 KB min+gzip.

**📄 Demo & Feature-Guide (deutsch): <https://kevinci.github.io/fast-pdf/>**

```ts
import { PDFDocument } from "fast-pdf";

const pdf = new PDFDocument();

pdf.text("Hallo Welt", { size: 24, bold: true });

pdf.table([
  ["Produkt", "Preis"],
  ["Laptop", "999 €"],
]);

await pdf.save("document.pdf");
```

## Why

|                          | fast-pdf                                                       | Component-framework renderers                  | HTML → headless browser              |
| ------------------------ | -------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------ |
| Runtime deps             | **0**                                                          | 10+, incl. a UI framework as peer dependency   | a ~300 MB browser binary             |
| Runs on                  | Node, Bun, Deno, browser, edge                                 | Node + browser; edge runtimes are tricky       | servers that can run a browser       |
| 3-page document          | **~1.6 ms**                                                    | element tree → flexbox layout → PDF lib        | ~1000 ms+ (browser startup + render) |
| Tables                   | built-in: repeating headers, col/row spans, JSON → table       | hand-built from flexbox views                  | HTML/CSS                             |
| Existing HTML table      | **`tableToPDF()`** — reads the DOM incl. computed CSS          | —                                              | re-renders the whole page            |
| PDF/A-3, ZUGFeRD         | ✅ **`fast-pdf/pdfa`**, **`fast-pdf/zugferd`** — veraPDF in CI | rarely; attach-only add-ons need a PDF/A input | ❌                                   |
| Form fields, signatures  | ✅ fillable AcroForm fields, signature fields, PAdES-B signing | —                                              | ❌ printed output has no form fields |
| TOC, outlines, watermark | ✅ built-in                                                    | partly                                         | ❌                                   |
| Bundle                   | **~54 KB** min+gzip (~315 KB ESM)                              | several 100 KB + the framework                 | n/a                                  |

Measured on this repo's benchmark (`npm run bench`, Apple Silicon, Node 22):
a 3-page text document renders in **~1.3 ms**, a 170-page / 5000-row table document
in **~209 ms**, including Flate compression.

Bundle figures are measured on this repo by `npm run size` (esbuild
`--bundle --minify` over the built entry, then `gzip -9`), per entry point:

| Import              | ESM raw   | minified  | **min+gzip** |
| ------------------- | --------- | --------- | ------------ |
| `fast-pdf`          | 314,953 B | 150,527 B | **54,040 B** |
| `fast-pdf/dom`      | 331,640 B | 159,256 B | **57,374 B** |
| `fast-pdf/internal` | 47,171 B  | 24,048 B  | **8,934 B**  |

`fast-pdf/pdfa` and `fast-pdf/zugferd` share the core with `fast-pdf`, so what
they cost is what they **add** to a bundle that already imports it: **+3.4 KB**
min+gzip for PDF/A, **+4.3 KB** for ZUGFeRD/Factur-X (which includes PDF/A) —
sRGB profile included. A document that never imports them pays nothing.

These numbers are a **CI gate, not a snapshot**: every run re-measures them
against a budget about 3 % above the table (`scripts/check-size.mjs`), so the
package cannot quietly outgrow what this page claims.

`fast-pdf/dom` is the core plus the HTML-table reader, so it is the larger of
the two — importing it means you wanted that reader.

The package sets `sideEffects: false`, but **do not expect tree-shaking to buy
you anything inside `fast-pdf`**: a document using only `text()` and `table()`
comes to 48,795 B gzipped, 0.2 % below the full entry, because SVG, Markdown,
WebP and the PDF reader all hang off `PDFDocument` and no bundler can separate
them. What does remove code is the entry point you choose — that is why the
DOM reader moved out in 0.9.0. Splitting `PDFDocument` itself is planned, not
done.

## Install

```sh
npm install fast-pdf                    # bun add / pnpm add / deno add also work
npm install github:Kevinci/fast-pdf     # or straight from GitHub (auto-builds on install)
```

Requirements: any runtime with Web APIs (`Uint8Array`, `CompressionStream`) —
Node ≥ 18, Bun, Deno, modern browsers, Cloudflare Workers, Vercel/Netlify Edge.

### Entry points

| Import                  | What it is                                                                               | Stability                        |
| ----------------------- | ---------------------------------------------------------------------------------------- | -------------------------------- |
| **`fast-pdf`**          | `PDFDocument` and everything needed to build a document. This is the package.            | SemVer                           |
| **`fast-pdf/dom`**      | `tableToPDF()` and friends — reads a `<table>` off the page. **Browser only.**           | SemVer                           |
| **`fast-pdf/pdfa`**     | `pdfA()` — PDF/A-3b/-3u output and embedded files. Opt-in.                               | SemVer                           |
| **`fast-pdf/zugferd`**  | `facturX()` — ZUGFeRD / Factur-X invoices (PDF/A-3 + embedded XML). Opt-in.              | SemVer                           |
| **`fast-pdf/internal`** | The engine below `PDFDocument`: `PDFWriter`, `ContentStream`, `Name`, `serialize`, …     | **none — may break any release** |
| `fast-pdf/browser`      | The main entry, pre-resolved to the browser build, for bundlers that ignore `"browser"`. | SemVer                           |

Reach for `fast-pdf/internal` only to write a PDF construct the document API
does not offer, and expect to adjust on upgrades. If you find yourself needing
it, that is worth an issue. What SemVer covers here — and what it deliberately
does not — is spelled out under [Stability](#stability).

### Download-on-click in the browser

Fetch your data, build the PDF, hand the user a download — all client-side:

```ts
import { PDFDocument } from "fast-pdf";

async function downloadOrdersPdf() {
  const orders = await fetch("/api/orders").then((r) => r.json());

  const pdf = new PDFDocument({ metadata: { title: "Orders" } });
  pdf.text("Order overview", { size: 20, bold: true, spacingAfter: 12 });
  pdf.objectTable(orders, {
    columns: [
      { key: "id", header: "No.", align: "right", width: 60 },
      { key: "customer", header: "Customer" },
      { key: "total", header: "Amount", align: "right", format: (v) => `${v} €` },
    ],
  });

  await pdf.save("orders.pdf"); // triggers the browser download directly
}

document.querySelector("#pdf-btn")!.addEventListener("click", downloadOrdersPdf);
```

`save()` triggers a download in the browser and writes a file on Node/Bun/Deno —
same call, no branching. Prefer a Blob URL (e.g. to preview in an `<iframe>`)?
Use `await pdf.toBlob()` and `URL.createObjectURL(blob)`.

**No bundler configuration required.** fast-pdf ships a second build behind
the `browser` export condition, in which `save()` contains no reference to
`node:fs/promises` at all. Next.js/Turbopack, Vite and webpack pick it up
automatically for client bundles — no `resolveAlias`, no `fs` shim, no
"Module not found: fs" surprise on your first client build. Need it
explicitly? `import { PDFDocument } from "fast-pdf/browser"`.

## Output — pick what fits your platform

```ts
const bytes = await pdf.render(); // Uint8Array — works everywhere
await pdf.save("invoice.pdf"); // Node/Bun/Deno: writes file · browser: download
const buffer = await pdf.toBuffer(); // Node Buffer (Uint8Array elsewhere)
const blob = await pdf.toBlob(); // Blob for FormData, object URLs, …
const stream = pdf.toStream(); // ReadableStream<Uint8Array>, 64 KiB chunks

// Edge / API route:
return new Response(pdf.toStream(), {
  headers: { "Content-Type": "application/pdf" },
});
```

## API

### Document & pages

```ts
const pdf = new PDFDocument({
  format: "A4",              // A3 | A4 | A5 | Letter | Legal | { width, height } (pt)
  landscape: false,
  margins: 50,               // number or { top, right, bottom, left }
  font: "helvetica",         // helvetica | times | courier (standard-14, nothing embedded)
  fontSize: 11,
  lineHeight: 1.25,
  compress: true,            // FlateDecode content streams
  language: "de-DE",         // catalog /Lang — screen readers, ATS, PDF/UA
  metadata: { title: "Invoice", author: "ACME", creationDate: new Date(0) },
});

pdf.addPage();                       // same defaults, cursor at top
pdf.addPage({ landscape: true });    // per-page overrides
pdf.pageBreak();                     // explicit page break in the flow
pdf.pageBreak({ y: 200 });           // …and decide where the new page starts
pdf.moveDown(2);                     // advance flow cursor
pdf.y = 300;                         // or set it directly

pdf.x;                               // left edge of the active flow area (read-only)
pdf.width;                           // width of the active flow area
pdf.remainingHeight;                 // room left before the bottom margin
pdf.lastBlockHeight;                 // height the previous block consumed
pdf.ensureSpace(120);                // break now if 120pt no longer fit → boolean
pdf.keepTogether((d) => { … });      // measure first, move the whole block if needed

await pdf.append(pdfBytes);          // append the pages of an existing PDF
```

`x` bridges the two coordinate modes: `text({ x })` **without** `y` is an
offset _within_ the flow area, while `text({ x, y })` and `rect(x, …)` take
absolute page coordinates — `pdf.x + offset` converts between them.

Text and tables break pages automatically; `pageBreak()` is the explicit
counterpart — break exactly where _you_ decide, optionally with a custom
start position and per-page setup (`format`, `landscape`, `margins`).

All coordinates are **top-left based, in points** (1 pt = 1/72″).

### Text & typography

```ts
pdf.text("Wrapped automatically with real font metrics — äöüß € „quotes“ – dashes.", {
  size: 12,
  bold: true,
  italic: false,
  color: "#334155", // "#rgb" | "#rrggbb" | { r, g, b } (0–255)
  align: "justify", // left | center | right | justify
  width: 300, // wrap width (default: content width)
  lineHeight: 1.4,
  underline: true, // also: strikethrough
  letterSpacing: 0.5, // pt between characters
  link: "https://example.com", // or "#anchor" for internal links
  opacity: 0.6, // constant alpha 0–1
  rotate: -90, // clockwise around the block's top-left anchor
  spacingAfter: 8,
  spacingBefore: 12, // collapses at the top of a page/column/region
  keepWithNext: true, // reserve room for the next 2 lines as well
});

pdf.text("Header", { y: 20, align: "right" }); // absolute position: no flow, no page break
pdf.widthOfText("How wide is this?", { size: 12, letterSpacing: 1.5 });
```

Text flows top-to-bottom and **breaks pages automatically**. Break
opportunities are spaces, soft hyphens (U+00AD, rendered as "-" only when
broken there), and real hyphens, dashes and slashes — so
"Full-Stack-Entwickler" wraps in a narrow column instead of overflowing.
Digit groups stay whole (`2026-08-01`, `3/4`). Standard fonts use WinAnsi
(CP-1252): full Latin-1 incl. umlauts/ß plus €, curly quotes, dashes.

#### Measuring — one engine for drawing and measuring

Every layout that positions blocks absolutely needs the height _before_ it
draws. `measureText()` and `measureBlock()` run the exact code path that
`text()` runs, so a pre-computed height can never drift from the drawn one.

```ts
const m = pdf.measureText(summary, { width: 180, size: 9 });
m.lines; // the lines as they will actually be drawn
m.width; // widest line, letterSpacing included
m.height; // lines.length × lineHeight
m.baseline; // first baseline's offset from the block top

// Dry-run arbitrary flow content on a throwaway page:
const { height } = pdf.measureBlock(
  (d) => {
    d.text("Profil", { bold: true, spacingAfter: 4 });
    d.text(profile);
  },
  { width: 260 },
);

pdf.rect(x, y, 260, height + 16, { fill: "#f8fafc", radius: 6 });
```

`measureBlock()` draws nothing and rolls back any anchors, bookmarks and
images the callback created. Font metrics are available too, so optical
alignment no longer needs a reverse-engineered constant:

```ts
const f = pdf.fontMetrics({ size: 9 }); // { baseline, ascent, descent, capHeight, lineGap, lineHeight }
pdf.circle(x, y + f.baseline - f.capHeight / 2, 2, { fill: accent }); // centred on the x-height
```

### Custom fonts (TrueType, subsetted)

```ts
const inter = await fetch("https://example.com/Inter.ttf").then((r) => r.arrayBuffer());
pdf.registerFont(inter, { family: "inter" });
pdf.registerFont(interBold, { family: "inter", bold: true }); // variants per style
pdf.text("Full Unicode — Ελληνικά, кириллица, 中文", { font: "inter" });
```

Embedded fonts are written as Type0/Identity-H with a ToUnicode CMap
(copy/paste keeps working) and **subsetted** — only glyphs you actually use
are embedded. A missing **bold** variant falls back to the regular cut; a
missing **italic** variant is slanted synthetically (12° oblique) so italic
text is never silently rendered upright.

**Format: `.ttf` only** (or `.otf` with TrueType outlines). WOFF/WOFF2 are
rejected with a clear error — decompressing WOFF2 needs Brotli, which would
cost fast-pdf its zero dependencies. Google Fonts serves WOFF2, so convert
once at build time:

```sh
npx ttf2woff2 --help                       # (the reverse direction)
fonttools ttLib.woff2 decompress Inter.woff2   # → Inter.ttf   (pip install fonttools brotli)
```

**Kerning and ligatures.** Embedded fonts are set the way the font was
designed to be set: pair kerning (from `GPOS`, or the legacy `kern` table) and
the font's standard ligatures — fi, fl, ffi (from `GSUB`) — are applied by
default, for every text fast-pdf draws: `text()`, tables, Markdown, headers,
the table of contents. Measuring uses the same glyph run as drawing, so
`widthOfText()` and `measureText()` always agree with the page, and a ligature
still copies and searches as the letters it replaced.

```ts
pdf.registerFont(inter, { family: "inter" }); // kerning + ligatures on
pdf.registerFont(mono, { family: "mono", kerning: false, ligatures: false }); // off per font
```

Letter-spaced text (`letterSpacing`) keeps its kerning but forms no ligatures —
a ligature cannot be spaced apart. The built-in fonts (`helvetica`, `times`,
`courier`) are not kerned: fast-pdf carries their widths, not their kerning
tables. A font without `GPOS`/`kern`/`GSUB` data is simply set as before.

**Hyphenation.** Lines break at spaces, hyphens and soft hyphens (U+00AD). For
automatic hyphenation, pass a `hyphenate` function that splits a word into
syllables — fast-pdf ships no patterns (they are language-specific and several
kilobytes each), so plug in the library that fits your language:

```ts
import { hyphenateSync } from "hyphen/de"; // any hyphenation library works

const pdf = new PDFDocument({
  hyphenate: (word) => hyphenateSync(word).split("\u00AD"), // "Silbentrennung" → ["Sil", "ben", "tren", "nung"]
});
pdf.text(longGermanText, { align: "justify" }); // breaks as "Silben-" / "trennung" where a line is full
```

It applies to `text()`, `measureText()` and table cells, and is asked only
about words of five letters or more. A result that does not add up to the
original word is ignored, so a faulty hyphenator can never change your text.

CFF-flavoured OpenType, `.ttc` collections and complex-script shaping (Arabic,
Devanagari) are out of scope — see [Limitations](#limitations).

### Layout engine

```ts
pdf.container(
  {
    width: "80%",
    align: "center",
    padding: 12,
    margin: { top: 8 },
    background: "#eef4ff",
    border: { color: "#4a7dff", width: 1 },
    radius: 8,
    minHeight: 60,
  },
  (d) => d.text("A box that grows with its content."),
);

pdf.columns(
  [(d) => d.text("Left column"), (d) => d.text("Right column")],
  { widths: ["35%", "65%"], gap: 16 }, // pt or percentages; default: equal
);

pdf.grid(
  cards.map((c) => (d) => d.text(c.title)),
  { columns: 3, gap: 10 }, // rows break across pages, cells don't
);
```

Containers and columns keep their content together (no page breaks inside);
the cursor continues below the tallest column afterwards.

#### Multi-column flow

`columns()` places content _side by side_ on one page. `flowColumns()` pours
a sequence of items **through** the columns — into the next column when one
fills up, onto the next page when the last one does:

```ts
const { pages, dropped } = pdf.flowColumns(
  categories.map((c) => ({
    render: (d) => {
      d.text(c.name, { bold: true, spacingAfter: 3 });
      d.text(c.skills.join(" · "));
    },
    spacingBefore: 12,
    keepWithNext: true, // never leave this heading at the foot of a column
  })),
  { columns: 2, gap: 24, balance: true },
);
```

Each item is measured at column width first, so items are never split mid-way;
one taller than a whole column is counted in `dropped` instead of overflowing
silently. `balance: true` spreads the final page evenly (newspaper setting)
rather than filling column 1 to the bottom.

#### Regions — flow inside any rectangle

A region gives arbitrary flow content its own cursor inside a fixed box —
including inside `onPage()` decorators, where there is no document flow:

```ts
pdf.onPage((doc, info) => {
  doc.rect(0, 0, 170, info.size.height, { fill: "#101828" });

  const { overflow, usedHeight, remaining } = doc.region(
    { x: 28, y: 56, width: 114, height: info.size.height - 110 },
    (d) => {
      d.text("KONTAKT", { color: "#7aa2ff", size: 8, letterSpacing: 1.5, spacingAfter: 6 });
      d.text(contact, { color: "#e2e8f0", size: 9 });
    },
  );
  if (overflow) console.warn(`sidebar short by ${-remaining}pt`);
});
```

Regions never move the surrounding cursor and never break pages — and they
tell you when the content did not fit instead of clipping it quietly. Pass
`clip: true` to cut off the overflow as well.

### Tables

```ts
pdf.table(
  [
    [{ text: "Invoice Q3", colSpan: 3, align: "center" }], // cells can span columns…
    ["Pos", "Item", "Price"],
    [{ text: "Consulting", rowSpan: 2 }, "8 h", "960,00 €"], // …and rows
    ["4 h", "480,00 €"],
    [{ text: "Total", colSpan: 2, bold: true }, "1.440,00 €"],
  ],
  {
    widths: [40, 300, 100], // pt; scaled down proportionally if too wide
    aligns: ["right", "left", "right"],
    header: true, // first row repeats on every page
    footer: true, // last row styled like the header, drawn once
    headerFill: "#0f172a",
    headerColor: "#ffffff",
    zebraFill: "#f8fafc",
    padding: 6,
    borderWidth: 0.5,
    borderColor: "#c8ccd4",
    valign: "middle", // top | middle | bottom (per cell too)
  },
);
```

Cells wrap, row height adapts, and long tables break across pages with the
header re-drawn on every page. Rows chained by `rowSpan` never straddle a
page break.

A cell can also **draw itself** — a progress bar, a badge row, a logo —
instead of rendering text. The row is sized from the measured content (or
from an explicit `height`), and the callback gets its own cursor, so moving
`doc.y` inside a cell cannot shift the rows below it:

```ts
[
  "TypeScript",
  {
    valign: "middle",
    render: (d, box) => {
      d.rect(box.x, box.y, box.width, 7, { fill: "#e2e8f0", radius: 3.5 });
      d.rect(box.x, box.y, box.width * 0.9, 7, { fill: "#2563eb", radius: 3.5 });
      d.y = box.y + 7; // report the height you used
    },
  },
];
```

**From a REST/JSON response** — `objectTable()` turns an array of records
straight into a table, no manual row mapping:

```ts
const orders = await fetch("/api/orders").then((r) => r.json());

pdf.objectTable(orders); // columns = keys of the first record

pdf.objectTable(orders, {
  // …or pick order, headers, widths, formatting
  columns: [
    { key: "id", header: "No.", align: "right", width: 60 },
    { key: "customer", header: "Customer" },
    {
      key: "total",
      header: "Amount",
      align: "right",
      format: (v) => `${(v as number).toFixed(2)} €`,
    },
  ],
  zebraFill: "#f8fafc", // every option of table() works here too
});
```

`format(value, record)` also receives the whole record, so you can build
computed cells. All other `table()` options (header/footer, zebra, borders,
padding) pass through.

### HTML tables → PDF (browser)

A table is already on the page and somebody wants it as a PDF. Instead of a
screenshot library or a headless browser on the server, hand fast-pdf the
`<table>` itself:

This lives in its own entry point — it needs a DOM, so a server bundle should
never carry it:

```ts
import { attachTablePdfButton } from "fast-pdf/dom";

attachTablePdfButton("#revenue", {
  label: "Download PDF",
  filename: "revenue.pdf",
  title: "Revenue 2026",
  header: "Acme GmbH", // running header on every page
  footer: "Confidential", // running footer
  pageNumbers: true,
  skip: ".no-print", // rows/cells that stay on screen
});
```

That creates the button, puts it next to the table and wires the click. The
button lands wherever you want it, and it can carry an icon instead of a
caption:

```ts
attachTablePdfButton("#revenue", {
  position: "top-right", // any of the table's four corners
  icon: true, // the built-in glyph — or your own SVG markup
  ariaLabel: "Download revenue as PDF", // the name a screen reader reads
});
```

`position` takes the four corners — `"top-left"`, `"top-right"`,
`"bottom-left"`, `"bottom-right"` — which put the button in a flex row above or
below the table, pushed to the left or right edge. That row is a
`<div class="fast-pdf-download-row">`, so its spacing is yours to style; the
alignment itself is the one place this helper writes inline CSS, because
aligning is what the option is for.

Plain placements work too: `"after"` and `"before"` make the button a sibling,
`"append"` and `"prepend"` put it inside. `mount` points all of that at any
other element — a toolbar, a card header — by element or selector:

```ts
attachTablePdfButton("#revenue", { mount: "#toolbar", position: "prepend" });
```

Three more ways in, depending on how much you want to hand over:

```ts
import { downloadTablePDF, tableToPDF, tableToRows } from "fast-pdf/dom";

await downloadTablePDF("#revenue", { title: "Revenue 2026" }); // your own button
const pdf = tableToPDF("#revenue"); // the PDFDocument, to keep working on
const { rows, options } = tableToRows("#revenue", { width: pdf.width });
pdf.table(rows, options); // into a document you are already building
```

The output is **real PDF text** — selectable, searchable, a few kilobytes — and
it looks like what the reader sees: cell backgrounds, text colors, per-side
borders, font sizes, weights, italics, padding, alignment and the column
proportions are all read from `getComputedStyle()`, including modern color
spaces like `oklch()` and `color(display-p3 …)`. `<thead>` repeats on every
page, `<tfoot>` is drawn once, `colspan`/`rowspan` carry over, rows hidden by
CSS stay out, and a table whose columns genuinely do not fit turns the page to
landscape by itself (`orientation: "portrait"` forces it back).

| Option               | Meaning                                                                                                                                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`              | Heading above the table, and the PDF's title                                                                                                                                                                                                                     |
| `header` / `footer`  | String or draw callback, repeated on every page                                                                                                                                                                                                                  |
| `pageNumbers`        | `true`, or the usual page-number options                                                                                                                                                                                                                         |
| `orientation`        | `"auto"` (default), `"portrait"`, `"landscape"`                                                                                                                                                                                                                  |
| `format` / `margins` | Page format and margins — `"A4"` and 40 pt by default                                                                                                                                                                                                            |
| `skip`               | CSS selector for rows and cells to leave out                                                                                                                                                                                                                     |
| `includeHidden`      | Take CSS-hidden rows along. Default: `false`                                                                                                                                                                                                                     |
| `styles`             | `false` ignores the CSS and uses fast-pdf's own table style                                                                                                                                                                                                      |
| `background`         | The page's surface: `"auto"` (default) takes the color behind the table, a color forces one, `false` keeps the paper white                                                                                                                                       |
| `table`              | Passed to `table()` — wins over everything read from CSS                                                                                                                                                                                                         |
| `filename` / `label` | File name and button caption (button helper only)                                                                                                                                                                                                                |
| `mount` / `position` | Where the created button goes. `position`: one of the four corners (`"top-left"`, `"top-right"`, `"bottom-left"`, `"bottom-right"`), or `"after"`/`"before"` as a sibling, or `"append"`/`"prepend"` inside. `mount` points all of it at any element or selector |
| `icon` / `ariaLabel` | `true` for the built-in glyph or your own markup; without `label` the button is icon-only and takes its name from `ariaLabel`                                                                                                                                    |

The surface counts too. A row without its own background is transparent in the
browser and shows the card or page behind it — so `tableToPDF()` walks up from
the table until it finds a real color and paints the PDF page in it. Without
that step a table from a dark interface would arrive as light text on white
paper, which is how "1:1" usually falls apart. `background` takes a color of
your own, or `false` to keep the paper white.

One thing genuinely cannot come along: web font **files**. CSS names a font, it
never hands over its bytes, so a family the document does not carry is mapped
onto the closest built-in one — register the real file with `registerFont()` and
pass it as `table.font` when the typeface has to match.

### Images

```ts
pdf.image(jpegOrPngBytes, { width: 200 }); // flows with the cursor, keeps aspect
pdf.image(logo, { x: 400, y: 30, width: 120 }); // absolute position
pdf.image(photo, { width: 200, height: 200, fit: "cover" }); // fill | contain | cover
pdf.image(photo, { width: 100, crop: { x: 50, y: 50, width: 400, height: 400 } });
pdf.image(stamp, { width: 80, rotate: -15, align: "center" });
pdf.image(avatar, { width: 120, height: 120, shape: "circle", fit: "cover" });
pdf.image(cover, { width: 200, height: 120, radius: 12, opacity: 0.85 });
```

- **JPEG**: embedded as-is (`DCTDecode`) — zero re-encoding, gray/RGB/CMYK.
- **PNG**: gray/RGB/indexed embedded without re-encoding; alpha channels become a
  proper `SMask`. (Interlaced PNGs are not supported.)
- Repeated images are embedded **once** and referenced from every page.
- `radius` / `shape: "circle"` clip with a real vector path, so round avatars
  work identically on a server, in an edge function and in the browser — no
  Canvas pre-processing.

### Appending existing PDFs

Attach a file the user uploaded — a certificate, a reference letter, a scan —
to a document you just generated:

```ts
const pdf = new PDFDocument();
pdf.text("Curriculum Vitae", { size: 24 });

await pdf.append(certificateBytes); // original size, 1:1
await pdf.append(letterBytes, { fit: "page" }); // scaled onto A4
await pdf.append(scanBytes, { pages: [1, 3] }); // a selection
await pdf.append(refBytes, { overlay: true }); // and stamp it

const info = await pdfInfo(uploadBytes); // { pageCount, pageSizes, encrypted, version }
```

| Option       | Meaning                                                                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages`      | 1-based page numbers to take, in the order given. Default: all.                                                                                          |
| `fit`        | `"keep"` (default) copies pages at their original size; `"page"` scales them to this document's format.                                                  |
| `overlay`    | Allow `header()`/`footer()`/`pageNumbers()`/`watermark()` and your own drawing on the appended pages. Default: off for `"keep"`, always on for `"page"`. |
| `padding`    | `fit: "page"` only — inset from the page edge, in points.                                                                                                |
| `autoRotate` | `fit: "page"` only — give the target page the source's orientation. Default: true.                                                                       |

- Pages are **copied, not re-rendered**: content streams, fonts and images move
  over byte-for-byte, so an appended page looks exactly like the original and
  stays as small as it was. Objects shared by several pages of one file are
  written once.
- Object streams, cross-reference streams and page rotation are handled; a file
  with a damaged cross-reference table is recovered by scanning it.
- After `append()` the flow continues on a **fresh page** unless `overlay` is
  set, so a following `text()` never lands on someone else's document.
- Not carried over: form fields, bookmarks and tagged structure. Annotations
  come along only as **markup** (links, notes, highlights, shapes) and only with
  a plain web link or a jump inside the imported pages — an upload cannot
  smuggle a file attachment or a `/JavaScript` action into your output.
  Encrypted source files are rejected with `ENCRYPTED_PDF`.

### Shapes & vector primitives

```ts
pdf.line(50, 100, 545, 100, { color: "#e2e8f0", width: 0.5 });
pdf.rect(50, 120, 100, 40, { fill: "#3b82f6", radius: 8 });
pdf.circle(100, 300, 40, { fill: "#ffd166", stroke: "#c79000" });
pdf.ellipse(300, 300, 80, 40, { stroke: "#0f172a", lineWidth: 2 });

pdf.rect(50, 400, 495, 30, { fill: "#2563eb", opacity: 0.12 }); // any primitive
pdf.clip({ x: 50, y: 450, width: 120, height: 120, radius: 60 }, (d) => {
  d.image(photo, { x: 50, y: 450, width: 120, height: 120 }); // clipped to the circle
  d.rect(50, 540, 120, 30, { fill: "#000", opacity: 0.4 }); // …and so is this
});
```

`opacity` (0–1) is available on `line`, `rect`, `circle`, `ellipse`, `text`,
`image`, `svg` and `container` backgrounds. `clip()` confines everything a
callback draws to a rectangle — rounded, or a full circle with
`radius: height / 2`.

### Document features

```ts
pdf.header("Annual Report", { align: "right" }); // repeats on every page
pdf.footer("© 2026 ACME"); //   (or pass a callback)
pdf.pageNumbers({ format: (n, t) => `${n} / ${t}` }); // bottom center by default
pdf.watermark("DRAFT", { opacity: 0.1, angle: -45 });

pdf.outline("Chapter 1"); // PDF bookmarks (nesting via { level })
pdf.anchor("details"); // named target for link: "#details"
pdf.link(50, 50, 200, 20, "#details"); // clickable area (also: URLs)

pdf.toc({ title: "Contents" }); // call last: builds linked TOC pages
// from outline entries, inserts at front
```

### Links & buttons

```ts
pdf.text("kevinci.github.io/fast-pdf", {
  // inline link, style it yourself
  link: "https://kevinci.github.io/fast-pdf/",
  color: "#4f46e5",
  underline: true,
});

pdf.link(50, 50, 200, 20, "#details"); // bare clickable area (URL or anchor)

pdf.button("Open the demo", {
  // filled, bordered, clickable box
  link: "https://kevinci.github.io/fast-pdf/",
  fill: "#4f46e5",
  borderColor: "#3730a3", // borderWidth defaults to 1 when set
  color: "#ffffff", // label colour (default: white)
  width: 200, // points or "60%"; default: fits the label
  radius: 6,
  align: "center", // placement in the flow area
});

pdf.button("Ghost", {
  // outline style: no fill, dark label
  link: "#details",
  fill: "#ffffff",
  borderColor: "#e4e7ec",
  color: "#101828",
});

pdf.button("Sidebar CTA", { link: "…", x: 40, y: 700, width: 120 }); // absolute
```

Buttons flow like text (and break the page when they no longer fit); passing
`y` switches to absolute placement. A label wider than the box is truncated
with an ellipsis instead of spilling out. Under the hood a button is a
rectangle plus a link annotation — no AcroForm widget, no JavaScript, so it
works in every viewer and can do nothing but follow its target. Unsafe
schemes (`javascript:`, `vbscript:`, `data:`, `file:`) are rejected with
`UNSAFE_LINK`.

### Signature fields (contracts)

```ts
// An empty signature form field: recipients click it in their PDF viewer,
// sign (certificate or Fill & Sign) and send the document back.
pdf.signature({ label: "Ort, Datum, Unterschrift Auftraggeber" });

pdf.columns([
  // two signers side by side
  (d) => d.signature({ label: "Auftraggeber" }),
  (d) => d.signature({ label: "Auftragnehmer" }),
]);

pdf.signature({ name: "client", x: 50, y: 700, width: 220, height: 60 });
```

Draws a signature line (disable with `line: false`) with an optional small
`label` underneath; the clickable field sits above the line. Field names
default to `Signature1`, `Signature2`, … and must be unique. A field like this
is empty — it is _for the recipient to sign_. To sign a field yourself, pass
`sign` (see below).

### Form fields (fillable PDFs)

```ts
pdf.textField({ name: "email", label: "E-mail", width: 240, required: true });
pdf.textField({ name: "notes", label: "Notes", multiline: true, height: 60 });
pdf.checkbox({ name: "terms", label: "I accept the terms", required: true });
pdf.radioGroup({
  name: "plan",
  options: ["Basic", { value: "pro", label: "Pro · 49 €" }],
  value: "pro",
  direction: "horizontal",
});
pdf.dropdown({
  name: "country",
  label: "Country",
  options: [{ value: "DE", label: "Germany" }, "AT", "CH"],
  value: "DE",
});
```

Interactive AcroForm fields — text fields (single-line, `multiline`,
`password`, `maxLength`, `align`), checkboxes, radio groups and dropdowns
(`editable` for free input). They place themselves like `signature()`: in the
flow with an optional `label` (breaking the page when they no longer fit), or
absolutely with `x`/`y`. `readOnly` and `required` work on every field. Names
must be unique per document, signature fields included, and must not contain
periods.

Every field carries its own appearance (Helvetica text, vector tick and dot),
so pre-filled values show in every viewer, in print and in converters —
`/NeedAppearances` is never set. Values are stored as Unicode; the printed
appearance covers the WinAnsi character set. A `password` field's value is
never written into the file. Form fields are not available in PDF/A mode yet.

A complete form is in [`examples/form.ts`](examples/form.ts) (`npm run form`).

### Digital signatures (PAdES-B)

```ts
// Sign the document through a signature field — a detached PAdES-B (CAdES)
// signature over the whole file.
pdf.signature({
  label: "Geschäftsführung",
  sign: {
    privateKeyPem: KEY, // unencrypted PKCS#8 PEM ("-----BEGIN PRIVATE KEY-----")
    certificatePem: CERT, // X.509 PEM ("-----BEGIN CERTIFICATE-----")
    reason: "I approve this document", // optional
    location: "Berlin", // optional
    contactInfo: "billing@example.com", // optional
    signingTime: new Date(), // optional; defaults to now
  },
});
```

The document is rendered with fixed-width `/ByteRange` and `/Contents`
placeholders and signed in a second pass, so the signature covers every byte
of the file except its own `/Contents` gap. The signer certificate is embedded
and bound to the signature via the ESS `signing-certificate-v2` attribute —
that is what makes it a PAdES-B baseline signature rather than a plain CMS
blob. Viewers show the document as signed (`/SubFilter /ETSI.CAdES.detached`,
`/SigFlags 3`).

What this does **not** do, so you can decide before you build on it:

| Limit                                    | Notes                                                                                                                |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **One signed field per document**        | A second `sign` throws `INVALID_ARGUMENT`. Further unsigned fields are fine.                                         |
| **No trusted timestamp**                 | There is no RFC 3161 timestamp token; the time comes from the `signingTime` attribute, i.e. from the signer's clock. |
| **RSASSA-PKCS1-v1_5 + SHA-256 only**     | Via the Web Crypto API — no ECDSA, no RSA-PSS, no PKCS#11/HSM, no PAdES-LT/LTA revocation data.                      |
| **Signing and encryption are exclusive** | Signing an encrypted document throws `INVALID_ARGUMENT`.                                                             |
| **Key handling is yours**                | The private key is passed in as a PEM string; fast-pdf never reads it from disk or a store.                          |

Whether a given viewer calls the signature _valid_ depends on its trust store —
a self-signed certificate verifies cryptographically but is not trusted.

### PDF/A-3 — archivable PDFs

`fast-pdf/pdfa` turns a document into **PDF/A-3b** (ISO 19005-3), the format
for long-term archiving: every font embedded, colours defined by an ICC
profile, metadata as XMP, nothing that depends on the outside world.

```ts
import { PDFDocument } from "fast-pdf";
import { pdfA } from "fast-pdf/pdfa";

const pdf = new PDFDocument({ font: "inter", metadata: { title: "Annual report 2026" } });
pdf.registerFont(interRegular, { family: "inter" });
pdf.registerFont(interBold, { family: "inter", bold: true });

const archive = pdfA(pdf); // PDF/A-3b from here on

pdf.text("Annual report 2026", { size: 22, bold: true });
archive.attach({
  filename: "figures.csv",
  data: csv,
  mimeType: "text/csv",
  relationship: "Source", // Alternative | Data | Source | Supplement | Unspecified
  description: "The figures behind the charts",
});

await pdf.save("report.pdf");
```

`pdfA()` adds what the standard requires — the XMP metadata stream with the
PDF/A identification and an sRGB output intent (the 456-byte profile is
bundled, CC0) — and from then on `render()` **refuses** what cannot be
conforming, with a `FastPDFError` of code `"PDFA_VIOLATION"` that says what to
change:

| Refused in PDF/A mode                     | Why, and what to do                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Text in `helvetica` / `times` / `courier` | The built-in fonts are not embedded. Register a TTF and make it the document `font`. For Markdown code, pass `markdown(src, { codeFont })`. |
| A character the font has no glyph for     | It would be drawn as `.notdef`. The error names the character and the font.                                                                 |
| `encrypt`                                 | PDF/A forbids encryption — an archive must stay readable without a key.                                                                     |
| `append()`                                | Imported pages bring fonts and colour spaces fast-pdf did not write and cannot vouch for.                                                   |
| CMYK JPEGs                                | The output intent is RGB, and a document has only one. Convert to RGB.                                                                      |

| Option          | Meaning                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `conformance`   | `"B"` (default) or `"U"` — B plus the promise that all text maps to Unicode, which fast-pdf's embedded fonts fulfil.         |
| `outputProfile` | `{ data, identifier }` to replace the bundled sRGB profile with another **RGB** ICC profile (device class `mntr` or `prtr`). |

The checks run at render time, so it does not matter whether `pdfA()` is
called before or after the content is drawn. Transparency, links, outlines,
images (PNG, GIF, WebP, RGB/gray JPEG), SVG, tables, signature fields and
PAdES signing all work unchanged.

**How this is verified.** Not by our own tests alone — two independent
validators run in CI on every change:

- [veraPDF](https://verapdf.org/), the reference PDF/A validator, must report
  three documents compliant: the invoice from
  [`examples/zugferd.ts`](examples/zugferd.ts) (PDF/A-3b, 146 of 146 rules), a
  document that uses every feature PDF/A mode allows — images with soft
  masks, transparency, SVG, links, outlines, Markdown, a signature field —
  at level U (148 of 148), and a PAdES-signed PDF/A-3b.
- It must also report an ordinary fast-pdf document as **not** compliant, so
  a misconfigured validator cannot pass for a green one.
- [Mustang](https://www.mustangproject.org/), the reference ZUGFeRD
  implementation, must report the invoice valid — container, XMP and XML.

That validates those documents, not every document you can build. If a file
of yours fails validation, that is a bug worth reporting.

### ZUGFeRD / Factur-X — e-invoices

A ZUGFeRD (in France: Factur-X) invoice is a PDF/A-3 a person can read, with
the same invoice embedded as XML a machine can book. `fast-pdf/zugferd` builds
that hybrid from a document and an XML:

```ts
import { PDFDocument } from "fast-pdf";
import { facturX } from "fast-pdf/zugferd";

const pdf = new PDFDocument({ font: "inter", metadata: { title: "Invoice 2026-041" } });
pdf.registerFont(interRegular, { family: "inter" });

facturX(pdf, invoiceXml, { profile: "EN 16931" }); // string or Uint8Array

pdf.text("Invoice 2026-041", { size: 20 });
pdf.table(items);
await pdf.save("invoice.pdf");
```

`facturX()` switches the document to PDF/A-3 (everything in the section above
applies), embeds the XML under the file name the specification prescribes
(`factur-x.xml`, or `xrechnung.xml` for the XRECHNUNG profile) with MIME type
`text/xml`, registers it as an associated file of the document, and writes the
four Factur-X XMP properties together with their PDF/A extension schema.

| Option          | Meaning                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile`       | **Required.** `"MINIMUM"`, `"BASIC WL"`, `"BASIC"`, `"EN 16931"`, `"EXTENDED"` or `"XRECHNUNG"` — the profile the XML was generated for.      |
| `relationship`  | `/AFRelationship` of the XML. Default: `"Data"` for MINIMUM and BASIC WL, `"Alternative"` otherwise (the specification's matrix for Germany). |
| `description`   | Text shown in the viewer's attachment list.                                                                                                   |
| `modDate`       | Modification date recorded with the XML. Default: the document's creation date.                                                               |
| `conformance`   | PDF/A-3 level, `"B"` (default) or `"U"`.                                                                                                      |
| `outputProfile` | Replace the bundled sRGB profile.                                                                                                             |
| `checkXml`      | `false` skips the plausibility check below.                                                                                                   |

It returns the PDF/A handle, so further files (timesheets, delivery notes) can
be added with `.attach()`.

**What fast-pdf does not do: create or validate the invoice.** The XML is tax
logic — EN 16931 has several hundred business rules covering rounding, VAT
categories and code lists — and it is the legally binding part: under German
law the structured data prevails over the visible page. Generate it with a
library built for that and validate it against the official EN 16931 rules.
fast-pdf only checks that what you pass is plausibly the right file: a
`CrossIndustryInvoice` (CII; UBL cannot be embedded) whose guideline ID
matches `profile`. A mismatch throws rather than producing a PDF that says
one thing in its metadata and another in its payload.

**For Germany:** from 2027-01-01, businesses with more than €800,000 prior-year
turnover must issue B2B invoices as e-invoices. ZUGFeRD ≥ 2.0.1 qualifies —
**except the profiles MINIMUM and BASIC WL**, which carry no invoice lines
(UStAE 14.1 (14)). Use `"EN 16931"` unless you know you need another one. This
is a summary, not tax advice.

A complete, runnable invoice is in [`examples/zugferd.ts`](examples/zugferd.ts)
(`npm run zugferd`).

### Encryption & permissions

```ts
new PDFDocument({ encrypt: { userPassword: "geheim" } }); // open password
new PDFDocument({ encrypt: { permissions: { printing: false, copying: false } } });
new PDFDocument({ encrypt: { userPassword: "x", onUnsupported: "skip" } });
```

AES-256, revision 6 (AESV3, ISO 32000-2) via the Web Crypto API — no RC4/MD5,
no dependency. A **permissions-only** document needs no password at all: it
opens without a prompt, and fast-pdf generates a random owner password so the
restrictions cannot be lifted. Where Web Crypto is unavailable (an insecure
browser context, say), `onUnsupported: "skip"` renders the document
unencrypted instead of failing — so callers no longer have to branch on
`supportsEncryption()` themselves. The default stays `"throw"`.

Note that PDF permissions are advisory: conforming viewers honour them,
determined users can strip them. Use a `userPassword` for actual confidentiality.

### Error handling

All user-facing failures throw `FastPDFError` with a stable machine-readable
`code` (`"UNKNOWN_FONT"`, `"INVALID_COLOR"`, `"UNSUPPORTED_IMAGE"`, …).

## Limitations

fast-pdf generates documents; it deliberately does not do everything. What it
cannot do today, so you can decide before you start:

| Not supported                               | Notes                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editing existing PDFs                       | Pages can be **appended** (see above), not modified. Text in an imported page cannot be changed, and encrypted sources are rejected.                                                                                                                                                                                                                                            |
| PDF/A-1, PDF/A-2, PDF/A-3a                  | **PDF/A-3b and -3u are supported** through [`fast-pdf/pdfa`](#pdfa-3--archivable-pdfs). Parts 1 and 2 are not (part 3 is what e-invoicing needs), and level A needs tagged PDF. PDF/A cannot be combined with encryption, `append()` or CMYK JPEGs.                                                                                                                             |
| Tagged PDF (`StructTreeRoot`)               | Not supported, and no date is set. `/Lang` and `ViewerPreferences /DisplayDocTitle` are written — that is the whole of it. There is no `/MarkInfo`, no structure tree and no reading order.                                                                                                                                                                                     |
| PDF/UA                                      | Not supported, and no date is set. **No deadline in force names PDF/UA**: the German BFSG has applied since 2025-06-28 but names neither EN 301 549 nor PDF/UA, and EN 301 549 V4.1.1 mentions PDF/UA only in an informative note and is not cited in the EU Official Journal under the Accessibility Directive (EU) 2019/882. To be re-assessed once EN 301 549 is harmonised. |
| XMP metadata outside PDF/A                  | An ordinary document carries only the classic `/Info` dictionary. XMP is written in PDF/A mode, where it is mandatory.                                                                                                                                                                                                                                                          |
| Archivable output with the default font     | The standard-14 fonts are referenced as `/Type1` **without a `FontFile`**, so they are not embedded, and fast-pdf ships no font of its own. PDF/A therefore needs `registerFont()` with a TTF for **all** text — `pdfA()` refuses to render otherwise.                                                                                                                          |
| Creating or validating invoice XML          | `fast-pdf/zugferd` builds the hybrid **container**. The CII XML — EN 16931 business rules, VAT categories, code lists — comes from you; use an e-invoicing library to create and validate it.                                                                                                                                                                                   |
| List boxes, comb fields, form logic         | Text fields, checkboxes, radio groups and dropdowns are supported. Multi-select list boxes, comb fields, calculations/validation scripts and submit/reset buttons are not — fast-pdf never writes JavaScript. Form fields cannot be used in PDF/A mode yet.                                                                                                                     |
| Hyphenation patterns, font fallback         | `hyphenate` takes a function; no patterns are bundled. A character missing from the font is not looked up in another font — it is drawn as the font's "missing glyph" box.                                                                                                                                                                                                      |
| WOFF/WOFF2 fonts                            | Needs Brotli. Convert to `.ttf` at build time (see above).                                                                                                                                                                                                                                                                                                                      |
| Complex-script shaping, contextual features | Pair kerning and standard ligatures are applied. There is no shaping engine: Arabic/Devanagari are _not usable_, not merely suboptimal, and contextual alternates, discretionary ligatures and mark positioning are not applied. The built-in fonts are not kerned.                                                                                                             |
| Gradients (`/Shading`), patterns            | Flat fills and constant alpha only.                                                                                                                                                                                                                                                                                                                                             |
| CFF-flavoured OpenType, `.ttc`              | Rejected with an actionable error.                                                                                                                                                                                                                                                                                                                                              |
| Lossy WebP, interlaced PNG                  | Rejected with `UNSUPPORTED_IMAGE`.                                                                                                                                                                                                                                                                                                                                              |
| HTML pages → PDF                            | `tableToPDF()` reads a `<table>`, not a whole page. There is no general HTML/CSS layout engine, and web font files cannot be read from CSS.                                                                                                                                                                                                                                     |
| Tree-shaking within one entry point         | Measured at 0.2 % — effectively nothing. Code is removed by picking the right entry point, not by the bundler (see [Why](#why)).                                                                                                                                                                                                                                                |

## Stability

**`fast-pdf` and `fast-pdf/dom` are stable from 1.0.0 on, `fast-pdf/pdfa` and
`fast-pdf/zugferd` from 1.1.0 on**, in the SemVer sense:
no export is removed, renamed or changed incompatibly without a major release.
`tests/entry-points.test.ts` pins both surfaces as an explicit list, so adding
or dropping an export is a visible decision in the diff rather than an
accident. `fast-pdf/browser` is the same surface as `fast-pdf`, pre-resolved to
the browser build, and shares its promise.

What that covers: the exported names, their signatures and their types. Code
that compiles and runs against 1.0.0 keeps compiling and running against every
later 1.x. New exports may arrive in a minor release; existing ones do not
move.

What it does not cover: **the bytes of the generated PDF.** Layout and
rendering details — where a line breaks, how a column is measured, how a
coordinate is rounded — may change in a minor release when the result gets
better. Freezing the output byte for byte would make every layout fix a
breaking change, so compare rendered documents, not file hashes.

`FastPDFError` codes are part of the promise. Callers branch on `code`, so a
code is not renamed or given a new meaning within a major version; a new
failure mode gets a new code.

**`fast-pdf/internal` is explicitly excluded and may change in any release**,
patch releases included. It exists for one case: writing a PDF construct the
document API does not offer — your own dictionary, your own annotation,
your own content-stream operators — without forking the package. It is not a
second public API, it is not a place to reach into for things `PDFDocument`
already does, and it is below the guard rails that protect the main surface:
`ContentStream.raw()` appends operators verbatim, and `serialize()` escapes
only what you have already wrapped in `PDFString` or `Name`. Anything you
assemble yourself reaches the file unchecked, so escape it yourself.

## Design

- **Direct PDF synthesis** — the engine writes PDF objects, content streams and
  cross-reference tables itself. No HTML, no browser.
- **Zero runtime dependencies** — compression uses the runtime-native
  `CompressionStream` (zlib) available on every modern platform.
- **Platform-pure core** — no `fs`/`path`/`process`/`Buffer` outside the
  feature-detected `save()` adapter; bundles cleanly for browser and edge targets.
- **Layered architecture** (API → layout → resources → PDF engine → output) with a
  documented WASM migration path.

## Security

A document produced by `new PDFDocument()` is passive: no JavaScript actions,
no launch actions, no auto-actions and no external content. fast-pdf never
embeds a file unless the caller explicitly asks for one — which takes an
import of `fast-pdf/pdfa` or `fast-pdf/zugferd`; nothing in the main entry can
do it — and an imported
third-party PDF never contributes an attachment — `append()` drops
`/FileAttachment` along with every other payload-carrying annotation. The only
interactive structure it writes is an `/AcroForm` with form and signature
fields, and only when you call `textField()`, `checkbox()`, `radioGroup()`,
`dropdown()` or `signature()` — never with a script or an action attached. All
strings are escaped before touching PDF syntax, so untrusted data in text,
tables or metadata cannot inject PDF operators. Dangerous link schemes
(`javascript:`, `file:`, `data:`, `vbscript:`) are rejected, the image
parsers are hardened against malformed files and decompression bombs, and
`markdown()` reads its input in linear time (since 1.2.2 — put a length limit
on Markdown you did not write all the same).
See [SECURITY.md](SECURITY.md) for the threat model and how to report
vulnerabilities.

## Development

```sh
npm test                # vitest unit + end-to-end structure tests
npm run test:coverage   # coverage (thresholds: 92% statements, 93% lines, 95% functions, 83% branches)
npm run typecheck       # strict TypeScript
npm run build           # tsup → dist/ (ESM + d.ts)
npm run size            # min+gzip per entry point, checked against the budget
npm run example         # renders examples/output/invoice.pdf
npm run bench           # performance benchmark
```

**Node version:** contributing needs **Node ≥ 20** — the dev toolchain (ESLint,
Vitest) uses `util.styleText`, which Node 18 does not have. _Using_ the
published package works from **Node 18** as advertised; CI covers that with a
separate job that runs the built bundle on Node 18.

## Templates — start from a working example

The fastest way to a good-looking document is not the API reference above —
it's copying the closest example from [`examples/`](examples) and adapting
it. Each one is a complete, designed document:

| Template                                | What you get                                                                                                                            | Run                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| [`invoice.ts`](examples/invoice.ts)     | Invoice with letterhead, item table, totals block, footer                                                                               | `npx tsx examples/invoice.ts`   |
| [`report.ts`](examples/report.ts)       | Design-forward report: full-bleed cover, KPI cards, vector bar chart                                                                    | `npx tsx examples/report.ts`    |
| [`cv.ts`](examples/cv.ts)               | CV/résumé: sidebar via `region()`, circular portrait, measured panel, balanced two-column skill matrix, proficiency bars in table cells | `npx tsx examples/cv.ts`        |
| [`signature.ts`](examples/signature.ts) | Contract with clause sections and clickable AcroForm signature fields                                                                   | `npx tsx examples/signature.ts` |
| [`showcase.ts`](examples/showcase.ts)   | Feature tour: TOC, outlines, watermark, cell spans, columns, links                                                                      | `npx tsx examples/showcase.ts`  |
| [`zugferd.ts`](examples/zugferd.ts)     | ZUGFeRD / Factur-X e-invoice: PDF/A-3b with embedded EN 16931 XML (needs a TTF, taken from the system)                                  | `npx tsx examples/zugferd.ts`   |
| [`form.ts`](examples/form.ts)           | Fillable registration form: text fields, dropdown, radio groups, checkboxes, signature line                                             | `npx tsx examples/form.ts`      |
| [`basic.ts`](examples/basic.ts)         | Minimal text + table starting point                                                                                                     | `npx tsx examples/basic.ts`     |

The templates ship with the npm package (`node_modules/fast-pdf/examples/`).
In your own project, change the import from `"../src/index"` to `"fast-pdf"` —
everything else works as-is.

### AI skill for coding agents

**Using Claude Code (or another coding agent)?** fast-pdf ships with a
[design skill](.claude/skills/fast-pdf-designer/SKILL.md) — curated palettes,
layout recipes (letterhead, totals block, signature area) and a
render-preview-iterate loop. Install it into your project with one command:

```sh
npx fast-pdf-skill    # copies the skill to ./.claude/skills/fast-pdf-designer/
```

Then ask for "an invoice with fast-pdf" — the agent picks up the design rules
automatically.

## License

MIT
