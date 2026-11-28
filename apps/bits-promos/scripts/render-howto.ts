/**
 * The "how the 3D ASCII scenes are made" slideshow (src/experiments/howto).
 *   bun scripts/render-howto.ts [out dir] [portrait|story|desktop ...]
 * PNGs land in <out dir>/<format>/. Needs the picture and its depth map in
 * public/cards (gitignored), so it renders on Tom's machine.
 */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { HOWTO_SLIDES } from "../src/experiments/howto/HowItsMade";

const [out = "out/howto", ...formats] = process.argv.slice(2);
const picture = "cards/5b1ad711-dfda-4e10-ab85-ded16dd3cef5/64zw7jtd-3";
const serveUrl = await bundle({ entryPoint: resolve(import.meta.dir, "../src/index.ts"), publicDir: resolve(import.meta.dir, "../public") });
for (const format of formats.length ? formats : ["portrait"]) {
  const dir = join(out, format);
  mkdirSync(dir, { recursive: true });
  // Slides get renumbered, so a set never keeps stale pictures.
  for (const old of readdirSync(dir)) if (old.endsWith(".png")) rmSync(join(dir, old));
  for (const [i, slide] of HOWTO_SLIDES.entries()) {
    const inputProps = { slide, format, src: `${picture}.png`, depth: `${picture}.depth.png`, seed: 7, from: 12, to: 23.5, rainAt: 24, closeAt: 24.3, nearFrom: 378, nearTo: 550, farFrom: 600, farTo: 642 };
    const composition = await selectComposition({ serveUrl, id: "HowItsMade", inputProps });
    const output = join(dir, `${String(i + 1).padStart(2, "0")}-${slide}.png`);
    await renderStill({ composition, serveUrl, inputProps, output, frame: 0 });
    console.log(`  ${output}`);
  }
}
