import { describe, expect, test } from "bun:test";
import { addStillAt, addStills, articleBlocks, articleStills, beatSpans, setStill, stillClock, stillLine, stillTime, stillTries } from "./scripts";

// Shaped like the "Is this AI slop?" article (12-06): a quiz at the top the words can't carry, headings, a Sources list.
const BODY = `Here are four pieces of art, and I want you to tell me which one is AI.

Now let's try something a bit more difficult, an in-game model.

## Does this game contain AI?

For the past few months I've been seeing the same conversations.

- one
- two

## Sources

- [A study](https://example.com/study)`;

describe("a still's time", () => {
  test("reads m:ss, seconds and h:mm:ss, to a tenth", () => {
    expect(stillTime("1:23.5")).toBe(83.5);
    expect(stillTime("83.46")).toBe(83.5);
    expect(stillTime("0:07")).toBe(7);
    expect(stillTime("1:02:03")).toBe(3723);
  });
  test("refuses what isn't a time", () => {
    for (const bad of ["", "abc", "1:", ":5", "1:2:3:4", "-3"]) expect(stillTime(bad)).toBeUndefined();
  });
  test("writes it as YouTube counts it, and reads its own writing back", () => {
    expect(stillClock(7)).toBe("0:07");
    expect(stillClock(83.5)).toBe("1:23.5");
    expect(stillClock(725)).toBe("12:05");
    for (const t of [0, 7, 59.9, 60, 83.5, 3723.4]) expect(stillTime(stillClock(t))).toBe(t);
  });
});

describe("stills in the article", () => {
  test("a line of its own is a still; a picture of another kind or one inside a sentence isn't", () => {
    const body = ["Words.", "", "![Four paintings, A to D](video:0:07)", "", "![a glyph](./1.jpg)", "", "See ![x](video:0:09) here.", "", "  ![](video:95.5)  "].join("\n");
    expect(articleStills(body)).toEqual([
      { line: 2, alt: "Four paintings, A to D", at: 7 },
      { line: 8, alt: "", at: 95.5 },
    ]);
  });
  test("its words can't break the line", () => {
    expect(stillLine("a [b]\nc", 7)).toBe("![a b c](video:0:07)");
  });
  test("changing one leaves the rest of the article alone", () => {
    const body = addStills(BODY, [{ after: 1, alt: "Four paintings", at: 7 }]);
    const line = articleStills(body)[0]!.line;
    const moved = setStill(body, line, { at: 8.5 });
    expect(articleStills(moved)).toEqual([{ line, alt: "Four paintings", at: 8.5 }]);
    expect(moved.replace("![Four paintings](video:0:08.5)", "![Four paintings](video:0:07)")).toBe(body);
    expect(setStill(body, line, null)).toBe(BODY);
    expect(setStill(body, 0, { at: 3 })).toBe(body);
  });
});

describe("where a still goes", () => {
  test("blocks are what sits between blank lines, and stop at the Sources", () => {
    const blocks = articleBlocks(BODY);
    expect(blocks.map((b) => b.text.split("\n")[0])).toEqual([
      "Here are four pieces of art, and I want you to tell me which one is AI.",
      "Now let's try something a bit more difficult, an in-game model.",
      "## Does this game contain AI?",
      "For the past few months I've been seeing the same conversations.",
      "- one",
    ]);
    expect(blocks[4]!.text).toBe("- one\n- two");
  });
  test("each goes after its block on a line of its own, earliest first when two share one", () => {
    const body = addStills(BODY, [
      { after: 2, alt: "Models", at: 20 },
      { after: 1, alt: "Later", at: 9 },
      { after: 1, alt: "Paintings", at: 7 },
    ]);
    const lines = body.split("\n");
    expect(lines.slice(0, 9)).toEqual([
      "Here are four pieces of art, and I want you to tell me which one is AI.",
      "",
      "![Paintings](video:0:07)",
      "",
      "![Later](video:0:09)",
      "",
      "Now let's try something a bit more difficult, an in-game model.",
      "",
      "![Models](video:0:20)",
    ]);
    expect(body).not.toMatch(/\n{3,}/);
    // The words are untouched.
    expect(lines.filter((l) => !l.startsWith("![")).join("\n").replace(/\n{3,}/g, "\n\n")).toBe(BODY);
  });
  test("before everything, and never under the Sources", () => {
    expect(addStills(BODY, [{ after: 0, alt: "Top", at: 1 }]).startsWith("![Top](video:0:01)\n\nHere are")).toBe(true);
    const end = addStills(BODY, [{ after: 99, alt: "End", at: 5 }]);
    expect(end.indexOf("![End]")).toBeGreaterThan(end.indexOf("- two"));
    expect(end.indexOf("![End]")).toBeLessThan(end.indexOf("## Sources"));
  });
  test("by the cursor: after the paragraph it's in, never through the middle of one", () => {
    const mid = BODY.indexOf("pieces of art");
    expect(addStillAt(BODY, mid, "", 7).split("\n").slice(0, 3)).toEqual(["Here are four pieces of art, and I want you to tell me which one is AI.", "", "![](video:0:07)"]);
    const inList = BODY.indexOf("- one") + 2;
    const out = addStillAt(BODY, inList, "", 7);
    expect(out).toContain("- one\n- two\n\n![](video:0:07)\n\n## Sources");
    // A cursor that was never in the article (or is down in the Sources): on the end, above them.
    expect(addStillAt(BODY, BODY.length, "", 7)).toContain("- two\n\n![](video:0:07)\n\n## Sources");
  });
});

describe("where a beat is in the video", () => {
  const audio = [
    {
      clips: [
        { at: 0, start: 0.48, end: 11.845, beat: "a" },
        { at: 11.665, start: 0.38, end: 10.375, beat: "b" },
        { at: 30, start: 2, end: 4, beat: "b" },
        { at: 40, start: 0, end: 5 },
      ],
    },
  ];
  test("from its voice clips, first to last, moved along by the template's opening", () => {
    const spans = beatSpans(audio);
    expect(spans.get("a")!.start).toBe(0);
    expect(spans.get("a")!.end).toBeCloseTo(11.365);
    expect(spans.get("b")).toEqual({ start: 11.665, end: 32 });
    expect(spans.size).toBe(2);
    expect(beatSpans(audio, 4.5).get("a")!.start).toBe(4.5);
  });
  test("the moments to look at keep clear of the cuts at either end, eight at most", () => {
    const tries = stillTries({ start: 0, end: 11.4 });
    expect(tries.length).toBeGreaterThan(3);
    expect(tries.length).toBeLessThanOrEqual(8);
    expect(tries[0]).toBeGreaterThanOrEqual(0.8);
    expect(tries.at(-1)!).toBeLessThanOrEqual(11);
    expect([...tries].sort((a, b) => a - b)).toEqual(tries);
    expect(stillTries({ start: 100, end: 400 }).length).toBe(8);
    expect(stillTries({ start: 5, end: 5 })).toEqual([5]);
    expect(stillTries({ start: 5, end: 6 }).every((t) => t > 5 && t < 6)).toBe(true);
  });
});
