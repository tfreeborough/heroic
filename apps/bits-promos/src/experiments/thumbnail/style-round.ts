/**
 * The thumbnail style round (Tom, 11-30: "try with a whole bunch of other
 * styles to see what works... even crayon drawings"). The same thumbnail
 * prompts made in every candidate picture style, then drawn as real
 * thumbnails (ThumbReal: glyphs, words left, picture right), so the styles
 * can be judged where it counts: at feed size.
 *
 * Run from apps/desk so its .env is read (OPENAI_API_KEY):
 *   cd apps/desk && bun ../bits-promos/src/experiments/thumbnail/style-round.ts [--simple] [--redraw] [style ...]
 *
 * `--redraw` draws every thumbnail again from the pictures on disk (after a change to the glyph engine).
 *
 * Round two (Tom: "maybe we need to simplify the concept/shapes somewhat"):
 * `--simple` uses the same three ideas cut down to one thing each, plus a
 * line asking for the fewest, biggest shapes. Its files end in "s" and it
 * writes manifest-simple.json.
 *
 * A picture that's already on disk is kept, so adding a style only makes
 * that style's. Everything lands in the gitignored
 * public/experiments/thumb-mock/styles/ (pics/, out/, manifest.json).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { THUMB_STYLE, pictureStyleText } from "../../../../desk/lib/cards";
import { generateImage } from "../../../../../packages/forge/src/openai";
import type { ThumbRealProps } from "./ThumbReal";

const PUBLIC = join(import.meta.dir, "../../../public");
const DIR = "experiments/thumb-mock/styles";
mkdirSync(join(PUBLIC, DIR, "pics"), { recursive: true });
mkdirSync(join(PUBLIC, DIR, "out"), { recursive: true });

/** Said after every candidate style: the glyphs read brightness only, and grow where the picture is light. */
const COMMON =
  "Black and white only, no colour. The background is pure black and the edges of the picture fall into black: nothing bright touches the border. " +
  "No text, no letters, no numbers, no signature, no border, no frame. One single picture filling the frame: never a collage, grid, panels or a sheet of sketches.";

