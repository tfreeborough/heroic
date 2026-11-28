/**
 * FOOTAGE: the long video cut by hand from the maker's own footage
 * (docs/design/desk-own-footage.md). Beats with the glyphs taken out,
 * all but the chapter names (Tom liked those, 11-28):
 *
 *   opening     nothing (the cut starts on its own first frame), or the
 *               title in plain type on black for COLD_OPEN seconds
 *   the body    the edit straight through, full frame and untouched: its
 *               footage, its own sound sitting under the voice, the music
 *               bed; a chapter's name built out of glyphs over a dimmed
 *               frame, finer than Beats draws it (or in plain type);
 *               the voice as the terminal line, plain captions, or nothing
 *   end card    the channel name built out of glyphs the way a chapter's
 *               name is (no fly-in), the sign-off typed under it, in the
 *               top half on black (or both in plain type), then a still
 *               hold to END_CARD with the rest clear for YouTube's
 *               end-screen elements
 *
 * The sound is mixed exactly as Beats mixes a cut of own footage (and as
 * the Desk editor's preview plays it), so what was balanced by ear in the
 * editor is what renders. The set pieces keep Beats' lengths (COLD_OPEN,
 * CHAPTER_CARD, END_CARD): the Desk lays edits out and writes scores round
 * those. Landscape, for YouTube.
 */
