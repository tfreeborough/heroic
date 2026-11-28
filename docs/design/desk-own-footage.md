# Desk: long videos cut from your own footage

Status: DESIGNED 2026-11-27 (Tom + Claude). **Stage 1 BUILT the same day**
(uncommitted; see Build notes at the bottom), plus music and sound-effect
clips from stage 4. Tom's first real run owed. Stage 2 was cut right down
by Tom (decision 5). Companions:
[desk-scripts.md](desk-scripts.md) (the script page),
[desk-ascii-scripts.md](desk-ascii-scripts.md) (the glyph pictures this
is the alternative to), [desk-sequence-editor.md](desk-sequence-editor.md)
(the editor this grows), [desk-shorts.md](desk-shorts.md).

## Why (Tom, 2026-11-27)

> "I've got a script I'd like to make in desk, however I want to use all
> of my own footage and cut things together myself, the only thing that I
> want to keep are the cool subtitles being generated and the process of
> creating the script, research, recording the beats etc."

## Decided (Tom, 2026-11-27)

1. **The cutting happens in the Desk editor**, not in an outside editor.
2. **The editor has to work like a proper video editor.** Today it's a
   clip arranger built for shorts. § The editor says what that means.
3. **The subtitles are the terminal line** (each word decodes as it's
   said), the same one the glyph videos have.
4. **Music: both.** A generated score by default, or his own songs.
   (Claude's recommendation, § Music; Tom's nod owed.)
5. **The editor list is much shorter than first drafted.** "As long as I
   can import a clip and cut it in the editor itself that's fine, I'll
   very likely want to split a single clip into multiple and spread them
   around the editor. The ability to layer more video/audio tracks would
   be good." Import, split (S) and free placement were there already, so
   the real work was layering: every video track shows, the higher one
   covering. The rest of § The editor's "missing" list (ripple, source
   viewer, stills, speed, fades, copy and paste) is parked until he asks.

## What already works

Read from the code, 2026-11-27:

- Write, research, Cut, Record and the prompter don't touch the pictures.
- Organise only needs takes. With no pictures it still lays the voice
  sliced per beat, a marker at each beat start and the chapter cards, and
  leaves the video tracks empty.
- The Beats template already plays footage from the editor's video tracks
  with the terminal line on top.

## What's wrong today

1. **No score.** `planFor` (lib/score.ts) builds the music's plan from the
   picture cards. No pictures: "the edit has no pictures to score".
2. **No moods or chapters.** Both are written by Plan the story, which is
   on the Pictures stage. Skip that stage and every beat plays as "focus"
   and Claude suggests no chapters.
3. **The glyph dressing stays on.** Scanlines and a vignette draw over the
   footage, a gap in the footage shows the glyph background, and the end
   card is a reel of pictures that don't exist.
4. **Organising again strands the cut.** Every organise writes a fresh
   edit with empty video tracks. Fine for pictures; with a hand cut,
   re-recording one beat leaves all the footage on the old run.
5. **Shorts come out blank.** They're organised afresh from takes and
   pictures.
6. **The editor is built for shorts.** Details in § The editor.
7. **The site write-up** puts a beat's picture under each heading.

## The choice, per script

A script gets a **visuals** setting, picked on the script page:
**glyph pictures** (as now, the default) or **my own footage**.

With own footage:

- The Pictures stage is replaced by a small **Plan** step: one Claude
  call for each beat's music mood and the suggested chapters. No world,
  look, cast, scenes or prompts. Doc headings and chapters Tom types still
  win, as now.
- Organise lays voice, markers and chapters, and says the footage is his.
- The edit opens in the editor in landscape, in the footage look.
- Thumbnails are unchanged (they make their own picture).

An old script can be switched; its pictures stay on disk and simply aren't
used.

## The footage look

A mode of the Beats template (not a new template, so the captions, score
and voice plumbing are shared):

- Footage fills the frame. No scanlines or vignette over it.
- The terminal line runs along the foot over a soft dark floor, as now.
- A gap in the footage is black.
- **Title**: the glyph title builds over black, then cuts to the first
  footage. (Or no title open: the existing `opening: none`.)
- **Chapters**: the glyph chapter card over black in its silent gap, as
  now.
- **End card**: the channel name builds out of glyphs, the sign-off, the
  hold for YouTube's end screen. No reel. (A reel of stills from the
  footage could come later.)

## The editor

What "a proper video editor" means here, measured against what a
15 to 20 minute devlog cut needs. Jargon defined as it comes up.

