/**
 * Forgiving search for a picker: what you typed against a handful of
 * weighted fields (a name, its tags, a description), each word of it
 * allowed to be a start of a word, a slip of the fingers, or the word with
 * letters missing. Pure, and quick enough to run on every key over a few
 * hundred things. Used by the editor's footage picker
 * (docs/design/desk-assets.md § Finding footage from the editor).
 */

/** Something to match against, and how much a match in it counts (a name more than a description). */
export type Field = [text: string, weight: number];
/** Fields made ready to search: build once per thing, score on every key. */
export type Prepared = { text: string; words: string[]; weight: number }[];

/** Lower case, accents off. */
const plain = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
const wordsOf = (s: string): string[] => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

export const prepare = (fields: Field[]): Prepared => fields.filter(([text, weight]) => text.trim() && weight > 0).map(([text, weight]) => ({ text: plain(text), words: [...new Set(wordsOf(text))], weight }));

/** Slips between two words (a wrong, missing, extra or swapped letter each count one), given up on past `most`. */
export const slips = (a: string, b: string, most: number): number => {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2]! + 1);
      row.push(d);
      least = Math.min(least, d);
    }
    if (least > most) return most + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length]!;
};

/** `term`'s letters all in `word`, in order, starting on its first ("bdwl" in "bidewell"). */
const within = (term: string, word: string): boolean => {
  if (term[0] !== word[0]) return false;
  let i = 0;
  for (const ch of word) if (ch === term[i]) i++;
  return i === term.length;
};

/** How well one typed word lands in one field's words, 0–1. */
const lands = (term: string, f: Prepared[number]): number => {
  let best = 0;
  // A slip or two is forgiven once the word is long enough that it can't be chance.
  const most = term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0;
  for (const w of f.words) {
    if (w === term) return 1;
    if (w.startsWith(term)) best = Math.max(best, 0.9);
    else if (best < 0.5 && most && w.length >= term.length - most) {
      // Against the start of the word as well as all of it, so a slip in a half-typed word still finds it.
      const heads = [w, w.slice(0, term.length), w.slice(0, term.length + 1), w.slice(0, term.length - 1)];
      if (heads.some((h) => slips(term, h, most) <= most)) best = Math.max(best, 0.5);
    }
    if (best < 0.3 && term.length >= 3 && w.length <= term.length * 2.5 && within(term, w)) best = 0.3;
  }
  // Inside a word, or across two ("in the sand").
  if (best < 0.7 && f.text.includes(term)) best = 0.7;
  return best;
};

/**
 * How well `q` matches, 0 when it doesn't. Every word typed has to land
 * somewhere; each counts for its best field. The whole phrase found as
 * typed in a field is worth a little more.
 */
export const fuzzyScore = (q: string, fields: Prepared): number => {
  const terms = wordsOf(q);
  if (!terms.length) return 0;
  let total = 0;
  for (const t of terms) {
    let best = 0;
    for (const f of fields) best = Math.max(best, lands(t, f) * f.weight);
    if (!best) return 0;
    total += best;
  }
  const phrase = terms.join(" ");
  if (terms.length > 1) for (const f of fields) if (f.text.replace(/[^a-z0-9]+/g, " ").includes(phrase)) total += f.weight * 0.5;
  return total / terms.length;
};