/** The candidates. `style` is the whole style text (the three the Desk already has come from cards.ts). */
export const STYLES: { id: string; label: string; style: string }[] = [
  { id: "woodcut", label: "Woodcut (the old thumbnails)", style: pictureStyleText("woodcut") },
  { id: "conte", label: "Conté drawing (new scripts)", style: pictureStyleText("conte") },
  { id: "film", label: "Film still", style: pictureStyleText("film") },
  {
    id: "flash",
    label: "Flash photograph",
    style: `A black-and-white press photograph taken at night with a harsh on-camera flash, in the manner of 1940s tabloid crime photography: the subject caught close and blown bright by the flash, hard-edged, the night behind it falling straight to pure black. A real photograph, not an illustration. High contrast, deep blacks, bright whites. ${COMMON}`,
  },
  {
    id: "noir",
    label: "Ink noir, pure black and white",
    style: `A graphic-novel panel inked in pure black and pure white only, with no greys at all and no hatching: stark noir brush and ink, the subject picked out as bold solid white shapes by one hard light, everything unlit left as solid black. Large clean shapes with crisp edges. ${COMMON}`,
  },
  {
    id: "stencil",
    label: "Spray stencil",
    style: `A street-art spray-paint stencil: the subject cut as a single-layer stencil and sprayed in solid white paint on a black wall. Two tones only, white and black, bold simplified shapes with crisp cut edges, the lit parts as solid white islands. No drips, no lettering. ${COMMON}`,
  },
  {
    id: "cutout",
    label: "Paper cut-out",
    style: `A paper cut-out collage: the subject built from a few big pieces of white paper cut with scissors and laid on black paper, in the manner of Henri Matisse's late cut-outs. Flat white shapes with slightly wobbly hand-cut edges, no outlines, no shading, no small pieces, as simple as it can be while still clearly reading as the subject. ${COMMON}`,
  },
  {
    id: "crayon",
    label: "Crayon on black paper",
    style: `A child's wax crayon drawing on black sugar paper: the subject drawn big and bold in thick white and pale wax crayon, filled in with heavy scribbled strokes, wobbly simple shapes, naive and charming, pressed hard so the crayon is bright against the black paper. ${COMMON}`,
  },
  {
    id: "chalk",
    label: "Chalk on a blackboard",
    style: `A chalk drawing on a clean black blackboard: the subject drawn large in thick white chalk, the lit areas filled solid with the flat side of the chalk, bold confident marks, simple shapes, a little chalk dust, nothing else on the board. ${COMMON}`,
  },
  {
    id: "scratch",
    label: "Scratchboard",
    style: `A scratchboard illustration: white lines and solid white areas scratched out of a pure black board with a blade. The lit sides of the subject are scraped to bright solid white with bold strokes that follow the form, the shadows left as untouched black. Bold and graphic, thick marks, no fine hatching. ${COMMON}`,
  },
  {
    id: "clay",
    label: "Clay model",
    style: `A photograph of a small handmade plasticine clay model, as in stop-motion animation: chunky simplified forms with thumbprints, made of pale clay, lit by one hard spotlight against a pure black backdrop. A real photograph of a physical model, big readable shapes. ${COMMON}`,
  },
  {
    id: "lowpoly",
    label: "Low-poly 3D",
    style: `A low-polygon 3D render in the style of a late-1990s video game: the subject built from a few dozen big flat-shaded polygons with hard facets, pale untextured surfaces, lit by one hard light so each facet is a clean flat tone, floating in a pure black void. No textures, no wireframe, no user interface. ${COMMON}`,
  },
  {
    id: "pixel",
    label: "Pixel art",
    style: `Chunky pixel art, as from a 16-bit video game: the subject drawn large with big square pixels in white and two pale greys on a pure black background, bold readable sprite shapes, no dithering, no small details, no user interface, no lettering. ${COMMON}`,
  },
  {
    id: "statue",
    label: "Marble statue",
    style: `A black-and-white photograph of a white marble sculpture of the subject, classical carved stone, lit by one hard spotlight from the side in a pitch-black museum hall, the marble glowing bright against pure black, strong sculpted shadows, smooth simple carved forms. ${COMMON}`,
  },
  {
    id: "poster",
    label: "Flat poster",
    style: `A minimalist mid-century film poster illustration made of a few flat cut shapes: the subject reduced to its simplest bold form in solid white on solid black, hard geometric edges, at most one mid-grey, no outlines, no gradients, no texture, no lettering. Striking and iconic, as simple as possible while still clearly reading. ${COMMON}`,
  },
  {
    id: "brush",
    label: "Brush strokes",
    style: `A bold brush painting in thick white paint on black paper: the subject made of a few broad, loaded, confident brushstrokes, expressive and loose, heavy white marks with dry-brush edges, nothing fussy, large simple gestures. ${COMMON}`,
  },
  // Round two: styles that are simple, solid shapes by nature (round one's lesson: a solid lit form survives as glyphs, an outline doesn't).
  {
    id: "papercraft",
    label: "Papercraft model",
    style: `A photograph of a papercraft model: the subject folded and glued from plain white card, a few large flat folded planes with crisp creases, lit by one hard spotlight against a pure black backdrop so each plane is a clean bright tone. A real photograph of a physical paper model. ${COMMON}`,
  },
  {
    id: "whiterender",
    label: "Matte white 3D",
    style: `A 3D render in plain matte white: the subject as a smooth, simplified, stylised 3D model with rounded forms and no surface detail, every surface the same matte white material, lit by one hard key light against a pure black void, like an untextured character model. ${COMMON}`,
  },
  {
    id: "voxel",
    label: "Voxel blocks",
    style: `Voxel art: the subject built from large chunky cubes, like a blocky 3D video game, a few hundred pale cubes at most, lit by one hard light so the cube faces are clean flat tones, floating in a pure black void. No textures, no user interface. ${COMMON}`,
  },
  {
    id: "puppet",
    label: "Felt puppet",
    style: `A photograph of a hand-made felt and foam puppet, as in a television puppet show: a simple soft character with a big readable expression, made of pale felt, lit by one hard spotlight against a pure black backdrop. Any object in the scene is made of felt and foam too. A real photograph of a physical puppet. ${COMMON}`,
  },
  {
    id: "cartoon",
    label: "1930s cartoon",
    style: `A 1930s rubber-hose cartoon cel in black and white: simple rounded characters and objects, pie-cut eyes, big expressive features, thick confident forms, every shape filled solid white or pale grey on a pure black background. Shapes are filled in, never left as outlines. ${COMMON}`,
  },
  {
    id: "toy",
    label: "Vinyl toy",
    style: `A photograph of a smooth vinyl designer toy: the subject as a simple rounded collectable figure with a big head and very few details, glossy pale plastic, lit by one hard spotlight against a pure black backdrop. A real photograph of a physical toy. ${COMMON}`,
  },
  {
    id: "silhouette",
    label: "White silhouette",
    style: `A single solid white silhouette on pure black: the subject reduced to its outline shape and filled completely with flat white, like a paper shape held against a dark wall, with at most two or three small black cut-ins for the features that matter. No lines, no outlines, no shading: filled shapes only. ${COMMON}`,
  },
  {
    id: "pieces",
    label: "Board-game pieces",
    style: `A photograph of plain wooden board-game pieces painted matte white: people are simple pawn shapes, objects are simple painted blocks, a few pieces only, arranged to play out the scene on a black surface, lit by one hard spotlight against pure black. As abstract as a board game. ${COMMON}`,
  },
  {
    id: "pictogram",
    label: "Pictogram",
    style: `A bold pictogram, as on a road sign or an airport sign: the subject as one simple solid white symbol on black, geometric and rounded, completely filled, with no outlines, no thin lines, no detail and no lettering. Readable at once from far away. ${COMMON}`,
  },
  {
    id: "crayonfill",
    label: "Crayon, coloured in solid",
    style: `A young child's drawing in thick white wax crayon on black paper: very few, very simple shapes, each one coloured in solid white with heavy strokes until no black shows through, a face with dots for eyes, naive and friendly. Shapes are coloured in, never left as outlines. ${COMMON}`,
  },
];