**There already:** any number of video and audio tracks, clips placed
freely, drag to move (several together), edges trim, split (S), delete
leaves a gap, snapping, undo, filmstrips on clips and waveforms on voice,
per-clip and per-track mute and level, crop and framing per output shape,
text and image cards, markers, a script panel, autosave.

**Wrong for long form** (right for shorts, so these become a setting on
the edit, not a replacement):

| Today | For a long cut |
|---|---|
| The preview plays the vertical hook template | Landscape, the footage look, terminal line on |
| Two tracks at once = split screen | The upper track **covers** the lower (b-roll over the main footage). Split screen and picture-in-picture become choices on a clip |
| Two clips overlapping on a track = a slide | A **crossfade** (one picture dissolves into the next). Touching = a hard cut, as now |
| Only two layers ever show | Every track shows, top wins |

**Missing, needed for a first real cut:**

- **Ripple.** Deleting a clip and closing the gap in one go, so
  everything after shuffles up. Also inserting a clip so everything after
  moves along. Delete stays "leave the gap"; Shift+Delete ripples.
- **A source viewer.** Play a recording from the library before placing
  it, mark where the bit you want starts and ends (I and O), and place
  just that. Today a click drops the whole recording in.
- **Beat labels on the ruler.** Each beat's first words above the tracks,
  so the cut is made against what's being said.
- **Stills.** A screenshot or image as a clip with a length.
- **Speed.** A clip played faster or slower (a 20× timelapse of building
  a level, a slow-motion kill).
- **Fades.** In and out on a clip's ends, picture and sound.
- **The basics.** Copy, paste and duplicate; redo; J, K and L to play
  backwards, stop and play forwards.
- **Proxies.** A small copy of each long recording that the editor plays
  instead of the original, so scrubbing stays smooth. The render still
  uses the original. The Assets bank already makes these.

**Soon after:**

- Zoom and move within a clip over time (a slow push in on a detail).
- A clip's sound split off from its picture, so the sound of the next
  shot can start before the picture cuts to it.
- Titles and name straps on the timeline.

**Not planned:** colour grading, effects, multi-camera.

**The unknown:** nobody has run this editor with twenty minutes of
footage clips. Stage 2 starts by loading a long edit with a few hundred
clips and measuring, before anything is built on top.

## Changing the voice after the cut is started

Today's rule is "organise always writes a fresh edit". With a hand cut the
edit becomes the thing that matters, so for an own-footage script:

- The first organise writes the edit, as now.
- After that the button is **Update the edit**. It only touches beats
  whose recording changed (re-recorded, re-trimmed, added, removed). Their
  voice is swapped, and everything after on every track moves by the
  difference in length, so footage stays under the words it was cut to.
- A copy of the edit as it was is kept each time.
- Beats it touched get a flag on the ruler, because the footage over a
  beat that got longer or shorter will need a look.
- **Start a fresh edit** stays, for throwing the cut away on purpose.

To do this each voice clip organise lays remembers which beat it is. That
also means moving voice clips about by hand, or leaving a stretch of
footage with no talking, survives an update.

## Shorts

A short is an excerpt of the long video, so with own footage it takes the
footage too: whatever sits over those beats (or sentences) in the long
edit comes across, at the same place against the words. Landscape footage
in a tall frame shows as the existing card with the blurred fill, hook
underneath, terminal line below; a short's own edit can be opened to
reframe. Built last, on top of the beat-remembering above.

## Music

Recommendation: **generated score by default, own music as a switch.**

- The score follows the beats' moods and has a **Fit to the edit** button.
  A hand cut changes length every time footage or a pause goes in, and the
  score refits; a song doesn't.
- It needs its plan taken from the beats in the edit (their voice clips),
  not from picture cards. Chapter gaps stay as breaths.
- Own music: today it's one song under the whole edit. For a long video
  that becomes a **music track** holding song clips (several songs, each
  trimmed, faded and levelled like any clip), ducking under the voice.
- First version: one or the other per edit. Mixing them (the score
  dropping out while a song plays over a montage) is possible later; the
  score already knows how to leave gaps for chapters.

## Build stages

1. **A finished long video from own footage, with today's editor.** The
   visuals setting; the small Plan step (moods + chapters); the score
   planned from beats; the footage look in Beats; the editor previewing
   landscape in that look; upper track covers lower; overlap = crossfade.
2. **The editor, first cut list.** The measuring run first. Then ripple,
   the source viewer, beat labels, stills, speed, fades, the basics,
   proxies.
