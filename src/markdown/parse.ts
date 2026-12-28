/**
 * A small CommonMark/GFM subset parser.
 *
 * Supports: ATX (`#`) and setext headings, paragraphs, unordered/ordered
 * lists (nested), blockquotes, fenced code blocks, thematic breaks, GFM
 * pipe tables, and inline emphasis/strong/code/links/images. It is a
 * pragmatic subset, not a spec-complete parser.
 */

export interface MdRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  /** Link destination (the run text is the label). */
  link?: string;
  /** Image source (the run text is the alt text). */
  image?: string;
}

export type MdAlign = "left" | "center" | "right";

export type MdBlock =
  | { type: "heading"; level: number; inline: MdRun[] }
  | { type: "paragraph"; inline: MdRun[] }
  | { type: "list"; ordered: boolean; start: number; items: MdBlock[][] }
  | { type: "blockquote"; blocks: MdBlock[] }
  | { type: "code"; lang: string; text: string }
  | { type: "hr" }
  | { type: "table"; headers: MdRun[][]; rows: MdRun[][][]; aligns: MdAlign[] };

// Markdown is often someone else's text, so every line must be read in time
// proportional to its length. The block starts below are therefore scanned by
// hand or by an expression with a single way to match: an expression that can
// split a run of blanks between several of its parts retries every split when
// the line ends in something unexpected, which took seconds for a few
// thousand blanks. `tests/markdown.test.ts` holds the lines that did.

/**
 * A list item. The blanks after the marker are taken whole (`(?!\s)`): giving
 * some back can never make the rest match, it only repeats the attempt.
 */
const ITEM_RE = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(?!\s)(.*)$/;
const BLOCKQUOTE_RE = /^ {0,3}> ?(.*)$/;
const SETEXT_RE = /^ {0,3}(=+|-+)\s*$/;
const DELIMITER_CELL_RE = /^:?-+:?$/;
const LINE_BREAK_RE = /[\n\r\u2028\u2029]/;

/**
 * How deep blocks (quotes, list items) and inline spans (links, emphasis) may
 * nest. Each level is a recursive call that reads its content again, so
 * unbounded nesting costs quadratic time and, a few thousand levels in, the
 * call stack. Content below the limit is kept as plain text.
 */
const MAX_NESTING = 100;

/** A thematic break: three or more of one of `-`, `*`, `_`, spaces in between. */
function isThematicBreak(line: string): boolean {
  let i = leadingSpaces(line);
  if (i > 3) return false;
  const marker = line[i];
  if (marker !== "-" && marker !== "*" && marker !== "_") return false;
  let count = 0;
  for (; i < line.length; i++) {
    if (line[i] === marker) count++;
    else if (line[i] !== " ") return false;
  }
  return count >= 3;
}

/**
 * An ATX heading: up to three spaces, one to six `#`, then either nothing or
 * blanks and the text. Trailing blanks and a closing run of `#` are dropped.
 */
function parseAtx(line: string): { level: number; text: string } | null {
  const indent = leadingSpaces(line);
  if (indent > 3) return null;
  let i = indent;
  while (i - indent < 6 && line[i] === "#") i++;
  const level = i - indent;
  if (level === 0) return null;

  let end = line.trimEnd().length;
  while (end > i && line[end - 1] === "#") end--;
  const rest = line.slice(i, end);
  if (rest === "") return { level, text: "" };
  const text = rest.trim();
  // The text must be set off from the marker ("#tag" is no heading) and, like
  // any other text of one line, hold no line separator.
  if (rest.length === rest.trimStart().length || LINE_BREAK_RE.test(text)) return null;
  return { level, text };
}

/** The opening line of a fenced code block: its marker and info string. */
function parseFenceOpen(line: string): { marker: string; info: string } | null {
  const indent = leadingSpaces(line);
  if (indent > 3) return null;
  const marker = line[indent];
  if (marker !== "`" && marker !== "~") return null;
  let i = indent;
  while (line[i] === marker) i++;
  if (i - indent < 3) return null;
  const info = line.slice(i);
  if (info.includes("`")) return null;
  return { marker, info: info.trim() };
}

