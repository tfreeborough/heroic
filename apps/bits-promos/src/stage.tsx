/**
 * The Stage: how footage sits inside the frame.
 *
 * A recording's *visible* rectangle is worked out exactly (aspect ÷ what
 * the framing keeps), so it can be dressed like a shot: rounded corners, a
 * hairline, a deep shadow, a soft vignette — and behind it, breathing
 * slowly, in the shapes where the footage leaves room (square, landscape),
 * the same footage blurred and warmed as the fill, the way a broadcast
 * package treats a phone clip. Overlays read the rectangle via useStage()
 * so a lower third can hug the footage instead of the frame.
 *
 * It plays a SEQUENCE (the Desk's edits: video tracks of clips, each at
 * its own time) or a plain recording as a one-clip sequence. On one track,
 * clips that overlap slide (the next comes in from the right as the last
 * leaves left) or, if the edit says so (`joinOf`), fade (the next fades up
 * over the last, for as long as they overlap); clips that touch cut, two halves of one recording carry
 * straight on (framed differently: the camera glides). Where two tracks
 * have picture the frame splits: the lower one fills its half, the upper
 * one slides into the other (top in a tall frame, right in a wide one).
 * The sequence's cards (text, sketches) are drawn over the footage and
 * under the template's own overlays (cards.tsx).
 *
 * A clip can be a CONTAINER (docs/design/desk-sequence-editor.md §
 * Containers): up to four recordings at once. It takes the place in the
 * frame a clip would (all of it alone, its half when stacked) and shares
 * that out equally between its videos, each a card of its own. Or a
 * GRAPHIC (a text box, a picture): never footage, drawn over all of it by
 * graphics.tsx.
 *
 * A sequence marked `layers: "cover"` (a long cut of the maker's own
 * footage, docs/design/desk-own-footage.md) plays plain instead: every clip
 * fills the frame with no card, fill or backdrop, every track shows with
 * the higher one covering the ones under it, and an overlap on one track
 * is a crossfade.
 */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type * as React from "react";
import { getVideoMetadata } from "@remotion/media-utils";
import { AbsoluteFill, Easing, OffthreadVideo, Sequence, continueRender, delayRender, getRemotionEnvironment, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { type Box, type Clip, type Playable, WHOLE, boxAspect, cellBox, cellRects, clipEnd, cropBox, frameBox, isLegacySequence, joinOf, layersAt, pictureClips, sameBox, sortClips, splitAt, stackBox, stackIntervals, stackRegions, timeTrack, upgradeSequence } from "@heroic/voiceover";
import { mediaSrc } from "@heroic/voiceover/remotion";
import { ditherOverlay, palette } from "./brand";
import { CardsLayer } from "./cards";
import { Backdrop, useFormat } from "./components";
import { GraphicClips } from "./graphics";

/** Seconds the camera takes to glide between two framings of the same footage. */
const GLIDE = 0.6;
/** Seconds the frame takes to split when a second track comes in (and to close up after). */
const STACK_IN = 0.4;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
type Rect = { x: number; y: number; w: number; h: number };
const lerpRect = (a: Rect, b: Rect, k: number): Rect => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) });
/** Between two framings of a recording (`aspect`), shaped for a card of shape `want`: so nothing stretches while a card changes shape. */
const mixBox = (a: Box, b: Box, k: number, aspect: number, want: number): Box => {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const cx = lerp(a.x + a.w / 2, b.x + b.w / 2, k);
  const cy = lerp(a.y + a.h / 2, b.y + b.h / 2, k);
  let h = Math.min(1, lerp(a.h, b.h, k));
  let w = (want * h) / aspect;
  if (w > 1) {
    w = 1;
    h = (aspect * w) / want;
  }
  return { x: Math.max(0, Math.min(1 - w, cx - w / 2)), y: Math.max(0, Math.min(1 - h, cy - h / 2)), w, h };
};
const sameRect = (a: Rect, b: Rect): boolean => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1 && Math.abs(a.h - b.h) < 1;
const regionPx = (r: Box, width: number, height: number): Rect => ({ x: r.x * width, y: r.y * height, w: r.w * width, h: r.h * height });

/** A modern iPhone capture (the dynamic-island era) when nothing better is known. */
export const PHONE_ASPECT = 9 / 19.5;

