# The Desk: the footage bank (Assets tab)

Status: DESIGNED 2026-11-22, questions settled the same day, and all six
stages BUILT 2026-11-23 (uncommitted). Run for real against R2: uploads,
a YouTube link, search, a stretch pulled into BITS, and a three-clip
trial of the existing recordings. Tom's first batch (ten horror demo
clips, 11-23) killed the Desk part-way; fixed the same day (see the Bun
trap at the bottom) and all ten are in. Owed: reference frames for
Bidewell in Known subjects, and the press on **Add them all** for the 17
BITS recordings still waiting.

## Why (Tom, 2026-11-22)

> "One thing i'd like to start doing is building up a bank of footage I
> can use for making videos, at the moment one of the problems i have is
> I need to upload it all to google drive then sync."

> "When making videos I want to be able to query in natural language and
> find all of the relevant clips."

Three things are wanted:

1. **A bank in R2**, browsed and uploaded to from an Assets tab. No
   Drive round trip.
2. **Every video understood on the way in.** Frames looked at, the audio
   transcribed with timings, then a description and tags written, so
   "Bidewell" finds every Bidewell clip.
3. **Other people's footage too.** Clips downloaded from the web go in
   the same bank, and a YouTube link can be pasted so the Desk fetches
   it.

## What's there now

- Footage is **per game**: `apps/<game>-promos/public/footage/`, flat,
  one sidecar JSON per clip. BITS has 66 clips, 4.4 GB. Media is
  gitignored, sidecars are committed.
- It arrives two ways: **Sync** from a Drive folder (rclone), or a file
  **dropped on the Clips page**, which is converted to at most 1440 tall
  at the game's frame rate (`lib/imports.ts`).
- The editor and every template read footage as a **local file** under
  the game's public dir. That doesn't change: Remotion needs the file on
  disk.
- Already on this machine: ffmpeg, local Whisper (large-v3-turbo, built
  and downloaded), the Anthropic SDK, and `@huggingface/transformers`
  (used for the depth effect).
- R2: the keys in `apps/desk/.env` work. The bucket already holds
  another project's files under `voice-to-script/`, so the bank gets its
  own prefix and never lists or touches anything outside it.
- Not installed: `yt-dlp` (`brew install yt-dlp`).

## The shape

### One bank for the studio, not one per game

Bidewell isn't a Desk game, and a clip of someone else's game belongs to
no game at all. So the bank is **studio wide**. The Assets tab shows on
every game's Desk and shows the same bank. The game you're in only
matters for **Use in this game** (below).

### Where things live

R2, under `bank/`:

```
bank/index/<id>.json             everything known about it (below)
bank/media/<id>/original.<ext>   the file as it arrived, untouched
bank/media/<id>/proxy.mp4        540p, small: what the tab plays
bank/media/<id>/thumb.jpg        the card picture
bank/media/<id>/frames/NNN.jpg   the frames that were looked at
bank/subjects.json               the known subjects
bank/subjects/<id>.jpg           their reference pictures
```

The index entry is the truth, so the bank works from any machine and
survives a fresh clone. The entries sit in their own folder so that
seeing what's in the bank is one cheap listing, not a walk through every
frame. The Desk keeps a **local copy of every entry**
(`apps/desk/.cache/bank/`, gitignored) so browsing and searching are
instant and work offline. Starting the Desk, or **Look in R2 again**,
brings the copy in line.

The tab plays the proxy **straight from R2** through a signed link, so
nothing downloads until you use a clip.

Cost: R2 is $0.015 per GB a month with no charge to download. 100 GB of
footage is $1.50 a month.

### asset.json

```
id, name, addedAt
source:   { kind: "upload" | "youtube" | "drive", url?, channel?, title?, uploadedAt? }
facts:    { seconds, width, height, fps, bytes, hasAudio }
subject:  "Bidewell" | "Blood in the Sand" | … | null     (one of the known subjects)
kind:     "gameplay" | "talking head" | "screen recording" | "trailer" | "b-roll" | "other"
tags:     ["boss fight", "pixel art", "night", …]
description: two or three plain sentences
moments:  [{ start, end, what }]          what happens, in order
transcript: { text, words: [{ t, d, w }] } when there's speech
note:     Tom's own words (never overwritten)
locked:   fields Tom has edited (a re-tag leaves them alone)
usage:    { tokens in/out, cost }         what the tagging cost
```

### What happens to an upload

