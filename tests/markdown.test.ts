import { describe, expect, it } from "vitest";
import { PDFDocument } from "../src/document/document";
import { parseInline, parseMarkdown, type MdBlock, type MdRun } from "../src/markdown/parse";

import { makePng } from "./helpers";

function block<T extends MdBlock["type"]>(
  blocks: MdBlock[],
  i: number,
  type: T,
): Extract<MdBlock, { type: T }> {
  const b = blocks[i]!;
  expect(b.type).toBe(type);
  return b as Extract<MdBlock, { type: T }>;
}

describe("parseMarkdown blocks", () => {
  it("parses ATX and setext headings", () => {
    const b = parseMarkdown("# Title\n\n## Sub\n\nBig\n===\n\nSmall\n---");
    expect(block(b, 0, "heading").level).toBe(1);
    expect(block(b, 1, "heading").level).toBe(2);
    expect(block(b, 2, "heading").level).toBe(1);
    expect(block(b, 3, "heading").level).toBe(2);
    expect(block(b, 2, "heading").inline[0]!.text).toBe("Big");
  });

  it("parses paragraphs and merges wrapped lines", () => {
    const b = parseMarkdown("one\ntwo\n\nthree");
    expect(b).toHaveLength(2);
    expect(
      block(b, 0, "paragraph")
        .inline.map((r) => r.text)
        .join(""),
    ).toBe("one\ntwo");
  });

  it("parses unordered and ordered lists", () => {
    const ul = block(parseMarkdown("- a\n- b\n- c"), 0, "list");
    expect(ul.ordered).toBe(false);
    expect(ul.items).toHaveLength(3);
    const ol = block(parseMarkdown("3. x\n4. y"), 0, "list");
    expect(ol.ordered).toBe(true);
    expect(ol.start).toBe(3);
  });

  it("parses nested lists", () => {
    const list = block(parseMarkdown("- a\n  - a1\n  - a2\n- b"), 0, "list");
    expect(list.items).toHaveLength(2);
    const nested = block(list.items[0]!, 1, "list");
    expect(nested.items).toHaveLength(2);
  });

  it("parses blockquotes recursively", () => {
    const q = block(parseMarkdown("> quoted **text**\n> more"), 0, "blockquote");
    expect(q.blocks[0]!.type).toBe("paragraph");
  });

  it("parses fenced code with a language and preserves contents", () => {
    const c = block(parseMarkdown("```ts\nconst x = 1;\n// *not* markdown\n```"), 0, "code");
    expect(c.lang).toBe("ts");
    expect(c.text).toBe("const x = 1;\n// *not* markdown");
  });

  it("parses thematic breaks", () => {
    expect(block(parseMarkdown("---"), 0, "hr").type).toBe("hr");
    expect(block(parseMarkdown("***"), 0, "hr").type).toBe("hr");
  });

  it("parses GFM tables with column alignment", () => {
    const t = block(
      parseMarkdown("| A | B | C |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |"),
      0,
      "table",
    );
    expect(t.aligns).toEqual(["left", "center", "right"]);
    expect(t.headers.map((h) => h.map((r) => r.text).join(""))).toEqual(["A", "B", "C"]);
    expect(t.rows).toHaveLength(2);
  });
});

