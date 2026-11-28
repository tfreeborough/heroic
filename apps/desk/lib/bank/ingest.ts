/**
 * A video on its way into the bank (docs/design/desk-assets.md): measured,
 * a small copy and a card picture made, frames picked, the sound
 * transcribed, the lot described and tagged, then everything sent to R2.
 * Each one is a job the tab polls; two run at a time, the rest wait.
 *
 * A job's files live in .cache/bank/work/<id>/ until R2 has them, with the
 * job written beside them, so a Desk that's stopped part-way picks its
 * jobs up again when it next starts.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { hasClaude } from "../draft";
import { probeAsync } from "../ffmpeg";
import { transcribeFile, whisperStatus } from "../whisper";
import { frameAt, makeCut, makeProxy, pickFrameTimes, takeFrames } from "./media";
import * as r2 from "./r2";
import { THUMBS, WORK, listAssets, mediaPath, newId, readAsset, readSubjects, saveAsset, tagsInUse } from "./store";
import { type Tagged, tagVideo } from "./tag";
import { type Asset, type AssetSource, type BankJob, type SaidWord, withoutEcho } from "./types";
import { download } from "./youtube";

export const bankJobs = new Map<string, BankJob>();

/** What a job starts from. Written to its work folder, so it can be picked up again. */
type Input = {
  id: string;
  /** The file's name as it arrived. */
  name: string;
  /** The file on disk. Unset for a link still to be fetched. */
  local?: string;
  /** It's someone's file elsewhere on this Mac (a game's footage): leave it where it is. */
  keep?: boolean;
  source: AssetSource;
  subject?: string;
  hint?: string;
  note?: string;
};

const workDir = (id: string) => join(WORK, id);
const stem = (name: string) => name.replace(/\.[^.]+$/, "");

// ── two at a time ──
const waiting: (() => Promise<void>)[] = [];
let running = 0;
const pump = () => {
  while (running < 2 && waiting.length) {
    const next = waiting.shift()!;
    running++;
    void next().finally(() => {
      running--;
      pump();
    });
  }
};

/** Which Desk has a job in hand (its process id, beside the job), so a second Desk on this Mac doesn't pick the same one up. */
const ownerFile = (id: string) => join(workDir(id), "owner");
const takenByAnother = (id: string): boolean => {
  try {
    const pid = Number(readFileSync(ownerFile(id), "utf8"));
    if (!pid || pid === process.pid) return false;
    process.kill(pid, 0); // throws when there's no such process
    return true;
  } catch {
    return false;
  }
};

const start = (input: Input): BankJob => {
  mkdirSync(workDir(input.id), { recursive: true });
  writeFileSync(join(workDir(input.id), "job.json"), JSON.stringify(input, null, 2));
  writeFileSync(ownerFile(input.id), String(process.pid));
  const job: BankJob = { id: input.id, name: input.name, state: "waiting", startedAt: Date.now() };
  bankJobs.set(job.id, job);
  waiting.push(() =>
    run(input, job).catch((e) => {
      job.state = "failed";
      job.error = (e as Error).message;
      console.warn(`✖ bank: ${input.name}: ${job.error}`);
    }),
  );
  pump();
  return job;
};

/** A file from the browser: the request body to disk, then the job. Answers as soon as the upload's landed. */
export const startUpload = async (req: Request, name: string, opts: { subject?: string; hint?: string }): Promise<BankJob> => {
  if (!req.body) throw new Error("no file");
  const id = newId();
  mkdirSync(workDir(id), { recursive: true });
  writeFileSync(ownerFile(id), String(process.pid));
  const local = join(workDir(id), `original${(extname(name) || ".mp4").toLowerCase()}`);
  // Chunk by chunk: a recording can be gigabytes.
  const out = Bun.file(local).writer();
  for await (const chunk of req.body) out.write(chunk);
  await out.end();
  if (statSync(local).size < 1000) {
    rmSync(workDir(id), { recursive: true, force: true });
    throw new Error(`${name} arrived empty`);
  }
  return start({ id, name, local, source: { kind: "upload" }, ...opts });
};

/** A link (YouTube and the like): fetched, then treated like an upload. */
export const startLink = (url: string, opts: { subject?: string; hint?: string }): BankJob => start({ id: newId(), name: url, source: { kind: "youtube", url }, ...opts });

/** A recording a game's Clips page already has: copied into the bank, left where it is. */
export const startLocal = (local: string, name: string, source: AssetSource, opts: { subject?: string; hint?: string; note?: string }): BankJob => start({ id: newId(), name, local, keep: true, source, ...opts });

