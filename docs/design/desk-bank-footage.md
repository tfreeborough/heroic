# The Desk: footage straight from the bank

*2026-11-28 (Tom + Claude). Status: **stage 1 BUILT**, uncommitted, and
run end to end on a spare Desk: three banked videos ticked across two
searches onto a throwaway edit, played in the preview from R2, six
seconds rendered from R2 with picture and sound, and all 14 videos
already in the bank given their render copy. Owed: Tom's own look
(restart the Desk first). Follows
[desk-assets.md](desk-assets.md) (the footage bank) and changes the
editor ([desk-sequence-editor.md](desk-sequence-editor.md)).*

## Why (Tom, 2026-11-28)

> "We need to move towards having assets the only thing you pick from
> going forwards, and ignoring the idea of pulling it down locally at
> all. Since it's in R2 we should be able to just keep a reference to it
> and stream it into the editor, saving disk space. That way 'footage'
> essentially becomes a list of assets that I've selected I want to use
> in my edit. This would also allow me to multi-select from the assets
> picker."

Until now there were two libraries. **Footage** was a game's own
recordings, files on this Mac (4.5 GB for Blood in the Sand). **Assets**
was the bank in R2. The editor could only cut from footage, so a banked
video had to be copied down first, and the editor's Footage tab listed
every recording the game had, which read as if they were all in the
edit.

## Decided (Tom, 2026-11-28)

1. **The bank is the only place the editor picks from.** Nothing is
   copied down. An edit keeps a reference to the banked video.
2. **Footage is the edit's own list**: the banked videos picked for
   this edit. The picker adds to it, several at a time.
3. **Editing needs a connection.** Nothing is kept locally to fall back
   on.
4. **Everything is tagged on its way into the bank**, as now.
5. **Old footage isn't moved into the bank.** Old edits keep playing
   from the files on this Mac for as long as those files are there.
6. **Drive sync isn't needed any more.** A phone recording goes into
   the bank like anything else (the Assets tab).
7. **Everything goes through the editor.** Making a video straight
   from a raw recording isn't needed any more.
8. **A third copy in R2, made on upload, is what videos are rendered
   from** (Claude's recommendation, taken as decided): see below.

## How it works

### The reference

A clip on the timeline has a `src`. For a local recording that's a path
in the game's public folder (`footage/x.mp4`). For a banked video it's
`bank:<asset id>`. That's all the edit stores: no link, because R2 links
run out after a few hours.

The template turns the reference into something playable at the moment
it's needed (`mediaSrc` in `@heroic/voiceover`):

- **In the Desk** (the editor's preview, Make's preview) it's
  `/api/bank/assets/<id>/video`, which the Desk answers by sending the
  browser on to a fresh R2 link for the **small copy** (540 tall). The
  Desk hands out the same link for a few hours, so the browser's own
  cache works and scrubbing back over something doesn't fetch it twice.
- **In a render** it's the same address on the Desk with `?copy=cut`,
  which sends Remotion on to the **render copy**. The render is told
  where the Desk is (`desk` in its props).

### The three copies

```
bank/media/<id>/original.<ext>   the file as it arrived, untouched
bank/media/<id>/proxy.mp4        540 tall: what the Assets tab and the editor play
bank/media/<id>/cut.mp4          what a video is rendered from (new)
```

The render copy is at most 1440 tall at an exact 30 or 60 frames a
second. It exists because of what a raw recording is like. A Mac screen
recording doesn't save a fixed number of pictures a second (it skips
some when nothing moves), and it's far larger than a video needs. Read
raw, the preview and the render can pick slightly different pictures
for the same moment, so a cut lands a few frames from where it was put.
The Desk already made a tidy copy like this when a recording was
dropped on the Clips page; this is that copy, kept in R2 beside the
original instead of on the Mac. The small copy is made at the same
exact rate, so the preview and the render agree.

It's made as the video goes into the bank (a new step, "making the copy
videos are rendered from"). The videos already in the bank get theirs
in the background the next time the Desk starts. Until a video has one,
a render reads its original.

**A render still downloads.** Remotion fetches each remote video whole
into a temporary folder before it reads frames from it, and clears it
when the render's done. So a render uses disk while it runs, then gives
it back.

### The editor

- **Footage tab** = this edit's list. Each row is a banked video you
  picked: click it to put it at the playhead, drag it onto a track. A
  row that isn't on the timeline can be taken off the list. The list is
  saved in the edit (`bin`, asset ids); anything on the timeline is
  always on it.
- **Find footage…** opens the picker over the whole bank. Tick as many
  as you want and **Add to this edit**: they go on the list, not
  straight onto the timeline. The search is the same forgiving one
  (name, subject, tags, kind, description, notes), with the bank's own
  search behind it for moments and meaning.
- **The timeline's filmstrips and the framing picture** come from the
  small copy (the Desk makes them with ffmpeg from the R2 link and
  keeps the little JPEGs in its cache).
- **An old edit** still shows the local recordings it uses, under the
  list, so they can be added again. Local recordings it doesn't use
  aren't offered any more.

### Deleting from the bank

A banked video that an edit uses can't be deleted by accident: the bank
says which edits use it and asks again.

## Stages

1. **(built 11-28)** The reference, the render copy, the editor's list
   and the multi-select picker, renders from R2.
2. **Clearing away what this replaces**: Sync from Drive, Use in this
   game, the recordings side of the Clips tab, Make's "straight from a
   recording". None of it is removed in stage 1: old edits still lean
   on local files, and it's Tom's call when each goes.
3. **Getting the disk back**: deleting a game's footage folder once the
   edits that use it are finished with.

## Not doing

- Moving old footage into the bank (decision 5).
- A local cache of videos to edit offline (decision 3).
- Bringing down only a stretch of a long video. The whole video is the
  source; trim it on the timeline.

## Code

- `packages/voiceover`: `bankSrc` / `bankIdOf` (pure, `sequence.ts`),
  `Sequence.bin`, `mediaSrc` (`remotion.tsx`).
- `apps/bits-promos/src/stage.tsx`, `cards.tsx`: play through
  `mediaSrc`.
- `apps/desk/lib/bank/`: `media.ts` (`makeCut`, `makeStrip`),
  `ingest.ts` (the new step, `backfillCuts`), `r2.ts` (`steady`: one
  link per file for a few hours), `types.ts` (`Asset.cut`), `use.ts`
  (`editsUsing`).
- `apps/desk/lib/render.ts`: passes `desk` to every render.
- Routes: `/api/bank/assets/:id/video?copy=`, `/strip`, `/frame`.
- `apps/desk/ui/edit/`: `Library.tsx` (the list), `FootagePicker.tsx`
  (multi-select), `footage.ts` (a clip's name, strip and frame,
  whichever kind it is), `Editor.tsx`.
