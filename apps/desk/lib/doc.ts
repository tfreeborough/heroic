/**
 * A script that comes from a Google Doc (docs/design/desk-docs.md): the
 * Doc arrives as markdown (rclone's export), so its headings, bold and
 * lists survive. Headings are the author's sections: never read aloud,
 * usually a chapter. This is the pure half (the page imports it too); the
 * Drive side is scriptDocs.ts.
 */

/** Which Doc a script came from, and when it was last pulled. */
export type ScriptDoc = {
  /** The Drive file id. */
  id: string;
  /** Its name in Drive. */
  name: string;
  /** When the Desk last pulled it. */
  pulledAt: string;
  /** How new the pulled words are: the moment they were read from Google (older scripts: Drive's modified time for the version pulled). An edit in Drive later than this is "edited since". */
  modified: string;
  /** The one tab of the Doc the script is (a Doc often holds a version per tab). None = the whole Doc, every tab one after another. */
  tab?: { id: string; name: string };
};

/** A tab of a Doc (the list down the left of the page in Docs). `depth` above 0 = a tab inside another. */
export type DocTab = { id: string; name: string; depth: number };

/** Where a script's Doc opens in Docs: on its tab, when it has one. */
export const docUrl = (doc: { id: string; tab?: { id: string } }): string => `https://docs.google.com/document/d/${doc.id}/edit${doc.tab ? `?tab=${encodeURIComponent(doc.tab.id)}` : ""}`;

/**
 * A Doc named by its link, as copied from the browser's address bar (or by
 * its bare id): the id, and the tab when the link is on one. Nothing when
 * the text isn't a Doc's link, so the picker's search box can take either.
 */
export const docLink = (text: string): { id: string; tab?: string } | undefined => {
  const t = text.trim();
  const m = /docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(t);
  const id = m?.[1] ?? (/^[\w-]{25,}$/.test(t) ? t : undefined);
  if (!id) return undefined;
  const tab = m ? /[?&#]tab=(t\.[\w-]+)/.exec(t)?.[1] : undefined;
  return { id, ...(tab ? { tab } : {}) };
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeHtml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? whole;
    const code = e[1]!.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** A Doc's name, read from its own page (…/edit): the listing has it too, but the page answers when Drive's listing is slow, and for a Doc that isn't in the scripts folders. */
export const docPageName = (page: string): string | undefined => {
  const og = /<meta property="og:title" content="([^"]*)"/.exec(page)?.[1];
  const title = og ?? /<title>([^<]*)<\/title>/.exec(page)?.[1]?.replace(/\s+-\s+Google Docs\s*$/, "");
  return (title ? unescapeHtml(title).trim() : "") || undefined;
};

/** A JSON string's inside, read (the page writes an apostrophe as a unicode escape). */
const unquote = (s: string): string => {
  try {
    return JSON.parse(`"${s}"`) as string;
  } catch {
    return s;
  }
};

/**
 * A Doc's tabs, in the order Docs shows them, read from the Doc's own page
 * (…/edit): Drive's exports don't name the tabs, and the Docs API (which
 * would) isn't switched on for rclone's shared login. The page carries the
 * Doc as a list of commands: one names the first tab (always t.0), one adds
 * each tab after it with its id, its name and where it sits. A Doc that
 * never had a second tab has neither, and the answer is no tabs at all.
 *
 * This is Google's own format, not a promise: if it changes, this finds
 * nothing and the picker pulls the whole Doc, as it did before tabs.
 */
export const docTabs = (page: string): DocTab[] => {
  const added = [...page.matchAll(/\{"ty":"ac","d":\["(t\.[\w-]+)",\[\d+,"((?:[^"\\]|\\.)*)"\],\[([\d,\s]*)\]/g)].map((m) => ({
    id: m[1]!,
    name: unquote(m[2]!),
    at: m[3]!.split(",").filter((n) => n.trim()).map(Number),
  }));
  if (!added.length) return [];
  const first = /\{"ty":"mkch","d":\[\[\d+,"((?:[^"\\]|\\.)*)"\]\]\}/.exec(page);
  const all = [{ id: "t.0", name: first ? unquote(first[1]!) : "Tab 1", at: [0] }, ...added];
  // By where each sits: [1] before [2], and (a tab inside another) [1, 0] straight after [1].
  const byPlace = (a: number[], b: number[]): number => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return a.length - b.length;
  };
  const seen = new Set<string>();
  return all
    .filter((t) => !seen.has(t.id) && seen.add(t.id))
    .sort((a, b) => byPlace(a.at, b.at))
    .map((t) => ({ id: t.id, name: t.name.trim() || "Untitled tab", depth: Math.max(0, t.at.length - 1) }));
};

/** A Doc in the scripts folder, for the picker. `path` is within its folder; `folder` is set when that's one of the extra folders (drive.scriptsAlso), not the main one. */
export type DocEntry = { id: string; name: string; path: string; modified: string; folder?: { id: string; name: string } };

