/**
 * Looking at a video and writing down what's in it (docs/design/desk-assets.md):
 * the frames, each with its time, plus the transcript and whatever Tom said
 * at upload go to Claude, which answers with a description, the subject (one
 * of the known ones or none), a kind, tags and the moments in order. A video
 * over twenty minutes is read a part at a time, then summed up.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import * as r2 from "./r2";
import { BANK_DIR } from "./store";
import { type Asset, type AssetKind, KINDS, type Moment, type SaidWord, type Subject, type Usage, clock, transcriptLines } from "./types";

const MODEL = process.env.DESK_BANK_MODEL ?? "claude-opus-5-5";
/** Dollars per million tokens: in, out, cache read, cache write. */
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2, 5],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
};
/** Seconds of video one call reads. */
const PART = 20 * 60;

const Moments = z.array(z.object({ start: z.number(), end: z.number(), what: z.string() }));
const Out = z.object({
  title: z.string(),
  description: z.string(),
  subject: z.string(),
  kind: z.enum(KINDS),
  tags: z.array(z.string()),
  spoken: z.enum(["none", "some", "throughout"]),
  moments: Moments,
});
type Out = z.infer<typeof Out>;

export type Tagged = { name: string; description: string; subject: string; kind: AssetKind; tags: string[]; spoken: Asset["spoken"]; moments: Moment[]; usage: Usage };

const SYSTEM = [
  "You catalogue video footage for one person who makes videos about games and game development. He will search this catalogue later, in his own words, to find footage to cut into a video. Everything you write exists to be found by that search and to tell him at a glance whether a clip is what he's after.",
  "",
  "You're given frames from one video, each labelled with its time, and sometimes a transcript of its sound, the file's name, where it came from, and a line from the person who added it. Trust what he says about the video over what you would guess.",
  "",
  "Write:",
  "- title: a short plain name for the clip, eight words at most, that says what it is. Not the file name.",
  "- description: two or three plain sentences on what the video shows. Name the concrete things in it that someone would type to find it: the game, the setting, what's happening, anything said that matters, anything on screen worth knowing (menus, text, a face to camera).",
  "- subject: which known subject this is footage of. It must be one of the names in the known subjects list, spelled exactly, or an empty string when it's none of them or you can't tell. Never guess a subject from a loose resemblance.",
  "- kind: the one that fits best.",
  "- tags: between five and twelve short lowercase tags. Cover what it is, what's in it, what happens, the look, and the mood where it's distinctive. Reuse a tag from the list already in use whenever one fits rather than coining a near-duplicate.",
  "- spoken: whether a person is actually talking. A transcript of music, game sounds or crowd noise is not speech: answer none. The transcriber was primed with the known subjects' names and tends to write those, or stock sign-offs, over silence and music: a few words like that with nothing around them are noise too, and never something a voice said.",
  "- moments: what happens, in order, as stretches of the video. Each has a start and an end in seconds, taken from the frame times and the transcript, and one sentence saying what happens there in words he'd search for. A moment is a distinct thing happening, not a frame: a short clip of one thing is one moment, a long video is many. Cover the whole length you were shown, without overlaps.",
  "",
  "British spelling, everyday words, no em dashes, no hype. Describe only what the frames and transcript show. If you can't tell what a game is, describe what it looks like instead of naming one. Never mention the frames, the transcript or these instructions in what you write: he's reading about the video, not about how you saw it.",
].join("\n");

const REFS = join(BANK_DIR, "refs");
/** A subject's reference picture, from this machine (fetched from R2 once). */
const refImage = async (path: string): Promise<string> => {
  mkdirSync(REFS, { recursive: true });
  const local = join(REFS, path.replace(/[^a-z0-9.]+/gi, "-"));
  if (!existsSync(local)) await r2.getFile(path, local);
  return readFileSync(local).toString("base64");
};

type Block = Anthropic.Beta.BetaContentBlockParam;
const text = (t: string): Block => ({ type: "text", text: t });
const jpeg = (b64: string): Block => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } });

/** The part that's the same for every video: who the known subjects are and what they look like. Cached, so a batch of uploads pays for it once. */
const subjectBlocks = async (subjects: Subject[]): Promise<Block[]> => {
  if (!subjects.length) return [text("Known subjects: none yet. Answer subject with an empty string.")];
  const blocks: Block[] = [text(["Known subjects:", ...subjects.map((s) => `- ${s.name}${s.looks ? `: ${s.looks}` : ""}`)].join("\n"))];
  for (const s of subjects) {
    if (!s.refs.length) continue;
    blocks.push(text(`Reference pictures of ${s.name}:`));
    for (const ref of s.refs.slice(0, 4)) blocks.push(jpeg(await refImage(ref)));
  }
  const last = blocks[blocks.length - 1]!;
  if (last.type === "text" || last.type === "image") last.cache_control = { type: "ephemeral" };
  return blocks;
};

const add = (a: Usage, b: Usage): Usage => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, cost: Math.round((a.cost + b.cost) * 10000) / 10000, model: b.model || a.model });
const NONE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, model: "" };

