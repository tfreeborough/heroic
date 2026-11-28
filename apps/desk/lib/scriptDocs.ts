/**
 * Scripts from Google Docs (docs/design/desk-docs.md), server side: the
 * game's Video Scripts folder through rclone (a drive.readonly remote
 * rooted at the folder, like footage), each Doc exported as markdown so
 * its headings, bold and lists come with it. Pick one and the script
 * remembers it; Pull the latest replaces re-pasting. The Desk never
 * writes to the folder. A game can name more folders to look in
 * (drive.scriptsAlso): the same remote reads them, re-rooted per call.
 *
 * A Doc can hold a version of the script per tab, and rclone only knows
 * the whole Doc (every tab, one after another). So a tab is asked for
 * straight from Google with rclone's own read-only login: the Doc's page
 * for the tabs' names, Drive's export link with `tab=` for one tab's words.
 *
 * rclone runs through exec (async): never spawnSync in a Bun.serve handler.
 */
import type { GameConfig } from "../game";
import { type DocEntry, type DocTab, cleanDocMarkdown, docTabs, docTitle } from "./doc";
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

/** Listings, by game, for a little while: the page asks on every open. */
const cache = new Map<string, { at: number; docs: DocEntry[] }>();

/** Every Google Doc in the scripts folder and the extra folders (and their subfolders), newest first. */
export const listDocs = async (g: GameConfig, fresh = false): Promise<DocEntry[]> => {
  const hit = cache.get(g.id);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.docs;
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
  const docs = lists
    .flat()
    .filter((d) => !seen.has(d.id) && seen.add(d.id))
    .sort((a, b) => (a.modified < b.modified ? 1 : -1));
  cache.set(g.id, { at: Date.now(), docs });
  return docs;
};

/**
 * rclone's login for the remote, as it stands in rclone's own config. It
 * lasts an hour; rclone renews it (and saves the new one) on any call it
 * makes once it's run out, so a stale one is renewed by asking rclone
 * something small.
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
    await exec(["rclone", "about", `${remote}:`], g.root);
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
    if (!res.ok) throw new Error(`Google answered ${res.status}`);
    if (!(res.headers.get("content-type") ?? "").includes(kind)) throw new Error("Google didn't send the Doc back (the login may need doing again)");
    return res.text();
  }
  throw new Error("Google wouldn't take rclone's login");
};

/** A Doc's tabs, by its id, in the order Docs shows them. None when it only has the one (see docTabs for how they're read). */
export const listTabs = async (g: GameConfig, id: string): Promise<DocTab[]> => {
  if (!/^[\w-]+$/.test(id)) throw new Error("that isn't a Doc's id");
  return docTabs(await google(g, `https://docs.google.com/document/d/${id}/edit`, "html"));
};

/**
 * The Doc as tidy markdown, found by its id (it may have been renamed or
 * moved since). With a `tab`, only that tab's words. The tab has to still
 * be in the Doc: asked for one it doesn't know, Drive quietly sends the
 * first tab, which would be the wrong script with no sign of it.
 */
const fetchDoc = async (g: GameConfig, id: string, tab?: { id: string; name: string }): Promise<{ doc: DocEntry; tab?: { id: string; name: string }; text: string }> => {
  let doc = (await listDocs(g)).find((d) => d.id === id);
  if (!doc) doc = (await listDocs(g, true)).find((d) => d.id === id);
  if (!doc) throw new Error("that Doc isn't in the scripts folders any more");
  if (tab) {
    const now = (await listTabs(g, doc.id)).find((t) => t.id === tab.id);
    if (!now) throw new Error(`${doc.name} has no tab called “${tab.name}” any more. Choose the Doc again to pick one.`);
    const md = await google(g, `https://docs.google.com/document/d/${doc.id}/export?format=md&tab=${encodeURIComponent(now.id)}`, "markdown").catch((e: Error) => {
      throw new Error(`couldn't read ${doc.name} (${now.name}): ${e.message}`);
    });
    // Its name as it is now: tabs get renamed.
    return { doc, tab: { id: now.id, name: now.name }, text: cleanDocMarkdown(md) };
  }
  const r = await exec(["rclone", "cat", `${rootOf(remoteOf(g), doc.folder?.id)}${doc.path}`, ...EXPORT], g.root);
  if (!r.ok) throw new Error(`couldn't read ${doc.name}: ${why(r)}`);
  return { doc, text: cleanDocMarkdown(r.out) };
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
  const { doc, tab: pulled, text } = await fetchDoc(g, docId, id ? tab : s.doc?.tab);
  if (!text.trim()) throw new Error(`${doc.name}${pulled ? ` (${pulled.name})` : ""} is empty`);
  // Read again: Tom may have changed something while Drive was answering.
  const now = readScript(g, scriptId) ?? s;
  const title = !now.title.trim() || now.title === "Untitled" || now.title === now.doc?.name ? doc.name : now.title;
  return saveScript(g, { ...now, title, source: text, doc: { id: doc.id, name: doc.name, modified: doc.modified, pulledAt: new Date().toISOString(), ...(pulled ? { tab: pulled } : {}) } });
};

/** Forget the Doc: the words stay, the box is editable again. */
export const unlinkDoc = (g: GameConfig, scriptId: string): Script => {
  const s = readScript(g, scriptId);
  if (!s) throw new Error(`no script ${scriptId}`);
  const { doc: _doc, ...rest } = s;
  return saveScript(g, rest);
};

/** Drive's modified time for a script's Doc now (from the listing), to say when it's changed since the pull. */
export const docModified = async (g: GameConfig, scriptId: string): Promise<string | null> => {
  const s = readScript(g, scriptId);
  if (!s?.doc) return null;
  return (await listDocs(g)).find((d) => d.id === s.doc!.id)?.modified ?? null;
};