const HEADING = /^\s{0,3}#{1,6}\s+/;
/** A quoted line: Tom's own notes (his Sources list is one). */
const QUOTE = /^\s{0,3}>/;
/** A section of notes, not script, by its heading. */
const NOTES = /^(sources?|references?|links|notes?)\b/i;

/** A line that's a markdown heading. */
export const isHeading = (line: string): boolean => HEADING.test(line);

/**
 * Which lines aren't read aloud: headings, quoted lines (>), and
 * everything in a section headed Sources, References, Links or Notes
 * until the next heading. True = not said.
 */
export const unsaidLines = (md: string): boolean[] => {
  let notes = false;
  return md.split("\n").map((l) => {
    if (isHeading(l)) {
      notes = NOTES.test(stripMarks(l.replace(HEADING, "")).trim());
      return true;
    }
    return notes || QUOTE.test(l);
  });
};

/**
 * The author's own notes: every line in a section headed Sources,
 * References, Links or Notes, and every quoted (>) line, with the bullet or
 * quote mark off. The article's Sources list is built from these.
 */
export const sourceNotes = (md: string): string[] => {
  const unsaid = unsaidLines(md);
  return md
    .split("\n")
    .filter((l, i) => unsaid[i] && !isHeading(l))
    .map((l) => l.replace(/^\s{0,3}>\s?/, "").replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
};

/**
 * Google's markdown, tidied: images and their base64 tails gone, the
 * backslash escapes undone (Docs escapes every . - ! $ it thinks might be
 * markdown), no more than one blank line in a row, no trailing spaces.
 */
export const cleanDocMarkdown = (md: string): string =>
  md
    .replace(/\r\n?/g, "\n")
    // Reference-style images: the use and the definition (a data: URL that can run to megabytes).
    .replace(/^\[[^\]\n]+\]:\s*<?data:[^\n]*$/gm, "")
    .replace(/!\[[^\]\n]*\](\[[^\]\n]*\]|\([^)\n]*\))/g, "")
    // Any escaped ASCII punctuation (CommonMark's set): Docs escapes more than you'd think, \$300 included.
    .replace(/\\([!-/:-@[-`{-~])/g, "$1")
    // Older Docs mark a section with a line that's all bold rather than a heading style: short, and not a sentence
    // that ends in a stop (a bold line that's said for emphasis does). A question counts, titles often are.
    .replace(/^[ \t]*\*\*([^*\n]+?)\*\*[ \t]*$/gm, (line, t: string) => (t.trim().split(/\s+/).length <= 12 && !/[.!…]$/.test(t.trim()) ? `## ${t.trim()}` : line))
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Emphasis and link marks off a line: what's actually said. */
export const stripMarks = (line: string): string =>
  line
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1")
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a: string | undefined, b: string | undefined) => a ?? b ?? "")
    .replace(/(^|[\s(])\*(?!\s)(.+?)(?<!\s)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/(^|[\s(])_(?!\s)(.+?)(?<!\s)_(?=[\s).,;:!?]|$)/g, "$1$2");

/** The script as it's read aloud: no headings or notes, no marks, no bullets. Line breaks stay where they were. */
export const spokenText = (md: string): string => {
  const unsaid = unsaidLines(md);
  return md
    .split("\n")
    .map((l, i) => (unsaid[i] ? "" : stripMarks(l.replace(/^\s*[-*+]\s+/, ""))))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

/** What the rewrite reads: the script with its headings (for the shape) but none of Tom's notes. */
export const forRewrite = (md: string): string => {
  const unsaid = unsaidLines(md);
  return md
    .split("\n")
    .filter((l, i) => !unsaid[i] || isHeading(l))
    .join("\n")
    // A notes section's own heading goes too.
    .replace(/^\s{0,3}#{1,6}\s+\W*(sources?|references?|links|notes?)\b.*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

/** The author's headings, each with the start of what's said after it (for the picture plan's chapters). */
export const docHeadings = (md: string): { heading: string; before: string }[] => {
  const lines = md.split("\n");
  const unsaid = unsaidLines(md);
  const out: { heading: string; before: string }[] = [];
  lines.forEach((l, i) => {
    if (!isHeading(l)) return;
    const heading = stripMarks(l.replace(HEADING, "")).trim();
    // The first line said after it, before the next heading (a Sources heading has none).
    let next: string | undefined;
    for (let j = i + 1; j < lines.length && !isHeading(lines[j]!); j++) {
      if (!unsaid[j] && lines[j]!.trim()) {
        next = lines[j];
        break;
      }
    }
    if (!heading || !next) return;
    out.push({ heading, before: stripMarks(next).trim().split(/\s+/).slice(0, 14).join(" ") });
  });
  return out;
};

/** A Doc's name without the export's extension. */
export const docTitle = (name: string): string => name.replace(/\.md$/i, "").trim();
