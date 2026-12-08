/**
 * The scripts' files: <rendersDir>/scripts/<id>.json (gitignored, like
 * ideas.json was: personal drafts with API output in them). Server only.
 *
 * The first time the folder is looked at, an old ideas.json next to it
 * becomes scripts: each idea's description is the script's source, the
 * ids carry over (edits point at them), and ideas.json is renamed so it
 * is never read twice.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GameConfig } from "../game";
import { type Beat, type BeatCard, type BeatMood, type BeatPicture, type Cut, PICTURE_STYLES, SCORE_MOODS, VISUALS, type ScoreMood, DEFAULT_GAP, type Script, type ScriptPatch, type ScriptSummary, type ScriptTake, cutsOf, emptyScript, isoDate, slugify, summarise, youtubeId } from "./scripts";
import { rendersDir } from "./render";
import { forRewrite } from "./doc";

const dir = (g: GameConfig) => join(rendersDir(g), "scripts");
const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");
const pathOf = (g: GameConfig, id: string) => join(dir(g), `${safeId(id)}.json`);

type OldIdea = { id?: string; title?: string; description?: string; text?: string; done?: string; createdAt?: string };

const migrateIdeas = (g: GameConfig) => {
  const old = join(rendersDir(g), "ideas.json");
  if (!existsSync(old)) return;
  try {
    const list = JSON.parse(readFileSync(old, "utf8")) as OldIdea[];
    if (Array.isArray(list)) {
      for (const i of list) {
        const [first = "", ...rest] = (i.text ?? "").split("\n");
        const id = i.id ?? crypto.randomUUID();
        if (existsSync(pathOf(g, id))) continue;
        const s = emptyScript(id, i.title ?? first, (i.description ?? rest.join("\n")).trim(), i.createdAt ?? new Date().toISOString());
        if (i.done) s.done = i.done;
        write(g, s);
      }
    }
  } catch (e) {
    console.warn(`⚠ ${g.id}: couldn't read ideas.json to migrate it: ${(e as Error).message}`);
    return;
  }
  renameSync(old, join(rendersDir(g), "ideas.migrated.json"));
};

const write = (g: GameConfig, s: Script): Script => {
  mkdirSync(dir(g), { recursive: true });
  writeFileSync(pathOf(g, s.id), JSON.stringify(s, null, 2) + "\n");
  return s;
};

const num = (n: unknown, lo: number, hi: number, fallback: number) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
};

/** Whatever the page sent, made safe to keep. */
const cleanCard = (c: Partial<BeatCard> | undefined): BeatCard | undefined => {
  if (!c || !["text", "sketch", "broll", "none"].includes(String(c.kind))) return undefined;
  return {
    kind: c.kind as BeatCard["kind"],
    ...(c.text !== undefined ? { text: String(c.text).slice(0, 200) } : {}),
    ...(c.prompt !== undefined ? { prompt: String(c.prompt).slice(0, 600) } : {}),
    ...(c.note !== undefined ? { note: String(c.note).slice(0, 400) } : {}),
    ...(c.src ? { src: String(c.src).replace(/(^|\/)\.\.(?=\/|$)/g, "").replace(/^\/+/, "") } : {}),
    ...(c.check ? { check: true } : {}),
    ...(c.error ? { error: String(c.error).slice(0, 200) } : {}),
  };
};
const cleanPath = (src: unknown) => String(src ?? "").replace(/(^|\/)\.\.(?=\/|$)/g, "").replace(/^\/+/, "");
const cleanPicture = (p: Partial<BeatPicture>): BeatPicture => {
  const candidates = (Array.isArray(p.candidates) ? p.candidates : []).map(cleanPath).filter(Boolean);
  const chosen = p.chosen ? cleanPath(p.chosen) : undefined;
  return {
    prompt: String(p.prompt ?? "").slice(0, 1200),
    candidates,
    ...(chosen && candidates.includes(chosen) ? { chosen } : {}),
    ...(p.approved ? { approved: true } : {}),
    ...(p.check ? { check: true } : {}),
    ...(p.error ? { error: String(p.error).slice(0, 200) } : {}),
    look: Math.round(num(p.look, 1, 1e6, 1)),
    ...(Array.isArray(p.cast) ? { cast: p.cast.map((n) => String(n).slice(0, 80)).slice(0, 8) } : {}),
    ...(typeof p.castFor === "string" ? { castFor: p.castFor.slice(0, 1200) } : {}),
  };
};
const cleanMood = (m: Partial<BeatMood> | undefined): BeatMood | undefined =>
  m && SCORE_MOODS.includes(m.mood as ScoreMood) ? { mood: m.mood as ScoreMood, intensity: num(m.intensity, 0, 1, 0.5), ...(m.lift ? { lift: true } : {}) } : undefined;
