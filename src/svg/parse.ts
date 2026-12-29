import { FastPDFError } from "../errors";

/** A parsed XML/SVG element. `tag` is the local name, lower-cased. */
export interface SvgNode {
  tag: string;
  attrs: Record<string, string>;
  children: SvgNode[];
  /** Concatenated text content (for <text>/<tspan>). */
  text: string;
}

// A Map, not an object literal: the name looked up comes from the file, and an
// object would answer `&constructor;` with whatever Object.prototype holds.
const ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

/**
 * How deep elements may nest. Rendering walks the tree recursively, so a file
 * that is nothing but ten thousand opening tags would otherwise end in a stack
 * overflow instead of an error a caller can handle. Real drawings stay far
 * below this.
 */
const MAX_DEPTH = 256;

function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      // Outside the Unicode range String.fromCodePoint throws; such a
      // reference is not a character, so it stays as written.
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES.get(body) ?? m;
  });
}

/** Strip a namespace prefix ("svg:rect" → "rect"). */
function localName(name: string): string {
  const i = name.indexOf(":");
  return (i >= 0 ? name.slice(i + 1) : name).toLowerCase();
}

/**
 * A small, forgiving XML parser sufficient for SVG: elements, attributes
 * (single or double quoted), self-closing tags, text content, comments,
 * CDATA, processing instructions and the doctype. Not a validating parser.
 */
export function parseXml(source: string): SvgNode {
  const root: SvgNode = { tag: "#root", attrs: {}, children: [], text: "" };
  const stack: SvgNode[] = [root];
  let i = 0;
  const len = source.length;

  const skip = (from: number, marker: string): number => {
    const end = source.indexOf(marker, from);
    return end === -1 ? len : end + marker.length;
  };

  while (i < len) {
    if (source[i] === "<") {
      if (source.startsWith("<!--", i)) {
        i = skip(i + 4, "-->");
        continue;
      }
      if (source.startsWith("<![CDATA[", i)) {
        const end = source.indexOf("]]>", i + 9);
        const data = source.slice(i + 9, end === -1 ? len : end);
        stack[stack.length - 1]!.text += data;
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (source.startsWith("<!", i) || source.startsWith("<?", i)) {
        i = skip(i + 2, ">");
        continue;
      }
      if (source[i + 1] === "/") {
        // Closing tag.
        const end = source.indexOf(">", i);
        if (end === -1) break;
        if (stack.length > 1) stack.pop();
        i = end + 1;
        continue;
      }
      // Opening tag.
      const end = source.indexOf(">", i);
      if (end === -1) throw new FastPDFError("Invalid SVG: unterminated tag", "INVALID_ARGUMENT");
      let inner = source.slice(i + 1, end);
      const selfClose = inner.endsWith("/");
      if (selfClose) inner = inner.slice(0, -1);
      const node = parseTag(inner);
      stack[stack.length - 1]!.children.push(node);
      if (!selfClose) {
        if (stack.length > MAX_DEPTH) {
          throw new FastPDFError(
            `Invalid SVG: elements nested deeper than ${MAX_DEPTH} levels`,
            "INVALID_ARGUMENT",
          );
        }
        stack.push(node);
      }
      i = end + 1;
    } else {
      const next = source.indexOf("<", i);
      const chunk = source.slice(i, next === -1 ? len : next);
      if (chunk.trim() !== "") stack[stack.length - 1]!.text += decodeEntities(chunk);
      i = next === -1 ? len : next;
    }
  }

  const svg = root.children.find((c) => c.tag === "svg");
  if (!svg) throw new FastPDFError("Invalid SVG: no <svg> root element", "INVALID_ARGUMENT");
  return svg;
}

const SPACE = /\s/;
const isSpace = (c: string | undefined): boolean => c !== undefined && SPACE.test(c);

/**
 * Read `name="value"` and `name='value'` pairs out of a tag.
 *
 * A scan by hand rather than a regular expression, so that every character is
 * looked at a bounded number of times. The expression this replaces,
 * `([^\s=]+)\s*=\s*(...)`, retried from every position of a long token that
 * no `=` follows — quadratic in the token's length (CWE-1333): 80 kB of one
 * attribute name kept the parser busy for ten seconds.
 *
 * Tokens without a quoted value (bare flags, unquoted values) are skipped, as
 * they always were.
 */
function parseAttrs(rest: string, attrs: Record<string, string>): void {
  const len = rest.length;
  let i = 0;
  while (i < len) {
    while (i < len && (isSpace(rest[i]) || rest[i] === "=")) i++;
    const nameStart = i;
    while (i < len && !isSpace(rest[i]) && rest[i] !== "=") i++;
    if (i === nameStart) break;
    let j = i;
    while (j < len && isSpace(rest[j])) j++;
    if (rest[j] !== "=") continue;
    j++;
    while (j < len && isSpace(rest[j])) j++;
    const quote = rest[j];
    // Not a quoted value: go on reading from here, it may start a new name.
    if (quote !== '"' && quote !== "'") {
      i = j;
      continue;
    }
    // A quote that never closes can fail this search at most once per quote
    // character, since failing means no such character is left in the tag.
    const close = rest.indexOf(quote, j + 1);
    if (close === -1) {
      i = j + 1;
      continue;
    }
    attrs[localName(rest.slice(nameStart, i))] = decodeEntities(rest.slice(j + 1, close));
    i = close + 1;
  }
}

function parseTag(inner: string): SvgNode {
  const spaceAt = inner.search(/\s/);
  const tag = localName(spaceAt === -1 ? inner : inner.slice(0, spaceAt));
  const attrs: Record<string, string> = {};
  if (spaceAt !== -1) parseAttrs(inner.slice(spaceAt), attrs);
  return { tag, attrs, children: [], text: "" };
}
