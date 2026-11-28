import { describe, expect, test } from "bun:test";
import { bankIdOf, bankSrc, clipOf } from "./sequence";

describe("a clip from the footage bank", () => {
  test("is stored as a reference to the asset, nothing else", () => {
    const c = clipOf(bankSrc("mwt3fbk2ab"), { seconds: 38.6, width: 2560, height: 1440 });
    expect(c.src).toBe("bank:mwt3fbk2ab");
    expect(bankIdOf(c.src)).toBe("mwt3fbk2ab");
    expect(c.sourceSeconds).toBe(38.6);
  });
  test("a recording in a game's footage folder isn't one", () => {
    expect(bankIdOf("footage/brawl.mp4")).toBeUndefined();
    expect(bankIdOf("bank:../../etc")).toBeUndefined();
    expect(bankIdOf("https://example.com/bank:abc")).toBeUndefined();
  });
});
