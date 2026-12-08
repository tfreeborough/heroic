/**
 * Little pictures of a banked video for the editor
 * (docs/design/desk-bank-footage.md): a clip's filmstrip on the timeline,
 * and one frame for the framing panel. The video itself is never brought
 * down: ffmpeg reads the small copy straight from R2, and only the JPEGs
 * it makes are kept (.cache/bank/stills).
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { frameAt, makeStrip } from "./media";
import * as r2 from "./r2";
import { BANK_DIR, mediaPath } from "./store";
import type { Asset } from "./types";

const STILLS = join(BANK_DIR, "stills");
mkdirSync(STILLS, { recursive: true });

// A few at once: a timeline full of clips asks for all its strips together, and each is an ffmpeg reading from R2.
const AT_ONCE = 3;
let running = 0;
const queue: (() => void)[] = [];
const turn = async <T>(work: () => Promise<T>): Promise<T> => {
  if (running >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
  running++;
  try {
    return await work();
  } finally {
    running--;
    queue.shift()?.();
  }
};

/** One file made once, however many ask for it while it's being made. */
const making = new Map<string, Promise<string>>();
const once = (out: string, make: () => Promise<void>): Promise<string> => {
  if (existsSync(out)) return Promise.resolve(out);
  let p = making.get(out);
  if (!p) {
    p = turn(async () => {
      if (!existsSync(out)) await make();
      return out;
    }).finally(() => making.delete(out));
    making.set(out, p);
  }
  return p;
};

const proxy = (a: Asset) => r2.signed(mediaPath(a.id, "proxy.mp4"), 1);

/** `frames` pictures from across the video in one JPEG, 120 tall. */
export const stripFile = (a: Asset, frames: number): Promise<string> => {
  // A JPEG is 65,535 pixels wide at most, so a widescreen video's strip can't hold as many pictures as a phone's (512 of them
  // failed outright). The timeline stretches whatever it gets across the clip, so fewer than it asked for still line up.
  const each = Math.ceil((120 * (a.facts.width || 16)) / (a.facts.height || 9) / 2) * 2 + 2;
  const n = Math.max(1, Math.min(1024, Math.floor(65000 / each), Math.round(frames)));
  return once(join(STILLS, `${a.id}-strip${n}.jpg`), () => makeStrip(proxy(a), join(STILLS, `${a.id}-strip${n}.jpg`), a.facts.seconds, n, 120));
};

/** The frame at `at` seconds, to the nearest half second (a trim asks for one on every step). */
export const frameFile = (a: Asset, at: number): Promise<string> => {
  const t = Math.max(0, Math.min(a.facts.seconds - 0.1, Math.round(at * 2) / 2));
  const out = join(STILLS, `${a.id}-at${t.toFixed(1)}.jpg`);
  return once(out, () => frameAt(proxy(a), t, out, 960));
};
