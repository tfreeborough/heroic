# The Desk: scripts from Google Docs

*2026-10-17 (Tom + Claude). Status: **BUILT**, uncommitted. Tom approved
the Drive remote the same day, and all three Docs in the folder were
pulled through the real code and routes. Owed: Tom's look at the picker
and the Doc view in his own Desk (restart it first). A small change to the Scripts
tab ([desk-scripts.md](desk-scripts.md)), working alongside research
([desk-research.md](desk-research.md)).*

## Why (Tom, 2026-10-17)

> "The issue I have with pasting is its a simple text box and my google
> doc has formatting."

Tom writes every script as a Google Doc in one Drive folder (**Video
Scripts**, under Heroic/BITS). Pasting loses the formatting and has to be
done again after every edit.

## Decided (Tom, 2026-10-17)

1. **Pick the Doc in the Desk, don't paste.** The script remembers its
   Doc. **Pull the latest** replaces re-pasting, and the Doc stays the
   master.
2. **Headings usually become chapters, but not always.** A heading is a
   suggestion to the picture plan, never a forced chapter.
3. Pasting still works for anything not in a Doc.

## How it works

- **Access.** A third rclone remote, `gdrive-scripts`: read only, and
  limited to the Video Scripts folder, the same pattern as
  `gdrive-footage`. It's set in the game's `desk.config.ts` as
  `drive.scriptsFolderId` and `drive.scriptsRemote`. The Desk never
  writes to Drive, and it can't see anything outside that folder.
- **More folders (11-22).** A game can list extra folders in
  `drive.scriptsAlso` (`{ id, name }` each, the id from the folder's
  URL). They're read through the same remote, re-rooted per call
  (`gdrive-scripts,root_folder_id=…:`), so there's no second setup: the
  remote's read-only token already reaches the whole Drive. The picker
  shows every folder's Docs in one list, newest first, with the extra
  folder's name in front of the path. BITS adds Free the Borough/Video
  Scripts/Drafts.
- **Format.** rclone exports each Doc as markdown
  (`--drive-export-formats md`), so headings, bold, italics and lists come
  with it. `cleanDocMarkdown` tidies Google's export: it undoes the
  backslash escapes, drops images and their base64 data, and collapses
  blank lines.
- **Picking.** **From a Google Doc…** in the scripts list makes a new
  script from a Doc. **or pull it from a Google Doc…** under an empty
  paste box links an existing script. Either opens a picker listing every
  Doc in the folder (subfolders too), newest first.
- **A linked script.** Step 1 shows the Doc formatted (read only) with its
  name (a link to open it in Docs), when it was last pulled, and **edited
  in Drive since** when the Doc is newer than the pull. **Pull the
  latest** brings the words in again. If the cuts exist, the usual
  **Adjust the cuts** follows the change. Research findings stay and
  re-anchor as they would after a re-paste. **unlink** keeps the words
  and makes the box editable again. The store ignores edits to the words
  of a linked script from the page, so the Doc stays the master.
- **Headings.** A line starting with `#` is a section title:
  - it's never said, and never part of a beat (rule added to the rewrite);
  - it's never a research anchor (`sentences` skips it);
  - it's left out of the spoken length and the review diff (`spokenText`).
  
  The picture plan gets each heading with the first words said after it.
  It's told a heading usually starts a chapter named after it, unless the
  chapter rules say no (video under six minutes, too close to the last
  chapter, not a real turn).
- **Emphasis.** Bold and italics show in the Doc view. The marks come off
  beats (the rewrite's `clean`), and they don't affect matching.
- **Bold lines as headings.** Tom's older Docs mark sections with a line
  that's all bold rather than a heading style. `cleanDocMarkdown` turns a
  bold-only line into a `##` heading when it's twelve words or fewer and
  doesn't end in . ! or …. A question counts, because titles often are
  questions. A bold sentence said for emphasis ends in a stop, so it stays
  speech.
- **Tom's notes.** His newer Docs end with a "Sources (for the video
  description)" section of quoted links. `unsaidLines` marks these lines
  as never said:
  - headings;
  - lines starting with `>`;
  - everything under a heading that starts Sources, References, Links or
    Notes, up to the next heading.
  
  Notes are left out of the spoken text, the research sentences and the
  chapter suggestions. `forRewrite` (and so `scriptText`) also drops them
  from what the rewrite reads and from the voice samples.

## Tabs (Tom, 2026-11-27)

> "A single doc often has multiple versions of the same script in separate
> tabs."

rclone only knows a Doc whole, so a Doc with tabs came in as every tab
pasted one after another. Now the picker asks which tab.

- **Picking.** Click a Doc and the Desk looks up its tabs. One tab: it's
  pulled straight away, as before. More than one: the picker lists them
  in the order Docs shows them, and only the one picked is pulled.
- **A linked script** remembers its tab (`Script.doc.tab`, id and name).
  **Pull the latest** keeps to that tab, the Doc's name is followed by
  the tab's, and the link opens Docs on that tab. **a different Doc or
  tab…** opens the picker again; picking the same Doc offers its tabs.