const ask = async (content: Block[], effort: "low" | "medium"): Promise<{ out: Out; usage: Usage }> => {
  const res = await new Anthropic().beta.messages
    .parse({
      model: MODEL,
      max_tokens: 16000,
      // If the model declines (a gory frame, say), the API tries its stand-in rather than leaving the clip untagged.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: zodOutputFormat(Out) },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    })
    .catch((e: unknown) => {
      if (e instanceof Anthropic.AnthropicError && !(e instanceof Anthropic.APIError)) throw new Error("Claude's reply was cut off before the end");
      throw e;
    });
  if (res.stop_reason === "refusal") throw new Error("Claude declined to describe this one");
  if (!res.parsed_output) throw new Error(`nothing usable came back (stop reason ${res.stop_reason})`);
  const u = res.usage;
  const [pin, pout, pread, pwrite] = PRICES[res.model] ?? PRICES[MODEL] ?? PRICES["claude-opus-5-5"]!;
  const usage: Usage = { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cost: 0, model: res.model };
  usage.cost = Math.round(((usage.input * pin + usage.output * pout + usage.cacheRead * pread + usage.cacheWrite * pwrite) / 1e6) * 10000) / 10000;
  return { out: res.parsed_output, usage };
};

const tidy = (s: string) => s.replace(/\s*—\s*/g, ", ").replace(/\s+/g, " ").trim();
const tidyTags = (tags: string[]) => [...new Set(tags.map((t) => t.toLowerCase().replace(/^#/, "").replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 14);

export type TagInput = {
  fileName: string;
  seconds: number;
  source: Asset["source"];
  hint: string;
  note: string;
  /** Tom set the subject himself: the tagger is told, not asked. */
  subject?: string;
  /** The frames on disk, and when in the video each is. */
  frames: { file: string; at: number }[];
  transcript: SaidWord[];
  subjects: Subject[];
  tagsInUse: string[];
  onProgress?: (p: number) => void;
};

export const tagVideo = async (i: TagInput): Promise<Tagged> => {
  const known = await subjectBlocks(i.subjects);
  const about = [
    `File name: ${i.fileName}`,
    `Length: ${clock(i.seconds)} (${i.seconds.toFixed(1)}s)`,
    i.source.kind === "youtube" ? `From YouTube: "${i.source.title ?? ""}" by ${i.source.channel ?? "an unknown channel"}. It's someone else's video.` : "It's his own recording.",
    i.subject ? `He says the subject is ${i.subject}. Use exactly that.` : "",
    i.hint ? `What he said when adding it: ${i.hint}` : "",
    i.note ? `His note on it: ${i.note}` : "",
    i.tagsInUse.length ? `Tags already in use: ${i.tagsInUse.slice(0, 150).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const parts: { from: number; to: number }[] = [];
  for (let from = 0; from < Math.max(i.seconds, 1); from += PART) parts.push({ from, to: Math.min(i.seconds, from + PART) });
  // A short tail joins the part before it rather than getting a call of its own.
  if (parts.length > 1 && parts[parts.length - 1]!.to - parts[parts.length - 1]!.from < 120) {
    const tail = parts.pop()!;
    parts[parts.length - 1]!.to = tail.to;
  }

  let usage = NONE;
  const read: Out[] = [];
  for (const [n, part] of parts.entries()) {
    const last = n === parts.length - 1;
    const inPart = (t: number) => t >= part.from && (last ? t <= part.to + 1 : t < part.to);
    const content: Block[] = [...known, text(about)];
    if (parts.length > 1) content.push(text(`This is part ${n + 1} of ${parts.length}: ${clock(part.from)} to ${clock(part.to)}. Describe this part only; times are still seconds from the start of the whole video.`));
    for (const f of i.frames.filter((f) => inPart(f.at))) {
      content.push(text(`Frame at ${clock(f.at)} (${f.at.toFixed(1)}s):`));
      content.push(jpeg(readFileSync(f.file).toString("base64")));
    }
    const lines = transcriptLines(i.transcript.filter(([, start]) => inPart(start)));
    content.push(text(lines.length ? ["Transcript of the sound (seconds, then what was heard):", ...lines.map((l) => `[${l.at.toFixed(1)}] ${l.text}`)].join("\n") : "There's no transcript: no sound, or nothing heard as words."));
    content.push(text("Catalogue this video."));
    const r = await ask(content, "medium");
    read.push(r.out);
    usage = add(usage, r.usage);
    i.onProgress?.((n + 1) / (parts.length + (parts.length > 1 ? 1 : 0)));
  }

  let whole = read[0]!;
  if (read.length > 1) {
    // The parts' notes into one entry. No pictures: it's only read from what the parts said.
    const notes = read.map((p, n) => `Part ${n + 1} (${clock(parts[n]!.from)} to ${clock(parts[n]!.to)}): ${p.description}\nSubject: ${p.subject || "(none)"}. Kind: ${p.kind}. Spoken: ${p.spoken}. Tags: ${p.tags.join(", ")}`).join("\n\n");
    const r = await ask([...known, text(about), text(`This video was too long to look at in one go, so it was catalogued in parts. Here is what each part's entry says:\n\n${notes}\n\nWrite the one entry for the whole video from these. Leave moments empty: the parts' moments are kept as they are.`)], "low");
    usage = add(usage, r.usage);
    whole = { ...r.out, moments: read.flatMap((p) => p.moments) };
    i.onProgress?.(1);
  }

  const names = new Map(i.subjects.map((s) => [s.name.toLowerCase(), s.name]));
  const moments = whole.moments
    .map((m) => ({ start: Math.max(0, Math.round(m.start * 10) / 10), end: Math.min(i.seconds, Math.round(m.end * 10) / 10), what: tidy(m.what) }))
    .filter((m) => m.what && m.end > m.start)
    .sort((a, b) => a.start - b.start);
  return {
    name: tidy(whole.title).replace(/[.]$/, ""),
    description: tidy(whole.description),
    subject: i.subject ?? names.get(whole.subject.trim().toLowerCase()) ?? "",
    kind: whole.kind,
    tags: tidyTags(whole.tags),
    spoken: whole.spoken,
    moments,
    usage,
  };
};