const cleanBeat = (b: Partial<Beat>): Beat | undefined => {
  const text = String(b.text ?? "").trim();
  const id = String(b.id ?? "").trim();
  if (!id) return undefined;
  const card = cleanCard(b.card);
  const pictures = Array.isArray(b.pictures) ? b.pictures.slice(0, 2).map(cleanPicture) : [];
  const mood = cleanMood(b.mood);
  const pulled = Array.isArray(b.pulled) ? b.pulled.map((w) => String(w).trim().slice(0, 40)).filter(Boolean).slice(0, 4) : [];
  const chapter = String(b.chapter ?? "").trim().slice(0, 80);
  const scene = String(b.scene ?? "").trim().slice(0, 400);
  // desk-shorts.md § 6: a long beat's sentences as recorded, and a short beat's part of them. Every page save comes through here, so a field missing below is a field lost.
  const sentences = Array.isArray(b.sentences) ? b.sentences.slice(0, 80).flatMap((x) => (x && String(x.text ?? "").trim() ? [{ text: String(x.text).trim().slice(0, 1000), seconds: num(x.seconds, 0, 1e5, 0) }] : [])) : [];
  const part =
    b.part && typeof b.part === "object" && String(b.part.said ?? "").trim()
      ? { first: Math.round(num(b.part.first, 1, 80, 1)), last: Math.round(num(b.part.last, 1, 80, 1)), said: String(b.part.said).trim().slice(0, 4000) }
      : undefined;
  return {
    id,
    text,
    ...(b.from ? { from: String(b.from) } : {}),
    ...(b.changed ? { changed: true } : {}),
    ...(card ? { card } : {}),
    ...(scene ? { scene } : {}),
    ...(pictures.length ? { pictures } : {}),
    ...(mood ? { mood } : {}),
    ...(pulled.length ? { pulled } : {}),
    ...(chapter ? { chapter } : {}),
    ...(typeof b.seconds === "number" && b.seconds > 0 ? { seconds: num(b.seconds, 0, 1e5, 0) } : {}),
    ...(sentences.length ? { sentences } : {}),
    ...(part ? { part } : {}),
  };
};
const cleanCut = (c: Partial<Cut>, kind: Cut["kind"]): Cut | undefined => {
  const id = String(c.id ?? "").trim();
  if (!id) return undefined;
  const beats = (Array.isArray(c.beats) ? c.beats : []).flatMap((b) => {
    const x = cleanBeat(b as Partial<Beat>);
    return x && (x.text || x.from) ? [x] : [];
  });
  const state = c.state === "kept" || c.state === "binned" || c.state === "suggested" ? c.state : undefined;
  return {
    id,
    kind,
    title: String(c.title ?? "").trim(),
    ...(c.hook ? { hook: String(c.hook).trim() } : {}),
    ...(c.why ? { why: String(c.why).trim() } : {}),
    ...(c.check ? { check: String(c.check).trim().slice(0, 300) } : {}),
    ...(c.problem ? { problem: String(c.problem).trim().slice(0, 300) } : {}),
    ...(c.join ? { join: String(c.join).trim().slice(0, 300) } : {}),
    ...(typeof c.score === "number" ? { score: num(c.score, 0, 10, 0) } : {}),
    ...(Array.isArray(c.hookDrafts) && c.hookDrafts.length ? { hookDrafts: c.hookDrafts.slice(0, 6).flatMap((d) => (d?.text ? [{ text: String(d.text).trim().slice(0, 200), source: String(d.source ?? "").trim().slice(0, 60) }] : [])) } : {}),
    ...(state ? { state } : {}),
    ...(c.binReason?.trim() ? { binReason: String(c.binReason).trim().slice(0, 300) } : {}),
    ...(c.reshapedFrom ? { reshapedFrom: String(c.reshapedFrom) } : {}),
    ...(c.post && typeof c.post === "object" ? { post: { title: String(c.post.title ?? "").trim().slice(0, 100), description: String(c.post.description ?? "").trim().slice(0, 1000), tags: String(c.post.tags ?? "").trim().slice(0, 500) } } : {}),
    beats,
  };
};

