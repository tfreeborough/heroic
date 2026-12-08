/**
 * The glyph look's pieces for BITS (docs/design/desk-ascii-scripts.md),
 * shared by the Beats template and the card layer every other template
 * draws an edit's cards with (so the editor's preview shows the builds too).
 */
import type { BuildShow } from "@heroic/ascii-build/remotion";
import type { Playable, PlacedWord } from "@heroic/voiceover";
import { loadFont } from "@remotion/google-fonts/JetBrainsMono";

const { fontFamily } = loadFont("normal", { weights: ["400", "700", "800"], subsets: ["latin"] });
/** The glyphs' font. */
export const GLYPH_FAMILY = `"${fontFamily}", ui-monospace, monospace`;

/** A word as said, for matching a pulled word: lower case, letters and digits only. */
const bare = (w: string) => w.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "");

/**
 * An edit's build cards as the glyph layer takes them, each pulled word
 * timed to when it's said in that card (seconds from the card's start).
 * `words` are in video time; `startFrom` is the edit's second at video 0.
 */
export const buildShows = (seq: Playable | null, words: PlacedWord[], startFrom: number): BuildShow[] =>
  (seq?.overlay?.cards ?? []).flatMap((c) => {
    if (c.kind !== "build" || !c.src) return [];
    const pulls = (c.pulled ?? []).flatMap((want) => {
      const w = words.find((x) => x.start + startFrom >= c.at && x.start + startFrom < c.at + c.seconds && bare(x.text) === bare(want));
      return w ? [{ word: w.text.replace(/[^\p{L}\p{N}'’-]/gu, ""), at: w.start + startFrom - c.at }] : [];
    });
    // A Desk picture's depth map sits beside it (apps/desk/lib/depth.ts); one that isn't there just loads as none.
    const depth = c.src.startsWith("cards/") ? c.src.replace(/\.(png|jpe?g|webp)$/i, ".depth.png") : undefined;
    return [{ id: c.id, src: c.src, ...(depth ? { depth } : {}), seed: c.seed ?? 1, at: c.at, seconds: c.seconds, ...(pulls.length ? { pulls } : {}) }];
  });

/**
 * Where the terminal line sits on a wide or square frame, as shares of its
 * height. A video player draws its track bar, volume and buttons over the
 * bottom tenth or so whenever the mouse moves, so the line stands clear above
 * that (`foot`) and the pictures stop above the line (`band`).
 */
const TERMINAL = { foot: 0.12, band: 0.22 } as const;

/**
 * The terminal line's place in a frame, for every template that draws one.
 * Vertical (TikTok, Shorts): above the platforms' bottom quarter (their
 * caption, description and buttons) and clear of the rail down the right.
 * `band` is the height at the foot the pictures keep out of (0 when tall:
 * a tall frame lays its picture out itself); `floor` is the soft dark
 * gradient that goes behind the line, fading to `colour`.
 */
export const terminalLine = (tall: boolean, width: number, height: number) => {
  if (tall) return { size: Math.round(width * 0.042), left: Math.round(width * 0.07), width: Math.round(width * 0.74), bottom: Math.round(height * 0.27), band: 0, floor: (_colour: string) => "none" };
  return {
    size: Math.round(Math.min(width, height) * 0.036),
    left: Math.round(width * 0.09),
    width: Math.round(width * 0.82),
    bottom: Math.round(height * TERMINAL.foot),
    band: Math.round(height * TERMINAL.band),
    // Full strength by the line's lower half, and held to the frame's edge.
    floor: (colour: string) => `linear-gradient(180deg, transparent ${Math.round(100 - TERMINAL.band * 125)}%, ${colour} ${Math.round(100 - TERMINAL.foot * 50)}%, ${colour} 100%)`,
  };
};
