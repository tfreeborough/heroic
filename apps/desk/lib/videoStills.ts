/**
 * Stills from the finished long video, for the write-up
 * (docs/design/desk-writeup.md § 6). "The video" is the newest landscape
 * render of the script's long edit in the library. Two kinds of frame:
 *
 *   quick  straight off the rendered file with ffmpeg: there at once, but
 *          with the subtitles burned in. For looking, and for Claude to
 *          pick a moment by.
 *   clean  the same frame drawn again by Remotion with the subtitles off
 *          (a few seconds, longer when the footage is a long recording).
 *          What the page shows once it's ready and what the site gets.
 *
 * Both are kept (clean ones beside the script's pictures, quick ones in the
 * Desk's cache), named by the render they came from, so a re-render never
 * shows an old frame.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { COLD_OPEN } from "@heroic/ascii-build";
import type { GameConfig } from "../game";
import { frameAt } from "./bank/media";
import { cardsDir } from "./cards";
import { CACHE_DIR } from "./ffmpeg";
import { renderStillTo, rendersDir } from "./render";
import { type Render, listRenders } from "./renders";
import { type Script, longEdits } from "./scripts";
import { sequencePath } from "./sequences";

const QUICK = join(CACHE_DIR, "video-stills");
mkdirSync(QUICK, { recursive: true });

/** The finished video the stills are frames of. */
export type StillSource = {
  render: Render;
  /** The edit it was rendered from. */
  edit: string;
  /** Names its frames: changes when the video is rendered again. */
  key: string;
  /** Seconds the template plays before the edit starts (a title cold open, less any `startFrom`). */
  lead: number;
};

/**
 * How far into the video the edit's own time 0 is. The two long templates
 * differ in what a missing `opening` means (Beats opens on its title,
 * Footage goes straight in), so this goes by name.
 */
const leadOf = (r: Render): number => {
  const p = r.props as { opening?: string; startFrom?: number };
  const open = r.template === "Footage" ? (p.opening === "title" ? COLD_OPEN : 0) : p.opening === "none" ? 0 : COLD_OPEN;
  return open - (Number(p.startFrom) || 0);
};

/** The newest landscape render of the script's long edit, or undefined when there's none in the library. */
export const stillSource = (g: GameConfig, s: Pick<Script, "sequences">): StillSource | undefined => {
  const clips = new Map(longEdits(s).map((e) => [sequencePath(g, e.id), e.id]));
  if (!clips.size) return undefined;
  const render = listRenders(g).find((r) => r.width > r.height && clips.has(String((r.props as { clip?: string }).clip ?? "")));
  if (!render) return undefined;
  return { render, edit: clips.get(String((render.props as { clip?: string }).clip))!, key: Bun.hash(`${render.slug}@${render.renderedAt}`).toString(36).slice(0, 8), lead: leadOf(render) };
};

/** What the page is told about it. */
export type StillSourceInfo = { key: string; name: string; seconds: number; renderedAt: string };
export const sourceInfo = (src: StillSource): StillSourceInfo => ({ key: src.key, name: src.render.name ?? src.render.slug, seconds: src.render.seconds, renderedAt: src.render.renderedAt });

const tenths = (at: number) => Math.max(0, Math.round(at * 10));
const inVideo = (src: StillSource, at: number) => Math.min(Math.max(0, src.render.seconds - 0.1), tenths(at) / 10);

/** One file made once, however many ask for it while it's being made. */
const making = new Map<string, Promise<string>>();
const once = (out: string, make: () => Promise<void>): Promise<string> => {
  if (existsSync(out)) return Promise.resolve(out);
  let p = making.get(out);
  if (!p) {
    p = make()
      .then(() => out)
      .finally(() => making.delete(out));
    making.set(out, p);
  }
  return p;
};

/** The frame as the video shows it (subtitles and all), 640 wide, off the rendered file. */
export const quickStill = (g: GameConfig, src: StillSource, at: number, long = 640): Promise<string> => {
  const t = inVideo(src, at);
  const out = join(QUICK, `${src.key}-${tenths(t)}-${long}.jpg`);
  return once(out, () => frameAt(join(rendersDir(g), `${src.render.slug}.mp4`), t, out, long));
};

// Clean frames are drawn one at a time: each is a browser and, for bank footage, a download of every video in the frame.
let line: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
  const p = line.then(work, work);
  line = p.catch(() => {});
  return p;
};

const cleanName = (key: string, at: number) => `video-${key}-${tenths(at)}.jpg`;

/**
 * The frame drawn again with the subtitles off, full size, kept beside the
 * script's pictures. The render's own template and props, so it is the
 * video's frame to the pixel but for the words along the foot.
 */
export const cleanStill = (g: GameConfig, script: string, src: StillSource, at: number): Promise<string> => {
  const t = inVideo(src, at);
  const dir = cardsDir(g, script);
  const out = join(dir, cleanName(src.key, t));
  return once(out, () =>
    inTurn(async () => {
      if (existsSync(out)) return;
      mkdirSync(dir, { recursive: true });
      // Written under another name and moved into place, so a half-drawn file is never served.
      const part = join(dir, `.${cleanName(src.key, t)}.part.jpg`);
      await renderStillTo(g, { template: src.render.template, props: { ...src.render.props, captions: "off" }, format: src.render.format, seconds: t, out: part, imageFormat: "jpeg", jpegQuality: 94 });
      renameSync(part, out);
    }),
  );
};

/**
 * The clean frame for a save: drawn now if the video is in the library,
 * else whichever one was drawn for that moment before (the render may have
 * been cleared out since). Undefined when there's neither.
 */
export const stillForSave = async (g: GameConfig, s: Pick<Script, "id" | "sequences">, at: number): Promise<string | undefined> => {
  const src = stillSource(g, s);
  if (src) return cleanStill(g, s.id, src, at);
  const dir = cardsDir(g, s.id);
  if (!existsSync(dir)) return undefined;
  const end = `-${tenths(at)}.jpg`;
  const had = readdirSync(dir).filter((f) => f.startsWith("video-") && f.endsWith(end));
  return had.length ? join(dir, had[0]!) : undefined;
};

/** Clean frames from an earlier render of this script's video, and any no longer in the article: cleared after a save. */
export const tidyStills = (g: GameConfig, s: Pick<Script, "id" | "sequences">, keep: number[]): void => {
  const src = stillSource(g, s);
  const dir = cardsDir(g, s.id);
  if (!src || !existsSync(dir)) return;
  const wanted = new Set(keep.map((at) => cleanName(src.key, inVideo(src, at))));
  for (const f of readdirSync(dir)) if (f.startsWith("video-") && f.endsWith(".jpg") && !wanted.has(f)) unlinkSync(join(dir, f));
};
