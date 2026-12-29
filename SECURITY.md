# Security Policy

## Supported versions

Security fixes land on the latest minor release. Please stay on the newest
version — there are no long-term support branches.

## Reporting a vulnerability

Please report vulnerabilities privately via
[GitHub Security Advisories](https://github.com/Kevinci/fast-pdf/security/advisories/new)
or by email to <kevinci.coding@gmail.com>. Do not open a public issue for
security reports. You will get a response within a few days.

## Threat model

fast-pdf generates PDFs. It never _executes_ anything, and what it produces is
**passive by design**. Stated precisely, because this is the promise the
library is built around:

> fast-pdf never embeds a file unless the caller explicitly asks it to. A
> document created with `new PDFDocument()` contains no embedded files, no
> JavaScript actions, no launch actions, no auto-actions (`/AA`) and no
> external content — only text, vector graphics, images, links, bookmarks,
> metadata and, where you ask for them, form fields and signature fields. An
> imported third-party PDF never contributes an attachment either: `append()`
> drops `/FileAttachment` unchanged (see **Importing PDFs** below).

That is a property of the document, not a claim that the code could not do
otherwise. Since 1.1.0 two opt-in entry points embed files: `fast-pdf/pdfa`
(`pdfA(doc).attach(...)`) and `fast-pdf/zugferd` (`facturX(doc, xml, ...)`).
What holds for them:

- **Nothing reachable from the main entry point embeds a file.** It takes an
  explicit `import … from "fast-pdf/pdfa"` or `"fast-pdf/zugferd"` and an
  explicit call per document. `tests/entry-points.test.ts` pins this.
- **They store exactly the bytes the caller passes**, under the name and MIME
  type the caller passes (for Factur-X: the fixed name `factur-x.xml` /
  `xrechnung.xml` and `text/xml`). fast-pdf never reads a file from disk or
  the network to embed it, and never embeds anything on its own initiative.
- **File names are restricted** to a plain name: no path separators, no
  control characters, at most 255 characters, unique per document.
- **The payload is not interpreted.** An embedded file is data for the
  recipient's software. fast-pdf does not validate it and cannot make it
  safe: if you embed untrusted content, the recipient receives untrusted
  content. The Factur-X XML check is a plausibility check against shipping
  the wrong file, not a security control.
- **Everything else stays passive.** PDF/A mode adds an XMP metadata stream
  and an ICC output profile; it adds no actions, no scripts and no external
  references — PDF/A forbids them anyway. Text you pass as metadata is
  XML-escaped before it enters the XMP packet.
- **The import filter is untouched.** `append()` still drops every
  attachment of a third-party PDF, and `append()` cannot be combined with
  PDF/A mode at all.

The one interactive structure the library writes is an `/AcroForm` containing
form fields and signature fields, and only when you call `textField()`,
`checkbox()`, `radioGroup()`, `dropdown()` or `signature()`. Signature fields
may also be cryptographically signed — see **Signatures and authenticity**
below. About form fields specifically:

- **They are data entry, not behaviour.** A field has a name, a value and an
  appearance. fast-pdf attaches no action, no script, no calculation, no
  submit or reset target — it cannot, the code does not exist.
- **Names, values and options are escaped** like every other string, in the
  field dictionaries and in the appearance streams alike. Untrusted text used
  as a default value cannot inject PDF syntax.
- **A password field's value is never written into the file**, neither as
  `/V` nor in its appearance. Note what this does _not_ mean: a password
  field only masks typing on screen. Whatever a user types into it is stored
  in the PDF in the clear when they save.
- **A pre-filled value is content.** It is as visible to anyone who opens the
  file as text drawn on the page; `readOnly` asks viewers not to edit it and
  is not access control.

Since 0.7.0 there is one place where the library reads a file it did not write:
`append()` and `pdfInfo()` parse an existing PDF, which in a typical application
is a user upload. See **Importing PDFs** below for what that parser does and
does not let through.

What the library guarantees:

- **Text and metadata are injection-safe.** Every string (text content, table
  cells, headers/footers, metadata, bookmark titles) is escaped before it
  reaches PDF syntax. User data cannot break out of a string literal into
  PDF operators or objects.
- **Link targets are validated.** `javascript:`, `vbscript:`, `data:` and
  `file:` URI schemes are rejected (`UNSAFE_LINK` error), including variants
  disguised with control characters. `http(s):`, `mailto:` and custom app
  schemes are allowed.
- **Markdown is parsed in linear time.** `markdown()` reads every line once,
  whatever it holds: no expression in the parser can be made to retry a match
  over and over (fixed in 1.2.1 — up to 1.2.0 a single line of a few thousand
  blanks could keep the call busy for seconds to minutes; 1.2.2 closed the
  last such line, a run of tens of thousands of backticks), and nesting stops
  at 100 levels instead of exhausting the call stack. The time and memory a
  document takes still grow with its size, so **apply a length limit to
  Markdown you did not write** before you pass it on, as you would to any
  upload.
- **SVG is parsed in linear time and to a bounded depth.** `svg()` reads
  every tag once (fixed after 1.2.2 — until then one tag with an 80 kB
  attribute name kept the call busy for ten seconds) and refuses elements
  nested deeper than 256 levels. It loads nothing: no external images, no
  stylesheets, no `<use>` across files. As with Markdown, time and memory
  still grow with the size of the input, so apply a length limit to SVG you
  did not write.
- **Image parsing is bounded.** PNG and JPEG headers are bounds-checked and
  reject truncated or dimension-less files with typed errors. The PNG alpha
  decode path (the only path that decompresses data) caps decompressed size
  against the declared dimensions — a crafted "zlib bomb" fails fast instead
  of exhausting memory — and caps total pixels at 2²⁷ (~134 MP).

### Importing PDFs (`append()`, `pdfInfo()`)

An imported page's content streams are copied **verbatim**, without being
decoded or executed — a content stream is drawing instructions, and fast-pdf
does not interpret them. What could turn a copied page into something active is
the _structure_ around it, so the import is filtered rather than cloned
wholesale:

- **The page dictionary is whitelisted**, not blocklisted. Only geometry,
  resources, contents and the transparency group come over. Page-level actions
  (`/AA`), tagged-structure links and application-private data are left behind.
- **Annotations are restricted to markup subtypes** — links, notes, highlights,
  shapes. Dropped outright: `/Widget` (form fields), and `/FileAttachment`,
  `/Sound`, `/Movie`, `/RichMedia` and `/3D`, which carry payloads.
- **Annotation keys are whitelisted too.** What comes over describes how an
  annotation looks and what it says. `/AA` and `/PA` (actions), `/IRT` and
  `/Popup` (references to other objects) and keys the specification does not
  define for these subtypes stay behind.
- **Actions must be a plain web link or a jump inside the imported pages.**
  `/Launch`, `/JavaScript`, `/SubmitForm` and friends are dropped, and a
  surviving `/URI` goes through the same scheme check as `link()`. An action
  that passes is not copied but written anew from the parts that were checked
  — its type and its address or destination — so nothing rides along beside
  them, such as a `/Next` that chains a second action (fixed after 1.2.2).
- **Parsing is bounded.** Decompression is capped at 64 MB per stream — and,
  for all streams of one file together, at 256 MB plus 16 bytes per byte of
  file — and object nesting at 128 levels, so neither a compression bomb nor a
  deeply nested object can exhaust memory. The reader also counts the bytes it
  parses and refuses a file that makes it parse more than 16 times its size
  plus 1 MB: objects in a real file do not overlap, a crafted one can declare
  thousands that share the same bytes. Reference cycles — a page pointing at
  its parent pointing back — terminate rather than recurse.
- **What is not filtered: objects nothing points at.** Resources and
  appearance streams are copied with everything they reference. A source file
  can make them reference an object that has no business there; it then exists
  in the output without being reachable from any page, annotation or the
  catalog. A viewer does not act on such an object, but a scanner that greps
  the bytes will find it.
- **Encrypted files are rejected** (`ENCRYPTED_PDF`) instead of being guessed at.
- A damaged cross-reference table is recovered by scanning the file. This is a
  robustness feature for real-world uploads, not a security boundary: it only
  changes _which_ objects are found, never what they are allowed to contain.

Still yours to decide: **apply an upload size and page-count limit.** `pdfInfo()`
exists for exactly that — check `pageCount` before calling `append()`. A 5,000-page
upload is a resource problem no library-side default can solve for you.

Trust boundaries you are responsible for:

- **Fonts are trusted input.** `registerFont()` is designed for font files
  you ship with your application. Corrupt files fail with
  `INVALID_FONT_FILE`, but the parser is not hardened against adversarial
  fonts — do not feed it end-user uploads.
- **Escape hatches bypass escaping.** `ContentStream.raw()` and the
  low-level `PDFWriter`/`serialize` APIs — exported from `fast-pdf/internal`
  since 0.9.0, and not covered by SemVer — write PDF syntax verbatim. The
  escaping layer sits above them, not inside them, so never pass untrusted
  data into them.
- **User-uploaded images** (e.g. invoice logos) are handled defensively, but
  applying your own upload size limit before calling `image()` is still good
  practice.
- **What a PDF says is not authenticated unless you sign it.** Encryption and
  careful escaping cannot prevent someone from crafting a _different_ PDF that
  imitates yours. Authenticity comes from a digital signature — see below.

### Signatures and authenticity

fast-pdf **can** sign the document itself: `signature({ sign })` produces a
detached **PAdES-B (CAdES)** signature over the whole file, built as CMS
SignedData and signed with RSASSA-PKCS1-v1_5 + SHA-256 through the Web Crypto
API. The signer certificate is embedded and bound to the signature via the ESS
`signing-certificate-v2` attribute.

Its limits are part of the threat model, so take them into account before you
rely on it:

- **One signed field per document**; a second one is rejected.
- **No trusted timestamp.** There is no RFC 3161 token — the time is the
  `signingTime` attribute, taken from the signer's own clock, and a signer can
  set it to anything.
- **No PAdES-LT/LTA**: no embedded revocation data, so long-term validation
  depends on the verifier fetching CRL/OCSP itself.
- **RSASSA-PKCS1-v1_5 + SHA-256 only**, no ECDSA, no HSM/PKCS#11 integration.
  The private key is handed over as a PEM string — keeping it out of logs,
  source control and crash dumps is your job.
- A signature is only as good as the certificate behind it. A self-signed
  certificate verifies cryptographically and still means nothing to a viewer's
  trust store.

What remains outside the scope of this library are **structured e-invoicing
formats** (ZUGFeRD/Factur-X, XRechnung): they are a different kind of
authenticity — machine-readable invoice semantics, not a cryptographic
signature — and fast-pdf neither produces nor validates them today.

## Supply chain

- Zero runtime dependencies — the published package contains only its own
  compiled output (`dist/`), README and LICENSE.
- No install scripts run for consumers installing from the npm registry.