import { BEATS_LOOK, CHAPTER_CARD, COLD_OPEN, END_CARD, PALETTES } from "@heroic/ascii-build";
import { ChapterCard, TerminalCaptions, TextBuild } from "@heroic/ascii-build/remotion";
import { type Playable, placedWords } from "@heroic/voiceover";
import { useDuck } from "@heroic/voiceover/remotion";
import { useMemo } from "react";
import type * as React from "react";
import { AbsoluteFill, Easing, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { z } from "zod";
import { CINZEL, SANS, palette as brand } from "./brand";
import { MusicBed, useFormat } from "./components";
import { clipSrc } from "./GameplayClip";
import { GLYPH_FAMILY } from "./glyphs";
import { Stage, useSequence } from "./stage";
import { VoiceLayer, useBed, useVoice, voiceProps } from "./voice";

export const footageSchema = z.object({
  clip: z.string().describe('An edit of your own footage, as a path under public/ (e.g. "sequences/devlog-long-r1.json").'),
  title: z.string().describe("The title card's words, when the opening is a title. Leave it blank for the script's own title (organise puts it on the edit); type to use your own"),
  durationSeconds: z.number().min(1).describe("Seconds of the edit to play. In the Desk, leave empty for the whole edit"),
  startFrom: z.number().min(0).optional().describe("Seconds into the edit to start from"),
  opening: z.enum(["none", "title"]).optional().describe("Straight into your cut (the default), or the title in plain type on black first"),
  chapters: z.enum(["glyphs", "names", "off"]).optional().describe("Each chapter's name over the dimmed footage: built out of glyphs (the default), in plain type, or nothing: the footage just plays through"),
  chapterCols: z.number().min(120).max(600).optional().describe("Glyph columns across a chapter's name: more is finer letters, fewer is chunkier (default 240; Beats draws them at 190, and past 300 or so the characters get too small to read as characters)"),
  ending: z.enum(["card", "none"]).optional().describe("The end card (your channel's name, the sign-off, a hold for YouTube's end screen), or end on the cut's last frame"),
  endLook: z.enum(["glyphs", "plain"]).optional().describe("The end card's look: the channel name built out of glyphs like a chapter's name, the sign-off typed under it (the default), or both in plain type"),
  endCols: z.number().min(120).max(600).optional().describe("Glyph columns across the end card's name: more is finer letters (default 250)"),
  channel: z.string().optional().describe("The name on the end card"),
  signoff: z.string().optional().describe("The line under it"),
  music: z.string().optional().describe("A song from the game (public/music/) under the whole video; an edit's own music bed wins"),
  musicFrom: z.number().min(0).optional().describe("Seconds into the song to start from"),
  musicVolume: z.number().min(0).max(1).optional().describe("The song's level, 0 to 1 (default 0.1: it sits quietly under the talking)"),
  musicLead: z.number().min(0).optional().describe("Seconds of the song already gone by at the first frame; the Desk editor's preview sets it"),
  format: z.enum(["vertical", "square", "landscape"]).optional().describe("Output shape: 16:9 is the one it's for"),
  muted: z.boolean().optional().describe("Drop the footage's own sound"),
  footageDuck: z.number().min(0).max(1).optional().describe("Where your footage's own sound sits while you're talking, as a share of its level (default 0.35; 1 = don't turn it down)"),
  ...voiceProps,
  captions: z.enum(["terminal", "plain", "off"]).optional().describe("Your words on screen: the terminal line along the foot (as the editor shows it), plain captions, or none"),
  palette: z.enum(["matrix", "sand"]).optional().describe("The colours of the terminal line and the glyph chapter names: matrix (green, the default) or sand (bone)"),
});
export type FootageProps = z.infer<typeof footageSchema>;

const openSeconds = (p: Pick<FootageProps, "opening">) => (p.opening === "title" ? COLD_OPEN : 0);
export const footageDurationSeconds = (p: Pick<FootageProps, "durationSeconds" | "opening" | "ending">): number => openSeconds(p) + p.durationSeconds + (p.ending === "none" ? 0 : END_CARD);

/** How far the music comes up where nobody talks (the title, the end card), as a multiple of its bed level: as Beats. */
const UNDER_NOTHING = 2;
/** As Beats plays a cut of own footage: where its sound sits under the voice, and how dark the frame goes behind a chapter's name. */
const MIX = { duck: 0.35, chapterDim: 0.72 } as const;
/** Seconds the cut takes to dip to black (picture and sound) before the end card. */
const DIP = 0.5;
/** Glyph columns across a chapter's name (Beats: 190. Tom wanted them finer over footage, 11-28). */
const CHAPTER_COLS = 240;
/** Glyph columns across the end card's name. */
const END_COLS = 250;
/** The band along the foot the terminal line lives in, as a share of the frame's height. */
const CAPTION_BAND = 0.14;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export const Footage: React.FC<FootageProps> = (p) => {
  const { clip, title, durationSeconds, startFrom = 0, music, musicFrom, musicVolume = 0.1, voice, voiceData, voiceVolume = 0.7, duck = 1, sequenceData, palette = "matrix" } = p;
  const { channel = "Free the Borough Games", signoff = "Thanks for watching, and I'll see you in the next one." } = p;
  // Make carries settings over from the template you were on, and theirs say "tiktok" or "regular" here.
  // Anything that isn't a clear "off" or "plain" is the terminal line (as Beats reads it): never silently no words.
  const asked = p.captions as string | undefined;
  const captions: "terminal" | "plain" | "off" = asked === "off" ? "off" : asked === "plain" || asked === "regular" ? "plain" : "terminal";
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { format, width, height } = useFormat();
  const pal = PALETTES[palette];
  const src = clip ? clipSrc(clip) : null;
  const track = useSequence(src, (sequenceData as Playable | undefined) ?? null);
  const open = openSeconds(p);
  const openFrames = Math.round(open * fps);
  const bodyEnd = Math.round(durationSeconds * fps);
  const offset = Math.round(startFrom * fps);
  const card = p.ending !== "none";
  const spoken = useVoice({ voice, voiceData, duck }, track, startFrom, bodyEnd, fps);
  const bed = useBed(track, { music, musicFrom, musicVolume }, { startFrom, open, lead: p.musicLead });
  const words = useMemo(() => (spoken.spoken ? placedWords(spoken.spoken, spoken.pieces) : []), [spoken.spoken, spoken.pieces]);
  const chapters = useMemo(() => (p.chapters === "off" ? [] : (track?.overlay?.cards ?? []).filter((c) => c.kind === "chapter").sort((a, b) => a.at - b.at)), [track, p.chapters]);
  const glyphNames = p.chapters !== "names";
  // The font the name is set in before it turns to glyphs, sized as Beats sizes it.
  const nameFont = `700 ${Math.round(Math.min(width, height) * 0.15)}px ${CINZEL}`;
  // The terminal line stays off while a chapter's name has the screen (video seconds from the body's start).
  const clearAt = useMemo(() => (chapters.length ? (s: number) => chapters.some((c) => s + startFrom >= c.at && s + startFrom < c.at + CHAPTER_CARD) : undefined), [chapters, startFrom]);
  // The footage's own sound: under the voice while it talks, and out with the picture before the end card.
  const under = useDuck(spoken.speech, p.footageDuck ?? MIX.duck);
  const dip = Math.round(DIP * fps);
  const out = (f: number) => (card ? interpolate(f, [bodyEnd - dip, bodyEnd], [1, 0], clamp) : 1);
  const footageLevel = (f: number) => under(f) * out(f);
  const shownTitle = (title || track?.title || "").trim();

  const band = Math.round(height * CAPTION_BAND);
  // Vertical: the terminal line sits above the platforms' bottom quarter and clear of their button rail, as in Beats. Elsewhere: along the foot.
  const tall = format === "vertical";
  const line = tall
    ? { size: Math.round(width * 0.042), left: Math.round(width * 0.07), width: Math.round(width * 0.74), bottom: Math.round(height * 0.27) }
    : { size: Math.round(Math.min(width, height) * 0.036), left: Math.round(width * 0.09), width: Math.round(width * 0.82), bottom: Math.round(band * 0.28) };
  const short = Math.min(width, height);
  const body = frame - openFrames;

  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {/* The bed sits quiet under the cut; with nothing else playing (the title, the end card) it comes up. */}
      <MusicBed
        music={bed.music}
        from={bed.from}
        at={bed.at}
        level={bed.level}
        duck={(f) => {
          const b = f - openFrames;
          if (b < 0) return UNDER_NOTHING;
          const said = spoken.duck(Math.min(b, bodyEnd - 1));
          return said + (UNDER_NOTHING - said) * interpolate(b, [bodyEnd - dip, bodyEnd + fps], [0, 1], clamp);
        }}
      />

      {open && shownTitle ? (
        <Sequence durationInFrames={openFrames} layout="none">
          <PlainTitle text={shownTitle} seconds={open} size={Math.round(short * 0.085)} />
        </Sequence>
      ) : null}

      <Sequence from={openFrames} durationInFrames={bodyEnd} layout="none">
        <AbsoluteFill style={{ opacity: out(body) }}>
          {src ? (
            <Stage src={src} startFrom={offset} muted={Boolean(p.muted)} volume={footageLevel} aspect={16 / 9} sequence={track} glyphCards={false}>
              {chapters.map((c, i) => {
                const from = Math.round(c.at * fps) - offset;
                if (from + CHAPTER_CARD * fps <= 0 || from >= bodyEnd) return null;
                return (
                  <Sequence key={c.id} from={from} durationInFrames={Math.round((CHAPTER_CARD + 0.4) * fps)} layout="none">
                    <ChapterName name={glyphNames ? "" : (c.text ?? "")} seconds={CHAPTER_CARD} dim={MIX.chapterDim} size={Math.round(short * 0.1)} />
                    {glyphNames ? <ChapterCard name={c.text ?? ""} palette={pal} family={GLYPH_FAMILY} nameFont={nameFont} look={BEATS_LOOK} seed={500 + i} cols={p.chapterCols ?? CHAPTER_COLS} /> : null}
                  </Sequence>
                );
              })}
              {/* A soft dark floor under the terminal line, so it reads over bright footage. */}
              {captions === "terminal" && !tall ? <AbsoluteFill style={{ background: `linear-gradient(180deg, transparent ${Math.round(100 - CAPTION_BAND * 140)}%, rgba(0,0,0,0.82) 100%)`, pointerEvents: "none" }} /> : null}
              <VoiceLayer voice={spoken} captions={captions === "plain" ? "regular" : "off"} volume={voiceVolume} />
              {captions === "terminal" ? <TerminalCaptions words={words} palette={pal} family={GLYPH_FAMILY} size={line.size} left={line.left} width={line.width} bottom={line.bottom} clearAt={clearAt} /> : null}
            </Stage>
          ) : (
            <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
              <div style={{ fontFamily: SANS, fontSize: 40, color: brand.steel, textAlign: "center", padding: "0 90px" }}>Pick an edit</div>
            </AbsoluteFill>
          )}
        </AbsoluteFill>
      </Sequence>

      {card ? (
        <Sequence from={openFrames + bodyEnd} layout="none">
          {p.endLook === "plain" ? <PlainEndCard channel={channel} line={signoff} /> : <GlyphEndCard channel={channel} line={signoff} palette={pal} nameFont={nameFont} cols={p.endCols ?? END_COLS} />}
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};

const ease = Easing.out(Easing.cubic);

/** The title on black: it comes up, holds, and goes before the cut starts. Frame 0 is its start. */
const PlainTitle: React.FC<{ text: string; seconds: number; size: number }> = ({ text, seconds, size }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const show = interpolate(t, [0.3, 1.1, seconds - 0.7, seconds - 0.1], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", justifyContent: "center", alignItems: "center", pointerEvents: "none" }}>
      <div style={{ maxWidth: "80%", fontFamily: CINZEL, fontWeight: 700, fontSize: size, lineHeight: 1.15, color: brand.bone, textAlign: "center", textWrap: "balance", opacity: show } as React.CSSProperties}>{text}</div>
    </AbsoluteFill>
  );
};

/** A chapter's name in plain type over the footage, dimmed behind it for `seconds`, easing in and out (no name: just the dim, under a glyph one). Frame 0 is its start. */
const ChapterName: React.FC<{ name: string; seconds: number; dim: number; size: number }> = ({ name, seconds, dim, size }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const k = interpolate(t, [0, 0.35, seconds - 0.4, seconds + 0.2], [0, 1, 1, 0], clamp);
  const show = interpolate(t, [0.25, 0.8, seconds - 0.6, seconds - 0.1], [0, 1, 1, 0], clamp);
  const rise = interpolate(t, [0.25, 0.9], [14, 0], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", pointerEvents: "none" }}>
      <AbsoluteFill style={{ backgroundColor: "#000", opacity: k * dim }} />
      <div
        style={{ position: "relative", maxWidth: "80%", fontFamily: CINZEL, fontWeight: 700, fontSize: size, lineHeight: 1.1, color: brand.bone, textAlign: "center", textWrap: "balance", textShadow: "0 4px 30px rgba(0,0,0,0.7)", opacity: show, transform: `translateY(${rise}px)` } as React.CSSProperties}
      >
        {name}
      </div>
    </AbsoluteFill>
  );
};

/**
 * The end: the channel name and the sign-off in the top half, still, on
 * black; the rest stays clear for YouTube's end-screen elements (they
 * cover the last 5–20 seconds). Frame 0 is its start.
 */
const PlainEndCard: React.FC<{ channel: string; line: string }> = ({ channel, line }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const short = Math.min(width, height);
  const name = interpolate(t, [0.4, 1.4], [0, 1], clamp);
  const rise = interpolate(t, [0.4, 1.5], [18, 0], { ...clamp, easing: ease });
  const rule = interpolate(t, [1.1, 1.9], [0, 1], { ...clamp, easing: ease });
  const said = interpolate(t, [1.6, 2.5], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: width * 0.08, right: width * 0.08, top: height * 0.14, display: "flex", flexDirection: "column", alignItems: "center", gap: Math.round(short * 0.035) }}>
        <div style={{ fontFamily: CINZEL, fontWeight: 700, fontSize: Math.round(short * 0.11), lineHeight: 1.1, color: brand.bone, textAlign: "center", textWrap: "balance", opacity: name, transform: `translateY(${rise}px)` } as React.CSSProperties}>{channel}</div>
        <div style={{ width: Math.round(short * 0.22 * rule), height: 2, backgroundColor: brand.sand, opacity: 0.8 }} />
        <div style={{ maxWidth: "76%", fontFamily: SANS, fontWeight: 500, fontSize: Math.round(short * 0.036), lineHeight: 1.35, color: brand.bone, textAlign: "center", textWrap: "balance", opacity: said * 0.85 } as React.CSSProperties}>{line}</div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * The end in the glyph look: the channel name builds out of glyphs the way
 * a chapter's name does (it decodes in place: nothing flies in), the
 * sign-off types out under it in the terminal face, and then nothing moves
 * to END_CARD. Top half only, as the plain one. Frame 0 is its start.
 */
const GlyphEndCard: React.FC<{ channel: string; line: string; palette: (typeof PALETTES)[keyof typeof PALETTES]; nameFont: string; cols: number }> = ({ channel, line, palette, nameFont, cols }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const from = 2.3;
  const shown = line.slice(0, Math.max(0, Math.floor((t - from) * 30)));
  // The cursor types the line and goes a moment after: the card then holds still.
  const cursor = t >= from && t < from + line.length / 30 + 1.4 && Math.floor(t * 2.2) % 2 === 0;
  const ink = (a: number) => `rgba(${palette.ink.join(",")},${a})`;
  return (
    <AbsoluteFill style={{ backgroundColor: palette.bg, pointerEvents: "none" }}>
      {/* Two lines when the name is long, so its letters are big enough to hold their shape in glyphs. */}
      <TextBuild text={channel} font={nameFont} maxWidth={1500} box={{ x: width * 0.1, y: height * 0.08, w: width * 0.8, h: height * 0.38 }} look={BEATS_LOOK} cols={cols} seed={404} timing={{ start: 0.5, end: 1.5 }} palette={palette} family={GLYPH_FAMILY} arrival="decode" glow={0.25} />
      <div style={{ position: "absolute", top: height * 0.5, left: width * 0.1, right: width * 0.1, textAlign: "center", fontFamily: GLYPH_FAMILY, fontWeight: 700, fontSize: Math.round(height * 0.03), color: ink(0.78), whiteSpace: "pre-wrap" }}>
        {shown}
        <span style={{ color: ink(0.9), opacity: cursor ? 1 : 0 }}>█</span>
      </div>
    </AbsoluteFill>
  );
};