Upload goes **browser → the Desk → R2**, not browser → R2. The Desk
needs the file on disk anyway to look at it, and it avoids setting up
CORS on the bucket. Everything after the upload is a background job
with a progress line, never a blocked request
([bun-serve-no-spawnsync](../../apps/desk/README.md)).

1. **Probe** (ffprobe): length, size, frame rate, has audio.
2. **Proxy + thumbnail** (ffmpeg).
3. **Frames.** One frame at each scene change, topped up so there's at
   least one every 20 seconds, capped at 60 a video. Shrunk to 768 px on
   the long side.
4. **Transcript.** Local Whisper, the one the voice-over editor already
   uses, with word timings. Skipped when there's no audio track or no
   speech. Free, nothing leaves the machine.
5. **Describe + tag.** One Claude call with the frames (each labelled
   with its time), the transcript, the file name, anything typed at
   upload, and the **known subjects** list. It returns the description,
   subject, kind, tags and moments as checked JSON.
6. **Store.** Original, proxy, thumbnail, frames and asset.json go to
   R2. The local original is deleted once R2 has it.

A video over about 20 minutes is tagged in chunks, then one more call
writes the overall description from the chunk notes.

### How it knows a clip is Bidewell

A model can't recognise an unreleased game from nothing. Two things make
it reliable:

- **Known subjects.** A short list kept in the bank
  (`bank/subjects.json`, edited on the tab): a name, a sentence or two on
  what it looks like, and optionally a couple of reference screenshots.
  The tagger gets the list every time and must pick from it or say none.
  Bidewell and Blood in the Sand go in first.
- **Say it at upload.** The drop box has a "these are…" line and a
  subject picker. Whatever's set there applies to the whole batch and
  wins over the model's guess. Dropping twenty Bidewell recordings is
  one pick.

Tags are free text but the tagger is shown the tags already in use, so
it reuses "boss fight" rather than inventing "boss battle".

### Search

Two layers, both local and instant:

- **Words.** Name, subject, tags, description, transcript and note,
  matched as you type. "bidewell" is exact here.
- **Meaning.** Each asset's description, and each moment, gets an
  embedding from a small local model through `@huggingface/transformers`
  (already installed, nothing sent anywhere). A query like "someone
  getting ambushed at night" ranks by closeness. Results are the two
  layers merged, exact word hits first.

Because moments and transcript lines carry times, a result can be **a
moment inside a clip**, not just the clip: the card opens at 3:12 where
the thing happens. For an hour of someone's stream that's the
difference between finding it and not.

Filters sit beside the box: subject, kind, mine or found, length.

Later (not in this build): the Scripts tab asks the bank for clips per
beat.

### From a YouTube link

Paste a link on the tab. `yt-dlp` fetches the best mp4 up to 1080p plus
the title, channel, upload date and description, and the video goes
through the same pipeline as an upload. The link and channel are kept
on the asset so crediting is easy, and the card shows "found" rather
than "mine". If YouTube already has captions the Desk still runs
Whisper, because the editor needs word timings.

Worth knowing: downloading is against YouTube's terms even though it's
routine for commentary videos, and whether a given use is fair is your
call per video. The bank just keeps the source so you always know whose
it is.

### Using a clip in a video

**Use in this game** downloads the original from R2 into the game's
footage dir, converts it the way a dropped file is converted today, and
writes a normal sidecar with `bank: <id>` on it. From there it's a clip
like any other on the Clips page and in the editor. For a long video
you can pull **just a range** (the moment plus a few seconds either
side) instead of the whole hour.

The description and transcript come across onto the sidecar's note, so
the Clips page gains search for free.

### Finding footage from the editor

The editor picks its footage from the bank and plays it straight from
R2, with nothing brought down: see
[desk-bank-footage.md](desk-bank-footage.md) (2026-11-28). That replaced
the first version of the editor's picker (11-27), which copied a banked
video into the game's footage before putting it on the timeline. **Use
in this game** above is from before that too, and goes in that doc's
stage 2.

The picker's search is `lib/fuzzy.ts`: each word typed can be the start
of a word, a slip of the fingers (one wrong, missing, extra or swapped
letter from four letters up, two from eight), or the word with letters
left out. It reads the name, then subject, tags and kind, then the
description and your note, then file names and a found video's title
and channel, weighted in that order. The bank's own search runs behind
it for moments and meaning; a likeness under 0.36 is left out when
anything was found by typing (a real one scores 0.4 and up, chance
about 0.3, measured on the first 14 videos).

## Cost of tagging