/** A closing fence: three or more of the opening marker and nothing else. */
function isFenceClose(line: string, marker: string): boolean {
  const indent = leadingSpaces(line);
  if (indent > 3) return false;
  let i = indent;
  while (line[i] === marker) i++;
  return i - indent >= 3 && line.slice(i).trim() === "";
}

/** The line under a table header: cells of dashes with optional colons. */
function isTableDelimiter(line: string): boolean {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").every((cell) => DELIMITER_CELL_RE.test(cell.trim()));
}

export function parseMarkdown(source: string): MdBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  return parseBlocks(lines, 0, lines.length, 0);
}

function parseBlocks(lines: string[], from: number, to: number, depth: number): MdBlock[] {
  const blocks: MdBlock[] = [];
  if (depth > MAX_NESTING) {
    const text = lines.slice(from, to).join("\n").trim();
    if (text !== "") blocks.push({ type: "paragraph", inline: parseInline(text) });
    return blocks;
  }
  let i = from;
  while (i < to) {
    const line = lines[i]!;
    if (line.trim() === "") {
      i++;
      continue;
    }

    const fence = parseFenceOpen(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < to && !isFenceClose(lines[i]!, fence.marker)) {
        body.push(lines[i]!);
        i++;
      }
      i++; // consume closing fence
      blocks.push({ type: "code", lang: fence.info, text: body.join("\n") });
      continue;
    }

    if (isThematicBreak(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    const atx = parseAtx(line);
    if (atx) {
      blocks.push({ type: "heading", level: atx.level, inline: parseInline(atx.text) });
      i++;
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const inner: string[] = [];
      while (
        i < to &&
        (BLOCKQUOTE_RE.test(lines[i]!) ||
          (lines[i]!.trim() !== "" && inner.length > 0 && !isBlockStart(lines[i]!)))
      ) {
        const m = BLOCKQUOTE_RE.exec(lines[i]!);
        inner.push(m ? m[1]! : lines[i]!);
        i++;
      }
      blocks.push({ type: "blockquote", blocks: parseBlocks(inner, 0, inner.length, depth + 1) });
      continue;
    }

    if (ITEM_RE.test(line)) {
      const list = parseList(lines, i, to, depth);
      blocks.push(list.block);
      i = list.next;
      continue;
    }

    const table = tryTable(lines, i, to);
    if (table) {
      blocks.push(table.block);
      i = table.next;
      continue;
    }

    // Paragraph: gather until a blank line or a new block start.
    const para: string[] = [line];
    i++;
    while (i < to && lines[i]!.trim() !== "") {
      // A setext underline (= or -) directly under a paragraph makes it a
      // heading — this takes precedence over the thematic-break reading of "---".
      const setext = SETEXT_RE.exec(lines[i]!);
      if (setext) {
        blocks.push({
          type: "heading",
          level: setext[1]![0] === "=" ? 1 : 2,
          inline: parseInline(para.join("\n").trim()),
        });
        i++;
        para.length = 0;
        break;
      }
      if (isBlockStart(lines[i]!)) break;
      para.push(lines[i]!);
      i++;
    }
    if (para.length > 0) {
      blocks.push({ type: "paragraph", inline: parseInline(para.join("\n").trim()) });
    }
  }
  return blocks;
}

/** Does this line begin a non-paragraph block (used to end paragraphs/quotes)? */
function isBlockStart(line: string): boolean {
  return (
    isThematicBreak(line) ||
    parseAtx(line) !== null ||
    parseFenceOpen(line) !== null ||
    ITEM_RE.test(line) ||
    BLOCKQUOTE_RE.test(line)
  );
}

function parseList(
  lines: string[],
  from: number,
  to: number,
  depth: number,
): { block: MdBlock; next: number } {
  const first = ITEM_RE.exec(lines[from]!)!;
  const baseIndent = first[1]!.length;
  const ordered = /\d/.test(first[2]!);
  const start = ordered ? parseInt(first[2]!, 10) : 1;
  const items: MdBlock[][] = [];
  let i = from;

  while (i < to) {
    const m = ITEM_RE.exec(lines[i]!);
    if (!m || m[1]!.length !== baseIndent || /\d/.test(m[2]!) !== ordered) break;
    const contentIndent = m[1]!.length + m[2]!.length + m[3]!.length;
    const itemLines: string[] = [m[4]!];
    i++;
    // Continuation and nested lines: blank lines, or lines indented into the item.
    while (i < to) {
      const l = lines[i]!;
      if (l.trim() === "") {
        // A blank line continues the item only if the next line is still indented.
        const next = lines[i + 1];
        if (next !== undefined && next.trim() !== "" && leadingSpaces(next) >= contentIndent) {
          itemLines.push("");
          i++;
          continue;
        }
        break;
      }
      if (ITEM_RE.test(l) && leadingSpaces(l) === baseIndent) break; // sibling item
      if (leadingSpaces(l) < contentIndent && !isLazyContinuation(l)) break;
      itemLines.push(l.slice(Math.min(contentIndent, leadingSpaces(l))));
      i++;
    }
    items.push(parseBlocks(itemLines, 0, itemLines.length, depth + 1));
  }

  return { block: { type: "list", ordered, start, items }, next: i };
}

function leadingSpaces(line: string): number {
  let n = 0;
  while (line[n] === " ") n++;
  return n;
}

/** A plain text line under a list item continues its paragraph (lazy). */
function isLazyContinuation(line: string): boolean {
  return line.trim() !== "" && !isBlockStart(line);
}

function tryTable(
  lines: string[],
  from: number,
  to: number,
): { block: MdBlock; next: number } | null {
  if (from + 1 >= to) return null;
  const header = lines[from]!;
  const delim = lines[from + 1]!;
  if (!header.includes("|")) return null;
  if (!isTableDelimiter(delim)) return null;

  const aligns: MdAlign[] = splitRow(delim).map((cell) => {
    const l = cell.startsWith(":");
    const r = cell.endsWith(":");
    return l && r ? "center" : r ? "right" : l ? "left" : "left";
  });
  const headers = splitRow(header).map((c) => parseInline(c));
  const rows: MdRun[][][] = [];
  let i = from + 2;
  while (i < to && lines[i]!.trim() !== "" && lines[i]!.includes("|")) {
    rows.push(splitRow(lines[i]!).map((c) => parseInline(c)));
    i++;
  }
  return { block: { type: "table", headers, rows, aligns }, next: i };
}

function splitRow(row: string): string[] {
  let s = row.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  // Split on unescaped pipes.
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (s[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += s[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

// ── inline ───────────────────────────────────────────────────────────────

export function parseInline(text: string, base: Omit<MdRun, "text"> = {}, depth = 0): MdRun[] {
  const runs: MdRun[] = [];
  let buf = "";
  let i = 0;
  // What a failed search has already established about the rest of `text`.
  // Without it a line of openers that never close ("[[[[…", "_a_a_a…") is
  // read to its end once per opener.
  let brackets: Int32Array | null = null; // "[" → its "]", by position
  let lastParen: number | undefined; // the last ")" of the text
  const noCloserFor = new Set<string>(); // emphasis markers with no closer left
  // The runs of backticks in `text`, counted at the first one. Searching the
  // text for a closing run instead, again with one backtick fewer whenever
  // none was found, made a line of backticks cost its length squared.
  let ticks: TickRuns | null = null;
  let tick = 0; // the run `i` is in, or the next one
  // Below the nesting limit a label or emphasised span stays plain text.
  const nested = (inner: string, style: Omit<MdRun, "text">): MdRun[] =>
    depth >= MAX_NESTING ? [{ ...style, text: inner }] : parseInline(inner, style, depth + 1);
  const linkAt = (start: number): ReturnType<typeof parseLink> => {
    brackets ??= matchBrackets(text);
    lastParen ??= text.lastIndexOf(")");
    const labelEnd = brackets[start]!;
    // "](" must be followed by a ")" somewhere, or there is nothing to find.
    if (labelEnd === -1 || labelEnd + 2 > lastParen) return null;
    return parseLink(text, start, labelEnd);
  };
  const flush = (): void => {
    if (buf !== "") {
      runs.push({ ...base, text: buf });
      buf = "";
    }
  };

  while (i < text.length) {
    const c = text[i]!;

    if (c === "\\" && i + 1 < text.length && /[!-/:-@[-`{-~]/.test(text[i + 1]!)) {
      buf += text[i + 1];
      i += 2;
      continue;
    }

    if (c === "`") {
      ticks ??= tickRuns(text);
      while (ticks.end[tick]! <= i) tick++;
      const from = ticks.end[tick]!;
      const n = from - i;
      // The run opens a code span that the first later run of its length
      // closes. With no such run it opens with as many of its last backticks
      // as a later run can match, and the ones before them stay text.
      const open = Math.min(n, ticks.after[tick]!);
      buf += "`".repeat(n - open);
      if (open === 0) {
        i = from;
        continue;
      }
      let closer = tick + 1;
      while (ticks.len[closer]! < open) closer++;
      const close = ticks.end[closer]! - ticks.len[closer]!;
      flush();
      runs.push({
        ...base,
        text: text.slice(from, close).replace(/\s+/g, " ").trim(),
        code: true,
      });
      i = close + open;
      continue;
    }

    if (c === "!" && text[i + 1] === "[") {
      const link = linkAt(i + 1);
      if (link) {
        flush();
        runs.push({ ...base, text: link.label, image: link.dest });
        i = link.end;
        continue;
      }
    }

    if (c === "[") {
      const link = linkAt(i);
      if (link) {
        flush();
        for (const r of nested(link.label, { ...base, link: link.dest })) runs.push(r);
        i = link.end;
        continue;
      }
    }

    if (c === "*" || c === "_") {
      const double = text[i + 1] === c;
      const marker = double ? c + c : c;
      // A search that found no closer looked at every later position, so no
      // later opener of the same marker can find one either.
      const end = noCloserFor.has(marker)
        ? -1
        : findEmphasisClose(text, i + marker.length, marker, c);
      if (end === -1) {
        noCloserFor.add(marker);
      } else {
        flush();
        const inner = nested(text.slice(i + marker.length, end), {
          ...base,
          ...(double ? { bold: true } : { italic: true }),
        });
        for (const r of inner) runs.push(r);
        i = end + marker.length;
        continue;
      }
    }

    buf += c;
    i++;
  }
  flush();
  return runs;
}

/** Every run of backticks: where it ends, its length, the longest run after it. */
interface TickRuns {
  end: number[];
  len: number[];
  after: number[];
}

function tickRuns(text: string): TickRuns {
  const end: number[] = [];
  const len: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "`") continue;
    const start = i;
    while (text[i + 1] === "`") i++;
    end.push(i + 1);
    len.push(i + 1 - start);
  }
  const after: number[] = [];
  let longest = 0;
  for (let r = end.length - 1; r >= 0; r--) {
    after[r] = longest;
    longest = Math.max(longest, len[r]!);
  }
  return { end, len, after };
}

function findEmphasisClose(text: string, from: number, marker: string, ch: string): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text.startsWith(marker, i)) {
      // The character after a two-char marker must not extend it (avoid `***`).
      if (text[i + marker.length] === ch) continue;
      // Underscores only close at a word boundary (no intraword emphasis).
      if (ch === "_" && /\w/.test(text[i + marker.length] ?? "")) continue;
      if (i === from) continue; // empty emphasis
      return i;
    }
  }
  return -1;
}

/**
 * For every "[" the position of the "]" that closes it, or -1. A backslash
 * hides the character after it. One pass for the whole text, instead of one
 * walk to the end of the text per "[".
 */
function matchBrackets(text: string): Int32Array {
  const close = new Int32Array(text.length).fill(-1);
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "[") open.push(i);
    else if (c === "]" && open.length > 0) close[open.pop()!] = i;
  }
  return close;
}

/** The link whose "[" is at `start` and whose "]" is at `labelEnd`. */
function parseLink(
  text: string,
  start: number,
  labelEnd: number,
): { label: string; dest: string; end: number } | null {
  const i = labelEnd;
  if (text[i + 1] !== "(") return null;
  const label = text.slice(start + 1, i);
  const close = text.indexOf(")", i + 2);
  if (close === -1) return null;
  let dest = text.slice(i + 2, close).trim();
  // Strip an optional "title".
  const sp = dest.search(/\s/);
  if (sp !== -1) dest = dest.slice(0, sp);
  if (dest.startsWith("<") && dest.endsWith(">")) dest = dest.slice(1, -1);
  return { label, dest, end: close + 1 };
}