const cleanTake = (t: Partial<ScriptTake>): ScriptTake | undefined => {
  const file = String(t.file ?? "").replace(/(^|\/)\.\.(?=\/|$)/g, "").replace(/^\/+/, "");
  if (!file) return undefined;
  const seconds = num(t.seconds, 0, 1e6, 0);
  const keep = Array.isArray(t.keep)
    ? t.keep
        .map((k) => ({ start: num(k.start, 0, seconds || 1e6, 0), end: num(k.end, 0, seconds || 1e6, 0) }))
        .filter((k) => k.end - k.start > 0.02)
        .sort((a, b) => a.start - b.start)
    : undefined;
  const spans =
    t.spans && typeof t.spans === "object"
      ? Object.fromEntries(
          Object.entries(t.spans as Record<string, { start?: unknown; end?: unknown }>)
            .slice(0, 80)
            .map(([b, k]) => [String(b), { start: num(k?.start, 0, seconds || 1e6, 0), end: num(k?.end, 0, seconds || 1e6, 0) }] as const)
            .filter(([, k]) => k.end - k.start > 0.05),
        )
      : undefined;
  return {
    file,
    seconds,
    recordedAt: String(t.recordedAt ?? ""),
    words: Array.isArray(t.words) ? t.words.map((w) => ({ text: String(w.text ?? ""), start: num(w.start, 0, 1e6, 0), end: num(w.end, 0, 1e6, 0), ...(w.hidden ? { hidden: true } : {}) })) : [],
    ...(t.transcribed ? { transcribed: true } : {}),
    ...(keep?.length ? { keep } : {}),
    ...(Array.isArray(t.assign) && t.assign.length ? { assign: t.assign.map(String).slice(0, 40) } : {}),
    ...(spans && Object.keys(spans).length ? { spans } : {}),
  };
};

export const readScript = (g: GameConfig, id: string): Script | undefined => {
  migrateIdeas(g);
  const p = pathOf(g, id);
  if (!existsSync(p)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<Script>;
    if (!raw || typeof raw !== "object" || !raw.id) return undefined;
    return {
      ...emptyScript(raw.id, raw.title ?? "", raw.source ?? "", raw.createdAt),
      ...raw,
      sources: Array.isArray(raw.sources) ? raw.sources : [],
      shorts: Array.isArray(raw.shorts) ? raw.shorts : [],
      takes: Array.isArray(raw.takes) ? raw.takes.flatMap((t) => cleanTake(t) ?? []) : [],
      gap: num(raw.gap, 0, 3, DEFAULT_GAP),
    };
  } catch {
    return undefined;
  }
};

/** Newest first. */
export const listScripts = (g: GameConfig): ScriptSummary[] => {
  migrateIdeas(g);
  if (!existsSync(dir(g))) return [];
  return readdirSync(dir(g))
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      const s = readScript(g, f.replace(/\.json$/, ""));
      return s ? [summarise(s)] : [];
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
};

export const addScript = (g: GameConfig, title: string, source = ""): Script => {
  const t = title.trim() || "Untitled";
  return write(g, emptyScript(crypto.randomUUID(), t, source.trim()));
};

