# The Desk: thumbnails

*Drafted 2026-10-17 (Tom + Claude). Status: **BUILT 2026-10-17**, uncommitted
(step 6 of the Scripts tab). Owed: Tom's own run in his Desk (restart needed
for the new routes) and the first Test & compare results. Builds on [desk-ascii-scripts.md](desk-ascii-scripts.md)
(the pictures, the glyph build, the Beats template). Mocks:
`apps/bits-promos/src/experiments/thumbnail/` (ThumbMock composition +
`render.ts`), pictures and renders in the gitignored
`apps/bits-promos/public/experiments/thumb-mock/`.*

> **The rules now (Tom, 2026-11-30).** A thumbnail always has words. The
> words go on the left and the picture on the right. Each idea is made for
> one of the titles and its picture is made straight away. The picture
> comes out of the script, shows one thing, and is made as low-poly 3D. Where the notes
> below say otherwise (no words, words on the dark side, three ideas, a
> Make button) they're the history: see
> [Always words, a thumbnail per title (11-30)](#always-words-a-thumbnail-per-title-11-30).

## Why (Tom, 2026-10-17)

> "For our long form videos in desk, one thing I've neglected to do is come
> up with a thumbnail for each one. I like the idea of using the same ascii
> style as in the videos... The thumbnail + title are 95% of getting people
> through the door to watch the video."

## Decided (Tom, 2026-10-17)

1. **Glyph-built letters.** The words are built out of glyphs like the
   title cold open, not set in clean type.
2. **The picture stays matrix green; the words take an accent colour.**
3. **A fresh picture for the thumbnail**, written for a thumbnail, not a
   beat's picture reused.
4. **Red or white, Tom's choice per thumbnail**, previewed right there.
5. **No channel mark.**
6. The eye worked for the cheating video, but every script gets its own
   ideas. The eye is a pattern for the brief, not a template.

## Thumbnail conventions we're building around

- Thumbnail and title are a pair. Words on the thumbnail add to the title
  and never repeat it. Two to four words, or none.
- It has to read at phone size (about 360px wide in the home feed, 168px
  in up next). One subject, close and big, strong contrast.
- YouTube puts the video length bottom right, so nothing goes there.
- YouTube Studio's **Test & compare** takes up to three thumbnails and
  picks the winner on watch time. So we make three, not one.
- Text and faces aren't rules. Text that adds a twist helps, and so does a
  human with a readable feeling. But the published numbers are mostly
  other niches. Our own Test & compare results decide.

## What the mocks showed (10-17)

Three fresh pictures for "How does cheating work in multiplayer games?":
a shocked face, a hooded figure crowning himself, an eye through a crack.

- **Faces keep their feeling in glyphs**, even at 168px.
- **Glyph letters read as solid bold type at feed size.** You only see
  they're characters at full size. That's the effect we want.
- **Chunky fonts.** Anton read best. Cinzel's serifs go soft when small.
- **Brighter than the videos.** At the Beats settings (gain 1.1, glow
  0.22) the thumbnail was too dim for a feed. Gain 1.6 and glow 0.45 read
  well. Thumbnails need their own look settings.
- **160 columns.** 120 shows the glyphs more but loses the face. 280
  stops looking like ASCII at feed size.
- **Words go where the picture is dark.** A fixed left-hand box ran "WIN"
  into the hood. The real version measures the picture's ink and puts the
  words on its empty side.
- Red and bone both stand out against the green. Amber is close to green
  in brightness.
- The picture prompt asking for "the left third solid black" worked every
  time, which leaves room for the words.
- **Tom's pick: the eye through the crack** ("terrifying to look at, that
  would get me to click right away"). Why it works: one huge eye staring
  straight out at the viewer, half hidden, almost nothing else in frame.
  It's the face lesson pushed to the limit. The idea brief should always
  include one picture like it: an extreme close-up looking straight down
  the lens, with something hidden or watching.

## As built (10-17)

**Step 6, The thumbnail**, on the script page (after Organise, open once
there are ideas):

- **Three ideas** / **Three more ideas** (`rewrite.ts planThumbnails`):
  one Claude call over the title, the long cut and each beat's picture
  prompt, plus the ideas already there (so it doesn't repeat them) and an
  optional steer typed beside the button ("more like the eye"). Returns a
  prompt, 0 to 4 words, an accent and a one-line why per idea. Rules: one
  subject, close, readable at 168px; at least one face or eye with a
  feeling looking at you; at least one with no words; words add to the
  title and never repeat it, shorter is better; an idea with words keeps a
  third of the frame black. New ideas are added, old ones stay.
- **Make N pictures** / per idea **make**, **again**, **my own** (or drop an
  image on the card), **my own picture** at the top for an idea of your
  own: same GPT Image path as the beat pictures, the game's picture style
  plus `THUMB_STYLE`, saved as `cards/<script>/thumb-<idea>-<n>.png`, made
  in the background and polled (pending keys `thumb:<idea>`).
- Each card: the thumbnail drawn live at 1280×720, the words box (blank =
  none, a new line forces a break), **red / white**, **auto / left /
  right** for the words' side, the prompt, **download** (the PNG, about
  0.5 to 0.7 MB, under YouTube's 2 MB), × to drop the idea.
- **Borrow** (10-18, Tom: "swapping images generated from one thumbnail
  and putting them on another"): **borrow** on a card opens a row of the
  other ideas' pictures; pick one and it goes under this idea's words.
  Or drag a card's thumbnail (or one of its tries) onto another card. The
  borrowed picture joins that idea's tries, so you can flip back, and the
  idea it came from keeps it. The server only takes a picture that already
  belongs to one of the script's ideas.
- **In the feed**: every idea with a picture as a 360px phone home-feed
  card and a 168px up-next row beside the real title, dark or light.

**The engine** is `packages/ascii-build/src/thumbnail.ts` (`planThumbnail`,
`drawThumbnail`, `darkSide`, `freeWidth`): the picture covers the frame
at 160 columns, gain 1.6, glow 0.45; the words are Anton set as glyphs.
They go on the darker side (`darkSide`), in a box only as wide as that
side is empty (`freeWidth`, 22% to 45% of the frame), clear of the
bottom-right corner. Unless Tom types a line break, they take whichever
split into one to three lines sets them biggest. The Desk draws it on a
canvas and the download is that canvas, so the preview is the file.
`inkFromText` moved out of the Remotion entry into `src/text.ts` (still
re-exported there) so the page can use it.

Stored on the script as `thumbnails[]: { id, prompt, words, accent:
"red" | "white", side?, why?, candidates, chosen?, error? }`. The page
can change the words, accent, side, prompt and choice, and drop an idea;
pictures only come from the server (`scriptsStore.updateScript`).

Checked 10-17 on a test Desk: 3 own pictures in, a real Claude plan (7s),
one real GPT picture, words saved through PUT, the step screenshotted
headless. First layout let "I WIN" run into the hood and set "NOT LAG" on
one line; fixed with `freeWidth` and the line-split search.

## Always words, a thumbnail per title (11-30)

Tom: "a thumbnail must ALWAYS have text on it, and the image must be
placed on the right with the text on the left." Then: "generate the image
each time as I end up clicking it anyway, and each thumbnail generated
should map to one of the titles... an idea per title which is how it would
be A/B tested." And: "these thumbnails need to be really well optimised
for CTR as that's where my channel is struggling the most."

**The layout rule** (`packages/ascii-build/src/thumbnail.ts`):

- The words are always on the left, the picture always pushed to the
  right (88% of a cover, right-aligned). `side` is gone from the plan, the
  idea and the page.
- A picture whose subject is on its left would sit under the words, so
  it's **mirrored** (`mirrorInk`). `planThumbnail({ mirror? })`: unset =
  mirrored when the picture's empty side is the right (`darkSide`). The
  card's chips are **auto / as made / mirrored**, stored as
  `ThumbnailIdea.mirror`. This is what makes the rule hold for older
  pictures, borrowed ones and Tom's own.
- An idea with no words isn't a thumbnail yet (Tom's own picture just
  dropped in, or one of the old wordless ideas). The card still draws the
  picture on the right with the gap where the words will go, flags it,
  and offers no download; it's left out of the feed.
- The article cover on the site is not a thumbnail, so it stays full
  bleed with no words and never mirrored: `planCover`, drawn by
  `coverStill` (was `thumbStill(url, "")`).
- The picture prompt always asks for the subject on the right and the
  left third solid black: in the brief, and again in `THUMB_STYLE`
  (`lib/cards.ts`), so a prompt Tom wrote himself gets it too.

**A thumbnail per title.** Test & compare tries a title and a thumbnail
as a pair, so an idea is made for one title (`ThumbnailIdea.forTitle`: a
title's id, `""` for the working title, unset for none).

- The button plans one idea for every title that hasn't one yet (the
  working title counts); once they all have, another for each. Its label
  says how many. The steer box still applies.
- `rewrite.ts planThumbnails` takes the numbered titles and answers with
  one idea per number. If the numbers come back muddled it falls back to
  the order they came in.
- Each card has a **for** select (any title, or "no title yet"), so old
  ideas and own pictures can be paired by hand.
- **In the feed** shows each thumbnail beside its own title by default
  (the **its own** chip); the title chips still put every thumbnail
  beside one title.

**Pictures straight away.** `scriptSteps.planThumbnails` saves the new
ideas and starts their pictures (`makeThumbnails`, only the new ones) if
there's an image key. The page marks them as making and the usual poll
takes over. **Make N pictures** only shows when an idea has none (one
that failed, or with a prompt Tom wrote), **again** is unchanged.

**The brief, rewritten for the click** (`THUMB_RULES`, full effort now,
about 20s). What changed:

- The job is stated: the click, from a stranger scrolling past, in under
  a second at feed size.
- Picture, words and title are three steps of one thought, and nothing is
  said twice. An idea that fits another title just as well isn't specific
  enough.
- The curiosity gap comes first. The answer's first field is the question
  the pair puts in a stranger's head that only watching answers; it's
  written before the picture and thrown away after.
- One focal point, a moment with tension in it and never a thing just
  sitting there. No colour to lean on in glyphs, so hard light and a
  shape that reads by its outline.
- The words say what's at stake for the viewer. Never a label for the
  picture, never the topic. Two or three is the aim, four the ceiling.
- A check before answering: still readable at postage-stamp size, would a
  stranger stop, do the two need each other, does the video deliver it.
- No concrete example ideas in the brief (the model copies them).

**Pictures from the script, not stock menace** (Tom, later on 11-30: "use
the script as a basis for the images... I get a lot of eyes and faces
looking through doors and stuff"). The old brief asked for exactly that
("the strongest of all is an eye or a face... half hidden", "at least one
is a face or an eye"), so both lines are gone, and the 10-17 eye pattern
with them.

- Each picture comes out of a part of the script: a specific thing the
  author talks about there, or one step away from it. The answer's second
  field (`from`) names the beat and what's said, before the picture is
  written; like `question` it's thrown away.
- A picture that could sit on any video is called a failure, and stock
  menace is ruled out by name: somebody peering, hiding, lurking or
  watching, a lone eye, a face in the dark with nothing from the video in
  frame.
- A face only when it's somebody the script is about, in the middle of
  what the script says happened; no more than one idea in three.
- Different titles' ideas come from different parts of the script.
- Dry runs on three scripts (Steam, copycats, horror): twelve ideas, two
  faces, no peering eyes.

**The video's own picture style** (Tom, 11-30: "do we use the same image
style as the new glyph image generator? I feel like... we never updated
thumbnails"). We didn't: thumbnails were held on the woodcut on 11-05 "to
be tested on their own later". Now `makeThumbnails` makes them the way
`makePictures` makes a beat's: the script's style (`pictureStyleOf`:
conté for new scripts, woodcut for a script whose pictures are woodcuts),
the world's look (`s.look`), and the reference pictures of any cast in
the prompt (`castIn` on the prompt's words). The brief is given the look
and the cast so it writes their looks out word for word, and told the
prompt must stand alone.

Tested on the gem packs script (conté, 13 cast), four real pictures:

- A conté picture made the beat way (a workbench, a porthole, greys
  behind the subject) was **mud as thumbnail glyphs**: the mask was a
  blob at 360px. Punch alone didn't rescue it.
- What did: `THUMB_STYLE` now asks for the subject lit almost white
  against pure black, no background at all, hard contrast, little
  mid-grey. The same two prompts remade with it read clearly at 168px,
  and the brief asks for nothing behind the subject but black.
- `planThumbnail` now turns **punch on** for the picture
  (`THUMB_PICTURE_LOOK`): a little crisper on the conté, and a woodcut
  barely changes. Never on the words, never on a cover.
- The woodcut is still the crispest of the three at feed size. If conté
  thumbnails lose in Test & compare, that's the first thing to look at.
- With a world given, the ideas lean on the video's metaphor (masks, on a
  video about mobile game pricing). The brief says to show the real thing
  when a stranger wouldn't get the metaphor, but on that script it stayed
  in the world. Steer it from the box if that's wrong for a video.
- Rig: ThumbReal takes `punch`, `glyphOutline` and `gain`
  (`planThumbnail({ pictureLook })`).

Checked 11-30: engine tests (always right-placed, auto and forced mirror,
the cover); five real pictures rendered through ThumbReal, all words left
and picture right; the brief run on four scripts; the Publish stage
screenshotted on a test Desk; four real conté pictures made with the same
calls `makeThumbnails` uses and rendered as thumbnails. Not done: a run
through the Desk's own button, and whether any of it moves click-through, which only Test &
compare can say.

## The style rounds, and low-poly (11-30)

Tom, on the conté thumbnails: "I see what you mean about lacking detail."
Then: "can we try with a whole bunch of other styles to see what works, I
don't mind going super abstract, even crayon drawings." Then: "maybe we
need to simplify the concept/shapes somewhat." After the two rounds: **"I
quite like Low-poly 3D."**

The rig is `apps/bits-promos/src/experiments/thumbnail/style-round.ts`
(run from `apps/desk` for the image key; a picture already on disk is
kept; everything lands in the gitignored
`public/experiments/thumb-mock/styles/`). It makes the horror script's
thumbnail ideas (a face, a figure in a place, a hand and an object) in
every candidate style and draws each as a real thumbnail. Both rounds are
on one page: https://claude.ai/artifact/DXTz9L6xhaMf9ZuwXrMQC3

> **Corrected the same day.** The first reading of these rounds was wrong.
> Tom tried low-poly in his Desk ("kinda garbage images, and the faces
> don't look right") and the cause was two faults in the glyph step, both
> mine to find and one mine to cause:
>
> 1. **Bright shapes touching the frame edge were deleted as paper.**
>    `inkFromRGBA` cuts a white background away by flood-filling in from
>    the edges through anything lighter than 0.8. A thumbnail's subject is
>    close, bright and runs off the right and bottom of the frame, so its
>    face was "paper" and only the darker hair survived. Fixed with a
>    `Paper` option: `"auto"` cuts only when most of the frame's edge is
>    light (a real drawing on paper). Thumbnails use it; the videos keep
>    `"cut"` for now (they have the same weakness wherever something lit
>    touches the border).
> 2. **Punch turned flat white art dim.** With every drawn pixel the same
>    brightness, the 30th percentile is the top, and the stretch put white
>    below it. `punchInk` now leaves flat art alone.
>
> Both rounds were redrawn from the same pictures. **Nearly every style
> reads**: the woodcut's face, ink noir, the paper cut-out, the flat
> poster, the white silhouette, the pictogram and the 1930s cartoon were
> all fine pictures drawn badly. The lists of what "read" and what "fell
> apart" that stood here are gone, and the page is now a menu of looks.
> The "stark, almost white" wording added to `THUMB_STYLE` for the conté
> test made fault 1 bite harder, and the conté "mud" finding was at least
> partly the same fault.

- **Round one**, sixteen styles, the ideas as written (a controller, a
  corridor inside a corridor, a pile of torn pages).
- **Round two** (`--simple`), the ideas cut to one thing each plus a
  "fewest, biggest shapes" line, ten more styles and four of round one's
  again.

What survived the correction: simplifying the idea makes the picture
clearer in every style, and hard side light leaves half a realistic face
in shadow. Low-poly is Tom's pick on taste; the rounds don't show it
beating the others on readability.

**As built.** Thumbnails have a picture style of their own,
`THUMB_PICTURE_STYLE` in `lib/cards.ts` (low-poly), whatever style the
video's pictures are in. `makeThumbnails` sends it with the world's look
and no cast reference pictures (they're drawn in the video's style and
would pull it back). `THUMB_STYLE` gained the lessons: fewest, biggest
shapes, no second object, faces lit from the front, objects solid and
facing the camera. The brief knows the picture is a chunky low-poly
model, asks for ONE thing (the subject and at most the one thing it's
holding), one or two short sentences, and counts the things in each
prompt before answering; the cast is given for reference only, to be
described in a few plain words.

**People first** (after Tom's run gave a dial, a ring-shaped corridor
and a pen nib): the one-thing rule had turned the ideas into lone
symbolic objects. The brief now says people beat objects (somebody the
script is about, mid-reaction, with the thing in their hands), a lone
object only when something is visibly happening to it, no clever
constructions, and at most one object-alone idea in a set. The face cap
(one in three) is gone: it was there to stop stock menace, which is
ruled out by name anyway. Words a little over four are kept whole (up to
six) instead of chopped: "it got out of hand" had become "it got out of".

Checked end to end after the fixes on the horror script (a Claude plan,
four real pictures): a sheepish man holding up a grey box, the
unimpressed wife with the controller, a tipped wheelchair, a man with
his head in his hand and a crumpled page. All four read, and the faces
are right. An earlier check on the gem packs and Steam scripts was made
before the fixes and shouldn't be relied on.

Not tried: the other styles that read (puppet, solid crayon, clay) as a
choice in the Desk. If low-poly loses in Test & compare they're the next
to try, and the style texts are in the rig.

**Ideas that are thrown away stay thrown away** (Tom, 11-30: "I'm
basically just getting the same thumbnails generated over and over
again"). Two causes. His Desk hadn't been restarted, so it was still on
the lone-object brief. And a dropped idea was simply forgotten: the same
script, titles and brief gave the same idea back (the unimpressed wife
with the controller three times running). Now `scriptsStore` keeps every
idea the page drops in `Script.thumbnailsDropped` (prompt and words, the
last 40), and the brief is told none of them comes back in any form: the
same picture, the same subject another way, the same object or the same
words. The brief also asks that no two ideas in a set are framed alike
(a face, hands, a whole figure, an object with something happening to
it), after a people-first wording gave three close-ups of a man holding
a thing. **again** on a card is still another try at the same idea, so
it looks alike on purpose; a new idea is drop the card, then the button.
Dry-run twice over on the horror script as if each set were rejected:
six ideas, no repeats, mixed framings.

## Titles to test (10-18)

Tom: "We also have the ability to A/B test video titles along with
thumbnails... adding a title generator too that will hook people in."
Step 6 is now **The title and thumbnail**, with a Titles block first:

- **Three titles** / **Three more titles** (+ steer): one Claude call
  (`rewrite.ts planTitles`) over the working title, the chapters, the long
  cut, the thumbnails' words (a title never repeats them) and the titles
  already there. The rules: Test & compare rewards watch time, so the hook
  has to be delivered; use stakes, a specific number, something learnt the
  hard way, or a claim against what people assume; under 60 characters;
  sentence case; Tom's voice; no clickbait phrases. Each title comes with
  a one-line why, written to Tom as "you".
- **my own title** adds an empty one. Each title has a length count (it
  goes red past 60, where a phone cuts it off), copy and ×.
- **In the feed** has title chips (the working title plus each one to
  test), so every thumbnail can be seen beside every title.
- `Script.titles[] = { id, text, why? }`, which the page can edit. The
  working title stays the long cut's, the one the video builds on screen.
  Downloads are still named after it.

First run, on "Why most mobile games fail": "Why most indie mobile games
fail, from a solo dev", "What 10,000 views actually did for my mobile
game", "87% of mobile downloads are casual. I made a ranked game". Both
numbers come from the script.

## Step 7, Description and tags (10-18)

Tom: "generate a couple of lines to put at the top of my description +
tags... I can add all of the extra guff underneath the timestamps."

- **Write them** / **Write them again** (+ a steer box): one Claude call
  (`rewrite.ts writeYouTube`, effort medium, about 5s) over the title, the
  chapter names and the long cut. It answers with two or three sentences,
  about 250 characters at most, and 10 to 15 tags.
- The lines describe this video only, never subscribe/links/channel stuff.
  The first sentence says what the video is about in words people search
  for, because YouTube shows only about 120 characters before "more". The
  lines never repeat the title and are in Tom's voice from the desk.config
  rules: first person, British, no em dashes or exclamation marks.
- Tags are lower case, most specific first, and the game's name always
  goes in (code adds it: the model kept leaving it out). They're kept
  under YouTube's 500 characters, where a tag with a space counts its
  quotes.
- Both boxes are Tom's to edit (`Script.youtube = { description, tags }`,
  tags as one comma string, which YouTube Studio's box splits). There's a
  **copy** button on each, and **copy with the chapters** adds the last
  organise's chapter list under the lines.

Tried on three real scripts (cheating, pivots, mobile games fail) before
Tom saw it.

## Later, maybe

- Logging which idea won Test & compare, so the brief learns what works
  on this channel.