/** Pick up what a stopped Desk left half done. */
export const resumeJobs = (): number => {
  let n = 0;
  for (const id of readdirSync(WORK)) {
    if (takenByAnother(id)) continue;
    const file = join(workDir(id), "job.json");
    if (!existsSync(file)) {
      rmSync(workDir(id), { recursive: true, force: true });
      continue;
    }
    try {
      const input = JSON.parse(readFileSync(file, "utf8")) as Input;
      // Already in the bank (it stopped while tidying up), or its file has gone: nothing to redo.
      if (readAsset(input.id) || (input.local && !existsSync(input.local))) {
        rmSync(workDir(id), { recursive: true, force: true });
        continue;
      }
      start(input);
      n++;
    } catch {
      rmSync(workDir(id), { recursive: true, force: true });
    }
  }
  return n;
};

const words = async (file: string, subjects: string[]): Promise<SaidWord[]> =>
  withoutEcho(
    (await transcribeFile(file, subjects)).map((w) => [w.text.trim(), Math.round(w.start * 100) / 100, Math.round(w.end * 100) / 100] as SaidWord).filter(([w]) => w),
    subjects,
  );

/** What the tagger said onto the asset, leaving alone anything Tom set by hand. */
export const applyTags = (a: Asset, t: Tagged): Asset => {
  const free = (k: string) => !a.locked.includes(k);
  const { untagged: _untagged, ...rest } = a;
  return {
    ...rest,
    name: free("name") ? t.name || a.name : a.name,
    description: free("description") ? t.description : a.description,
    subject: free("subject") ? t.subject : a.subject,
    kind: free("kind") ? t.kind : a.kind,
    tags: free("tags") ? t.tags : a.tags,
    spoken: t.spoken,
    // Nobody speaks: whatever Whisper wrote was it filling a silence ("Thank you. Thank you."), and it mustn't turn up in a search.
    transcript: t.spoken === "none" ? [] : a.transcript,
    moments: t.moments,
    usage: a.usage ? { ...t.usage, input: a.usage.input + t.usage.input, output: a.usage.output + t.usage.output, cacheRead: a.usage.cacheRead + t.usage.cacheRead, cacheWrite: a.usage.cacheWrite + t.usage.cacheWrite, cost: Math.round((a.usage.cost + t.usage.cost) * 10000) / 10000 } : t.usage,
  };
};

const run = async (input: Input, job: BankJob): Promise<void> => {
  const dir = workDir(input.id);
  let { local, name, source } = input;
  let about = "";

  if (!local) {
    job.state = "downloading";
    job.progress = 0;
    const got = await download(source.url!, dir, (p) => (job.progress = p));
    ({ file: local, name, source } = got);
    about = got.about;
    job.name = name;
  }

  job.state = "probing";
  job.progress = undefined;
  const probe = await probeAsync(local);
  const facts = { ...probe, bytes: statSync(local).size };

  job.state = "proxy";
  job.progress = 0;
  const proxy = join(dir, "proxy.mp4");
  await makeProxy(local, proxy, facts.seconds, facts.fps, (p) => (job.progress = p));
  const thumb = join(dir, "thumb.jpg");
  await frameAt(local, Math.min(3, facts.seconds * 0.1), thumb, 640);

  job.state = "cut";
  job.progress = 0;
  const cut = join(dir, "cut.mp4");
  await makeCut(local, cut, facts.seconds, facts.fps, (p) => (job.progress = p));

  job.state = "frames";
  job.progress = 0;
  const times = await pickFrameTimes(local, facts.seconds);
  const frames = await takeFrames(local, times, join(dir, "frames"), (p) => (job.progress = p));

  const subjects = readSubjects();
  let transcript: SaidWord[] = [];
  if (facts.hasAudio && whisperStatus().ready) {
    job.state = "transcript";
    job.progress = undefined;
    // A transcript that fails isn't worth losing the upload over: it's tagged from the pictures alone.
    transcript = await words(local, subjects.map((s) => s.name)).catch((e) => (console.warn(`⚠ bank: no transcript for ${name}: ${(e as Error).message}`), []));
  }

  const ext = (extname(local) || ".mp4").toLowerCase();
  let asset: Asset = {
    id: input.id,
    name: source.title ?? stem(name),
    fileName: name,
    ext,
    addedAt: new Date().toISOString(),
    source,
    facts,
    subject: input.subject ?? "",
    kind: "other",
    tags: [],
    description: "",
    moments: [],
    spoken: transcript.length ? "some" : "none",
    transcript,
    note: input.note ?? "",
    hint: [input.hint, about ? `The video's own description: ${about}` : ""].filter(Boolean).join("\n"),
    locked: input.subject ? ["subject"] : [],
    frames: times,
    cut: true,
  };

  if (!hasClaude()) asset.untagged = "there's no ANTHROPIC_API_KEY in apps/desk/.env";
  else {
    job.state = "tagging";
    job.progress = 0;
    try {
      const tagged = await tagVideo({ fileName: name, seconds: facts.seconds, source, hint: asset.hint, note: asset.note, subject: input.subject, frames: frames.map((file, i) => ({ file, at: times[i]! })), transcript, subjects, tagsInUse: tagsInUse(), onProgress: (p) => (job.progress = p) });
      asset = applyTags(asset, tagged);
    } catch (e) {
      // Still goes in the bank; Re-tag tries again.
      asset.untagged = (e as Error).message;
      console.warn(`⚠ bank: ${name} not tagged: ${asset.untagged}`);
    }
  }

  job.state = "storing";
  job.progress = 0;
  const sends: [string, string, string][] = [
    [mediaPath(asset.id, "proxy.mp4"), proxy, "video/mp4"],
    [mediaPath(asset.id, "cut.mp4"), cut, "video/mp4"],
    [mediaPath(asset.id, "thumb.jpg"), thumb, "image/jpeg"],
    ...frames.map((f, i): [string, string, string] => [mediaPath(asset.id, `frames/${String(i).padStart(3, "0")}.jpg`), f, "image/jpeg"]),
    [mediaPath(asset.id, `original${ext}`), local, ext === ".mov" ? "video/quicktime" : "video/mp4"],
  ];
  for (const [n, [path, file, type]] of sends.entries()) {
    await r2.putFile(path, file, type);
    job.progress = (n + 1) / sends.length;
  }
  copyFileSync(thumb, join(THUMBS, `${asset.id}.jpg`));
  // The entry last: an asset is only in the bank once all of it is.
  await saveAsset(asset);
  rmSync(dir, { recursive: true, force: true });
  job.asset = asset.id;
  job.progress = 1;
  job.state = "done";
};