export const updateScript = (g: GameConfig, id: string, patch: ScriptPatch): Script => {
  const s = readScript(g, id);
  if (!s) throw new Error(`no script ${id}`);
  if (patch.title !== undefined && patch.title.trim()) s.title = patch.title.trim();
  // A script from a Google Doc takes its words from the Doc (Pull the latest), never from the page.
  if (patch.source !== undefined && !s.doc) s.source = String(patch.source);
  if (patch.gap !== undefined) s.gap = num(patch.gap, 0, 3, s.gap);
  if (patch.theme !== undefined) s.theme = String(patch.theme) || undefined;
  if (patch.look !== undefined) s.look = String(patch.look) || undefined;
  if (patch.cast !== undefined) {
    const cast = (Array.isArray(patch.cast) ? patch.cast : []).flatMap((c) => (c?.name?.trim() && c.look?.trim() ? [{ name: String(c.name).trim(), look: String(c.look).trim() }] : []));
    s.cast = cast.length ? cast : undefined;
  }
  // Any style the Desk knows (PICTURE_STYLES): a hand-kept list here dropped conté silently (11-05).
  if (patch.pictureStyle && patch.pictureStyle in PICTURE_STYLES) s.pictureStyle = patch.pictureStyle;
  // Any kind the Desk knows (VISUALS), the same way.
  if (patch.visuals && patch.visuals in VISUALS) s.visuals = patch.visuals === "pictures" ? undefined : patch.visuals;
  if (patch.titles !== undefined) s.titles = (Array.isArray(patch.titles) ? patch.titles : []).flatMap((t) => (t?.id ? [{ id: String(t.id), text: String(t.text ?? "").slice(0, 100), ...(t.why ? { why: String(t.why) } : {}) }] : []));
  if (patch.writeup !== undefined) {
    // The words are the page's to change; where it was saved is the server's.
    const w = patch.writeup;
    s.writeup = w
      ? {
          title: String(w.title ?? "").slice(0, 120),
          description: String(w.description ?? "").slice(0, 300),
          ...(String(w.summary ?? "").trim() ? { summary: String(w.summary).slice(0, 600) } : {}),
          slug: slugify(String(w.slug ?? "")),
          body: String(w.body ?? "").slice(0, 60000),
          ...(youtubeId(String(w.youtube ?? "")) ? { youtube: youtubeId(String(w.youtube ?? "")) } : {}),
          ...(isoDate(String(w.date ?? "")) ? { date: isoDate(String(w.date ?? "")) } : {}),
          // The cover is one of the thumbnail tries, which only ever come from the server.
          ...(typeof w.cover === "string" && (s.thumbnails ?? []).some((t) => t.candidates.includes(w.cover!)) ? { cover: w.cover } : {}),
          writtenAt: String(w.writtenAt ?? s.writeup?.writtenAt ?? new Date().toISOString()),
          ...(s.writeup?.saved ? { saved: s.writeup.saved } : {}),
        }
      : undefined;
  }
  if (patch.youtube !== undefined) s.youtube = patch.youtube ? { description: String(patch.youtube.description ?? "").slice(0, 5000), tags: String(patch.youtube.tags ?? "").slice(0, 500) } : undefined;
  // A picture lands on a beat from the background (makeSketches) while the page may be mid-edit: a src only
  // ever comes from the server, so one the page doesn't know about yet is kept.
  const known = new Map(cutsOf(s).flatMap((c) => c.beats.map((b) => [b.id, b.card] as const)));
  const keepSrc = (c: Cut): Cut => ({ ...c, beats: c.beats.map((b) => (b.card && !b.card.src && known.get(b.id)?.src && known.get(b.id)?.kind === "sketch" && b.card.kind === "sketch" && known.get(b.id)?.prompt === b.card.prompt ? { ...b, card: { ...b.card, src: known.get(b.id)!.src } } : b)) });
  // Same for pictures: candidates only ever come from the server (made, or Tom's own uploaded), so any the page
  // hasn't seen yet are kept, and so is a choice the server made that the page hasn't caught up with.
  const knownPics = new Map(cutsOf(s).flatMap((c) => c.beats.map((b) => [b.id, b.pictures ?? []] as const)));
  const knownBeats = new Map(cutsOf(s).flatMap((c) => c.beats.map((b) => [b.id, b] as const)));
  const keepPics = (c: Cut): Cut => ({
    ...c,
    beats: c.beats.map((b) => {
      const was = knownBeats.get(b.id);
      // The story (planStory) and the prompts (writePrompts) land on beats from the background while the page
      // may be mid-edit. The page never clears a scene line or a plan itself, so ones it doesn't know about
      // yet are kept: a story line with its mood, pulled word and chapter; a plan with its pictures.
      if (was?.scene && !b.scene) b = { ...b, scene: was.scene, mood: was.mood, pulled: was.pulled, chapter: was.chapter };
      const had = knownPics.get(b.id);
      if (!had?.length) return b;
      if (!b.pictures) return { ...b, pictures: had };
      return {
        ...b,
        pictures: b.pictures.map((p, k) => {
          const h = had[k];
          if (!h) return p;
          const missed = h.candidates.filter((x) => !p.candidates.includes(x));
          return missed.length ? { ...p, candidates: [...p.candidates, ...missed], chosen: h.chosen ?? p.chosen, error: h.error } : p;
        }),
      };
    }),
  });
  if (patch.long !== undefined) s.long = patch.long ? keepPics(keepSrc(cleanCut(patch.long, "long")!)) : undefined;
  if (patch.shorts !== undefined) s.shorts = (Array.isArray(patch.shorts) ? patch.shorts : []).flatMap((c) => cleanCut(c, "short") ?? []).map(keepSrc);
  if (patch.takes !== undefined) {
    // The page only ever changes a take's kept regions and its words: the files are the server's.
    const mine = new Map(s.takes.map((t) => [t.file, t]));
    s.takes = (Array.isArray(patch.takes) ? patch.takes : []).flatMap((t) => {
      const c = cleanTake(t);
      const was = c && mine.get(c.file);
      if (!c || !was) return [];
      // Kept regions, the beats it's assigned to and where its beats were dragged are the page's to change (one the page cleared goes: Reset really resets).
      const { assign: _a, keep: _k, spans: _s, ...rest } = was;
      return [{ ...rest, words: c.words.length ? c.words : was.words, ...(c.keep ? { keep: c.keep } : {}), ...(c.assign ? { assign: c.assign } : {}), ...(c.spans ? { spans: c.spans } : {}) }];
    });
    // A take the page didn't send is not deleted this way (that's the DELETE route): it stays.
    for (const t of s.takes.length < mine.size ? [...mine.values()].filter((t) => !s.takes.some((x) => x.file === t.file)) : []) s.takes.push(t);
  }
  if (patch.thumbnails !== undefined) {
    // Ideas and their pictures only ever come from the server (planned, made, or Tom's own uploaded): the page
    // changes the words, the accent, the mirror, the title it's for, the prompt and which try is chosen, and can drop an idea.
    // The chosen try can be another idea's picture: it's borrowed, and joins this idea's tries.
    const had = new Map((s.thumbnails ?? []).map((t) => [t.id, t]));
    const pictures = new Set([...had.values()].flatMap((t) => t.candidates));
    // An idea the page dropped is remembered, so the next ideas don't bring it straight back.
    const kept = new Set((Array.isArray(patch.thumbnails) ? patch.thumbnails : []).map((t) => String(t?.id)));
    const dropped = [...had.values()].filter((t) => !kept.has(t.id) && t.prompt.trim()).map((t) => ({ prompt: t.prompt, words: t.words }));
    if (dropped.length) s.thumbnailsDropped = [...(s.thumbnailsDropped ?? []), ...dropped].slice(-40);
    s.thumbnails = (Array.isArray(patch.thumbnails) ? patch.thumbnails : []).flatMap((t) => {
      const h = had.get(String(t?.id));
      if (!h) return [];
      const seen = Array.isArray(t.candidates) ? t.candidates : [];
      // A picture that landed since the page last looked stays the chosen one.
      const missed = h.candidates.some((c) => !seen.includes(c));
      const chosen = !missed && t.chosen && pictures.has(t.chosen) ? t.chosen : h.chosen;
      const candidates = chosen && !h.candidates.includes(chosen) ? [...h.candidates, chosen] : h.candidates;
      const mirror = typeof t.mirror === "boolean" ? t.mirror : undefined;
      const forTitle = typeof t.forTitle === "string" ? t.forTitle.slice(0, 40) : undefined;
      // `side` (which side the words went) is gone since 11-30: the words are always on the left.
      const { side: _side, ...kept } = h as typeof h & { side?: unknown };
      return [{ ...kept, candidates, prompt: typeof t.prompt === "string" ? t.prompt : h.prompt, words: typeof t.words === "string" ? t.words.slice(0, 60) : h.words, accent: t.accent === "white" ? "white" : "red", mirror, forTitle, chosen }];
    });
  }
  if (patch.done === true && !s.done) s.done = new Date().toISOString();
  if (patch.done === false) delete s.done;
  s.updatedAt = new Date().toISOString();
  return write(g, s);
};

