import { expect, test } from "bun:test";
import { type SaidWord, withoutEcho } from "./bank/types";

const said = (text: string): SaidWord[] => text.split(" ").map((w, i) => [w, i, i + 1]);
const text = (words: SaidWord[]) => words.map(([w]) => w).join(" ");
const names = ["Blood in the Sand", "Bidewell"];

test("Whisper saying the subject list back over silence is dropped", () => {
  expect(withoutEcho(said("Blood in the Sand, Bidewell. Blood in the Sand, Bidewell."), names)).toEqual([]);
  expect(text(withoutEcho(said("Blood in the Sand, Bidewell. Blood in the Sand, Bidewell. Thank you."), names))).toBe("Thank you.");
});

test("real speech that names a subject stays", () => {
  const line = "So this is Bidewell, and before that I made Blood in the Sand, Bidewell came later.";
  expect(text(withoutEcho(said(line), names))).toBe(line);
});

test("an echo in the middle of speech goes, the speech around it stays", () => {
  expect(text(withoutEcho(said("Right, here we go. Blood in the Sand, Bidewell. Blood in the Sand, Bidewell. Blood in the Sand, Bidewell. And that's the corridor."), names))).toBe("Right, here we go. And that's the corridor.");
});

test("no known subjects, nothing to drop", () => {
  expect(withoutEcho(said("hello hello"), [])).toHaveLength(2);
});
