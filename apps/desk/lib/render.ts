/**
 * Rendering = Remotion, nothing else. A game's templates are bundled once
 * per server run (re-bundled if its src changed), then each job renders a
 * composition with the props the Desk sent, reporting progress for the UI.
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import type { GameConfig } from "../game";
import { thumbnail } from "./ffmpeg";

/**
 * Where this Desk answers, for a render to play footage from the bank through (docs/design/desk-bank-footage.md): a
 * render runs on Remotion's own little server, so "bank:<id>" has to be told where the Desk is.
 */
export const deskOrigin = (): string => `http://localhost:${Number(process.env.DESK_PORT ?? 3400)}`;

/**
 * How long a render waits on any one thing before giving up. Remotion's own 30 seconds is too short for footage from
 * the bank: it fetches the WHOLE file before it reads a frame of it, and a long recording is a gigabyte or two, so the
 * first frame that shows it waits out the download (a 1.7 GB one failed here at 30s on a fast line, 2026-12-06).
 */
const PATIENCE_MS = 15 * 60_000;

export const rendersDir = (g: GameConfig) => {
  const d = join(g.root, g.rendersDir);
  mkdirSync(d, { recursive: true });
  return d;
};

const bundles = new Map<string, { serveUrl: string; at: number }>();
const bundling = new Map<string, Promise<string>>();
const newestMtime = (dir: string): number => {
  let newest = 0;
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    newest = Math.max(newest, f.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return newest;
};
const getBundle = (g: GameConfig, onProgress: (p: number) => void): Promise<string> => {
  const entry = join(g.root, g.remotionEntry);
  const have = bundles.get(g.id);
  const watched = [dirname(entry), ...(g.bundleWatch ?? []).map((d) => join(g.root, d))].filter((d) => existsSync(d));
  if (have && have.at >= Math.max(...watched.map(newestMtime))) return Promise.resolve(have.serveUrl);
  // Several formats of one video start together — share the one bundle.
  let inflight = bundling.get(g.id);
  if (!inflight) {
    // The public dir is linked into the bundle, not copied: it holds gigabytes
    // of footage, and a copy is a snapshot — a clip cut or a take recorded
    // after the bundle was made wouldn't be in it.
    inflight = bundle({ entryPoint: entry, publicDir: join(g.root, g.publicDir), symlinkPublicDir: true, onProgress: (p) => onProgress(p / 100) })
      .then((serveUrl) => {
        bundles.set(g.id, { serveUrl, at: Date.now() });
        return serveUrl;
      })
      .finally(() => bundling.delete(g.id));
    bundling.set(g.id, inflight);
  }
  return inflight;
};

export type RenderManifest = {
  /** Output basename (no extension) under the game's renders dir. */
  slug: string;
  /** The formats rendered together from one Make press share a batch id —
   * the Renders screen shows a batch as one card. Manifests from before
   * batches have none; the library groups those by name. */
  batch?: string;
  /** The name you typed in Make, before the format suffix. */
  name?: string;
  template: string;
  props: Record<string, unknown>;
  format: string;
  width: number;
  height: number;
  seconds: number;
  renderedAt: string;
  uploadedAt?: string;
};

export type Job = {
  id: string;
  game: string;
  slug: string;
  template: string;
  format: string;
  /** "queued" | "bundling" | "rendering" | "done" | "failed" */
  state: string;
  progress: number;
  error?: string;
  startedAt: number;
};
export const jobs = new Map<string, Job>();

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "video";

/**
 * Renders run two at a time (desk-shorts.md § 4): six Remotion renders at
 * once on one machine thrash. The rest wait as "queued", in the order asked.
 */
const AT_ONCE = 2;
const waiting: (() => Promise<void>)[] = [];
let running = 0;
const pump = () => {
  while (running < AT_ONCE && waiting.length) {
    const next = waiting.shift()!;
    running++;
    void next().finally(() => {
      running--;
      pump();
    });
  }
};

/** Kick off a render (queued behind any already running); returns the job to poll. `onDone` hears when its file is written. */
export const startRender = (g: GameConfig, req: { template: string; props: Record<string, unknown>; format: string; name: string; batch: string; onDone?: (m: RenderManifest) => void; onFail?: (error: string) => void }): Job => {
  const dir = rendersDir(g);
  const base = slugify(`${req.name}-${req.format}`);
  let slug = base;
  for (let i = 2; existsSync(join(dir, `${slug}.mp4`)) || [...jobs.values()].some((j) => j.game === g.id && j.slug === slug && j.state !== "failed"); i++) slug = `${base}-${i}`;
  const job: Job = { id: crypto.randomUUID(), game: g.id, slug, template: req.template, format: req.format, state: "queued", progress: 0, startedAt: Date.now() };
  jobs.set(job.id, job);
  waiting.push(async () => {
    try {
      job.state = "bundling";
      const serveUrl = await getBundle(g, (p) => (job.progress = p * 0.2));
      job.state = "rendering";
      const inputProps = { ...req.props, format: req.format, desk: deskOrigin() };
      const composition = await selectComposition({ serveUrl, id: req.template, inputProps });
      const out = join(dir, `${slug}.mp4`);
      await renderMedia({
        composition,
        serveUrl,
        codec: "h264",
        outputLocation: out,
        inputProps,
        imageFormat: "jpeg",
        timeoutInMilliseconds: PATIENCE_MS,
        onProgress: ({ progress }) => (job.progress = 0.2 + progress * 0.8),
      });
      const manifest: RenderManifest = {
        slug,
        batch: req.batch,
        name: req.name,
        template: req.template,
        props: req.props,
        format: req.format,
        width: composition.width,
        height: composition.height,
        seconds: composition.durationInFrames / composition.fps,
        renderedAt: new Date().toISOString(),
      };
      writeFileSync(join(dir, `${slug}.json`), JSON.stringify(manifest, null, 2) + "\n");
      await thumbnail(out, Math.min(1.5, manifest.seconds * 0.2)); // early in the body: footage + banner, never the outro
      job.progress = 1;
      job.state = "done";
      req.onDone?.(manifest);
    } catch (e) {
      job.state = "failed";
      job.error = (e as Error).message;
      req.onFail?.(job.error);
    }
  });
  pump();
  return job;
};

/**
 * One frame of a template: a thumbnail or a Reddit image (PNG), or a still of a finished video for the write-up
 * (`seconds` into it instead of a frame number, as a JPEG).
 */
export const renderStillTo = async (g: GameConfig, req: { template: string; props: Record<string, unknown>; format: string; frame?: number; seconds?: number; out: string; imageFormat?: "png" | "jpeg"; jpegQuality?: number }) => {
  const serveUrl = await getBundle(g, () => {});
  const inputProps = { ...req.props, format: req.format, desk: deskOrigin() };
  const composition = await selectComposition({ serveUrl, id: req.template, inputProps });
  const frame = req.seconds !== undefined ? Math.round(req.seconds * composition.fps) : (req.frame ?? 0);
  await renderStill({
    composition,
    serveUrl,
    output: req.out,
    inputProps,
    frame: Math.max(0, Math.min(frame, composition.durationInFrames - 1)),
    timeoutInMilliseconds: PATIENCE_MS,
    ...(req.imageFormat === "jpeg" ? { imageFormat: "jpeg" as const, jpegQuality: req.jpegQuality ?? 90 } : {}),
  });
};
