/** The footage bank's calls (docs/design/desk-assets.md). The bank is one for the studio, so only `use` and `adopt` name a game. */
import type { Asset, AssetLite, BankJob, Hit, Subject } from "../lib/bank/types";
import type { ImportJob } from "../lib/imports";

export type BankState = { ready: boolean; claude: boolean; whisper: boolean; ytdlp: boolean; assets: AssetLite[]; subjects: Subject[]; jobs: BankJob[]; spent: number; bytes: number };
export type Waiting = { waiting: number; bytes: number; seconds: number };

const j = async <T>(res: Response): Promise<T> => {
  const text = await res.text();
  let data: T & { error?: string };
  try {
    data = JSON.parse(text) as T & { error?: string };
  } catch {
    if (res.status === 404) throw new Error("The Desk's server doesn't know the footage bank yet. It was started before the code changed: stop it (Ctrl+C) and run `bun run desk` again.");
    throw new Error(text.slice(0, 200) || res.statusText);
  }
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data;
};
const enc = encodeURIComponent;
const send = (method: string, url: string, body?: unknown) => fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export const bank = {
  state: () =>
    fetch("/api/bank").then(
      (r) => j<BankState>(r),
      // No answer at all: the Desk isn't running.
      () => Promise.reject(new Error("The Desk has stopped answering. Start it again in the terminal (bun run desk). Anything that had finished uploading is kept and carries on from where it was.")),
    ),
  refresh: () => send("POST", "/api/bank/refresh").then((r) => j<{ changed: number }>(r)),
  search: (q: string) => fetch(`/api/bank/search?q=${enc(q)}`).then((r) => j<{ hits: Hit[] }>(r)),
  asset: (id: string) => fetch(`/api/bank/assets/${enc(id)}`).then((r) => j<Asset>(r)),
  save: (id: string, patch: Partial<Pick<Asset, "name" | "subject" | "kind" | "tags" | "description" | "note" | "hint">> & { unlock?: string[] }) => send("PATCH", `/api/bank/assets/${enc(id)}`, patch).then((r) => j<Asset>(r)),
  /** Out of the bank. Refused when an edit has it on its timeline, unless `anyway`. */
  remove: async (id: string, anyway = false): Promise<{ ok: true } | { error: string; used: { game: string; name: string }[] }> => {
    const r = await send("DELETE", `/api/bank/assets/${enc(id)}${anyway ? "?anyway=1" : ""}`);
    if (r.status === 409) return (await r.json()) as { error: string; used: { game: string; name: string }[] };
    return j<{ ok: true }>(r);
  },
  retag: (id: string) => send("POST", `/api/bank/assets/${enc(id)}/retag`).then((r) => j<BankJob>(r)),
  link: (url: string, opts: { subject?: string; hint?: string }) => send("POST", "/api/bank/link", { url, ...opts }).then((r) => j<BankJob>(r)),
  saveSubjects: (subjects: Subject[]) => send("PUT", "/api/bank/subjects", { subjects }).then((r) => j<{ subjects: Subject[] }>(r)),
  addRef: (subject: string, asset: string, frame: number) => send("POST", "/api/bank/subjects/ref", { subject, asset, frame }).then((r) => j<{ subjects: Subject[] }>(r)),
  thumb: (id: string) => `/api/bank/assets/${enc(id)}/thumb`,
  video: (id: string) => `/api/bank/assets/${enc(id)}/video`,
  frame: (id: string, n: number) => `/api/bank/assets/${enc(id)}/frames/${n}`,
  /** The timeline's filmstrip of a banked video, `frames` pictures across. */
  strip: (id: string, frames = 24) => `/api/bank/assets/${enc(id)}/strip?frames=${frames}`,
  /** The picture at `at` seconds into a banked video. */
  frameAt: (id: string, at: number) => `/api/bank/assets/${enc(id)}/frame?at=${at.toFixed(1)}`,
  ref: (path: string) => `/api/bank/ref?path=${enc(path)}`,
  /** A file from this Mac. Upload progress through `onProgress` (0–1); what happens after is a job in state(). */
  upload: (file: File, opts: { subject?: string; hint?: string }, onProgress?: (p: number) => void) =>
    new Promise<BankJob>((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", `/api/bank/upload?name=${enc(file.name)}${opts.subject ? `&subject=${enc(opts.subject)}` : ""}${opts.hint ? `&hint=${enc(opts.hint)}` : ""}`);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      x.onload = () => {
        try {
          const data = JSON.parse(x.responseText) as BankJob & { error?: string };
          if (x.status >= 200 && x.status < 300) resolve(data);
          else reject(new Error(data.error ?? x.statusText));
        } catch {
          reject(new Error(x.status === 404 ? "The Desk's server doesn't know the footage bank yet: stop it (Ctrl+C) and run `bun run desk` again." : x.responseText.slice(0, 200)));
        }
      };
      x.onerror = () => reject(new Error("the Desk stopped answering before this one landed. Start it again and add this file again"));
      x.send(file);
    }),
  use: (game: string, id: string, range: { start?: number; end?: number } = {}) => send("POST", `/api/${enc(game)}/bank/use`, { id, ...range }).then((r) => j<ImportJob>(r)),
  waiting: (game: string) => fetch(`/api/${enc(game)}/bank/adopt`).then((r) => j<Waiting>(r)),
  adopt: (game: string, limit?: number) => send("POST", `/api/${enc(game)}/bank/adopt`, limit ? { limit } : {}).then((r) => j<{ jobs: BankJob[] }>(r)),
};

export const gb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
