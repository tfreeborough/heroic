/**
 * What ffmpeg does for the bank: the small copy the tab plays, the card's
 * picture, and the frames the tagger looks at. All async, off the loop.
 */
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import ffmpegPath from "ffmpeg-static";
import { exec, watched } from "../exec";

const ffmpeg = ffmpegPath ?? "ffmpeg";

/** Run ffmpeg writing `out`, reporting how far through `seconds` of output it is (0–1). */
const encode = async (args: string[], out: string, seconds: number, onProgress?: (p: number) => void): Promise<void> => {
  const r = await watched([ffmpeg, "-y", "-nostdin", "-v", "error", ...args, "-progress", "pipe:1", out], `${out}.progress`, (l) => {
    const m = /^out_time_us=(\d+)/.exec(l);
    if (m && seconds > 0) onProgress?.(Math.min(0.99, Number(m[1]) / 1e6 / seconds));
  });
  if (r.code !== 0) throw new Error(r.err.trim().split("\n").slice(-3).join(" ") || `ffmpeg exit ${r.code}`);
};

/**
 * The exact rate the bank's copies are made at: 30 or 60 pictures a second, whichever the recording is nearer. A
 * screen recording has no fixed rate of its own (it skips pictures when nothing moves), and read like that the
 * preview and the render can pick different pictures for the same moment.
 */
export const steadyFps = (fps: number): number => (fps > 45 ? 60 : 30);
/** The tallest a render copy is: a 9:16 box cut from it still has 810 × 1440 of real pixels. */
export const CUT_MAX_H = 1440;

/** The copy the tab and the editor play: 540 tall at most, small, starts instantly, at the render copy's rate. */
export const makeProxy = (src: string, out: string, seconds: number, fps: number, onProgress?: (p: number) => void): Promise<void> =>
  encode(["-i", src, "-vf", `fps=${steadyFps(fps)},scale=-2:'min(540,ih)',format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", "-f", "mp4"], out, seconds, onProgress);

/** The copy a video is rendered from (docs/design/desk-bank-footage.md): CUT_MAX_H tall at most, an exact rate, sharp. `src` is a file or a link ffmpeg can read. */
export const makeCut = (src: string, out: string, seconds: number, fps: number, onProgress?: (p: number) => void): Promise<void> =>
  encode(["-i", src, "-vf", `fps=${steadyFps(fps)},scale=-2:'min(${CUT_MAX_H},ih)':flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-f", "mp4"], out, seconds, onProgress);

/** `frames` pictures from across a video, side by side in one JPEG `h` tall: a clip's filmstrip on the timeline. */
export const makeStrip = async (src: string, out: string, seconds: number, frames: number, h: number): Promise<void> => {
  const tmp = `${out}.partial.jpg`;
  const r = await exec([ffmpeg, "-y", "-nostdin", "-v", "error", "-i", src, "-vf", `fps=${(frames / Math.max(0.5, seconds)).toFixed(5)},scale=-2:${h},tile=${frames}x1`, "-frames:v", "1", "-q:v", "5", tmp]);
  if (!r.ok || !existsSync(tmp)) throw new Error(`couldn't make the filmstrip: ${r.err.trim().split("\n").pop() ?? ""}`);
  renameSync(tmp, out);
};

/** One frame as a JPEG, `long` pixels on its longer side at most. */
export const frameAt = async (src: string, at: number, out: string, long = 768): Promise<void> => {
  const scale = `scale='if(gt(iw,ih),min(${long},iw),-2)':'if(gt(iw,ih),-2,min(${long},ih))'`;
  const r = await exec([ffmpeg, "-y", "-nostdin", "-v", "error", "-ss", at.toFixed(2), "-i", src, "-frames:v", "1", "-vf", scale, "-q:v", "4", out]);
  if (!r.ok || !existsSync(out)) throw new Error(`couldn't take the frame at ${at.toFixed(1)}s: ${r.err.trim().split("\n").pop() ?? ""}`);
};

/** The longest stretch with no frame looked at, and the most frames for one tagging call. */
export const FRAME_GAP = 20;
export const FRAMES_PER_CALL = 60;

/**
 * When to look: every scene change, topped up so no stretch longer than
 * FRAME_GAP goes unseen. A long video is read by its keyframes only (much
 * quicker; a cut always starts one).
 */
export const pickFrameTimes = async (src: string, seconds: number): Promise<number[]> => {
  const end = Math.max(0, seconds - 0.2);
  const quick = seconds > 600 ? ["-skip_frame", "nokey"] : [];
  const r = await exec([ffmpeg, "-nostdin", "-v", "error", ...quick, "-i", src, "-an", "-vf", "scale=320:-2,select='gt(scene,0.3)',metadata=print:file=-", "-fps_mode", "passthrough", "-f", "null", "-"]);
  const cuts = r.ok ? [...r.out.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.5 && t < end) : [];
  // The start (a moment in, past any fade), then cuts at least 3s apart.
  const times: number[] = [Math.min(0.5, end / 2)];
  for (const t of cuts) if (t - times[times.length - 1]! >= 3) times.push(t + 0.3);
  // Fill the gaps.
  const filled: number[] = [];
  const stops = [...times, end];
  for (let i = 0; i < times.length; i++) {
    const a = times[i]!;
    const b = stops[i + 1]!;
    filled.push(a);
    const extra = Math.floor((b - a) / FRAME_GAP);
    for (let k = 1; k <= extra; k++) filled.push(a + ((b - a) * k) / (extra + 1));
  }
  // Too many (a fast-cut trailer, or hours of video): keep an even spread, FRAMES_PER_CALL per 20 minutes.
  const cap = Math.max(4, Math.ceil(seconds / (FRAME_GAP * FRAMES_PER_CALL)) * FRAMES_PER_CALL);
  const out = filled.length <= cap ? filled : Array.from({ length: cap }, (_, i) => filled[Math.floor((i * filled.length) / cap)]!);
  return out.map((t) => Math.round(Math.min(t, end) * 100) / 100);
};

/** The frames at those times into `dir` as 000.jpg, 001.jpg… (a few at once). */
export const takeFrames = async (src: string, times: number[], dir: string, onProgress?: (p: number) => void): Promise<string[]> => {
  mkdirSync(dir, { recursive: true });
  const files = times.map((_, i) => join(dir, `${String(i).padStart(3, "0")}.jpg`));
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < times.length) {
      const i = next++;
      await frameAt(src, times[i]!, files[i]!);
      onProgress?.(++done / times.length);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return files;
};