/** Round two's anchors: round one's best, made again from the simple ideas, so the simplifying can be judged on its own. */
const ANCHORS = ["clay", "lowpoly", "flash", "film"];
const ROUND_TWO = ["papercraft", "whiterender", "voxel", "puppet", "cartoon", "toy", "silhouette", "pieces", "pictogram", "crayonfill"];

/** The three ideas cut down to one thing each (the round-one prompts carry a controller, a corridor inside a corridor, a pile of torn pages). */
const SIMPLE: Record<string, string> = {
  "5lj80j7r": "Extreme close-up of one woman's face, eyebrows raised, flat and unimpressed, her chin resting on her hand. Hard light on her face from the left. Nothing else in the picture.",
  croyikp6: "One man seen from behind, walking away through a single open doorway. Hard light from above on his head and shoulders. Nothing else in the picture.",
  vbbw8ltl: "Close on one hand holding a pen, striking a thick line across a single sheet of paper. Hard light from above. Nothing else in the picture.",
};
const SIMPLE_LINE = "Simplify it as far as it will go: the fewest, biggest shapes that still say what it is, no more than four or five shapes in the whole picture. No small parts, no pattern, no texture, no second object.";

/**
 * The prompts: three of the horror script's thumbnail ideas as they stood on
 * 11-30 (a face, a figure in a place, a hand and an object). Kept here, not
 * read from the script: Tom replaced those ideas the same day and a redraw
 * came back empty.
 */
const SCRIPT = "b2a0a866-1b84-472d-bb59-4cf7ca746f93";
type Idea = { id: string; prompt: string; words: string; accent: "red" | "white"; chosen?: string };
const ROUND_ONE: Idea[] = [
  {
    id: "5lj80j7r",
    words: "basically nothing",
    accent: "red" as const,
    prompt:
      "Extreme close-up of a woman's face on the right of the frame, chin resting in one hand, eyebrows raised, flat and unimpressed. Her other hand holds a game controller loosely at the bottom edge, and pale light falls on her face from a screen just out of shot to the left. The left third of the frame is solid black.",
  },
  {
    id: "croyikp6",
    words: "back at the start",
    accent: "red" as const,
    prompt:
      "A long, dim hospital corridor seen from behind a man walking away down it. Through the open doorway at the far end the same man is visible from behind again, walking into the same corridor. Hard light falls from ceiling strip lights onto the floor. The corridor and figure sit on the right of the frame, and the left third is solid black shadow.",
  },
  {
    id: "vbbw8ltl",
    words: "none of them worked",
    accent: "red" as const,
    prompt:
      "Close on a hand gripping a pen, striking a hard line through the last handwritten paragraph on a notebook page, with crumpled torn-out pages piled beneath it. Hard light falls from above on the page and hand, which sit on the right of the frame, and the left third is solid black with nothing in it.",
  },
  // The conté column is the picture the Desk made for each idea (still on disk under the script's cards).
].map((t) => ({ ...t, chosen: `cards/${SCRIPT}/thumb-${t.id}-1.png` }));
const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const simple = flags.includes("--simple");
const ideas: Idea[] = ROUND_ONE.map((t) => (simple ? { ...t, id: `${t.id}s`, prompt: SIMPLE[t.id]!, chosen: undefined } : t));

