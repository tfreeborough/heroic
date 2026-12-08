/**
 * Scripts from Google Docs (docs/design/desk-docs.md), server side: the
 * game's Video Scripts folder through rclone (a drive.readonly remote
 * rooted at the folder, like footage). Pick a Doc and the script remembers
 * it; Pull the latest replaces re-pasting. The Desk never writes to the
 * folder. A game can name more folders to look in (drive.scriptsAlso): the
 * same remote reads them, re-rooted per call.
 *
 * Two roads to Google, and they behave very differently:
 *
 * - **The list of Docs** can only come from Drive's API, through rclone.
 *   rclone's shared login is rationed with every other rclone user in the
 *   world ("Quota exceeded … Requests per minute"), and rclone waits and
 *   retries, so a one second listing can take a minute and a half. The
 *   list is therefore remembered and the page is never kept waiting on it
 *   for long (see listDocs).
 * - **A Doc itself** (its name, its tabs, its words as markdown) comes
 *   straight from Google's own Doc pages with rclone's read-only login.
 *   Those aren't rationed, so a pull takes a second or two whatever Drive's
 *   API is doing, and it needs nothing from the list: any Doc the login can
 *   open pulls by its id, in the scripts folders or not.
 *
 * rclone runs through exec (async): never spawnSync in a Bun.serve handler.
 */
import type { GameConfig } from "../game";
import { type DocEntry, type DocTab, cleanDocMarkdown, docPageName, docTabs, docTitle } from "./doc";
import { exec } from "./exec";
import type { Script } from "./scripts";
import { readScript, saveScript } from "./scriptsStore";

const EXPORT = ["--drive-export-formats", "md"];

const remoteOf = (g: GameConfig): string => {
  const { scriptsRemote: remote, scriptsFolderId: folder } = g.drive;
  if (!remote || !folder) throw new Error(`${g.name} has no scripts folder (drive.scriptsFolderId and scriptsRemote in its desk.config)`);
  return remote;
};

/** The one-time setup line for the remote (opens a browser to say yes). */
export const setupCommand = (g: GameConfig): string => `rclone config create ${g.drive.scriptsRemote} drive scope=drive.readonly root_folder_id=${g.drive.scriptsFolderId}`;

const ready = async (g: GameConfig, remote: string) => {
  const r = await exec(["rclone", "listremotes"], g.root);
  if (!r.ok) throw new Error("rclone isn't installed (brew install rclone)");
  if (!r.out.split("\n").includes(`${remote}:`)) throw new Error(`The Desk can't see your scripts folder yet. One-time setup, in a terminal (it opens a browser): ${setupCommand(g)}`);
};

/** Where rclone looks: the remote's own folder, or one of the extra folders through the same remote (its token reads the whole Drive, so re-rooting needs no second setup). */
const rootOf = (remote: string, folderId?: string): string => (folderId ? `${remote},root_folder_id=${folderId}:` : `${remote}:`);

/** rclone's own complaint, without its client_id notice. */
const why = (r: { err: string; exitCode: number | null }): string => r.err.split("\n").find((l) => l.trim() && !l.includes("client_id")) ?? `rclone exit ${r.exitCode}`;

type Listed = { Path: string; Name: string; MimeType: string; ModTime: string; ID?: string };

/** Ask Drive for every Google Doc in the scripts folder and the extra folders (and their subfolders), newest first. Seconds on a good day, a minute or more when rclone's shared login is being rationed. */
const askDrive = async (g: GameConfig): Promise<DocEntry[]> => {
  const remote = remoteOf(g);
  await ready(g, remote);
  // The main folder first: a Doc that's somehow in two of them is listed once, from there.
  const folders: DocEntry["folder"][] = [undefined, ...(g.drive.scriptsAlso ?? [])];
  const lists = await Promise.all(
    folders.map(async (folder) => {
      const r = await exec(["rclone", "lsjson", rootOf(remote, folder?.id), "--recursive", "--files-only", ...EXPORT], g.root);
      if (!r.ok) throw new Error(`couldn't list ${folder ? `the ${folder.name} folder` : "the scripts folder"}: ${why(r)}`);
      return (
        (JSON.parse(r.out || "[]") as Listed[])
          // Drive says "text/markdown; charset=utf-8".
          .filter((f) => f.MimeType.startsWith("text/markdown") && f.ID)
          .map((f): DocEntry => ({ id: f.ID!, name: docTitle(f.Name), path: f.Path, modified: f.ModTime, ...(folder ? { folder } : {}) }))
      );
    }),
  );
  const seen = new Set<string>();
  return lists
    .flat()
    .filter((d) => !seen.has(d.id) && seen.add(d.id))
    .sort((a, b) => (a.modified < b.modified ? 1 : -1));
};