- **A tab that's gone.** Asked for a tab it doesn't know, Drive quietly
  sends the first tab instead. So every pull of a tab checks the tab is
  still in the Doc first, and refuses with a message if it isn't. A
  renamed tab is fine (it's found by id) and the new name is saved.
- **Scripts linked before this** have no tab and still pull the whole
  Doc. Choose the Doc again to pick a tab.
- **Edited in Drive since** is the Doc's modified time, so an edit in
  any tab raises it.

How it's read, since neither rclone nor Drive's export names the tabs:

- **One tab's words** come from Drive's own export link with a tab on
  it (`…/document/d/<id>/export?format=md&tab=<tab id>`), asked with
  rclone's read-only login. The Desk reads that login from `rclone
  config show <remote>`. It lasts an hour, and rclone renews and saves
  it on any call, so a stale one is renewed by running `rclone about`.
- **The tabs' names** come from the Doc's own page (`…/edit`), fetched
  the same way. The page holds the Doc as a list of commands: `mkch`
  names the first tab (its id is always `t.0`) and an `ac` adds each
  tab after it, with its id, name and place. `docTabs` reads those.
  **This is Google's own page format, not a promise.** If it changes,
  no tabs are found: new picks pull the whole Doc as they did before
  tabs, and a script already on a tab is refused on Pull the latest
  until `docTabs` is fixed. The proper source is the Docs API
  (`documents.get?includeTabsContent=true`), which answers 403 today
  because it isn't switched on for rclone's shared Google login. Once
  the remotes are on your own client id (owed anyway, see below), turn
  the Docs API on for it and `docPage` can ask that instead.
- Google answers 429 if it's asked about a dozen times in a few
  seconds. A pick is two or three asks, so normal use is nowhere near.

## Slow Drive, and pulling by link (Tom, 2026-12-04)

> "it just keeps saying document not found, also its very slow"

The slowness was measured: Drive's API rations rclone's shared Google
login across every rclone user in the world ("Quota exceeded … Requests
per minute"), and rclone waits and retries, so a listing that takes one
second took 35 to 85. Every pull listed the folders first, so a pull
took as long (37 seconds for one tab, on the day). Google's own Doc
pages (`…/edit`, `…/export`) are not rationed and answered in under a
second throughout. The "not found" itself was never reproduced; a pull
no longer goes anywhere it could have come from.

- **A pull never touches the list or rclone's Drive calls.** The Doc's
  name and tabs come from its page, its words from the export link
  (with `tab=` for one tab, without for the whole Doc, which sends
  every tab one after another exactly as rclone's export did). About a
  second. So a pull works for any Doc the login can open, in the
  scripts folders or not.
- **The list is remembered** for as long as the Desk runs, and asked
  for when the Desk starts. Under half a minute old it's the answer.
  Older, Drive is asked and waited on for four seconds; if it hasn't
  answered, the older list is shown (`stale`), the picker says so and
  swaps the new one in when it lands. **Look again** waits for Drive.
- **Paste a Doc's link** into the picker's search box and that Doc is
  offered straight away, on the link's tab if it names one
  (`?tab=t.…`). This is the way round a list that's behind.
- **Edited in Drive since** now compares Drive's modified time with the
  moment the words were read (`Script.doc.modified` is that moment, for
  pulls from now on), because a pull no longer knows Drive's modified
  time. It still comes from the list, so it can be a look behind when
  Drive is slow, and a Doc outside the scripts folders never shows it.
- Renewing the login still runs `rclone about`, now without retries:
  rclone renews and saves the login before it asks Drive anything, so
  it doesn't matter if Drive then refuses the question.

**The real cure is your own Google client id** for the rclone remotes
(owed anyway: rclone's shared one is being wound down). With it the
list takes a second every time, and the Docs API can replace the page
reading for tabs.

## What the first real pull taught us

- Drive labels exports `text/markdown; charset=utf-8`, so the listing
  checks the start of the type.
- Google escapes `! + . -` with backslashes, and ends lines inside a
  paragraph with two spaces (a hard break). The tidy-up handles both.
- The stale check now ignores spacing. `forRewrite` collapses blank lines,
  and without that change an old pasted script read as changed when it
  wasn't.
- rclone warns that its shared Google Drive client id "will stop working
  during 2026". That affects all three remotes (footage too). The fix is
  your own client id: <https://rclone.org/drive/#making-your-own-client-id>.

## Code

- `apps/desk/lib/doc.ts`: the pure half. `ScriptDoc`, `DocEntry` and
  `DocTab`, `cleanDocMarkdown`, `stripMarks`, `spokenText`,
  `docHeadings`, `docTitle`, `docTabs`, `docLink`, `docPageName`,
  `docUrl`. Tests are in
  `doc.test.ts`.
- `apps/desk/lib/scriptDocs.ts`: the Drive side, always async through
  `exec`, never `spawnSync`. `listDocs` (rclone, remembered, see "Slow
  Drive" above) and `warmDocs`, plus `pullDoc`, `unlinkDoc` and
  `docModified`. A missing remote is reported with the setup command.
  `docPage` (a Doc's name and tabs) and every pull go to Google
  directly (`google`, with `accessToken` from rclone's config).
- `Script.doc`, set in `lib/scripts.ts`.
- Routes: `GET /api/:game/docs` lists the folders (`{ docs, stale }`),
  and `GET /api/:game/docs/:doc/tabs` gives a Doc's name and tabs. `GET`, `POST` and
  `DELETE` on `/api/:game/scripts/:id/doc` give the modified time, pull
  (or link and pull, `{ id, tab? }`), and unlink.
- `apps/desk/ui/DocPicker.tsx` is the picker. The Doc view uses
  `Markdown`, which now draws headings.

## Setup (once)

```
rclone config create gdrive-scripts drive scope=drive.readonly root_folder_id=1LyiDdAyVGfmpgVdKhKEamCihYkz44UYa
```

It opens a browser to approve read-only access. The picker shows this
line, with a copy button, whenever the remote is missing.
