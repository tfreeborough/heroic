# The Desk: the write-up

*Drafted and BUILT 2026-10-23 (Tom + Claude). Stills from the video (§ 6)
added 2026-12-06; owed there: Tom's look at the cards and a real save.*

## Why (Tom, 2026-10-23)

> "At the moment, I'm making long form youtube videos, what would be nice is
> if we could somehow take the content of that video, create a page and
> re-write the script slightly to make it slightly more like an article
> (remove the extra guff at the end, references to watching the video etc).
> With a link to the youtube video on that page too. This should provide
> consistent human content for google, but also links my indie dev youtube
> channel across to my website, increasing SEO."

## What it is

Its own stage, **Site**, after Publish (moved out of the Publish panel the
same day on Tom's ask). The long cut is already Tom's words in his voice, so
the article is a small step from it.

1. **Write the article.** Claude reads the long cut (beat by beat, with the
   chapters) and the author's own scripts for the voice, and writes the
   article: every point kept in order, spoken rhythm taken to written,
   nothing about watching, the screen, subscribing or the channel, `##`
   headings from the chapters, a search-minded title, a description under
   160 characters and a slug. An instruction box steers it; Write it again
   sees what was there.
2. **Tom edits.** Title, URL, description and the markdown body are his to
   change on the page (with a preview). He pastes the YouTube link once the
   video is up; the page keeps only the id, and reads the video's publish
   date off its watch page (`publishDate`, no API key; UK date) into the
   **Dated** field, which is the post's `date` and what the dev log orders
   by (newest first). Blank = the day it's first saved; a re-save on a later
   day adds `updated`.
3. **Save to the site.** Writes ONE FOLDER per post (Tom, same day: "put it
   all in a single folder, so if I need to delete it I can"):
   `apps/free-the-borough-site/src/content/log/<slug>/` holding `index.md`
   with its frontmatter, the cover as `cover.jpg` (1280×720: the player's
   poster and the social card; without one the page shows a plain plate, so
   nothing is fetched from YouTube before play) and the pictures as
   `1.jpg`, `2.jpg`… Astro processes images beside the markdown (`cover:
   ./cover.jpg`, `![alt](./1.jpg)`), sizing and optimising them. The folder
   is rewritten on every save; the first save fixes the page's date; a later
   save on another day adds `updated`; a save under a new slug removes the
   old folder. Delete the folder, the post is gone. Tom commits and pushes;
   Render builds the site.
4. **Pictures, one per heading** (added the same day). Each `##` heading
   gets the chosen picture of its chapter's first beat that has one; a
   heading that is no chapter takes the unused picture nearest its place
   in the piece. They're saved as JPEGs at most 1280 wide beside the
   markdown and go in as `![alt](./n.jpg)` straight under the heading, alt
   text = the beat's scene line (Astro adds width, height and lazy loading). No headings, no pictures. The pairing is `articlePictures` in
   `lib/scripts.ts`, shared with the panel's count.
   **As glyphs, not the stills** (Tom, same day: "it needs to be on theme").
   The engine draws on a canvas, so the Site stage draws each picture with
   `glyphStill` (the Pictures stage's still: 1920×1080, the video's columns,
   glow) and the cover with `thumbStill` with NO words, full bleed (Tom:
   "just the art in ASCII form") and sends them up (`POST …/writeup/still?key=<beat>|cover`,
   kept as `cards/<script>/site-<key>.png`) just before the save; the save
   converts those. A missing still fails the save with a message.
   **The cover is any thumbnail try.** A row of every thumbnail picture made
   for the script, each drawn as glyphs without words; Tom clicks one
   (`writeup.cover`, must be one of the tries), else the chosen thumbnail's
   picture is used.
5. **Sources.** The author's own notes (a Sources / References / Links /
   Notes section, quoted lines) and the sources of accepted research
   findings become a `## Sources` list on the end of the article, as plain
   links: a markdown link keeps its words, a bare URL is titled by its site
   and page, a note without a URL goes in as text, one entry per URL,
   nothing invented (`sourcesList` in `lib/scripts.ts`). Claude is told not
   to write one. **No nofollow**: that's for links you don't vouch for
   (paid, user-submitted); citing where the facts came from is an editorial
   link and reads as care. No picture goes under the Sources heading.

6. **Stills from the video** (2026-12-06; Tom: "wanted to show 3 stills
   from the video to illustrate the point, the problem is the script
   writer has no ability to do this or find the correct image from the
   video"). The video that prompted it opens on a quiz (four paintings,
   which one is AI?) that the words can't carry.
   - **In the article a still is a line of its own**:
     `![what it shows](video:1:23.5)`, the time being where it is in the
     finished video as YouTube counts it. It's plain markdown, so Tom can
     type one, move it or delete it in the article box like any other line.
   - **"The video" is the newest landscape render of the script's long
     edit in the library** (`stillSource`, `lib/videoStills.ts`). No render
     in the library, no stills (the page says so).
   - **Two kinds of frame.** *Quick*: straight off the rendered file with
     ffmpeg, there in a quarter of a second, but with the subtitles burned
     along the foot (over the bottom third of the picture). *Clean*: the
     same frame drawn again by Remotion from the render's own template and
     props with `captions: "off"` (2 to 20 seconds; longer when the frame
     has a long bank recording in it, which Remotion downloads whole).
     The page shows the quick one at once and swaps the clean one in; the
     site only ever gets the clean one, as `still-1.jpg`, `still-2.jpg`…
     at most 1280 wide beside the markdown, the line rewritten to
     `![alt](./still-n.jpg)`. Clean frames are kept beside the script's
     pictures (`cards/<script>/video-<render>-<tenths>.jpg`), named by the
     render so a re-render never shows an old frame; a save clears the
     ones no longer in the article.
   - **Claude places them, in two steps** (`placeStills`, `pickStills` in
     `lib/rewrite.ts`; `stillsInto` in `lib/scriptSteps.ts`). First, from
     the words alone: where does the article depend on something the video
     showed, and which beat was it on screen during? Only where the reader
     is left without it; never decoration; none is a fine answer. Then,
     with eyes: up to eight frames from across that beat (the edit's voice
     clips say where each beat is in the video, `beatSpans`) go to Claude,
     which picks the one that shows the thing most squarely and writes the
     alt text from what is actually in it. If it can't tell, the middle of
     the beat is used and Tom nudges it.
   - **When it runs.** After **Write the article** (the writer is told the
     page can carry stills, so it writes those passages to read with the
     picture there instead of describing or cutting them), and from **Find
     stills** on the Site stage, which leaves the words alone (for an
     article already written and edited). **Write it again keeps Tom's
     stills**: the ones in the article as it was go back in where they now
     belong, their moments untouched.
   - **On the page**: a card per still under the article (the frame, its
     alt text, its moment with −1s / −0.1 / +0.1 / +1s and a typed m:ss,
     remove), and **Add at the cursor** for his own: type the time, and it
     goes in after the paragraph the cursor was last in (on the end, above
     the Sources, if it hasn't been in the article). The preview shows them
     in place.
   - **Known edges.** A still wants the render (or a clean frame drawn
     earlier) at save time: clear the render out of the library and a *new*
     moment can't be drawn until it's rendered again. The times are the
     render's, so re-cutting the video moves what's at 1:23; the stills
     stay at their times and want a look. Portrait renders aren't used.

Where things live: `Script.writeup` (`lib/scripts.ts`), the Claude call
`writeArticle` in `lib/rewrite.ts`, the steps in `lib/scriptSteps.ts`,
routes `POST …/writeup` and `POST …/writeup/save`, the panel `ui/Writeup.tsx`.
The stills: `lib/videoStills.ts`, the pure helpers at the foot of the
write-up section of `lib/scripts.ts` (tests in `lib/stills.test.ts`), routes
`GET …/writeup/source`, `GET …/writeup/frame?t=[&quick=1]`, `POST …/writeup/stills`.
The site paths come from the game's `desk.config.ts` (`site`), so a game
without a site has no Save button that works.

## Decided

- The Desk writes files, not commits. Tom reads the page in `bun run site`
  before it goes anywhere.
- The video id is pasted by hand. The Desk doesn't upload to YouTube.
- Thin pages hurt: the article is the whole script written down, not a
  transcript with the sign-off cut.