/** Pictures the earlier like-for-like round already made (same prompts, same THUMB_STYLE), so they aren't paid for twice. */
const already = (style: string, idea: (typeof ideas)[number]): string | undefined => {
  const src = style === "conte" ? idea.chosen : style === "woodcut" || style === "film" ? `cards/thumb-style-test/${idea.id}-${style}-1.png` : undefined;
  return src && existsSync(join(PUBLIC, src)) ? src : undefined;
};

const key = process.env.OPENAI_API_KEY;
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const styles = STYLES.filter((s) => (only.length ? only.includes(s.id) : simple ? [...ANCHORS, ...ROUND_TWO].includes(s.id) : !ROUND_TWO.includes(s.id)));

type Job = { style: string; idea: (typeof ideas)[number]; src: string };
const jobs: Job[] = styles.flatMap((s) => ideas.map((idea) => ({ style: s.id, idea, src: already(s.id, idea) ?? `${DIR}/pics/${s.id}-${idea.id}.png` })));
const todo = jobs.filter((j) => !existsSync(join(PUBLIC, j.src)));
if (todo.length && !key) throw new Error("no OPENAI_API_KEY: run this from apps/desk");
console.log(`${jobs.length} pictures, ${todo.length} to make`);

const make = async (j: Job) => {
  const style = STYLES.find((s) => s.id === j.style)!.style;
  const prompt = `${style} The scene: ${j.idea.prompt.trim()} ${THUMB_STYLE}${simple ? ` ${SIMPLE_LINE}` : ""}`;
  for (let attempt = 1; ; attempt++) {
    try {
      writeFileSync(join(PUBLIC, j.src), await generateImage(key!, prompt, "1536x1024", "opaque"));
      return console.log("made", j.style, j.idea.id);
    } catch (e) {
      if (attempt >= 3) return console.log("FAILED", j.style, j.idea.id, (e as Error).message.slice(0, 160));
      await new Promise((ok) => setTimeout(ok, 8000 * attempt));
    }
  }
};
const queue = [...todo];
await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => { for (let j = queue.shift(); j; j = queue.shift()) await make(j); }));

const serveUrl = await bundle({ entryPoint: join(import.meta.dir, "../../index.ts"), publicDir: PUBLIC });
const manifest: { style: string; label: string; idea: string; words: string; picture: string; thumb: string }[] = [];
for (const j of jobs) {
  if (!existsSync(join(PUBLIC, j.src))) continue;
  const thumb = `${DIR}/out/${j.style}-${j.idea.id}.png`;
  if (!existsSync(join(PUBLIC, thumb)) || todo.includes(j) || flags.includes("--redraw")) {
    const inputProps: ThumbRealProps = { src: j.src, words: j.idea.words, accent: j.idea.accent, shade: true, outline: true, body: true };
    const composition = await selectComposition({ serveUrl, id: "ThumbReal", inputProps });
    await renderStill({ composition, serveUrl, output: join(PUBLIC, thumb), inputProps, frame: 0 });
    console.log("drawn", j.style, j.idea.id);
  }
  manifest.push({ style: j.style, label: STYLES.find((s) => s.id === j.style)!.label, idea: j.idea.id, words: j.idea.words, picture: j.src, thumb });
}
writeFileSync(join(PUBLIC, DIR, simple ? "manifest-simple.json" : "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`done: ${manifest.length} thumbnails in public/${DIR}/out`);
