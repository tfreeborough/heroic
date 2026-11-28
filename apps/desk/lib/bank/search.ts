/**
 * Finding footage (docs/design/desk-assets.md). Two layers, both on this
 * machine: the words you typed against everything written about each video
 * (exact, so "bidewell" finds every Bidewell clip), and their meaning
 * against each description and each moment, through a small local
 * embedding model, so a search in your own words still lands. A result
 * can point at a moment inside a video, not only the video.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BANK_DIR, listAssets } from "./store";
import { type Asset, type Hit, transcriptLines } from "./types";

const MODEL = "Xenova/all-MiniLM-L6-v2";
const VECTORS = join(BANK_DIR, "vectors");
mkdirSync(VECTORS, { recursive: true });

type Embedder = (texts: string[], opts: { pooling: "mean"; normalize: boolean }) => Promise<{ tolist: () => number[][] }>;
let pipe: Promise<Embedder> | null = null;
const embedder = (): Promise<Embedder> => (pipe ??= import("@huggingface/transformers").then(({ pipeline }) => pipeline("feature-extraction", MODEL, { dtype: "fp32" }) as unknown as Promise<Embedder>));

const embed = async (texts: string[]): Promise<Float32Array[]> => {
  const out: Float32Array[] = [];
  const e = await embedder();
  for (let i = 0; i < texts.length; i += 32) for (const v of (await e(texts.slice(i, i + 32), { pooling: "mean", normalize: true })).tolist()) out.push(Float32Array.from(v));
  return out;
};

/** A thing about a video that can be matched: the video as a whole, a moment, or a stretch of what was said. */
type Piece = { text: string; at?: number; end?: number };
const pieces = (a: Asset): Piece[] => [
  { text: [a.name, a.subject, a.kind, a.description, a.tags.join(", "), a.note].filter(Boolean).join(". ") },
  ...a.moments.map((m) => ({ text: m.what, at: m.start, end: m.end })),
  ...(a.spoken === "none" ? [] : transcriptLines(a.transcript, 20).map((l) => ({ text: l.text, at: l.at, end: l.end }))),
];

type Indexed = { key: string; pieces: Piece[]; vectors: Float32Array[] };
const index = new Map<string, Indexed>();
const keyOf = (ps: Piece[]) => String(Bun.hash(MODEL + JSON.stringify(ps)));

/** An asset's vectors: from memory, from disk, or worked out now. They're derived, so they only live on this machine. */
const indexed = async (a: Asset): Promise<Indexed> => {
  const ps = pieces(a);
  const key = keyOf(ps);
  const have = index.get(a.id);
  if (have?.key === key) return have;
  const file = join(VECTORS, `${a.id}.json`);
  if (existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as { key: string; vectors: number[][] };
      if (saved.key === key) {
        const got = { key, pieces: ps, vectors: saved.vectors.map((v) => Float32Array.from(v)) };
        index.set(a.id, got);
        return got;
      }
    } catch {
      // Unreadable: made again below.
    }
  }
  const vectors = await embed(ps.map((p) => p.text));
  writeFileSync(file, JSON.stringify({ key, vectors: vectors.map((v) => [...v].map((x) => Math.round(x * 1e4) / 1e4)) }));
  const got = { key, pieces: ps, vectors };
  index.set(a.id, got);
  return got;
};

export const forget = (id: string) => {
  index.delete(id);
  rmSync(join(VECTORS, `${id}.json`), { force: true });
};

/** Get every asset's vectors ready (after an upload, so the first search isn't the one that waits). */
export const warm = async (): Promise<void> => {
  for (const a of listAssets()) await indexed(a);
};

const STOP = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "and", "or", "with", "for", "from", "is", "are", "my", "me", "i", "that", "this", "where", "when", "some", "any", "all", "clip", "clips", "footage", "video", "videos", "find", "show", "someone", "something", "somebody", "onto", "into", "it", "its", "there", "being", "by", "as", "be"]);
const termsOf = (q: string): string[] => q.toLowerCase().split(/[^a-z0-9']+/).filter((t) => t.length > 1 && !STOP.has(t));
/** `term` starts a word in `hay` (so "boss" finds "bosses", not "emboss"). */
const has = (hay: string, term: string) => new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(hay);
const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};

/** How close a meaning has to be to count, and how many near-misses to offer. */
const NEAR = 0.27;
const MOST = 40;

export const search = async (q: string): Promise<Hit[]> => {
  const assets = listAssets();
  const terms = termsOf(q);
  if (!q.trim()) return [];
  const exact: Hit[] = [];
  const found = new Set<string>();

  if (terms.length) {
    for (const a of assets) {
      const fields: [string, number][] = [
        [`${a.subject} ${a.name} ${a.tags.join(" ")} ${a.kind} ${a.source.channel ?? ""}`.toLowerCase(), 3],
        [`${a.description} ${a.note} ${a.source.title ?? ""} ${a.fileName}`.toLowerCase(), 2],
      ];
      const parts = pieces(a).slice(1);
      const lower = parts.map((p) => p.text.toLowerCase());
      let score = 0;
      let all = true;
      for (const t of terms) {
        const head = fields.reduce((s, [hay, w]) => s + (has(hay, t) ? w : 0), 0);
        const inPart = lower.some((l) => has(l, t));
        if (!head && !inPart) {
          all = false;
          break;
        }
        score += head + (inPart ? 1 : 0);
      }
      if (!all) continue;
      // The moment or line with the most of the words in it is where the card opens.
      let best = -1;
      let bestN = 0;
      lower.forEach((l, i) => {
        const n = terms.filter((t) => has(l, t)).length;
        if (n > bestN) [best, bestN] = [i, n];
      });
      const p = best >= 0 ? parts[best] : undefined;
      exact.push({ id: a.id, score: 10 + score, why: "words", ...(p ? { at: p.at, end: p.end, what: p.text } : {}) });
      found.add(a.id);
    }
    exact.sort((a, b) => b.score - a.score);
  }

  const near: Hit[] = [];
  const [qv] = await embed([q]);
  for (const a of assets) {
    if (found.has(a.id)) continue;
    const ix = await indexed(a);
    let best = 0;
    let bestSim = -1;
    ix.vectors.forEach((v, i) => {
      // A moment has to beat the whole-video match clearly to be the answer.
      const sim = dot(qv!, v) - (i === 0 ? 0 : 0.02);
      if (sim > bestSim) [best, bestSim] = [i, sim];
    });
    if (bestSim < NEAR) continue;
    const p = ix.pieces[best]!;
    near.push({ id: a.id, score: bestSim, why: "meaning", ...(p.at !== undefined ? { at: p.at, end: p.end, what: p.text } : {}) });
  }
  near.sort((a, b) => b.score - a.score);
  // Next to a strong match, a faint one is noise: keep what's within reach of the best.
  const floor = (near[0]?.score ?? 0) * 0.65;
  return [...exact, ...near.filter((h) => h.score >= floor).slice(0, MOST)];
};