On `claude-opus-5-5` ($4 in, $20 out per million tokens). Measured on
the first real clips (2026-11-23): **2 to 4 cents for a clip of 40
seconds to two minutes**, so about 3 cents a minute of video. A 768 px
frame is roughly 650 tokens. Longer videos should cost less per minute
(one frame per 20 seconds once the scene changes thin out), but nothing
over two minutes has been measured yet.

Each asset records what it actually cost, and the tab shows the running
total. The same job on `claude-haiku-5-5` is about a fortieth of the
price (`DESK_BANK_MODEL` in `.env`); that's Tom's call after living with
the tag quality.

If the model declines a video, the API's own fallback model is tried
before the clip is left undescribed (`fallbacks: "default"`). A clip
that still can't be described goes in the bank anyway, marked, with
Re-tag to try again.

Whisper and the embeddings are free.

## Build order

1. **The bank and the tab.** R2 store, upload (drag and drop, many at
   once), probe, proxy, thumbnail, the grid, play from R2, rename,
   note, delete. No AI yet.
2. **Understanding.** Frames, Whisper, the tagging call, known
   subjects, the upload hint, edit and lock fields, re-tag.
3. **Search.** Words, local embeddings, moments as results, filters.
4. **YouTube.** Paste a link, yt-dlp, provenance on the card.
5. **Use in this game.** Whole clip or a range, sidecar link back.
6. **Bring in what exists.** Offer the 66 BITS clips to the bank (see
   the question below).

Each stage is usable on its own.

## Decided (Tom, 2026-11-22)

1. **Mac only for now.** Phone recordings get to the Mac his own way
   and are dragged in. No Drive button, no phone upload page.
2. **The recordings BITS already has go in the bank**, after a trial of
   three to see the cost and the quality. They stay on the Clips page
   too. (It's 20 raw recordings, not 66: the rest of the folder is cuts
   and sidecars.)
3. **Opus 5.5 for tagging**, reviewed after the first batch.
4. **Drive Sync and the Clips page are left alone.**

Tom wrote what Bidewell looks like on 11-23. Still owed: a reference
frame or two for it, now that Bidewell clips are in.

## Code

- `apps/desk/lib/bank/`: `types.ts` (pure, shared with the page),
  `r2.ts` (everything under `bank/`, nothing outside it), `store.ts`
  (the catalogue: R2 index plus the local copy, subjects), `media.ts`
  (proxy, card picture, frame picking), `tag.ts` (the Claude call),
  `ingest.ts` (the jobs, two at a time, picked up again after a
  restart), `search.ts` (words plus local embeddings,
  `Xenova/all-MiniLM-L6-v2`), `youtube.ts` (yt-dlp), `use.ts` (into a
  game, and a game's recordings into the bank).
- Routes: `/api/bank…` (the bank is studio wide), plus
  `/api/:game/bank/use` and `/api/:game/bank/adopt`.
- `apps/desk/ui/Assets.tsx` and `ui/bank.ts`.
- `apps/desk/ui/edit/FootagePicker.tsx`: the editor's picker (see
  desk-bank-footage.md). `lib/fuzzy.ts` is the forgiving search, with
  tests.
- `lib/imports.ts`: `convert` now also takes a video read straight from
  R2 (a signed link, optionally a stretch), and writes `bank` on the
  sidecar.

## Traps found on the way

**Bun 1.2 closes a child's pipe early.** A reader on a child process's
stdout or stderr can be closed by Bun itself while the child is still
writing. The next chunk then throws "Controller is already closed" from
inside Bun's own stream code, uncaught, which kills the Desk. It showed
first on ffmpeg's progress lines (11-22) and then on Whisper (11-23,
three times in twelve uploads, and it's what stopped Tom's first batch).
So nothing in the Desk reads a child through a pipe any more: `exec()`
and `watched()` in `lib/exec.ts` send both streams to files and read
those. The same twelve uploads then ran clean. The server also has an
`uncaughtException` net that says the error out loud and carries on,
because a stopped Desk loses every upload in hand.

**Whisper fills silence.** Over a clip with no speech it writes "Thank
you. Thank you." or says the known subjects' names back, over and over
(they're given to it so it spells them right). Left in, a search for
"Blood in the Sand" found Bidewell corridors. Two things stop it:
`withoutEcho` drops the name list said twice or more in a row, and when
the tagger says nobody speaks the transcript is emptied.

**Two Desks, one work folder.** A test Desk on a spare port shares
`.cache/bank/work/`. Each job folder has an `owner` file with the
process id of the Desk that has it, and a Desk starting up leaves alone
any job whose owner is still running.