export type StageBox = { x: number; y: number; w: number; h: number };
export type StageLayout = {
  box: StageBox;
  /** Free width either side of the footage. Landscape with a portrait clip
   * has ~500px a side — enough for text to live beside the play. */
  side: number;
  /** Text beside the footage (landscape) rather than over it. */
  column: boolean;
};
const StageContext = createContext<StageLayout | null>(null);

/** The footage rectangle, for overlays. Outside a Stage: the whole frame. */
export const useStage = (): StageLayout => {
  const ctx = useContext(StageContext);
  const { width, height } = useFormat();
  return ctx ?? { box: { x: 0, y: 0, w: width, h: height }, side: 0, column: false };
};

/**
 * The recording's aspect (w/h): from the prop when the Desk knows it (the
 * sidecar's facts), otherwise read off the file once — a delayRender so a
 * CLI render waits for it — and the phone guess if that fails.
 */
export const useSourceAspect = (src: string | null, given?: number): number => {
  const [measured, setMeasured] = useState<number | null>(null);
  useEffect(() => {
    if (given || !src || /\.json(\?|$)/.test(src)) return;
    let done = false;
    const handle = delayRender(`stage: measuring ${src}`);
    const finish = (aspect: number | null) => {
      if (done) return;
      done = true;
      if (aspect) setMeasured(aspect);
      continueRender(handle);
    };
    getVideoMetadata(src)
      .then((m) => finish(m.width && m.height ? m.width / m.height : null))
      .catch(() => finish(null));
    return () => finish(null);
  }, [src, given]);
  return given ?? measured ?? PHONE_ASPECT;
};

/** Where the visible footage lands: fitted whole, centred, inset when the
 * shape leaves room for the frame treatment to read. */
export const layoutStage = (frame: { width: number; height: number; format: string }, aspect: number, keep: number, bleed = false): StageLayout => {
  const shown = aspect / keep;
  const pad = bleed || frame.format === "vertical" ? 0 : Math.round(frame.height * 0.06);
  const maxW = frame.width - pad * 2;
  const maxH = frame.height - pad * 2;
  const h = Math.min(maxH, maxW / shown);
  const w = Math.round(h * shown);
  const x = Math.round((frame.width - w) / 2);
  const y = Math.round((frame.height - h) / 2);
  const side = x;
  return { box: { x, y, w, h: Math.round(h) }, side, column: side >= 380 };
};

/** A file as fetched: this shape, or the one from before 2026-10-05 (brought up to date here, without its voice-over files). */
const asPlayable = (v: unknown): Playable | null => {
  if (isLegacySequence(v)) return upgradeSequence(v);
  const p = v as Playable | null;
  return p && Array.isArray(p.video) ? p : null;
};

/**
 * A sequence, or a plain recording as a one-clip sequence. `src` here is
 * what the template was handed: a recording, or a sequence's JSON (both
 * under public/). An inline sequence (the Desk's editor, unsaved) wins.
 */
export const useSequence = (src: string | null, inline?: Playable | null): Playable | null => {
  const isSeq = Boolean(src && /\.json(\?|$)/.test(src));
  const [loaded, setLoaded] = useState<{ src: string; seq: Playable | null } | null>(null);
  useEffect(() => {
    if (inline || !src || !isSeq) return;
    let done = false;
    const handle = delayRender(`stage: loading ${src}`);
    const finish = (seq: Playable | null) => {
      if (done) return;
      done = true;
      setLoaded({ src, seq });
      continueRender(handle);
    };
    fetch(src, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => finish(asPlayable(v)))
      .catch(() => finish(null));
    return () => finish(null);
  }, [src, inline, isSeq]);
  if (inline) return inline;
  return isSeq && loaded?.src === src ? loaded.seq : null;
};

/** Where a box of the recording sits on the video element: the element is
 * sized and shifted so exactly the box fills its parent. */
const boxStyle = (b: Box): React.CSSProperties => ({
  position: "absolute",
  left: `${(-b.x / b.w) * 100}%`,
  top: `${(-b.y / b.h) * 100}%`,
  width: `${100 / b.w}%`,
  height: `${100 / b.h}%`,
  objectFit: "fill",
});

const card = (format: string): React.CSSProperties => ({
  position: "absolute",
  borderRadius: format === "vertical" ? 22 : 28,
  overflow: "hidden",
  boxShadow: "0 0 0 1px rgba(242,233,212,0.12), 0 40px 90px rgba(0,0,0,0.6)",
  backgroundColor: palette.night,
});