describe("parseInline", () => {
  it("parses bold, italic and nested emphasis", () => {
    expect(parseInline("**b**")).toEqual([{ text: "b", bold: true }]);
    expect(parseInline("_i_")).toEqual([{ text: "i", italic: true }]);
    const nested = parseInline("**bold _both_**");
    expect(nested).toContainEqual({ text: "both", bold: true, italic: true });
  });

  it("parses inline code verbatim", () => {
    expect(parseInline("a `x*y` b")).toContainEqual({ text: "x*y", code: true });
  });

  it("parses links and carries the destination onto the label runs", () => {
    const runs = parseInline("see [the **docs**](https://x.io)");
    const linked = runs.filter((r) => r.link === "https://x.io");
    expect(linked.map((r) => r.text).join("")).toBe("the docs");
    expect(linked.some((r) => r.bold)).toBe(true);
  });

  it("parses images with alt text and source", () => {
    expect(parseInline("![logo](a.png)")).toEqual([{ text: "logo", image: "a.png" }]);
  });

  it("honours backslash escapes", () => {
    expect(parseInline("\\*not italic\\*")).toEqual([{ text: "*not italic*" }]);
  });

  it("does not treat intraword underscores as emphasis", () => {
    expect(parseInline("a_b_c")).toEqual([{ text: "a_b_c" }]);
  });

  it("leaves an unterminated emphasis marker as literal text", () => {
    expect(parseInline("a * b")).toEqual([{ text: "a * b" }]);
  });
});

describe("PDFDocument.markdown", () => {
  const decode = (b: Uint8Array): string => new TextDecoder("latin1").decode(b);

  it("renders a full document to a valid PDF", async () => {
    const doc = new PDFDocument();
    doc.markdown(
      "# H1\n\nText with **bold**, _italic_, `code` and a [link](https://x.io).\n\n- a\n- b\n\n> quote\n\n```\ncode\n```\n\n| x | y |\n|---|---|\n| 1 | 2 |",
    );
    const bytes = await doc.render();
    expect(decode(bytes.subarray(0, 8))).toContain("%PDF-1.");
    expect(doc.y).toBeGreaterThan(0);
  });

  it("advances the cursor as content flows", () => {
    const doc = new PDFDocument();
    const before = doc.y;
    doc.markdown("# Heading\n\nA paragraph.");
    expect(doc.y).toBeGreaterThan(before);
  });

  it("emits a Link annotation for markdown links", async () => {
    const doc = new PDFDocument();
    doc.markdown("[docs](https://example.com)");
    const bytes = decode(await doc.render());
    expect(bytes).toContain("/Link");
    expect(bytes).toContain("https://example.com");
  });

  it("drops unsafe link schemes but keeps the text", async () => {
    const doc = new PDFDocument();
    doc.markdown("[click](javascript:alert(1))");
    const bytes = decode(await doc.render());
    expect(bytes).not.toContain("javascript");
  });

  it("uses resolveImage for a standalone image paragraph", async () => {
    const png = await makePng(4, 4, 2, [10, 20, 30]);
    let asked: string | undefined;
    const doc = new PDFDocument();
    doc.markdown("![logo](logo.png)", {
      resolveImage: (src) => {
        asked = src;
        return png;
      },
    });
    const bytes = decode(await doc.render());
    expect(asked).toBe("logo.png");
    expect(bytes).toContain("/Image");
  });

  it("falls back to alt text when no resolver is given", async () => {
    const doc = new PDFDocument();
    doc.markdown("![the alt text](logo.png)");
    const bytes = decode(await doc.render());
    // No image XObject, but the document still renders.
    expect(bytes).toContain("%PDF-1.");
    expect(bytes).not.toContain("/Subtype /Image");
  });
});

