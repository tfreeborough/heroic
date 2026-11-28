/**
 * A video off the web into the bank: yt-dlp fetches it (up to 1080p, as an
 * mp4) with what the page says about it, so the asset remembers whose it
 * is. `brew install yt-dlp` once.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import ffmpegPath from "ffmpeg-static";
import { exec, watched } from "../exec";
import type { AssetSource } from "./types";

export const hasYtDlp = async (): Promise<boolean> => (await exec(["which", "yt-dlp"])).ok;

/** A link yt-dlp can be handed: http(s) only, nothing that reads as a flag. */
export const safeUrl = (raw: string): string => {
  const url = new URL(raw.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("that isn't a web link");
  return url.toString();
};

type Info = { title?: string; uploader?: string; channel?: string; upload_date?: string; webpage_url?: string; duration?: number; description?: string };

/** Fetch `url` into `dir` as original.mp4. Returns the file and where it came from. */
export const download = async (url: string, dir: string, onProgress?: (p: number) => void): Promise<{ file: string; name: string; source: AssetSource; about: string }> => {
  if (!(await hasYtDlp())) throw new Error("yt-dlp isn't installed. In a terminal: brew install yt-dlp");
  const args = [
    "yt-dlp",
    "--no-playlist",
    // The best mp4 up to 1080p, else the best of anything up to 1080p remuxed to mp4.
    "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b[height<=1080]/b",
    "--merge-output-format", "mp4",
    "--write-info-json",
    "--newline",
    ...(ffmpegPath ? ["--ffmpeg-location", dirname(ffmpegPath)] : []),
    "-o", join(dir, "original.%(ext)s"),
    "--", safeUrl(url),
  ];
  const { code, err } = await watched(args, join(dir, "fetch.log"), (l) => {
    const m = /\[download\]\s+([\d.]+)%/.exec(l);
    if (m) onProgress?.(Math.min(0.99, Number(m[1]) / 100));
  });
  const file = readdirSync(dir).find((f) => /^original\.(mp4|mkv|webm|mov)$/i.test(f));
  if (code !== 0 || !file) throw new Error(`couldn't fetch that video: ${err.trim().split("\n").filter((l) => l.startsWith("ERROR")).pop() ?? err.trim().split("\n").pop() ?? `yt-dlp exit ${code}`}`);
  let info: Info = {};
  const infoFile = join(dir, "original.info.json");
  if (existsSync(infoFile)) {
    try {
      info = JSON.parse(readFileSync(infoFile, "utf8")) as Info;
    } catch {
      // No details: the link alone still says where it came from.
    }
  }
  const d = info.upload_date;
  return {
    file: join(dir, file),
    name: `${(info.title ?? "video").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120)}.${file.split(".").pop()}`,
    source: { kind: "youtube", url: info.webpage_url ?? url, channel: info.channel ?? info.uploader, title: info.title, ...(d && d.length === 8 ? { uploadedAt: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` } : {}) },
    about: (info.description ?? "").slice(0, 1500),
  };
};
