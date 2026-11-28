/**
 * The bank's catalogue. What's known about each video is one JSON in R2
 * (`index/<id>.json`, the truth: it works from any machine) with a copy on
 * this one (`.cache/bank/assets/`), so the tab opens and searches without
 * the network. The media sits beside it in R2 under `media/<id>/`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR } from "../ffmpeg";
import * as r2 from "./r2";
import type { Asset, Subject } from "./types";

export const BANK_DIR = join(CACHE_DIR, "bank");
const ASSETS = join(BANK_DIR, "assets");
export const THUMBS = join(BANK_DIR, "thumbs");
export const WORK = join(BANK_DIR, "work");
for (const d of [ASSETS, THUMBS, WORK]) mkdirSync(d, { recursive: true });

/** Where an asset's files are in R2. */
export const mediaPath = (id: string, file: string) => `media/${id}/${file}`;
const indexPath = (id: string) => `index/${id}.json`;
const SUBJECTS = "subjects.json";

let cache: Map<string, Asset> | null = null;
const load = (): Map<string, Asset> => {
  if (cache) return cache;
  cache = new Map();
  for (const f of readdirSync(ASSETS)) {
    if (!f.endsWith(".json")) continue;
    try {
      const a = JSON.parse(readFileSync(join(ASSETS, f), "utf8")) as Asset;
      cache.set(a.id, a);
    } catch {
      // A half-written copy: R2 has the real one, the next refresh brings it back.
    }
  }
  return cache;
};

/** Everything in the bank, newest first. */
export const listAssets = (): Asset[] => [...load().values()].sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1));
export const readAsset = (id: string): Asset | undefined => load().get(id);

const writeLocal = (a: Asset) => {
  writeFileSync(join(ASSETS, `${a.id}.json`), JSON.stringify(a));
  load().set(a.id, a);
};

/** Save what's known about a video: here and in R2. */
export const saveAsset = async (a: Asset): Promise<Asset> => {
  await r2.putText(indexPath(a.id), JSON.stringify(a));
  writeLocal(a);
  return a;
};

/** Out of the bank for good: its files in R2, its entry, the copies here. */
export const deleteAsset = async (id: string): Promise<void> => {
  if (!/^[a-z0-9]+$/.test(id)) throw new Error(`not an asset id: ${id}`);
  await r2.removeFolder(`media/${id}/`);
  await r2.remove(indexPath(id));
  rmSync(join(ASSETS, `${id}.json`), { force: true });
  rmSync(join(THUMBS, `${id}.jpg`), { force: true });
  load().delete(id);
};

/** Bring this machine's copy in line with R2: anything added or changed elsewhere comes down, anything deleted there goes. Returns how many changed. */
export const refresh = async (): Promise<number> => {
  const remote = await r2.list("index/");
  const local = load();
  const seen = new Set<string>();
  let changed = 0;
  for (const o of remote) {
    const id = /^index\/([a-z0-9]+)\.json$/.exec(o.path)?.[1];
    if (!id) continue;
    seen.add(id);
    const file = join(ASSETS, `${id}.json`);
    if (existsSync(file) && statSync(file).size === o.size) continue;
    writeLocal(JSON.parse(await r2.getText(o.path)) as Asset);
    changed++;
  }
  for (const id of [...local.keys()]) {
    if (seen.has(id)) continue;
    rmSync(join(ASSETS, `${id}.json`), { force: true });
    local.delete(id);
    changed++;
  }
  return changed;
};

/** A card's picture, from this machine (fetched from R2 the first time). */
export const thumbFile = async (id: string): Promise<string> => {
  const file = join(THUMBS, `${id}.jpg`);
  if (!existsSync(file)) await r2.getFile(mediaPath(id, "thumb.jpg"), file);
  return file;
};

// ── the things the tagger knows on sight ──

const subjectsFile = join(BANK_DIR, "subjects.json");
let subjects: Subject[] | null = null;

export const readSubjects = (): Subject[] => {
  if (subjects) return subjects;
  try {
    subjects = JSON.parse(readFileSync(subjectsFile, "utf8")) as Subject[];
  } catch {
    subjects = [];
  }
  return subjects;
};

export const saveSubjects = async (next: Subject[]): Promise<Subject[]> => {
  const clean = next.map((s) => ({ name: s.name.trim(), looks: s.looks.trim(), refs: s.refs ?? [] })).filter((s) => s.name);
  await r2.putText(SUBJECTS, JSON.stringify(clean, null, 2));
  writeFileSync(subjectsFile, JSON.stringify(clean, null, 2));
  subjects = clean;
  return clean;
};

/** R2's subjects list onto this machine (at start, with refresh). */
export const refreshSubjects = async (): Promise<void> => {
  if (!(await r2.exists(SUBJECTS))) return;
  const text = await r2.getText(SUBJECTS);
  writeFileSync(subjectsFile, text);
  subjects = JSON.parse(text) as Subject[];
};

/** Every tag in use, most used first: shown to the tagger so it reuses them. */
export const tagsInUse = (): string[] => {
  const n = new Map<string, number>();
  for (const a of load().values()) for (const t of a.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
};

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