/** The last list Drive gave, by game. Kept for as long as the Desk runs: an old list beats a minute's wait. */
const lists = new Map<string, { at: number; docs: DocEntry[] }>();
/** A listing that's on its way, by game: everyone who asks meanwhile shares it. */
const asking = new Map<string, Promise<DocEntry[]>>();
/** A list this new is the answer, no questions asked (the page asks on every open). */
const NEW_ENOUGH = 30_000;
/** How long the page is kept waiting on Drive when there's an older list to show instead. */
const PATIENCE = 4_000;

const refresh = (g: GameConfig): Promise<DocEntry[]> => {
  const going = asking.get(g.id);
  if (going) return going;
  const p = askDrive(g)
    .then((docs) => (lists.set(g.id, { at: Date.now(), docs }), docs))
    .finally(() => asking.delete(g.id));
  asking.set(g.id, p);
  // Whoever asked may have been shown the older list and gone by the time this fails.
  p.catch((e: Error) => console.warn(`⚠ ${g.id}: listing the script Docs: ${e.message}`));
  return p;
};

/**
 * The Google Docs in the scripts folders, newest first. Drive can be very
 * slow to say (see the top of the file), so:
 *
 * - a list under half a minute old is the answer;
 * - otherwise Drive is asked, and waited on for a few seconds. If it
 *   hasn't answered, the last list goes back marked `stale` and the
 *   asking carries on behind, ready for the next look;
 * - `fresh`, or no list yet, waits for Drive however long it takes.
 */
export const listDocs = async (g: GameConfig, fresh = false): Promise<{ docs: DocEntry[]; stale: boolean }> => {
  const had = lists.get(g.id);
  if (!fresh && had && Date.now() - had.at < NEW_ENOUGH) return { docs: had.docs, stale: false };
  const asked = refresh(g);
  if (fresh || !had) return { docs: await asked, stale: false };
  const waited = AbortSignal.timeout(PATIENCE);
  const inTime = await Promise.race([asked.catch(() => undefined), new Promise<undefined>((done) => waited.addEventListener("abort", () => done(undefined), { once: true }))]);
  return inTime ? { docs: inTime, stale: false } : { docs: had.docs, stale: true };
};

/** Ask Drive for the list now, behind everything else, so the first look at the picker has one. Quiet when the game has no scripts folder. */
export const warmDocs = (g: GameConfig): void => {
  if (!g.drive.scriptsRemote || !g.drive.scriptsFolderId) return;
  void refresh(g).catch(() => {});
};

/**
 * rclone's login for the remote, as it stands in rclone's own config. It
 * lasts an hour; rclone renews it (and saves the new one) before any call
 * it makes once it's run out, so a stale one is renewed by asking rclone
 * something small. The asking itself may be refused (Drive's ration): no
 * retries, because the login is renewed before the question is put.
 */
const accessToken = async (g: GameConfig, renew = false): Promise<string> => {
  const remote = remoteOf(g);
  const read = async (): Promise<{ access_token?: string; expiry?: string }> => {
    const r = await exec(["rclone", "config", "show", remote], g.root);
    const token = /^token\s*=\s*(\{.*\})\s*$/m.exec(r.out)?.[1];
    if (!r.ok || !token) throw new Error(`rclone has no login for ${remote}. One-time setup, in a terminal (it opens a browser): ${setupCommand(g)}`);
    return JSON.parse(token) as { access_token?: string; expiry?: string };
  };
  let t = await read();
  if (renew || !t.expiry || Date.parse(t.expiry) - Date.now() < 60_000) {
    await exec(["rclone", "about", `${remote}:`, "--low-level-retries", "1", "--retries", "1"], g.root, AbortSignal.timeout(20_000));
    t = await read();
  }
  if (!t.access_token) throw new Error(`rclone's login for ${remote} has no token in it`);
  return t.access_token;
};

