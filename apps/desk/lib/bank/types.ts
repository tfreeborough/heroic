/**
 * The footage bank (docs/design/desk-assets.md): one studio-wide library
 * of video in R2, every clip described and tagged on the way in so it can
 * be found by what's in it. This is the pure half: the shapes, shared by
 * the server and the page.
 */

export const KINDS = ["gameplay", "talking head", "screen recording", "trailer", "b-roll", "other"] as const;
export type AssetKind = (typeof KINDS)[number];

/** Where a video came from. `desk` = a recording a game's Clips page already had. */
export type AssetSource = {
  kind: "upload" | "youtube" | "desk";
  /** The page it was fetched from. */
  url?: string;
  /** Whose it is (a YouTube channel). */
  channel?: string;
  /** Its title there. */
  title?: string;
  /** When it went up there, YYYY-MM-DD. */
  uploadedAt?: string;
  /** desk: the game and the file in its footage dir. */
  game?: string;
  file?: string;
};

export type AssetFacts = { seconds: number; width: number; height: number; fps: number; bytes: number; hasAudio: boolean };

/** Something that happens in the video, in order. Seconds. */
export type Moment = { start: number; end: number; what: string };

/** A spoken word: text, start, end (seconds). */
export type SaidWord = [w: string, start: number, end: number];

export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; /** US dollars. */ cost: number; model: string };

export type Asset = {
  id: string;
  /** What the card says: the tagger's title until Tom types his own. */
  name: string;
  /** The file's name as it arrived. */
  fileName: string;
  /** The original's extension in R2, with the dot. */
  ext: string;
  addedAt: string;
  source: AssetSource;
  facts: AssetFacts;
  /** One of the known subjects (a game), or "". */
  subject: string;
  kind: AssetKind;
  tags: string[];
  description: string;
  moments: Moment[];
  /** Is anyone actually talking: "none" means the transcript is noise and isn't searched. */
  spoken: "none" | "some" | "throughout";
  transcript: SaidWord[];
  /** Tom's own words. Never written by the tagger. */
  note: string;
  /** What was typed at upload ("these are…"): the tagger reads it every time. */
  hint: string;
  /** Fields Tom has set by hand: a re-tag leaves them alone. */
  locked: string[];
  /** Seconds into the video of each frame that was looked at (frames/000.jpg…). */
  frames: number[];
  /** It has a render copy in R2 (cut.mp4, docs/design/desk-bank-footage.md). Without one a render reads the original. */
  cut?: boolean;
  /** Tagging hasn't happened (no key, or it failed): why. */
  untagged?: string;
  usage?: Usage;
};

/** An asset as the grid lists it: everything but the heavy parts. */
export type AssetLite = Omit<Asset, "transcript" | "moments" | "frames"> & { moments: number; words: number };

export const lite = (a: Asset): AssetLite => {
  const { transcript, moments, frames: _frames, ...rest } = a;
  return { ...rest, moments: moments.length, words: a.spoken === "none" ? 0 : transcript.length };
};

/** A thing the tagger should recognise on sight: one of Tom's games, mostly. */
export type Subject = {
  name: string;
  /** What it looks like, in a sentence or two. */
  looks: string;
  /** Reference pictures: R2 keys under bank/subjects/. */
  refs: string[];
};

export type JobState = "waiting" | "uploading" | "downloading" | "probing" | "proxy" | "cut" | "frames" | "transcript" | "tagging" | "storing" | "done" | "failed";
export type BankJob = {
  id: string;
  name: string;
  state: JobState;
  /** 0–1 within the current step, where it's known. */
  progress?: number;
  error?: string;
  startedAt: number;
  /** Set when it's in the bank. */
  asset?: string;
};

/** One search result: the asset, and the moment inside it that matched best (if one did). */
export type Hit = { id: string; score: number; why: "words" | "meaning"; at?: number; end?: number; what?: string };

export const STEP_LABEL: Record<JobState, string> = {
  waiting: "waiting its turn",
  uploading: "uploading",
  downloading: "downloading",
  probing: "measuring",
  proxy: "making the preview copy",
  cut: "making the copy videos are rendered from",
  frames: "picking frames",
  transcript: "transcribing",
  tagging: "describing and tagging",
  storing: "sending to R2",
  done: "in the bank",
  failed: "failed",
};

export const clock = (s: number): string => {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

/** The transcript as lines of about `every` seconds, each with the time it starts. */
export const transcriptLines = (words: SaidWord[], every = 12): { at: number; end: number; text: string }[] => {
  const lines: { at: number; end: number; text: string }[] = [];
  let cur: { at: number; end: number; parts: string[] } | null = null;
  for (const [w, start, end] of words) {
    if (!cur || start - cur.at >= every) {
      if (cur) lines.push({ at: cur.at, end: cur.end, text: cur.parts.join(" ") });
      cur = { at: start, end, parts: [] };
    }
    cur.parts.push(w);
    cur.end = end;
  }
  if (cur) lines.push({ at: cur.at, end: cur.end, text: cur.parts.join(" ") });
  return lines;
};

/**
 * Whisper is given the known subjects' names so it spells them right, and
 * over a stretch with no speech it sometimes says that list back, over and
 * over ("Blood in the Sand, Bidewell. Blood in the Sand, Bidewell."). Two or
 * more of the list in a row is never someone talking: those words go.
 */
export const withoutEcho = (words: SaidWord[], names: string[]): SaidWord[] => {
  const plain = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
  const list = names.flatMap((n) => n.split(/\s+/)).map(plain).filter(Boolean);
  if (!list.length) return words;
  const said = words.map(([w]) => plain(w));
  const isList = (i: number) => i + list.length <= said.length && list.every((w, k) => said[i + k] === w);
  const out: SaidWord[] = [];
  for (let i = 0; i < words.length; ) {
    let n = 0;
    while (isList(i + n * list.length)) n++;
    if (n >= 2) i += n * list.length;
    else out.push(words[i++]!);
  }
  return out;
};