const ends = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * One video track, every clip laid out as its own card (a phone clip and a
 * framed screen recording have different shapes). `offset` = the frame of
 * the sequence showing at this layer's frame zero (a template's
 * startFrom). `still` = the blurred fill: the same timing, no slides, no
 * sound, covering the frame.
 *
 * A clip's place in the frame depends on what else has picture at that
 * moment: alone it fills the frame; as the lower of two it shrinks into its
 * half; as the upper it takes the other half, sliding in from that edge
 * when it starts the stack, or morphing from full frame when it was already
 * playing and something came in under it.
 */
const TrackLayer: React.FC<{ seq: Playable; track: number; offset: number; muted: boolean; volume?: (frame: number) => number; still?: boolean; push?: number }> = ({ seq, track, offset, muted, volume, still, push = 0 }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const shape = useFormat();
  // The footage on this track (its text boxes and pictures are drawn over everything, by GraphicClips).
  const clips = useMemo(() => sortClips(pictureClips(seq.video[track]?.clips ?? [])), [seq, track]);
  const timed = useMemo(() => timeTrack({ clips }), [clips]);
  const intervals = useMemo(() => stackIntervals(seq), [seq]);
  const now = (frame + offset) / fps;
  // A long cut of own footage: no split screen, every track fills the frame and the higher one covers.
  const cover = seq.layers === "cover";
  // What an overlap on this track plays as: the next clip fading up over the last, or sliding in as it leaves.
  const fades = joinOf(seq) === "fade";
  /** Where a clip's card sits when it has the frame to itself (a container's place is the frame's own shape, inset where a card would be). */
  const placeOf = (c: Clip, box?: Box): Rect => layoutStage(shape, c.container ? frameAspect : boxAspect(box ?? frameBox(c, shape.format, frameAspect), c.aspect), 1, cover).box;
  const layers = still || cover ? [] : layersAt(seq, now);
  const role: "main" | "over" | "hidden" | "alone" = still || cover ? "alone" : layers[0] === track ? (layers.length > 1 ? "main" : "alone") : layers[1] === track ? "over" : "hidden";
  const split = still || cover ? 0 : splitAt(intervals, now, STACK_IN);
  const frameAspect = shape.width / shape.height;
  const regions = stackRegions(frameAspect);
  const mainHalf = regionPx(regions.main, shape.width, shape.height);
  const overHalf = regionPx(regions.over, shape.width, shape.height);
  const wide = regions.over.x > 0;
  const drift = interpolate(frame, [0, durationInFrames], [0, 1], { easing: Easing.inOut(Easing.quad), ...ends });
  const scale = 1 + push * drift;
  const stack = intervals.find((s) => now >= s.start && now < s.end);
  return (
    <>
      {clips.map((c, i) => {
        const t = timed[i]!;
        const from = Math.round(c.at * fps) - offset;
        const frames = Math.max(1, Math.round((c.end - c.start) * fps));
        if (from + frames <= 0 || from >= durationInFrames) return null;
        const inD = Math.round(t.overlap * fps);
        const outD = Math.round(t.leave * fps);
        const overlaps = t.arrive === "slide" && inD > 0;
        const arriving = !still && overlaps;
        const leaving = !still && outD > 0;
        const local = frame - from;
        const x = fades ? 0 : (arriving ? interpolate(local, [0, inD], [100, 0], ends) : 0) + (leaving ? interpolate(local, [frames - outD, frames], [0, -100], ends) : 0);
        // A fade: the next clip fades up over the one it overlaps, which stays whole underneath (a crossfade). The blurred fill behind does the same.
        const fadeIn = fades && overlaps ? interpolate(local, [0, inD], [0, 1], ends) : 1;
        // The sound crossfades under a slide; it's silent while the clip isn't showing.
        const own = c.muted || seq.video[track]?.muted ? 0 : (c.volume ?? 1);
        const level = (f: number) => {
          const at = (from + f + offset) / fps;
          const shown = cover || layersAt(seq, at).slice(0, 2).includes(track) ? 1 : 0;
          return shown * own * (volume ? volume(from + f) : 1) * (arriving ? interpolate(f, [0, inD], [0, 1], ends) : 1) * (leaving ? interpolate(f, [frames - outD, frames], [1, 0], ends) : 1);
        };
        // A container: several recordings sharing this clip's place in the frame.
        const group = c.container;
        // Two halves of the same footage framed differently: the camera glides from one framing to the other (a pan).
        const settled = group ? WHOLE : frameBox(c, shape.format, frameAspect);
        const prev = clips[i - 1];
        const from0 = !group && t.arrive === "continue" && prev && !prev.container ? frameBox(prev, shape.format, frameAspect) : null;
        const glide = from0 && !sameBox(from0, settled) ? Math.min(Math.round(GLIDE * fps), Math.floor(frames / 2)) : 0;
        const k = glide ? interpolate(local, [0, glide], [0, 1], { ...ends, easing: Easing.inOut(Easing.cubic) }) : 1;
        const alone = glide && from0 ? { x: from0.x + (settled.x - from0.x) * k, y: from0.y + (settled.y - from0.y) * k, w: from0.w + (settled.w - from0.w) * k, h: from0.h + (settled.h - from0.h) * k } : settled;
        // (A container's place is the frame's own shape, inset where a card would be.)
        const full = placeOf(c, alone);
        // …unless the next clip's card is another shape and wouldn't hide this one: then this one fades away under it over the second half.
        const next = clips[i + 1];
        const uncovered = fades && leaving && !cover && next ? !sameRect(placeOf(next), full) : false;
        const fade = fadeIn * (uncovered ? interpolate(local, [frames - outD / 2, frames], [1, 0], ends) : 1);
        // Where this card is right now.
        let at: Rect = full;
        let box: Box = alone;
        let hidden = false;
        if (role === "main") {
          at = lerpRect(full, mainHalf, split);
          if (!group) box = mixBox(alone, stackBox(c, shape.format, mainHalf.w / mainHalf.h), split, c.aspect, at.w / at.h);
        } else if (role === "over") {
          // Was it already on screen (alone) when the stack began, or will it be when it ends? Then it morphs; otherwise it slides in from its edge.
          const began = stack ? c.at < stack.start - 0.01 : false;
          const stays = stack ? clipEnd(c) > stack.end + 0.01 : false;
          const edge = stack ? ((now - stack.start < stack.end - now) ? began : stays) : false;
          const overBox = group ? alone : stackBox(c, shape.format, overHalf.w / overHalf.h);
          if (edge) {
            at = lerpRect(full, overHalf, split);
            if (!group) box = mixBox(alone, overBox, split, c.aspect, at.w / at.h);
          } else {
            const off = 1 - split;
            at = { ...overHalf, x: overHalf.x + (wide ? off * (overHalf.w + 40) : 0), y: overHalf.y - (wide ? 0 : off * (overHalf.h + 40)) };
            box = overBox;
          }
        } else if (role === "hidden") hidden = true;
        const quiet = muted || Boolean(c.muted) || Boolean(seq.video[track]?.muted);
        const filling: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" };
        const pushed: React.CSSProperties = { position: "absolute", inset: 0, transform: push ? `scale3d(${scale}, ${scale}, 1)` : undefined, transformOrigin: "50% 50%", willChange: push ? "transform" : undefined };
        if (group) {
          // Every video is at the same moment of the container's clock.
          const startOf = (n: number) => Math.round((group.cells[n]!.from + c.start) * fps);
          const first = group.cells[0];
          if (still) {
            // The blurred fill behind: the first of them will do.
            return first ? (
              <Sequence key={c.id} from={from} durationInFrames={frames} premountFor={fps}>
                <OffthreadVideo src={mediaSrc(first.src)} startFrom={startOf(0)} muted style={{ ...filling, opacity: fadeIn }} />
              </Sequence>
            ) : null;
          }
          if (!first) {
            // Nothing in it yet: a render draws nothing; the Desk's preview shows where it will be.
            if (getRemotionEnvironment().isRendering) return null;
            return (
              <Sequence key={c.id} from={from} durationInFrames={frames}>
                <div style={{ position: "absolute", left: at.x, top: at.y, width: at.w, height: at.h, boxSizing: "border-box", border: `${Math.max(3, Math.round(shape.width / 270))}px dashed rgba(220,185,111,0.7)`, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", color: "rgba(242,233,212,0.85)", fontFamily: "system-ui, sans-serif", fontWeight: 600, fontSize: Math.round(Math.min(shape.width, shape.height) / 22), padding: "0 6%" }}>An empty container: pick it on the timeline and put footage in it</div>
              </Sequence>
            );
          }
          const rects = cellRects(group.cells.length, group.layout, frameAspect, at.w / at.h, group.gap);
          return (
            <Sequence key={c.id} from={from} durationInFrames={frames} premountFor={fps}>
              <AbsoluteFill style={{ transform: x ? `translateX(${x}%)` : undefined, opacity: hidden ? 0 : fade, backgroundColor: cover ? "#000" : undefined }}>
                {group.cells.map((cell, n) => {
                  const r = rects[n]!;
                  let space: Rect = { x: at.x + r.x * at.w, y: at.y + r.y * at.h, w: r.w * at.w, h: r.h * at.h };
                  let view: Box;
                  if (group.fit === "whole") {
                    // All of its picture, as big as its space takes, in the middle of it.
                    view = cell.crop ?? WHOLE;
                    const shown = boxAspect(view, cell.aspect);
                    const w = Math.min(space.w, space.h * shown);
                    space = { x: space.x + (space.w - w) / 2, y: space.y + (space.h - w / shown) / 2, w, h: w / shown };
                  } else view = cellBox(cell, space.w / space.h);
                  const cellLevel = cell.muted ? 0 : (cell.volume ?? 1);
                  return (
                    <div key={n} style={cover ? { position: "absolute", overflow: "hidden", left: space.x, top: space.y, width: space.w, height: space.h } : { ...card(shape.format), borderRadius: 18, left: space.x, top: space.y, width: space.w, height: space.h }}>
                      <div style={pushed}>
                        <OffthreadVideo src={mediaSrc(cell.src)} startFrom={startOf(n)} muted={quiet || Boolean(cell.muted)} volume={(f) => level(f) * cellLevel} style={boxStyle(view)} />
                      </div>
                      {cover ? null : <Dressing />}
                    </div>
                  );
                })}
              </AbsoluteFill>
            </Sequence>
          );
        }
        const video = <OffthreadVideo src={mediaSrc(c.src)} startFrom={Math.round(c.start * fps)} muted={quiet || still} volume={still ? undefined : level} style={still ? { ...filling, opacity: fadeIn } : boxStyle(box)} />;
        return (
          <Sequence key={c.id} from={from} durationInFrames={frames} premountFor={fps}>
            {still ? (
              video
            ) : (
              <AbsoluteFill style={{ transform: x ? `translateX(${x}%)` : undefined, opacity: hidden ? 0 : fade, backgroundColor: cover ? "#000" : undefined }}>
                <div style={cover ? { position: "absolute", overflow: "hidden", left: at.x, top: at.y, width: at.w, height: at.h } : { ...card(shape.format), left: at.x, top: at.y, width: at.w, height: at.h }}>
                  <div style={pushed}>{video}</div>
                  {cover ? null : <Dressing />}
                </div>
              </AbsoluteFill>
            )}
          </Sequence>
        );
      })}
    </>
  );
};

/** The vignette and the inner hairline every card wears. */
const Dressing: React.FC = () => (
  <>
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.42) 100%)",
        pointerEvents: "none",
      }}
    />
    <div style={{ position: "absolute", inset: 0, borderRadius: "inherit", boxShadow: "inset 0 0 0 1px rgba(242,233,212,0.06)", pointerEvents: "none" }} />
  </>
);