/** A page from Google as the remote's login sees it (read only, like everything here). `kind` is what the answer has to be: a sign-in page instead of the Doc is a failure, not words. */
const google = async (g: GameConfig, url: string, kind: "markdown" | "html"): Promise<string> => {
  for (const renew of [false, true]) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken(g, renew)}` }, signal: AbortSignal.timeout(30_000) });
    // The login ran out between the look and the ask: once more, with a new one.
    if (res.status === 401 && !renew) continue;
    if (res.status === 429) throw new Error("Google says the Desk is asking too fast: try again in a minute");
    if (res.status === 404) throw new Error("Google has no Doc there (deleted, or the link isn't a Google Doc's)");
    if (res.status === 403) throw new Error("the Desk's Google login isn't allowed to open that Doc (it's in another account, or not shared with yours)");
    if (!res.ok) throw new Error(`Google answered ${res.status}`);
    const signIn = /(^|\.)accounts\.google\.com$/.test(new URL(res.url).hostname);
    if (signIn || !(res.headers.get("content-type") ?? "").includes(kind)) throw new Error("Google didn't send the Doc back (the login may need doing again)");
    return res.text();
  }
  throw new Error("Google wouldn't take rclone's login");
};

/** A Doc's own page: its name as it is now, and its tabs in the order Docs shows them (none when it only has the one: see docTabs for how they're read). */
export const docPage = async (g: GameConfig, id: string): Promise<{ name?: string; tabs: DocTab[] }> => {
  if (!/^[\w-]+$/.test(id)) throw new Error("that isn't a Doc's id");
  const page = await google(g, `https://docs.google.com/document/d/${id}/edit`, "html");
  return { name: docPageName(page), tabs: docTabs(page) };
};

/**
 * The Doc as tidy markdown, by its id, straight from Google (never through
 * the list, so it's quick and the Doc can be anywhere the login reaches).
 * With a `tab`, only that tab's words; without, the whole Doc, every tab
 * one after another. The tab has to still be in the Doc: asked for one it
 * doesn't know, Google quietly sends the first tab, which would be the
 * wrong script with no sign of it.
 */
const fetchDoc = async (g: GameConfig, id: string, tab?: { id: string; name: string }): Promise<{ name: string; tab?: { id: string; name: string }; text: string }> => {
  const page = await docPage(g, id);
  const name = page.name ?? lists.get(g.id)?.docs.find((d) => d.id === id)?.name ?? "Untitled Doc";
  const now = tab ? page.tabs.find((t) => t.id === tab.id) : undefined;
  if (tab && !now) throw new Error(`${name} has no tab called “${tab.name}” any more. Choose the Doc again to pick one.`);
  const md = await google(g, `https://docs.google.com/document/d/${id}/export?format=md${now ? `&tab=${encodeURIComponent(now.id)}` : ""}`, "markdown").catch((e: Error) => {
    throw new Error(`couldn't read ${name}${now ? ` (${now.name})` : ""}: ${e.message}`);
  });
  // The tab's name as it is now: tabs get renamed.
  return { name, ...(now ? { tab: { id: now.id, name: now.name } } : {}), text: cleanDocMarkdown(md) };
};

/**
 * Pull a Doc into a script: its words become the script's source (the
 * box), the script remembers the Doc. With no `id`, the Doc it's already
 * linked to (Pull the latest), and the same tab of it. A Doc named is a
 * fresh choice, tab and all: no `tab` with it means the whole Doc. An
 * untitled script takes the Doc's name.
 */
export const pullDoc = async (g: GameConfig, scriptId: string, id?: string, tab?: { id: string; name: string }): Promise<Script> => {
  const s = readScript(g, scriptId);
  if (!s) throw new Error(`no script ${scriptId}`);
  const docId = id ?? s.doc?.id;
  if (!docId) throw new Error("this script isn't linked to a Doc");
  // Taken before the read, so an edit made while Google is answering still counts as "edited since".
  const asked = new Date().toISOString();
  const { name, tab: pulled, text } = await fetchDoc(g, docId, id ? tab : s.doc?.tab);
  if (!text.trim()) throw new Error(`${name}${pulled ? ` (${pulled.name})` : ""} is empty`);
  // Read again: Tom may have changed something while Google was answering.
  const now = readScript(g, scriptId) ?? s;
  const title = !now.title.trim() || now.title === "Untitled" || now.title === now.doc?.name ? name : now.title;
  return saveScript(g, { ...now, title, source: text, doc: { id: docId, name, modified: asked, pulledAt: asked, ...(pulled ? { tab: pulled } : {}) } });
};

/** Forget the Doc: the words stay, the box is editable again. */
export const unlinkDoc = (g: GameConfig, scriptId: string): Script => {
  const s = readScript(g, scriptId);
  if (!s) throw new Error(`no script ${scriptId}`);
  const { doc: _doc, ...rest } = s;
  return saveScript(g, rest);
};

/** Drive's modified time for a script's Doc now (from the list, which may be a little behind when Drive is slow), to say when it's changed since the pull. Nothing for a Doc outside the scripts folders. */
export const docModified = async (g: GameConfig, scriptId: string): Promise<string | null> => {
  const s = readScript(g, scriptId);
  if (!s?.doc) return null;
  return (await listDocs(g)).docs.find((d) => d.id === s.doc!.id)?.modified ?? null;
};