describe("parseMarkdown on hostile input", () => {
  // Markdown is often someone else's text. Each of these lines once cost
  // seconds, because an expression or a search started over for every
  // character: cubic for the first group (4 s at 2,000 blanks), quadratic for
  // the second (0.5 to 1.4 s at 20,000 characters). Read once, each takes a
  // few milliseconds at most; the budget only has to tell the two apart.
  const BUDGET_MS = 250;
  const cubic = 2000;
  const quadratic = 20_000;
  // Runs of 280, 279, … 1 backticks: none finds a later run of its own length.
  const shrinkingTicks = (longest: number): string =>
    Array.from({ length: longest }, (_, k) => "`".repeat(longest - k)).join("x");
  const hostile: [string, string][] = [
    ["heading, tabs before the last word", "# a" + "\t".repeat(cubic) + "b"],
    ["heading, spaces before the last word", "# a" + " ".repeat(cubic) + "b"],
    ["heading, a closing run that does not close", "# a " + "#".repeat(quadratic) + "b"],
    ["fence, blanks before a backtick", "```" + " ".repeat(quadratic) + "`"],
    ["tilde fence, backtick in the info", "~".repeat(quadratic) + "`"],
    ["list item holding a line separator", "-" + " ".repeat(quadratic) + "x\u2028y"],
    ["table delimiter, leading blanks", "a|b\n" + " ".repeat(quadratic) + "x"],
    ["table delimiter, blanks after the dash", "a|b\n-" + " ".repeat(quadratic) + "x"],
    ["underscores that never close", "_a".repeat(quadratic / 2)],
    ["brackets that never close", "[".repeat(quadratic)],
    ["images that never open", "![".repeat(quadratic / 2)],
    ["labels without a destination", "[".repeat(quadratic / 2) + "x" + "](".repeat(quadratic / 2)],
    ["list nested in every item", "- ".repeat(quadratic / 2) + "x"],
    ["quote nested in every quote", ">".repeat(quadratic) + "x"],
    ["link nested in every label", "[".repeat(quadratic / 5) + "a" + "](b)".repeat(quadratic / 5)],
    ["backticks that never close", "`".repeat(quadratic * 2) + "x`"],
    ["backtick runs, each shorter than the last", shrinkingTicks(280)],
  ];
  it.each(hostile)("reads the line once: %s", (_name, source) => {
    const start = performance.now();
    parseMarkdown(source);
    expect(performance.now() - start).toBeLessThan(BUDGET_MS);
  });

  it("renders such a document", async () => {
    const doc = new PDFDocument();
    for (const [, source] of hostile) doc.markdown(source);
    expect((await doc.render()).length).toBeGreaterThan(0);
  });

  it("keeps the code span grammar", () => {
    const code = (text: string): MdRun => ({ text, code: true });
    expect(parseInline("`a`")).toEqual([code("a")]);
    expect(parseInline("``a`b``")).toEqual([code("a`b")]);
    expect(parseInline("a ` b")).toEqual([{ text: "a ` b" }]);
    expect(parseInline("```")).toEqual([{ text: "```" }]);
    // A run with no later run of its length opens with as many of its last
    // backticks as a later run can match; the ones before stay text.
    expect(parseInline("```x`")).toEqual([{ text: "``" }, code("x")]);
    expect(parseInline("```x``y`")).toEqual([{ text: "`" }, code("x"), { text: "y`" }]);
    expect(parseInline("`a``")).toEqual([code("a"), { text: "`" }]);
    expect(parseInline("``a`b`c")).toEqual([{ text: "`" }, code("a"), { text: "b`c" }]);
    // An escaped backtick is text, and the run goes on after it.
    expect(parseInline("\\``a`")).toEqual([{ text: "`" }, code("a")]);
  });

  it("keeps the heading grammar", () => {
    const heading = (source: string): [number, string] | null => {
      const b = parseMarkdown(source)[0]!;
      return b.type === "heading" ? [b.level, b.inline.map((r) => r.text).join("")] : null;
    };
    expect(heading("# Title")).toEqual([1, "Title"]);
    expect(heading("   ###   Title   ")).toEqual([3, "Title"]);
    expect(heading("## Title ##")).toEqual([2, "Title"]);
    expect(heading("## Title ##   ")).toEqual([2, "Title"]);
    expect(heading("# a # #")).toEqual([1, "a #"]);
    expect(heading("# C#")).toEqual([1, "C"]);
    expect(heading("#\tTabbed")).toEqual([1, "Tabbed"]);
    expect(heading("#")).toEqual([1, ""]);
    expect(heading("###### ")).toEqual([6, ""]);
    expect(heading("# ###")).toEqual([1, ""]);
    expect(heading("#######")).toEqual([6, ""]);
    expect(heading("#hashtag")).toBeNull();
    expect(heading("####### seven")).toBeNull();
    expect(heading("    # indented")).toBeNull();
    expect(heading("# one\u2028two")).toBeNull();
  });

  it("keeps thematic breaks, fences, list items and table delimiters", () => {
    const types = (source: string): string[] => parseMarkdown(source).map((b) => b.type);
    expect(types("---")).toEqual(["hr"]);
    expect(types("   * * *  ")).toEqual(["hr"]);
    expect(types("_ _ _ _")).toEqual(["hr"]);
    expect(types("    ---")).toEqual(["paragraph"]);
    expect(types("--")).toEqual(["paragraph"]);
    expect(types("-\t-\t-")).toEqual(["list"]);
    expect(types("~~~~ js\ncode\n~~~~~  ")).toEqual(["code"]);
    expect(types("```\ncode\n~~~\n```\ntext")).toEqual(["code", "paragraph"]);
    expect(types("``` a`b")).toEqual(["paragraph"]);
    expect(types("1.  item\n2.  item")).toEqual(["list"]);
    expect(types("a|b\n-|-\n1|2")).toEqual(["table"]);
    expect(types("a|b\n | :-: | --: | \n1|2")).toEqual(["table"]);
    expect(types("a|b\n-||\n1|2")).toEqual(["paragraph"]);
    expect(types("a|b\n||\n1|2")).toEqual(["paragraph"]);
    expect(types("a|b\n- -|-\n1|2")).toEqual(["paragraph", "list"]);
  });

  it("keeps links and emphasis next to openers that lead nowhere", () => {
    const runs = (source: string): unknown[] => parseInline(source);
    expect(runs("[a [b](x) c](")).toEqual([
      { text: "[a " },
      { text: "b", link: "x" },
      { text: " c](" },
    ]);
    expect(runs("[a](b [c](d)")).toEqual([{ text: "a", link: "b" }]);
    expect(runs("\\[a](b) [c](d)")).toEqual([{ text: "[a](b) " }, { text: "c", link: "d" }]);
    expect(runs("**a _b_ c")).toEqual([
      { text: "**a " },
      { text: "b", italic: true },
      { text: " c" },
    ]);
    expect(runs("_a_b _c_")).toEqual([{ text: "a_b _c", italic: true }]);
    expect(runs("__a _b_")).toEqual([{ text: "_" }, { text: "a _b", italic: true }]);
  });

  it("stops nesting at 100 levels and keeps the rest as text", () => {
    const depthOf = (blocks: MdBlock[]): number => {
      const b = blocks[0]!;
      if (b.type === "blockquote") return 1 + depthOf(b.blocks);
      if (b.type === "list") return 1 + depthOf(b.items[0]!);
      return 0;
    };
    const text = (blocks: MdBlock[]): string => {
      const b = blocks[0]!;
      if (b.type === "blockquote") return text(b.blocks);
      if (b.type === "list") return text(b.items[0]!);
      return b.type === "paragraph" ? b.inline.map((r) => r.text).join("") : "";
    };
    expect(depthOf(parseMarkdown("> ".repeat(100) + "x"))).toBe(100);
    expect(text(parseMarkdown("> ".repeat(100) + "x"))).toBe("x");
    expect(depthOf(parseMarkdown("> ".repeat(150) + "x"))).toBe(101);
    expect(text(parseMarkdown("> ".repeat(150) + "x"))).toBe("> ".repeat(49) + "x");
    expect(depthOf(parseMarkdown("- ".repeat(150) + "x"))).toBe(101);
    expect(text(parseMarkdown("- ".repeat(150) + "x"))).toBe("- ".repeat(49) + "x");

    const links = (n: number): MdRun[] => parseInline("[".repeat(n) + "x" + "](u)".repeat(n));
    expect(links(100)).toEqual([{ text: "x", link: "u" }]);
    expect(links(150)).toEqual([{ text: "[".repeat(49) + "x" + "](u)".repeat(49), link: "u" }]);
  });
});