3. **Update the edit.** Voice clips remember their beat; update in place
   with the shuffle-along and the flags.
4. **Music track.** Song clips on a track; score or own music per edit.
5. **Shorts from own footage.**
6. **Later:** zoom within a clip, split sound, titles, stills from footage
   in the write-up and the end card.

## Build notes (2026-11-27)

Stage 1, as built. Nothing changes for a glyph-picture script.

| What | Where |
|---|---|
| `Script.visuals` ("pictures" default, "footage"), `VISUALS`, `visualsOf` | `apps/desk/lib/scripts.ts`, kept by `scriptsStore.ts` |
| The switch and the Footage stage (moods, big moments, chapters per beat; the Pictures tab reads "Footage") | `apps/desk/ui/Footage.tsx`, wired in `Scripts.tsx` |
| The small Plan call (moods + chapters only): `planMoods`; the `/story` route runs it when the script is own-footage | `lib/rewrite.ts`, `lib/scriptSteps.ts` |
| Organise: no picture cards, `layers: "cover"` on the edit, every voice clip carries its `beat` | `lib/organise.ts` (+ a test) |
| The score planned from the voice clips' beats when an edit has no picture cards | `lib/score.ts` `planFor` |
| `Sequence.layers`, `AudioClip.beat`, `Take.sound` | `packages/voiceover/src/sequence.ts`, `types.ts`; kept by `lib/sequences.ts` |
| A covering cut in the player: clips fill the frame (no card, fill or backdrop), every track shows with the higher covering, an overlap on one track is a crossfade | `apps/bits-promos/src/stage.tsx` |
| The footage look: Beats reads `layers: "cover"` off the edit (no form field) | `apps/bits-promos/src/Beats.tsx` |
| The editor's preview for a covering cut (Beats' body, landscape, terminal line): `LONG_PREVIEW` | `desk.templates.ts`, `ui/games.ts`, `ui/edit/Editor.tsx` |
| Music or a sound effect from a file as a clip (stereo, not tidied, no captions, nothing ducks under it): Voice tab → Add music or a sound from a file | `lib/voice.ts`, `ui/edit/panels.tsx`, `bits-promos/src/voice.tsx` |

Choices made where Tom hadn't answered (all cheap to change):

- **Title**: the glyph title over black, then the footage. `opening: none`
  in Make skips it.
- **Chapters**: the glyph card as before. Over footage the frame dims to
  72% black behind the name; over a gap it's on black.
- **The footage's own sound**: on, at 35% while he's talking (Beats
  `footageDuck`). A clip on a higher track comes in muted, as before.