/** Every track, bottom first, and (`graphics`) the edit's text boxes and pictures over them all. */
const Tracks: React.FC<{ seq: Playable; offset: number; muted: boolean; volume?: (frame: number) => number; still?: boolean; push?: number; graphics?: boolean }> = ({ seq, graphics, ...rest }) => (
  <>
    {seq.video.map((t, i) => (
      <TrackLayer key={t.id} seq={seq} track={i} {...rest} />
    ))}
    {graphics && !rest.still ? <GraphicClips seq={seq} offset={rest.offset} /> : null}
  </>
);

/** A plain recording as a sequence: one clip, as long as the video wants it (its src already a URL). */
const soloSequence = (src: string, aspect: number, cropTop: number, cropBottom: number): Playable => ({
  video: [{ id: "v1", clips: [{ id: "clip", src, start: 0, end: 1e6, at: 0, sourceSeconds: 1e6, aspect, crop: cropBox(cropTop, cropBottom) }] }],
  audio: [],
  takes: [],
  voice: { captionNudgeMs: 0, tidy: true },
  slide: 0,
});

export const Stage: React.FC<{
  /** A recording, or a sequence's JSON (staticFile paths). */
  src: string;
  /** Frames into the recording (or the sequence) the video starts at. */
  startFrom: number;
  muted: boolean;
  /** A plain recording's status/nav bars to shave (fractions of its height). A sequence's clips carry their own. */
  cropTop?: number;
  cropBottom?: number;
  /** A plain recording's width ÷ height. */
  aspect: number;
  /** Clip audio, per frame of the body. */
  volume?: (frame: number) => number;
  /** How far a push-in on the footage gets by the end of the body. Off by
   * default: the game is pixel art, and a continuous zoom over a phone
   * capture crawls a pixel at a time across those hard edges. The fill
   * breathes instead. */
  push?: number;
  /** A loop's crossfade: from body frame `from` to `to`, a second (muted)
   * copy of the footage playing from frame `source` fades up over the
   * first, so the last frame matches the replay's opening. */
  blend?: { from: number; to: number; source: number };
  /** The Desk's editor: a sequence it hasn't saved yet. */
  sequence?: Playable | null;
  /** Draw the edit's glyph pictures and chapter cards (off where the template draws them itself: Beats). */
  glyphCards?: boolean;
  /** Draw the edit's text boxes and pictures (default). Off when the template draws them itself, over something of its own (`GraphicClips`). */
  graphics?: boolean;
  children?: React.ReactNode;
}> = ({ src, startFrom, muted, cropTop = 0, cropBottom = 0, aspect, volume, push = 0, blend, sequence, glyphCards = true, graphics = true, children }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const shape = useFormat();
  const loaded = useSequence(src, sequence);
  const seq: Playable = useMemo(() => loaded ?? soloSequence(src, aspect, cropTop, cropBottom), [loaded, src, aspect, cropTop, cropBottom]);
  const frameAspect = shape.width / shape.height;
  // Overlays hug the first clip's card.
  const first = sortClips(pictureClips(seq.video[0]?.clips ?? []))[0];
  const firstBox = first && !first.container ? frameBox(first, shape.format, frameAspect) : WHOLE;
  const cover = seq.layers === "cover";
  const layout = layoutStage(shape, first ? (first.container ? frameAspect : boxAspect(firstBox, first.aspect)) : aspect, 1, cover);
  // The fill only earns its decode when some card leaves room to see it (a covering cut has no fill: its bars are black).
  const fill = !cover && seq.video.some((t) =>
    pictureClips(t.clips).some((c) => {
      const b = layoutStage(shape, c.container ? frameAspect : boxAspect(frameBox(c, shape.format, frameAspect), c.aspect), 1).box;
      return b.w < shape.width * 0.9 || b.h < shape.height * 0.9;
    }),
  );
  const drift = interpolate(frame, [0, durationInFrames], [0, 1], { easing: Easing.inOut(Easing.quad), extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  // The blurred fill can move freely — nothing sharp in it to crawl.
  const fillScale = 1.2 + 0.1 * drift;
  const isSeq = /\.json(\?|$)/.test(src) || Boolean(sequence);
  if (isSeq && !loaded) return <AbsoluteFill style={{ backgroundColor: palette.night }} />;

  return (
    <StageContext.Provider value={layout}>
      <AbsoluteFill style={{ overflow: "hidden", backgroundColor: cover ? "#000" : palette.night }}>
        {cover ? null : <Backdrop glow={0.2} />}
        {fill ? (
          <>
            <AbsoluteFill style={{ transform: `scale(${fillScale})`, filter: "blur(42px) saturate(1.35) brightness(0.5)" }}>
              <Tracks seq={seq} offset={startFrom} muted still />
            </AbsoluteFill>
            <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(36,23,8,0.35) 0%, rgba(36,23,8,0.55) 100%)` }} />
            <AbsoluteFill style={ditherOverlay} />
          </>
        ) : null}
        <Tracks seq={seq} offset={startFrom} muted={muted} volume={volume} push={push} graphics={graphics} />
        {blend ? (
          <Sequence from={blend.from} layout="none">
            <AbsoluteFill style={{ opacity: interpolate(frame, [blend.from, blend.to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
              <Tracks seq={seq} offset={blend.source} muted push={push} graphics={graphics} />
            </AbsoluteFill>
          </Sequence>
        ) : null}
        <CardsLayer seq={seq} offset={startFrom} glyphs={glyphCards} />
        {children}
      </AbsoluteFill>
    </StageContext.Provider>
  );
};

export type { Clip };