/**
 * The render copy for the videos that went into the bank before there was one (docs/design/desk-bank-footage.md):
 * made straight from the original in R2, one at a time, each a job the tab shows. Until a video has one, a render
 * reads its original. Returns how many it made.
 */
export const backfillCuts = async (): Promise<number> => {
  let made = 0;
  for (const { id } of listAssets().filter((a) => !a.cut)) {
    const lock = `cut-${id}`;
    const a = readAsset(id);
    if (!a || a.cut || takenByAnother(lock)) continue;
    const dir = workDir(lock);
    mkdirSync(dir, { recursive: true });
    writeFileSync(ownerFile(lock), String(process.pid));
    const job: BankJob = { id: lock, name: a.name, state: "cut", progress: 0, startedAt: Date.now(), asset: id };
    bankJobs.set(job.id, job);
    try {
      if (!(await r2.exists(mediaPath(id, "cut.mp4")))) {
        const cut = join(dir, "cut.mp4");
        await makeCut(r2.signed(mediaPath(id, `original${a.ext}`), 6), cut, a.facts.seconds, a.facts.fps, (p) => (job.progress = p * 0.8));
        job.state = "storing";
        await r2.putFile(mediaPath(id, "cut.mp4"), cut, "video/mp4");
        made++;
      }
      // What's known about it may have changed while that ran.
      await saveAsset({ ...(readAsset(id) ?? a), cut: true });
      job.progress = 1;
      job.state = "done";
    } catch (e) {
      job.state = "failed";
      job.error = (e as Error).message;
      console.warn(`⚠ bank: no render copy for ${a.name}: ${job.error}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return made;
};

/** Re-tag as a job the tab can watch (a Claude call never holds a request open). */
export const startRetag = (id: string): BankJob => {
  const a = readAsset(id);
  if (!a) throw new Error(`no asset ${id}`);
  const job: BankJob = { id: `retag-${id}-${Date.now().toString(36)}`, name: a.name, state: "tagging", startedAt: Date.now(), asset: id };
  bankJobs.set(job.id, job);
  void retag(id).then(
    () => (job.state = "done"),
    (e) => {
      job.state = "failed";
      job.error = (e as Error).message;
    },
  );
  return job;
};

/** Look at a video again (new subjects, a better hint): its frames come back from R2, the transcript is the one it has. */
export const retag = async (id: string): Promise<Asset> => {
  const a = readAsset(id);
  if (!a) throw new Error(`no asset ${id}`);
  if (!hasClaude()) throw new Error("there's no ANTHROPIC_API_KEY in apps/desk/.env");
  const dir = join(workDir(`retag-${id}`), "frames");
  mkdirSync(dir, { recursive: true });
  try {
    const frames = await Promise.all(
      a.frames.map(async (at, i) => {
        const file = join(dir, `${String(i).padStart(3, "0")}.jpg`);
        await r2.getFile(mediaPath(id, `frames/${String(i).padStart(3, "0")}.jpg`), file);
        return { file, at };
      }),
    );
    const tagged = await tagVideo({ fileName: a.fileName, seconds: a.facts.seconds, source: a.source, hint: a.hint, note: a.note, subject: a.locked.includes("subject") ? a.subject : undefined, frames, transcript: a.transcript, subjects: readSubjects(), tagsInUse: tagsInUse() });
    return await saveAsset(applyTags(readAsset(id) ?? a, tagged));
  } finally {
    rmSync(workDir(`retag-${id}`), { recursive: true, force: true });
  }
};