- **End card**: straight to the channel name and sign-off (20s, for
  YouTube's end screen).
- **Scanlines and vignette**: on the title and end card only.
- **Adding footage** in a covering cut lands exactly at the playhead,
  never slid onto the end of the track.
- **A portrait clip** in the 16:9 frame shows whole with black bars, and
  on a higher track those bars cover what's under it.
- **Organising again** asks first: the new edit has empty video tracks and
  the cut doesn't come across yet (stage 3).
- **Shorts** carry a warning on their stage: they'd render as words over
  an empty screen until stage 5.

Checked: 1230 tests pass and every package typechecks. Rendered frames of
a throwaway covering cut through the real Beats composition (title,
footage with the terminal line, a portrait clip covering from V2, a
crossfade mid-way, a chapter over dimmed footage, the end card). A test
Desk on port 3411 with a throwaway script and edit: the Footage stage, one
real Plan call (3 beats came back with moods), the editor opening the cut
in landscape through the new preview, and a score made for an edit with no
pictures. Not checked: dragging, splitting and importing by hand in the
new mode, a full-length render, and sound clips end to end.

### Later the same day: the score held one chord, and the bed as a clip

Tom's first real edit (the horror-game video) had a score that sat on one
chord for most of its length, and he wanted to open on footage with no
music, then bring the music in.

- **The held chord** was a bug in organise. When a chapter opened, the card
  before it was stretched to reach it (right for a picture, which runs up
  to the chapter). An own-footage edit has no pictures, so the card before
  was the previous chapter's, and every chapter card but the last came out
  as long as its chapter. The score reads a chapter card as a breath (the
  pad holds home), so it held one chord for 393 of 529 seconds: 23 chords
  where the same seed now writes 114. Fixed three ways: organise never
  stretches a chapter card; `planFor` caps a chapter's breath at
  `CHAPTER_CARD` whatever the card says; `readSequence` puts stretched
  cards back, so edits already organised mend themselves. An edit made
  before the fix needs **Fit the score to the edit** once.
- **The music bed is a clip on its lane.** `Music.at` (seconds into the
  edit, unset = with the video) is where it comes in. Drag it along the
  lane (snaps like a clip's start), type it on the Music tab, or
  right-click the lane (Bring the music in here / Start the music with the
  video). Nothing plays before it. Every template honours it through
  `useBed` and `MusicBed`'s `at`.
- **Its length is drawn true**, read off the song's file. A score runs the
  title's 4.5s before the edit and the end card's 20s after it, which is
  why it's longer than the clips: the lane shows the part past the edit's
  end striped. (Before, the lane drew one bar across its whole width,
  blank tail included, so it looked minutes longer than it was.)
- **The preview had the score 4.5s early.** The editor previews the body
  alone, and played the song from its start at the edit's first frame,
  where the render has already played the title's worth. `LONG_PREVIEW`
  now says so (`lead`, and the Beats prop `musicLead`).
- **A score for a late bed** is written from where it comes in: the plan's
  clock starts there, beats and chapters shift, the end still lands on the
  end card. A bed brought in before the first words gets up to 6s of the
  piece's own intro. So after moving the bed (or the clips) the score
  wants fitting again, and there's a **Fit the score to the edit** button
  on the editor's Music tab (it saves, asks the server, waits, and puts
  the new file on the bed). Only for the script's newest long edit.
- Also fixed in passing: a song shorter than its video faded in and
  ducked from frame 0 again on every repeat (Remotion's loop default);
  `MusicBed` now sets `loopVolumeCurveBehavior="extend"`.

Checked: the new tests (two chapters keep a card's length; a late bed's
plan; `moveMusic`), all packages typecheck. The plan for Tom's real edit,
read only, before and after. A test Desk on port 3411 on a throwaway copy
of his edit in headless Chrome: chapter cards back to 3.5s, the music clip
at its real length with the striped tail, a drag (in at 31.8s, saved, ⌘Z
put it back), the Music tab's field, and the song's position in the
preview (4.5s ahead unmoved; silent before a 60s start, then 11.5s in at
71.5s). The Fit button's refusal on an edit that isn't the newest. Not
checked: the Fit button writing a real score from the editor (a test
score in Tom's music folder trips the keep-30 tidy), and a render.

### 2026-11-28: the Footage template (no glyphs)

Tom's first hand-cut edit: he wanted Beats without the glyphs, keeping the
end card but still. Beats' form is mostly glyph settings and its footage
look was a set of branches, so this is a template of its own:
`apps/bits-promos/src/Footage.tsx`, "Footage (long form, no glyphs)" in Make.

- The cut plays as cut: full frame, no title before it by default (`opening:
  title` gives a plain title on black for COLD_OPEN seconds).
- Chapter names built out of glyphs over the dimmed footage, as Beats draws them but
  finer (Tom, same day: "they were really cool, just need a few more columns"):
  `chapterCols`, default 240 against Beats' 190. `chapters: names` is plain type,
  `off` drops them.
- Words: the terminal line by default (what the editor shows), plain captions, or none.
- The end card in the glyph look (Tom, same day, after first asking for it
  without "the small glyph animations"): the channel name decodes in place the
  way a chapter's name does (nothing flies in, `endCols` 250, two lines so the
  letters are big enough), the sign-off types under it, the cursor goes, and it
  holds still to END_CARD for YouTube's end screen. `endLook: plain` is the
  plain-type card (channel name, a rule, the sign-off). The cut dips to black over
  half a second into it and the music comes up over a second.
- The sound is Beats' footage mix (voice 0.7, music 0.1 and not ducked,
  footage 35% under the voice), which is also the editor preview's, so the
  mix set by ear in the editor is what renders.

Not done: the YouTube chapter list in Publish is still written at organise
time with the glyph title's 4.5s counted in. An edit moved by hand, or made
with this template's default opening, has different times.

## Open questions for Tom

1. ~~The editor list~~ Answered 11-27 (decision 5).
2. The title: keep the glyph title over black, or straight into footage?
3. Chapters: the glyph card over black, or a name over the footage with no
   pause?
4. The footage's own sound (game audio): ducked under your voice as now
   (35% while you talk), or off unless you turn a clip on?
5. Shorts: wanted from these videos at all, or is stage 5 skippable for
   now?
