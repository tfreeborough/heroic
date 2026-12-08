/**
 * The Desk — `bun run desk` at the repo root. One local page for the whole
 * promo loop of every registered game (games.ts): raw clips in (Drive),
 * cleanup (ffmpeg), template + props → render (Remotion), and the library
 * of finished videos (+ Drive upload).
 *
 * Bun bundles the React page from index.html itself (HMR in dev); the API
 * is plain JSON under /api/<game>/…. A game's public dir is served at
 * /g/<game>/… for the page, AND at the root for whichever game the page
 * last selected (cookie) — that's what the templates' staticFile() paths
 * resolve to inside the live preview.
 */
import { existsSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import index from "./index.html";
import { type GameConfig, type GameRoutes } from "./game";
import { GAMES, gameById } from "./games";
import { type CleanupSpec, cleanupClip, ffprobe, filmstripAsync, thumbnail } from "./lib/ffmpeg";
import { footageDir, listBinned, listClips, publicDir, readSidecar, restoreClip, safeShelf, syncFootage, trashClip, writeSidecar } from "./lib/footage";
import { jobs, renderStillTo, rendersDir, startRender } from "./lib/render";
import { deleteBatch, deleteRender, listBatches, listRenders, uploadRenders } from "./lib/renders";
import { hasClaude } from "./lib/draft";
import { PICTURE_STYLES, type PictureStyle, type ScriptPatch, longEdits } from "./lib/scripts";
import { addScript, addTakeToScript, listScripts, readScript, removeScript, removeTakeFromScript, updateScript } from "./lib/scriptsStore";
import { adjustScript, anotherShort, binEdit, castRefsMaking, chooseCastRef, hasClaude as hasRewriter, makeCastRefs, makePictures, makeThumbnails, chooseScore, organise, ownPicture, ownThumbnail, pendingPictures, planState, planStory, planThumbnails, redoBeat, redoCut, redoPicturePrompt, remakeScore, scriptScores, rewriteScript, planTitles, ownSiteStill, saveArticle, findStills, videoPublishDate, writeArticle, writePrompts, writeYouTube, writeShortPost, draftHooks, findShorts, reshapeShort, previewShort, renderShorts, shortRenderState, shortsState } from "./lib/scriptSteps";
import { scoreState } from "./lib/score";
import { decide, researchState, startResearch } from "./lib/researcher";
import { docModified, docPage, listDocs, pullDoc, unlinkDoc, warmDocs } from "./lib/scriptDocs";
import { hasImages } from "./lib/cards";
import { type PostPatch, movePost, presentSchedule, pruneSchedule, queueBatches, redraftPost, reflow, removePost, setIgnored, updatePost, updateSettings } from "./lib/scheduleStore";
import { type FootageSidecar, MEDIA_EXT, freshSidecar } from "./lib/sidecar";
import { type VoiceOver, voiceId } from "@heroic/voiceover";
import { backupTakes, deleteVoice, listVoices, openVoice, readVoice, resound, resoundTakes, saveTake, soundStrength, transcribeTake, trashTakes, voicePath, writeVoice } from "./lib/voice";
import { installWhisper, whisperStatus } from "./lib/whisper";
import { backupImports, importJobs, startImport } from "./lib/imports";
import { createSequence, footageSrc, listSequences, readSequence, saveGraphicPicture, sequenceFrom, sequencePath, trashSequence, writeSequence } from "./lib/sequences";
import type { Sequence, Take } from "@heroic/voiceover";
import { backfillCuts, bankJobs, resumeJobs, startLink, startRetag, startUpload } from "./lib/bank/ingest";
import * as r2 from "./lib/bank/r2";
import { forget, search, warm } from "./lib/bank/search";
import { deleteAsset, listAssets, mediaPath, newId, readAsset, readSubjects, refresh, refreshSubjects, saveAsset, saveSubjects, thumbFile } from "./lib/bank/store";
import { KINDS, type Asset, type Subject, lite } from "./lib/bank/types";
import { frameFile, stripFile } from "./lib/bank/stills";
import { cleanStill, quickStill, sourceInfo, stillSource } from "./lib/videoStills";
import { adopt, editsUsing, notInBank, useInGame } from "./lib/bank/use";
import { hasYtDlp, safeUrl } from "./lib/bank/youtube";

const PORT = Number(process.env.DESK_PORT ?? 3400);
// Something thrown where nothing could catch it (it has come from inside Bun's own stream code before) is
// said out loud and the Desk carries on: stopping would lose every upload and render in hand.
process.on("uncaughtException", (e) => console.error(`\n⚠ the Desk caught a stray error and carried on: ${(e as Error)?.stack ?? e}\n`));

const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (e: unknown, status = 500) => json({ error: (e as Error).message ?? String(e) }, status);
const safeName = (name: string) => basename(name); // never walk out of a folder

/** Most bytes one Range reply carries. An open-ended `bytes=N-` on a 200 MB
 * recording otherwise streams to the end: Chrome parks those half-read
 * streams, several <video>s use up its 6 connections, and a seek back dies
 * with PIPELINE_ERROR_READ. Short replies make it ask again as it goes. */
const RANGE_CHUNK = 4 * 1024 * 1024;

/** A file response that honours Range, so <video> can seek. */
const file = (path: string, req?: Request): Response => {
  if (!existsSync(path) || !statSync(path).isFile()) return new Response("not found", { status: 404 });
  const f = Bun.file(path);
  const range = req?.headers.get("range");
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!m) return new Response(f, { headers: { "Accept-Ranges": "bytes" } });
  const start = m[1] ? Number(m[1]) : Math.max(0, f.size - Number(m[2]));
  const end = Math.min(m[1] && m[2] ? Number(m[2]) : f.size - 1, f.size - 1, start + RANGE_CHUNK - 1);
  if (start > end || start >= f.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${f.size}` } });
  return new Response(f.slice(start, end + 1), {
    status: 206,
    headers: { "Content-Range": `bytes ${start}-${end}/${f.size}`, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Content-Type": f.type },
  });
};

/** Route helper: resolve :game or 404. */
const withGame = (fn: (g: GameConfig, req: Request & { params: Record<string, string> }) => Response | Promise<Response>) => (req: Request & { params: Record<string, string> }) => {
  const g = gameById(req.params.game ?? "");
  return g ? fn(g, req) : json({ error: `unknown game ${req.params.game}` }, 404);
};

// Each game's prepare step (e.g. sync icons from the game app) once at start.
for (const g of GAMES) {
  for (const cmd of g.prepare ?? []) {
    const p = Bun.spawnSync(cmd, { cwd: g.root, stdout: "inherit", stderr: "inherit" });
    if (p.exitCode !== 0) console.warn(`⚠ ${g.id}: ${cmd.join(" ")} exited ${p.exitCode}`);
  }
}

// The list of script Docs, asked for now: Drive can take a minute, and the picker shouldn't be the one waiting.
for (const g of GAMES) warmDocs(g);

// Each game's own server routes, from desk.server.ts beside its config.
const gameRoutes = new Map<string, GameRoutes>();
for (const g of GAMES) {
  const mod = join(g.root, "desk.server.ts");
  if (existsSync(mod)) gameRoutes.set(g.id, ((await import(mod)) as { routes: GameRoutes }).routes);
}

const server = Bun.serve({
  port: PORT,
  // Sync, cleanup and Drive upload answer only when the child process is done,
  // which can be minutes; Bun's default 10s idle timeout would drop the socket
  // under them. 255 is the ceiling Bun allows.
  idleTimeout: 255,
  // Screen recordings dropped on the page come up as one request body (Bun's default cap is 128 MB).
  maxRequestBodySize: 32 * 1024 ** 3,
  // Full page reloads on change, not hot swaps: the templates load as a lazy
  // chunk and a hot-swapped screen would keep the old one until a reload.
  development: { hmr: false, console: true },
  routes: {
    "/": index,
    "/api/games": {
      GET: () => json(GAMES.map((g) => ({ id: g.id, name: g.name, icon: `/g/${g.id}/${g.icon}`, fps: g.fps, formats: g.formats, footageFolderId: g.drive.footageFolderId, footageDir: g.footageDir, rendersDir: g.rendersDir, footagePublic: footageSrc(g, "").replace(/\/$/, "") }))),
    },

    // ── a game's own routes (its tabs' server side) ──
    "/api/:game/x/:name": withGame(async (g, req) => {
      const fn = gameRoutes.get(g.id)?.[`${req.method} ${req.params.name}`];
      if (!fn) return json({ error: `no ${req.method} ${req.params.name} for ${g.id}` }, 404);
      try {
        return await fn(req, g);
      } catch (e) {
        return fail(e);
      }
    }),

    // ── the footage bank: one for the studio, the same on every game's Desk (docs/design/desk-assets.md) ──
    "/api/bank": {
      GET: async () => {
        // Finished jobs stay ten minutes, so the page that started them sees them land.
        for (const [id, j] of bankJobs) if ((j.state === "done" && Date.now() - j.startedAt > 10 * 60_000) || (j.state === "failed" && Date.now() - j.startedAt > 6 * 3600_000)) bankJobs.delete(id);
        const assets = listAssets();
        return json({
          ready: r2.hasR2(),
          claude: hasClaude(),
          whisper: whisperStatus().ready,
          ytdlp: await hasYtDlp(),
          assets: assets.map(lite),
          subjects: readSubjects(),
          jobs: [...bankJobs.values()].sort((a, b) => b.startedAt - a.startedAt),
          spent: Math.round(assets.reduce((s, a) => s + (a.usage?.cost ?? 0), 0) * 100) / 100,
          bytes: assets.reduce((s, a) => s + a.facts.bytes, 0),
        });
      },
    },
    /** Look in R2 again (something added from another machine). */
    "/api/bank/refresh": { POST: () => Promise.all([refresh(), refreshSubjects()]).then(([changed]) => json({ changed }), fail) },
    /** A video from this Mac: the body is the file, `?name=` its name, `?subject=` and `?hint=` what was said about the batch. Answers once it's on disk; the rest is a job. */
    "/api/bank/upload": {
      POST: async (req) => {
        const q = new URL(req.url).searchParams;
        try {
          return json(await startUpload(req, safeName(q.get("name") ?? "video.mp4"), { subject: q.get("subject") || undefined, hint: q.get("hint") || undefined }));
        } catch (e) {
          return fail(e, 400);
        }
      },
    },
    /** A video from a link (YouTube): fetched by yt-dlp as a job. */
    "/api/bank/link": {
      POST: async (req) => {
        const body = (await req.json().catch(() => ({}))) as { url?: string; subject?: string; hint?: string };
        try {
          if (!(await hasYtDlp())) throw new Error("yt-dlp isn't installed. In a terminal: brew install yt-dlp");
          return json(startLink(safeUrl(String(body.url ?? "")), { subject: body.subject || undefined, hint: body.hint || undefined }));
        } catch (e) {
          return fail(e, 400);
        }
      },
    },
    "/api/bank/search": { GET: (req) => search(new URL(req.url).searchParams.get("q") ?? "").then((hits) => json({ hits }), fail) },
    /** The things the tagger knows on sight. */
    "/api/bank/subjects": {
      PUT: async (req) => {
        const body = (await req.json().catch(() => ({}))) as { subjects?: Subject[] };
        return saveSubjects(Array.isArray(body.subjects) ? body.subjects : []).then((subjects) => json({ subjects }), fail);
      },
    },
    /** A frame of a banked video as a reference picture for a subject. */
    "/api/bank/subjects/ref": {
      POST: async (req) => {
        const body = (await req.json().catch(() => ({}))) as { subject?: string; asset?: string; frame?: number };
        try {
          const subjects = readSubjects();
          const s = subjects.find((x) => x.name === body.subject);
          const a = readAsset(String(body.asset ?? ""));
          const n = Number(body.frame);
          if (!s || !a || !Number.isInteger(n) || n < 0 || n >= a.frames.length) throw new Error("no such subject or frame");
          if (s.refs.length >= 4) throw new Error(`${s.name} already has four reference pictures; take one off first`);
          const tmp = join(import.meta.dir, ".cache", "bank", `ref-${newId()}.jpg`);
          const path = `subjects/${newId()}.jpg`;
          await r2.getFile(mediaPath(a.id, `frames/${String(n).padStart(3, "0")}.jpg`), tmp);
          await r2.putFile(path, tmp, "image/jpeg");
          rmSync(tmp, { force: true });
          return json({ subjects: await saveSubjects(subjects.map((x) => (x === s ? { ...x, refs: [...x.refs, path] } : x))) });
        } catch (e) {
          return fail(e, 400);
        }
      },
    },
    /** A subject's reference picture, by its path. */
    "/api/bank/ref": {
      GET: (req) => {
        const path = new URL(req.url).searchParams.get("path") ?? "";
        return /^subjects\/[a-z0-9]+\.jpg$/.test(path) ? Response.redirect(r2.signed(path, 1), 302) : json({ error: "not a reference picture" }, 400);
      },
    },
    "/api/bank/assets/:id": {
      GET: (req) => {
        const a = readAsset(req.params.id);
        return a ? json(a) : json({ error: "not in the bank" }, 404);
      },
      /** Tom's own edits. A field he sets is his from then on: a re-tag leaves it alone (send `unlock` to hand one back). */
      PATCH: async (req) => {
        const a = readAsset(req.params.id);
        if (!a) return json({ error: "not in the bank" }, 404);
        const body = (await req.json().catch(() => ({}))) as Partial<Pick<Asset, "name" | "subject" | "kind" | "tags" | "description" | "note" | "hint">> & { unlock?: string[] };
        const next: Asset = { ...a };
        const locked = new Set(a.locked);
        if (typeof body.name === "string" && body.name.trim()) (next.name = body.name.trim()), locked.add("name");
        if (typeof body.subject === "string") (next.subject = body.subject.trim()), locked.add("subject");
        if (typeof body.kind === "string" && (KINDS as readonly string[]).includes(body.kind)) (next.kind = body.kind), locked.add("kind");
        if (Array.isArray(body.tags)) (next.tags = [...new Set(body.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean))]), locked.add("tags");
        if (typeof body.description === "string") (next.description = body.description.trim()), locked.add("description");
        if (typeof body.note === "string") next.note = body.note;
        if (typeof body.hint === "string") next.hint = body.hint;
        for (const k of body.unlock ?? []) locked.delete(k);
        next.locked = [...locked];
        return saveAsset(next).then(json, fail);
      },
      /** Out of the bank for good. An edit that has it on its timeline would be left with a hole, so that's refused (409, naming the edits) unless `?anyway=1`. */
      DELETE: (req) => {
        const used = new URL(req.url).searchParams.get("anyway") === "1" ? [] : editsUsing(GAMES, req.params.id);
        if (used.length) return json({ error: `It's on the timeline of ${used.length === 1 ? "an edit" : `${used.length} edits`} (${used.slice(0, 4).map((u) => u.name).join(", ")}${used.length > 4 ? "…" : ""}), which would be left with a hole where it was.`, used }, 409);
        return deleteAsset(req.params.id).then(() => {
          forget(req.params.id);
          return json({ ok: true });
        }, fail);
      },
    },
    "/api/bank/assets/:id/thumb": { GET: (req) => (readAsset(req.params.id) ? thumbFile(req.params.id).then((p) => new Response(Bun.file(p), { headers: { "Cache-Control": "max-age=86400" } }), fail) : json({ error: "not in the bank" }, 404)) },
    /**
     * A banked video, played straight from R2 (the browser, or a render, is sent on to a signed link and seeks in it by
     * itself). The small copy unless asked: `?copy=cut` is the one a video is rendered from (the original, until it has
     * one), `?copy=original` (or `?original=1`) the file as it arrived. The link is the same one for a few hours, so
     * what a browser has fetched it keeps.
     */
    "/api/bank/assets/:id/video": {
      GET: (req) => {
        const a = readAsset(req.params.id);
        if (!a) return json({ error: "not in the bank" }, 404);
        const q = new URL(req.url).searchParams;
        const copy = q.get("copy") ?? (q.get("original") === "1" ? "original" : "proxy");
        const file = copy === "cut" && a.cut ? "cut.mp4" : copy === "cut" || copy === "original" ? `original${a.ext}` : "proxy.mp4";
        return Response.redirect(r2.steady(mediaPath(a.id, file)), 302);
      },
    },
    /** A banked video's filmstrip for the timeline (`?frames=`), made from the small copy in R2 and kept. */
    "/api/bank/assets/:id/strip": {
      GET: (req) => {
        const a = readAsset(req.params.id);
        if (!a) return json({ error: "not in the bank" }, 404);
        return stripFile(a, Number(new URL(req.url).searchParams.get("frames") ?? 24) || 24).then((p) => new Response(Bun.file(p), { headers: { "Cache-Control": "max-age=86400" } }), fail);
      },
    },
    /** One frame of a banked video (`?at=` seconds, to the nearest half), for the editor's framing panel. */
    "/api/bank/assets/:id/frame": {
      GET: (req) => {
        const a = readAsset(req.params.id);
        if (!a) return json({ error: "not in the bank" }, 404);
        return frameFile(a, Number(new URL(req.url).searchParams.get("at") ?? 0) || 0).then((p) => new Response(Bun.file(p), { headers: { "Cache-Control": "max-age=86400" } }), fail);
      },
    },
    "/api/bank/assets/:id/frames/:n": {
      GET: (req) => {
        const a = readAsset(req.params.id);
        const n = Number(req.params.n);
        return a && Number.isInteger(n) && n >= 0 && n < a.frames.length ? Response.redirect(r2.signed(mediaPath(a.id, `frames/${String(n).padStart(3, "0")}.jpg`), 1), 302) : json({ error: "no such frame" }, 404);
      },
    },
    "/api/bank/assets/:id/retag": {
      POST: (req) => {
        try {
          return json(startRetag(req.params.id));
        } catch (e) {
          return fail(e, 400);
        }
      },
    },
    /** A banked video (or `start`–`end` seconds of it) into this game's footage: a job on the Clips page's import list. */
    "/api/:game/bank/use": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { id?: string; start?: number; end?: number; shelf?: string };
        try {
          return json(useInGame(g, String(body.id ?? ""), { ...(typeof body.start === "number" ? { start: body.start } : {}), ...(typeof body.end === "number" ? { end: body.end } : {}) }, safeShelf(body.shelf ?? "")));
        } catch (e) {
          return fail(e, 400);
        }
      }),
    },
    /** This game's own recordings that aren't in the bank yet (GET: how many), and putting them in (POST, `limit` for a trial run). */
    "/api/:game/bank/adopt": {
      GET: withGame((g) => {
        const waiting = notInBank(g);
        return json({ waiting: waiting.length, bytes: waiting.reduce((s, c) => s + c.facts.bytes, 0), seconds: Math.round(waiting.reduce((s, c) => s + c.facts.seconds, 0)) });
      }),
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { limit?: number };
        try {
          return json({ jobs: adopt(g, typeof body.limit === "number" && body.limit > 0 ? Math.floor(body.limit) : undefined) });
        } catch (e) {
          return fail(e, 400);
        }
      }),
    },

    // ── raw clips ──
    "/api/:game/clips": { GET: withGame((g) => json(listClips(g))) },
    "/api/:game/clips/sync": {
      POST: withGame(async (g, req) => json(await syncFootage(g, { offline: new URL(req.url).searchParams.get("offline") === "1" }))),
    },
    /** What's been binned; restore puts a recording back (from .trash/, or off the ledger so Drive re-sends it). */
    /** A recording from the Mac: the body is the file, `?name=` its name. Answers once it's on disk; the convert runs on (poll GET). */
    "/api/:game/imports": {
      GET: withGame((g) => json([...importJobs.values()].filter((j) => j.game === g.id).sort((a, b) => b.startedAt - a.startedAt).slice(0, 20))),
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        const name = safeName(q.get("name") ?? "recording.mov");
        if (!req.body) return json({ error: "no file" }, 400);
        try {
          return json(await startImport(g, name, req, safeShelf(q.get("shelf") ?? "")));
        } catch (e) {
          return fail(e, 400);
        }
      }),
    },
    "/api/:game/imports/backup": {
      POST: withGame(async (g) => {
        try {
          return json(await backupImports(g));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    "/api/:game/bin": { GET: withGame((g) => json(listBinned(g))) },
    "/api/:game/bin/:file/restore": { POST: withGame((g, req) => json(restoreClip(g, safeName(decodeURIComponent(req.params.file!))))) },
    "/api/:game/clips/:file": {
      GET: withGame((g, req) => {
        const side = readSidecar(g, safeName(decodeURIComponent(req.params.file!)));
        return side ? json(side) : json({ error: "no such clip" }, 404);
      }),
      /** Save the sidecar's editable fields (title/line/note/crop…). */
      PUT: withGame(async (g, req) => {
        const name = safeName(decodeURIComponent(req.params.file!));
        const prev = readSidecar(g, name);
        if (!prev) return json({ error: "no such clip" }, 404);
        const patch = (await req.json()) as Partial<FootageSidecar>;
        const next: FootageSidecar = { ...prev, ...patch, file: prev.file, facts: prev.facts };
        // A shelf is a folder name; an empty one means unshelved (the key goes, not an empty string).
        if ("shelf" in patch) {
          const shelf = safeShelf(patch.shelf ?? "");
          if (shelf) next.shelf = shelf;
          else delete next.shelf;
        }
        writeSidecar(g, next);
        return json(next);
      }),
      DELETE: withGame((g, req) => {
        trashClip(g, safeName(decodeURIComponent(req.params.file!)));
        return json({ ok: true });
      }),
    },
    "/api/:game/clips/:file/thumb": {
      GET: withGame(async (g, req) => {
        const name = safeName(decodeURIComponent(req.params.file!));
        const at = Number(new URL(req.url).searchParams.get("at") ?? 1);
        try {
          return file(await thumbnail(join(footageDir(g), name), Math.max(0, at), 480, req.signal));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    "/api/:game/clips/:file/strip": {
      /** `?frames=` = how many frames across the whole recording: the editor asks for more on a long one, and more again zoomed in.
       * Capped so the tiled JPEG stays under its 65,535px width limit. */
      GET: withGame(async (g, req) => {
        const name = safeName(decodeURIComponent(req.params.file!));
        const side = readSidecar(g, name);
        if (!side) return json({ error: "no such clip" }, 404);
        const tileWidth = (120 * (side.facts.width || 9)) / (side.facts.height || 16);
        const most = Math.max(24, Math.min(1024, Math.floor(60000 / tileWidth)));
        const frames = Math.max(24, Math.min(most, Math.round(Number(new URL(req.url).searchParams.get("frames")) || 24)));
        try {
          return file(await filmstripAsync(join(footageDir(g), name), side.facts.seconds, frames, 120, req.signal));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Cut + crop into a new clip in the library. `replace` names an existing
     * cut of this recording to save over (re-cutting from the Clips screen). */
    "/api/:game/clips/:file/cleanup": {
      POST: withGame(async (g, req) => {
        const name = safeName(decodeURIComponent(req.params.file!));
        const body = (await req.json()) as CleanupSpec & { name: string; replace?: string };
        const src = readSidecar(g, name);
        if (!src) return json({ error: "no such clip" }, 404);
        const outName = `${safeName(body.name).replace(MEDIA_EXT, "").replace(/[\\/:*?"<>|]+/g, "-").trim() || "clip"}.mp4`;
        const dir = footageDir(g);
        const replacing = body.replace && outName === safeName(body.replace) ? readSidecar(g, outName) : undefined;
        if (existsSync(join(dir, outName)) && !replacing) return json({ error: `${outName} already exists — pick another name` }, 409);
        if (replacing && replacing.source !== src.file) return json({ error: `${outName} was cut from ${replacing.source ?? "somewhere else"}, not ${src.file}` }, 409);
        // Always encode to a .partial beside the target, then swap in: a failed or
        // cancelled cut leaves no half-written .mp4 (the library skips .partial),
        // and a failed re-cut leaves the old cut intact.
        const tmp = join(dir, `.${outName}.partial`);
        try {
          await cleanupClip(join(dir, name), tmp, body, req.signal);
          renameSync(tmp, join(dir, outName));
          const facts = { ...ffprobe(join(dir, outName)), recordedAt: src.facts.recordedAt, bytes: statSync(join(dir, outName)).size };
          const keep = replacing ?? src;
          const side: FootageSidecar = {
            ...freshSidecar(outName, facts),
            title: keep.title,
            line: keep.line,
            note: keep.note,
            cropTop: 0,
            cropBottom: 0,
            muted: body.muted,
            source: src.file,
            cleanup: { segments: body.segments, transition: body.transition, transitionSeconds: body.transitionSeconds, cropTop: body.cropTop, cropBottom: body.cropBottom, muted: body.muted },
          };
          writeSidecar(g, side);
          return json(side);
        } catch (e) {
          rmSync(tmp, { force: true });
          return fail(e);
        }
      }),
    },

    // ── edits (sequences) ──
    "/api/:game/sequences": {
      GET: withGame((g) => json(listSequences(g))),
      /** A new edit: `{ name? }` for an empty timeline (Make's Start a timeline), or `{ file, from?, fresh? }` for one started from a recording (see sequenceFrom). */
      POST: withGame(async (g, req) => {
        try {
          const body = (await req.json()) as { file?: string; from?: string; fresh?: boolean; name?: string };
          const s = body.file ? sequenceFrom(g, { file: body.file, from: body.from, fresh: body.fresh }) : createSequence(g, body.name);
          return json({ ...s, path: sequencePath(g, s.id) });
        } catch (e) {
          return fail(e, 400);
        }
      }),
    },
    "/api/:game/sequences/:id": {
      GET: withGame((g, req) => {
        const s = readSequence(g, req.params.id!);
        return s ? json({ ...s, path: sequencePath(g, s.id) }) : json({ error: "no such edit" }, 404);
      }),
      PUT: withGame(async (g, req) => {
        try {
          const s = writeSequence(g, { ...((await req.json()) as Sequence), id: req.params.id! });
          return json({ ...s, path: sequencePath(g, s.id) });
        } catch (e) {
          return fail(e, 400);
        }
      }),
      DELETE: withGame((g, req) => {
        trashSequence(g, req.params.id!);
        return json({ ok: true });
      }),
    },
    /** A recording (the request body: a WAV off the mic, or any audio with `?ext=`) → a take for this edit, made to sound as `?tidy=`/`?denoise=` ask. The page adds it to the edit. */
    /** A picture for the edit's timeline (the body: an image file) → kept under the game's public dir: `?ext=`. Answers `{ src }`, what the picture's clip is given. */
    "/api/:game/sequences/:id/pictures": {
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that image is empty" }, 400);
          if (bytes.byteLength > 25e6) return json({ error: "that image is over 25 MB" }, 400);
          return json(saveGraphicPicture(g, req.params.id!, bytes, q.get("ext") ?? "png"));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    "/api/:game/sequences/:id/takes": {
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that recording is empty" }, 400);
          return json(await saveTake(g, req.params.id!, bytes, { ext: q.get("ext") ?? "wav", tidy: q.get("tidy") !== "0", denoise: Number(q.get("denoise")) || 0, sound: q.get("sound") === "1", signal: req.signal }));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Whisper over one take (the body): the same take back, with its words. */
    "/api/:game/sequences/:id/transcribe": {
      POST: withGame(async (g, req) => {
        try {
          return json(await transcribeTake(g, (await req.json()) as Take, req.signal));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The edit's takes made to sound another way (tidied or not, the noise down or not) from the raw recordings: `{ takes, tidy, denoise }` → the takes, pointing at the new files. */
    "/api/:game/sequences/:id/sound": {
      POST: withGame(async (g, req) => {
        try {
          const body = (await req.json()) as { takes: Take[]; tidy?: boolean; denoise?: number };
          return json(await resoundTakes(g, body.takes ?? [], { tidy: body.tidy !== false, denoise: soundStrength(body.denoise) }, req.signal));
        } catch (e) {
          return fail(e);
        }
      }),
    },

    // ── voice-overs ──
    "/api/:game/voice": { GET: withGame((g) => json(listVoices(g))) },
    /** Is Whisper built and its model down? POST starts the install and answers at once; poll GET. */
    "/api/:game/voice/whisper": {
      GET: withGame(() => json(whisperStatus())),
      POST: withGame(() => {
        void installWhisper().catch(() => {});
        return json(whisperStatus());
      }),
    },
    "/api/:game/voice/backup": {
      POST: withGame(async (g) => {
        try {
          return json(await backupTakes(g));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    "/api/:game/voice/:id": {
      /** The saved voice-over, or an empty one for `?clip=` (nothing is written until the first save). */
      GET: withGame((g, req) => {
        const clip = new URL(req.url).searchParams.get("clip") ?? "";
        const v = clip ? openVoice(g, req.params.id!, safeName(clip)) : readVoice(g, req.params.id!);
        return v ? json({ ...v, path: voicePath(g, v.id) }) : json({ error: "no such voice-over" }, 404);
      }),
      PUT: withGame(async (g, req) => {
        const body = (await req.json()) as VoiceOver;
        const volume = Number(body.volume);
        return json(
          writeVoice(g, {
            id: voiceId(req.params.id!),
            clip: safeName(body.clip ?? ""),
            takes: body.takes ?? [],
            pieces: body.pieces ?? [],
            captionNudgeMs: Number(body.captionNudgeMs) || 0,
            tidy: body.tidy !== false,
            denoise: Math.max(0, Math.min(3, Math.round(Number(body.denoise) || 0))),
            volume: Number.isFinite(volume) && body.volume !== undefined ? Math.max(0, Math.min(1, volume)) : 1,
            ...(body.against && Array.isArray((body.against as { shots?: unknown }).shots) ? { against: body.against } : {}),
          }),
        );
      }),
      /** `?keep=1` takes the edit away and leaves the recordings (it has moved to another clip). */
      DELETE: withGame((g, req) => {
        deleteVoice(g, req.params.id!, new URL(req.url).searchParams.get("keep") === "1");
        return json({ ok: true });
      }),
    },
    /** A recording (the request body: a WAV off the mic, or any audio with `?ext=`) → this voice-over's next take. */
    "/api/:game/voice/:id/takes": {
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that recording is empty" }, 400);
          return json(await saveTake(g, req.params.id!, bytes, { ext: q.get("ext") ?? "wav", tidy: q.get("tidy") !== "0", denoise: Number(q.get("denoise")) || 0, signal: req.signal }));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Whisper over one take (the body): the same take back, with its words. */
    "/api/:game/voice/:id/transcribe": {
      POST: withGame(async (g, req) => {
        try {
          return json(await transcribeTake(g, (await req.json()) as VoiceOver["takes"][number], req.signal));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The takes' sound made another way (tidied or not, the noise down or not) from the raw recordings. The body is the voice-over as the page has it. */
    "/api/:game/voice/:id/sound": {
      POST: withGame(async (g, req) => {
        try {
          const body = (await req.json()) as { voice: VoiceOver; tidy?: boolean; denoise?: number };
          return json(writeVoice(g, await resound(g, { ...body.voice, id: voiceId(req.params.id!) }, { tidy: body.tidy, denoise: body.denoise }, req.signal)));
        } catch (e) {
          return fail(e);
        }
      }),
    },

    // ── rendering ──
    "/api/:game/render": {
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { template: string; props: Record<string, unknown>; formats: string[]; name: string };
        const batch = crypto.randomUUID(); // the formats of one press = one batch in the library
        return json(body.formats.map((format) => startRender(g, { template: body.template, props: body.props, format, name: body.name, batch })));
      }),
    },
    "/api/:game/jobs": { GET: withGame((g) => json([...jobs.values()].filter((j) => j.game === g.id).sort((a, b) => b.startedAt - a.startedAt).slice(0, 30))) },
    "/api/:game/still": {
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { template: string; props: Record<string, unknown>; format: string; frame: number; name: string };
        const out = join(rendersDir(g), `${safeName(body.name)}-${body.format}-f${body.frame}.png`);
        try {
          await renderStillTo(g, { ...body, out });
          return json({ file: basename(out) });
        } catch (e) {
          return fail(e);
        }
      }),
    },

    // ── finished videos ──
    "/api/:game/renders": { GET: withGame((g) => json(listRenders(g))) },
    "/api/:game/batches": { GET: withGame((g) => json(listBatches(g))) },
    "/api/:game/batches/:id": {
      DELETE: withGame(async (g, req) => {
        const id = decodeURIComponent(req.params.id!);
        const props = listBatches(g).find((b) => b.id === id)?.renders.map((r) => r.props) ?? [];
        const deleted = deleteBatch(g, id);
        // Tell the game, if it listens (Autosave takes the slot out of its ledger).
        const hook = gameRoutes.get(g.id)?.["POST batch-deleted"];
        if (hook && deleted) await hook(new Request("http://desk/batch-deleted", { method: "POST", body: JSON.stringify({ id, props }) }), g);
        return json({ ok: true, deleted });
      }),
    },
    /** One rclone run for however many renders — a whole batch, or the ones not on Drive yet. */
    "/api/:game/renders/upload": {
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { slugs: string[] };
        return json(await uploadRenders(g, (body.slugs ?? []).map(safeName)));
      }),
    },
    "/api/:game/renders/:slug": {
      DELETE: withGame((g, req) => {
        deleteRender(g, safeName(req.params.slug!));
        return json({ ok: true });
      }),
    },
    "/api/:game/renders/:slug/thumb": {
      GET: withGame(async (g, req) => {
        try {
          return file(await thumbnail(join(rendersDir(g), `${safeName(req.params.slug!)}.mp4`), 1.5, 480, req.signal));
        } catch (e) {
          return fail(e);
        }
      }),
    },

    // ── the posting queue ──
    "/api/:game/schedule": {
      GET: withGame((g) => json({ ...presentSchedule(g, pruneSchedule(g)), claude: hasClaude() && Boolean(g.post?.ai), scripts: hasRewriter() && Boolean(g.script?.ai) })),
      /** Queue batches: each lands in the next free slot under the spacing rule. */
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { batches: string[]; from?: string };
        const r = await queueBatches(g, body.batches ?? [], body.from);
        return json({ ...r, schedule: presentSchedule(g, r.schedule) });
      }),
      PUT: withGame(async (g, req) => json(presentSchedule(g, updateSettings(g, (await req.json()) as { slotsPerDay?: number; minGapDays?: number; slotLabels?: string[] })))),
    },
    "/api/:game/schedule/reflow": { POST: withGame((g) => json(presentSchedule(g, reflow(g)))) },
    /** Dragged to another day/slot; whatever was there swaps places with it. */
    "/api/:game/schedule/:id/move": {
      POST: withGame(async (g, req) => {
        try {
          const body = (await req.json()) as { day: string; slot: number };
          return json(presentSchedule(g, movePost(g, req.params.id!, body.day, body.slot)));
        } catch (e) {
          return fail(e, 404);
        }
      }),
    },
    "/api/:game/schedule/:id/draft": {
      POST: withGame(async (g, req) => {
        try {
          return json(presentSchedule(g, await redraftPost(g, req.params.id!)));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** A batch the queue should leave alone (experiments), or not any more. */
    "/api/:game/batches/:id/ignore": {
      PUT: withGame(async (g, req) => json(setIgnored(g, decodeURIComponent(req.params.id!), Boolean(((await req.json()) as { ignored: boolean }).ignored)))),
    },
    "/api/:game/schedule/:id": {
      PUT: withGame(async (g, req) => {
        try {
          return json(presentSchedule(g, updatePost(g, req.params.id!, (await req.json()) as PostPatch)));
        } catch (e) {
          return fail(e, 404);
        }
      }),
      DELETE: withGame((g, req) => json(presentSchedule(g, removePost(g, req.params.id!)))),
    },
    // ── scripts (the Scripts tab) ──
    "/api/:game/scripts": {
      GET: withGame((g) => json({ list: listScripts(g), claude: hasRewriter() && Boolean(g.script?.ai), images: hasImages(), palette: g.script?.palette ?? "matrix" })),
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { title?: string; source?: string };
        return json(addScript(g, String(body.title ?? ""), String(body.source ?? "")));
      }),
    },
    "/api/:game/scripts/:id": {
      GET: withGame((g, req) => {
        const s = readScript(g, req.params.id!);
        const seqId = s ? longEdits(s).at(-1)?.id : undefined;
        return s ? json({ ...s, pending: pendingPictures(s.id), castMaking: castRefsMaking(s.id), score: seqId ? (scoreState(g, seqId) ?? null) : null, researching: researchState(s.id) ?? null, planning: planState(s.id) ?? null, finding: shortsState(s.id) ?? null, rendering: shortRenderState(s.id) }) : json({ error: "no such script" }, 404);
      }),
      PUT: withGame(async (g, req) => {
        try {
          return json(updateScript(g, req.params.id!, (await req.json()) as ScriptPatch));
        } catch (e) {
          return fail(e, 404);
        }
      }),
      DELETE: withGame((g, req) => {
        removeScript(g, req.params.id!);
        return json({ ok: true });
      }),
    },
    /** The Claude steps: rewrite (source → cuts), adjust (a re-paste), redo (a beat or a cut to an instruction), short (one more). Each answers with the whole script. */
    "/api/:game/scripts/:id/rewrite": { POST: withGame(async (g, req) => rewriteScript(g, req.params.id!).then(json, fail)) },
    "/api/:game/scripts/:id/adjust": { POST: withGame(async (g, req) => adjustScript(g, req.params.id!).then(json, fail)) },
    "/api/:game/scripts/:id/redo": {
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { cut: string; beat?: string; instruction?: string };
        return body.beat ? redoBeat(g, req.params.id!, body.cut, body.beat, body.instruction ?? "").then(json, fail) : redoCut(g, req.params.id!, body.cut, body.instruction ?? "").then(json, fail);
      }),
    },
    /** The Google Docs in the game's scripts folders (docs/design/desk-docs.md), newest first. Drive can take a minute to list them, so the last list comes back marked `stale` when it hasn't answered in a few seconds; `?fresh=1` waits for Drive. */
    "/api/:game/docs": {
      GET: withGame(async (g, req) => listDocs(g, new URL(req.url).searchParams.get("fresh") === "1").then(json, fail)),
    },
    /** A Doc by its id (any Doc the login can open, in the scripts folders or not): its name, and its tabs in the order Docs shows them, none when it only has the one. */
    "/api/:game/docs/:doc/tabs": {
      GET: withGame(async (g, req) => docPage(g, req.params.doc!).then(json, fail)),
    },
    /** A script's Doc: GET = Drive's modified time now; POST `{ id?, tab? }` = pull it in (link to `id`, only its `tab` if one's named, or the latest of the linked one); DELETE = unlink (the words stay). */
    "/api/:game/scripts/:id/doc": {
      GET: withGame(async (g, req) => docModified(g, req.params.id!).then((modified) => json({ modified }), fail)),
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { id?: string; tab?: { id?: string; name?: string } };
        const tab = body.tab?.id ? { id: String(body.tab.id), name: String(body.tab.name ?? "") } : undefined;
        return pullDoc(g, req.params.id!, body.id ? String(body.id) : undefined, tab).then(json, fail);
      }),
      DELETE: withGame((g, req) => {
        try {
          return json(unlinkDoc(g, req.params.id!));
        } catch (e) {
          return fail(e, 404);
        }
      }),
    },
    /** Research the draft in the background (docs/design/desk-research.md). Answers at once with the run's state; GET the script for progress. */
    "/api/:game/scripts/:id/research": {
      POST: withGame((g, req) => {
        try {
          return json(startResearch(g, req.params.id!));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Tom's call on one finding: `{ finding, status?, text?, anchor? }`. Answers with the research. */
    "/api/:game/scripts/:id/research/decide": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { finding?: string; status?: string; text?: string; anchor?: string };
        try {
          return json(decide(g, req.params.id!, String(body.finding ?? ""), { status: body.status, text: body.text, anchor: body.anchor }));
        } catch (e) {
          return fail(e, 400);
        }
      }),
    },
    /** The story (docs/design/desk-ascii-scripts.md § Pictures): world, cast, chapters and a scene line a beat, in one call. Starts in the background; answers with the state, the script's `planning` says how it's going. */
    "/api/:game/scripts/:id/story": {
      /** `{ fresh: true }`: a new look and cast for the world line, in the script's picture style. */
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { fresh?: boolean; style?: string; visuals?: string };
        try {
          // The style picked on the page, saved first (the page's own save may not have landed yet).
          if (body.style && body.style in PICTURE_STYLES) updateScript(g, req.params.id!, { pictureStyle: body.style as PictureStyle });
          // Pictures or own footage, the same way (own footage plans only the music's moods and the chapters).
          if (body.visuals === "footage" || body.visuals === "pictures") updateScript(g, req.params.id!, { visuals: body.visuals });
          return json(planStory(g, req.params.id!, body.fresh === true));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The prompts from the story, a batch of beats a call in the background (`?all=1`: every beat again). Answers with the state. */
    "/api/:game/scripts/:id/prompts": {
      POST: withGame((g, req) => {
        try {
          return json(writePrompts(g, req.params.id!, new URL(req.url).searchParams.get("all") === "1"));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** One picture's prompt written again by Claude: `{ beat, k, instruction }`. Answers with the script. */
    "/api/:game/scripts/:id/prompt": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { beat?: string; k?: number; instruction?: string };
        return redoPicturePrompt(g, req.params.id!, String(body.beat ?? ""), Math.max(0, Math.min(1, Math.round(Number(body.k)) || 0)), String(body.instruction ?? "")).then(json, fail);
      }),
    },
    /** Make pictures in the background: every one not yet made, or (`only`) another try at exactly these. */
    "/api/:game/scripts/:id/pictures": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { only?: { beat: string; k: number }[] };
        try {
          const only = Array.isArray(body.only) ? body.only.map((o) => ({ beat: String(o.beat), k: Math.round(Number(o.k)) || 0 })) : undefined;
          return json(makePictures(g, req.params.id!, only));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Cast reference pictures in the background (film style): every cast member with none for their look, or (`only`) a fresh try at these names. */
    "/api/:game/scripts/:id/cast-refs": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { only?: string[] };
        try {
          const { started } = makeCastRefs(g, req.params.id!, Array.isArray(body.only) ? body.only.map(String) : undefined);
          return json({ started });
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** One of a cast member's tries as their reference: `{ name, src }`. Answers with the script. */
    "/api/:game/scripts/:id/cast-refs/choose": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { name?: string; src?: string };
        try {
          return json(chooseCastRef(g, req.params.id!, String(body.name ?? ""), String(body.src ?? "")));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Tom's own image (the body) as a beat's picture: `?beat=&k=&ext=`. Answers with the script. */
    "/api/:game/scripts/:id/pictures/own": {
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that image is empty" }, 400);
          if (bytes.byteLength > 25e6) return json({ error: "that image is over 25 MB" }, 400);
          return json(ownPicture(g, req.params.id!, q.get("beat") ?? "", Math.round(Number(q.get("k"))) || 0, bytes, q.get("ext") ?? "png"));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** A thumbnail idea for each title, their pictures started in the background (docs/design/desk-thumbnails.md): `{ instruction? }`. Answers with the script. */
    "/api/:game/scripts/:id/thumbnails/plan": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { instruction?: string };
        return planThumbnails(g, req.params.id!, String(body.instruction ?? "")).then(json, fail);
      }),
    },
    /** Three more YouTube titles to test: `{ instruction? }`. Answers with the script. */
    "/api/:game/scripts/:id/titles/plan": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { instruction?: string };
        return planTitles(g, req.params.id!, String(body.instruction ?? "")).then(json, fail);
      }),
    },
    /** The top of the YouTube description and the tags, written again: `{ instruction? }`. Answers with the script. */
    "/api/:game/scripts/:id/youtube": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { instruction?: string };
        return writeYouTube(g, req.params.id!, String(body.instruction ?? "")).then(json, fail);
      }),
    },
    /** The long cut as an article for the site's dev log (docs/design/desk-writeup.md), to an instruction. Answers with the script. */
    "/api/:game/scripts/:id/writeup": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { instruction?: string };
        return writeArticle(g, req.params.id!, String(body.instruction ?? "")).then(json, fail);
      }),
    },
    /** A glyph still the page drew for the article (the body, PNG): `?key=<beat id>` or `?key=cover`. Saved beside the script's pictures; Save to the site uses them. */
    "/api/:game/scripts/:id/writeup/still": {
      POST: withGame(async (g, req) => {
        const key = new URL(req.url).searchParams.get("key") ?? "";
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that still is empty" }, 400);
          if (bytes.byteLength > 25e6) return json({ error: "that still is over 25 MB" }, 400);
          ownSiteStill(g, req.params.id!, key, bytes);
          return json({ ok: true });
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The finished long video the article's stills are frames of (docs/design/desk-writeup.md § 6): `{ source }`, null when it isn't in the library. */
    "/api/:game/scripts/:id/writeup/source": {
      GET: withGame((g, req) => {
        const s = readScript(g, req.params.id!);
        if (!s) return json({ error: "no such script" }, 404);
        const src = stillSource(g, s);
        return json({ source: src ? sourceInfo(src) : null });
      }),
    },
    /** One frame of that video, `?t=` seconds in: drawn without the subtitles (a few seconds the first time), or with `quick=1` straight off the file as it is. */
    "/api/:game/scripts/:id/writeup/frame": {
      GET: withGame((g, req) => {
        const s = readScript(g, req.params.id!);
        if (!s) return json({ error: "no such script" }, 404);
        const src = stillSource(g, s);
        if (!src) return json({ error: "the finished long video isn't in the library" }, 404);
        const q = new URL(req.url).searchParams;
        const t = Number(q.get("t") ?? 0) || 0;
        return (q.get("quick") ? quickStill(g, src, t) : cleanStill(g, s.id, src, t)).then((p) => new Response(Bun.file(p), { headers: { "Cache-Control": "max-age=86400" } }), fail);
      }),
    },
    /** Stills found for the article as it stands, to an instruction or none. Answers with the script. */
    "/api/:game/scripts/:id/writeup/stills": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { instruction?: string };
        return findStills(g, req.params.id!, String(body.instruction ?? "")).then(json, fail);
      }),
    },
    /** When a YouTube video went live (`?v=` id or link), for the post's date: `{ date: "YYYY-MM-DD" | "" }`. */
    "/api/:game/scripts/:id/writeup/video": { GET: withGame(async (_g, req) => json({ date: await videoPublishDate(new URL(req.url).searchParams.get("v") ?? "") })) },
    /** Write the article (and its cover) into the site's content folder for Tom to commit. Answers with the script. */
    "/api/:game/scripts/:id/writeup/save": { POST: withGame((g, req) => saveArticle(g, req.params.id!, req.signal).then(json, fail)) },
    /** Make thumbnail pictures in the background: every idea with none yet, or (`only`, idea ids) another try at those. */
    "/api/:game/scripts/:id/thumbnails/make": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { only?: string[] };
        try {
          return json(makeThumbnails(g, req.params.id!, Array.isArray(body.only) ? body.only.map(String) : undefined));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Tom's own image (the body) as a thumbnail picture: `?idea=&ext=` (no idea = a new one). Answers with the script. */
    "/api/:game/scripts/:id/thumbnails/own": {
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that image is empty" }, 400);
          if (bytes.byteLength > 25e6) return json({ error: "that image is over 25 MB" }, 400);
          return json(ownThumbnail(g, req.params.id!, q.get("idea") ?? "", bytes, q.get("ext") ?? "png"));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** A recording off the prompter's mic (the body) → saved as a take, Whisper over it, onto the script. Answers with the take. `?ext=` for a dropped audio file. */
    "/api/:game/scripts/:id/takes": {
      POST: withGame(async (g, req) => {
        const q = new URL(req.url).searchParams;
        try {
          const bytes = new Uint8Array(await req.arrayBuffer());
          if (bytes.byteLength < 100) return json({ error: "that recording is empty" }, 400);
          const take = await saveTake(g, `script-${req.params.id!.slice(0, 8)}`, bytes, { ext: q.get("ext") ?? "wav", tidy: q.get("tidy") !== "0", denoise: Number(q.get("denoise")) || 0, signal: req.signal });
          const heard = await transcribeTake(g, take, req.signal).catch((e: Error) => ({ ...take, error: e.message }));
          addTakeToScript(g, req.params.id!, { ...take, words: heard.words, transcribed: heard.transcribed });
          return json(heard);
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** A take off the script and into the voice folder's .trash (`file` = its path under public/). */
    "/api/:game/scripts/:id/takes/:file": {
      DELETE: withGame((g, req) => {
        try {
          const { script, take } = removeTakeFromScript(g, req.params.id!, decodeURIComponent(req.params.file!));
          if (take) trashTakes(g, [take]);
          return json(script);
        } catch (e) {
          return fail(e, 404);
        }
      }),
    },
    /** The newest edit's score made again (`another`: a new seed, a whole new soundtrack). Answers at once with the script. */
    "/api/:game/scripts/:id/score": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { another?: boolean; seq?: string };
        try {
          return json(remakeScore(g, req.params.id!, Boolean(body.another), body.seq ? String(body.seq) : undefined));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Every score made for the script's edits (GET), or one of them back on the newest edit (POST `{ file }`, answers with the script). */
    "/api/:game/scripts/:id/scores": {
      GET: withGame((g, req) => {
        try {
          return json(scriptScores(g, req.params.id!));
        } catch (e) {
          return fail(e);
        }
      }),
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { file?: string };
        try {
          return json(chooseScore(g, req.params.id!, String(body.file ?? "")));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** One of the script's edits binned (into the sequences' .trash) and off its list. Answers with the script. */
    "/api/:game/scripts/:id/sequences/:seq": {
      DELETE: withGame((g, req) => {
        try {
          return json(binEdit(g, req.params.id!, req.params.seq!));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The takes → a fresh sequence per cut. */
    "/api/:game/scripts/:id/organise": {
      POST: withGame((g, req) => {
        try {
          return json(organise(g, req.params.id!));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The shorts inside the long video (docs/design/desk-shorts.md): one call in the background over the long cut as recorded (`?more=1`: runs not offered before). Answers with the state; the script's `finding` says how it's going. */
    "/api/:game/scripts/:id/shorts/find": {
      POST: withGame((g, req) => {
        try {
          return json(findShorts(g, req.params.id!, new URL(req.url).searchParams.get("more") === "1"));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** One short reshaped (desk-shorts.md § 6): `{ note? }`, in the background on the find's slot; the new short lands beside it. Answers with the state; the script's `finding` says how it's going. */
    "/api/:game/scripts/:id/shorts/:short/reshape": {
      POST: withGame(async (g, req) => {
        try {
          const body = (await req.json().catch(() => ({}))) as { note?: string };
          return json(reshapeShort(g, req.params.id!, req.params.short!, String(body.note ?? "")));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** The kept shorts named (ids in the body) organised, scored and rendered, two at a time; the page asks after them on GET script's `rendering`. */
    "/api/:game/scripts/:id/shorts/render": {
      POST: withGame(async (g, req) => {
        try {
          const body = (await req.json()) as { shorts: string[] };
          return json(renderShorts(g, req.params.id!, body.shorts ?? []));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    /** Hook drafts for the kept shorts without any (`?all=1`: every kept short again). Answers with the script. */
    "/api/:game/scripts/:id/hooks": { POST: withGame((g, req) => draftHooks(g, req.params.id!, new URL(req.url).searchParams.get("all") === "1").then(json, fail)) },
    /** A short's audio as it would be organised (docs/design/desk-shorts.md): the take slices in order, and the long video's music to go under. Nothing written. */
    /** A short's title, description and tags written (again) by Claude (desk-shorts.md § 5): `{ instruction? }`. Answers with the script. */
    "/api/:game/scripts/:id/shorts/:short/post": {
      POST: withGame(async (g, req) => {
        const body = (await req.json().catch(() => ({}))) as { instruction?: string };
        return writeShortPost(g, req.params.id!, req.params.short!, String(body.instruction ?? "")).then(json, fail);
      }),
    },
    "/api/:game/scripts/:id/shorts/:short/preview": {
      GET: withGame((g, req) => {
        try {
          return json(previewShort(g, req.params.id!, req.params.short!));
        } catch (e) {
          return fail(e);
        }
      }),
    },
    "/api/:game/scripts/:id/short": {
      POST: withGame(async (g, req) => {
        const body = (await req.json()) as { instruction?: string };
        return anotherShort(g, req.params.id!, body.instruction ?? "").then(json, fail);
      }),
    },
  },
  /** Static: /g/<game>/renders/<file>, /g/<game>/<public path>, then the cookie-selected game's public dir at the root. */
  fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const m = /^\/g\/([^/]+)\/(.*)$/.exec(path);
    if (m) {
      const g = gameById(m[1]!);
      if (!g) return new Response("unknown game", { status: 404 });
      if (m[2]!.startsWith("renders/")) return file(join(rendersDir(g), safeName(m[2]!.slice(8))), req);
      const pub = publicDir(g);
      const p = join(pub, m[2]!);
      return p.startsWith(pub + "/") ? file(p, req) : new Response("not found", { status: 404 });
    }
    const cookie = /(?:^|;\s*)desk_game=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
    const g = gameById(cookie ?? "") ?? GAMES[0];
    if (g) {
      const pub = publicDir(g);
      const p = join(pub, path);
      if (p.startsWith(pub + "/")) return file(p, req);
    }
    return new Response("not found", { status: 404 });
  },
});
// The footage bank: bring this machine's catalogue in line with R2, pick up any upload a stopped Desk left half done, and get search ready.
if (r2.hasR2()) {
  void Promise.all([refresh(), refreshSubjects()])
    .then(() => {
      const n = resumeJobs();
      if (n) console.log(`  bank: picking up ${n} unfinished upload${n === 1 ? "" : "s"}`);
      // The videos from before there was a render copy get theirs, behind everything else.
      void backfillCuts().then((made) => made && console.log(`  bank: made the render copy for ${made} video${made === 1 ? "" : "s"}`));
      return warm();
    })
    .catch((e) => console.warn(`⚠ bank: ${(e as Error).message}`));
}

console.log(`\n  The Desk → http://localhost:${server.port}   (${GAMES.map((g) => g.name).join(", ")})\n`);