/** The store's own write, for the rewrite steps (already clean). */
export const saveScript = (g: GameConfig, s: Script): Script => write(g, { ...s, updatedAt: new Date().toISOString() });

export const removeScript = (g: GameConfig, id: string): void => {
  const p = pathOf(g, id);
  if (existsSync(p)) unlinkSync(p);
};

/**
 * Tom's own scripts, in full, as the voice for Claude to match: every
 * script with a source except the one being rewritten, done or not,
 * newest first, until `maxWords` words are in. That is the one signal
 * that is actually his; nothing invented stands in for it.
 */
export const voiceSamples = (g: GameConfig, except: string, maxWords = 20000): string[] => {
  const out: string[] = [];
  let words = 0;
  for (const s of listScripts(g)
    .filter((s) => s.hasSource && s.id !== except)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))) {
    const full = readScript(g, s.id);
    // His words and headings, not his notes (a Sources list isn't voice).
    const text = full ? forRewrite(full.source).trim() : undefined;
    if (!text) continue;
    const n = text.split(/\s+/).length;
    if (words + n > maxWords && out.length) break;
    out.push(text);
    words += n;
  }
  return out;
};

export const addTakeToScript = (g: GameConfig, id: string, take: ScriptTake): Script => {
  const s = readScript(g, id);
  if (!s) throw new Error(`no script ${id}`);
  return saveScript(g, { ...s, takes: [...s.takes, take] });
};
export const removeTakeFromScript = (g: GameConfig, id: string, file: string): { script: Script; take?: ScriptTake } => {
  const s = readScript(g, id);
  if (!s) throw new Error(`no script ${id}`);
  const take = s.takes.find((t) => t.file === file);
  return { script: saveScript(g, { ...s, takes: s.takes.filter((t) => t.file !== file) }), take };
};
