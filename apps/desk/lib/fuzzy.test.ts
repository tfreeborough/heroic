import { describe, expect, test } from "bun:test";
import { fuzzyScore, prepare, slips } from "./fuzzy";

const corridor = prepare([
  ["Bidewell corridor walk with torch", 4],
  ["Bidewell horror, corridor, first person, dark", 3],
  ["The player walks down a narrow stone corridor by torchlight, and a door slams somewhere behind them.", 2],
]);
const arena = prepare([
  ["Trident duel in the pit", 4],
  ["Blood in the Sand gameplay, trident, 1v1", 3],
  ["Two fighters circle each other. One lands a trident strike and the crowd roars.", 2],
]);
const score = (q: string, f = corridor) => fuzzyScore(q, f);

describe("slips", () => {
  test("counts a wrong, missing, extra or swapped letter as one each", () => {
    expect(slips("corridor", "corridor", 2)).toBe(0);
    expect(slips("coridor", "corridor", 2)).toBe(1);
    expect(slips("corriodr", "corridor", 2)).toBe(1);
    expect(slips("korridoor", "corridor", 2)).toBe(2);
  });
  test("gives up past the most allowed", () => {
    expect(slips("trident", "corridor", 2)).toBeGreaterThan(2);
  });
});

describe("fuzzyScore", () => {
  test("finds a word by its start, anywhere it's written", () => {
    expect(score("bide")).toBeGreaterThan(0);
    expect(score("torchl")).toBeGreaterThan(0);
    expect(score("first person")).toBeGreaterThan(0);
  });
  test("forgives a slip of the fingers", () => {
    expect(score("bidwell")).toBeGreaterThan(0);
    expect(score("coridor")).toBeGreaterThan(0);
    expect(score("tridnet", arena)).toBeGreaterThan(0);
  });
  test("forgives a slip in a word that's only half typed", () => {
    expect(score("bidwe")).toBeGreaterThan(0);
  });
  test("finds a word with letters left out", () => {
    expect(score("bdwl")).toBeGreaterThan(0);
  });
  test("every word typed has to land", () => {
    expect(score("bidewell trident")).toBe(0);
    expect(score("corridor torch")).toBeGreaterThan(0);
  });
  test("doesn't find what isn't there", () => {
    expect(score("trident")).toBe(0);
    expect(score("xyz")).toBe(0);
    expect(score("")).toBe(0);
    // Too short to forgive a slip in: "pat" isn't "pit".
    expect(score("pat", arena)).toBe(0);
  });
  test("a name counts for more than a description", () => {
    const inName = prepare([["Door slam", 4], ["A corridor.", 2]]);
    const inWords = prepare([["Corridor walk", 4], ["A door slams.", 2]]);
    expect(fuzzyScore("door", inName)).toBeGreaterThan(fuzzyScore("door", inWords));
  });
  test("the word itself beats a slip, and a slip beats missing letters", () => {
    expect(score("corridor")).toBeGreaterThan(score("coridor"));
    expect(score("coridor")).toBeGreaterThan(score("crrdr"));
  });
  test("the phrase as typed counts for more than its words apart", () => {
    const apart = prepare([["Sand castle, then blood", 4]]);
    const together = prepare([["Blood in the Sand", 4]]);
    expect(fuzzyScore("blood in the sand", together)).toBeGreaterThan(fuzzyScore("blood sand", apart));
  });
  test("accents and case don't matter", () => {
    expect(fuzzyScore("cafe", prepare([["Café at NIGHT", 4]]))).toBeGreaterThan(0);
  });
});
