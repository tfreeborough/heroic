/**
 * The inspector's panels, down the editor's right side: what's selected (a
 * video clip's framing, shave and sound; a container, in brief, and the
 * way in to its own window; an audio clip's level), the voice
 * (mic, tidy, noise, level) and captions, the music bed, the script, the
 * edit's name and note. The mic itself lives in Editor.tsx; the Voice panel
 * is handed its meter.
 */
import type * as React from "react";
import { type AudioClip, type Box, type CaptionStyle, type Card, type Cell, type Clip, type Graphic, type GraphicFont, type GraphicLook, type Join, type Music, GRAPHIC_COLOR, GRAPHIC_FADE, GRAPHIC_PLATE, GRAPHIC_SIZES, NOISE_LEVELS, STACK, type Sequence, type Timed, boxAspect, cellRects, cellStart, cropBox, fitBox, frameBox, joinOf, stackBox, stackRegions, stackedKey } from "@heroic/voiceover";
import type { GameApi, GameInfo, Script, ScriptSummary, WhisperStatus } from "../api";
import type { MicDevice } from "../mic";
import { fmtSeconds } from "../api";
import { go } from "../App";
import { ScriptReading } from "../Scripts";
import { footageName, frameUrl } from "./footage";
import { Framer, sizeBox, stem } from "./widgets";
import { ARRIVALS, ORDERS, lookFromSeed } from "@heroic/ascii-build";

const lookLabel = (seed: number) => {
  const { arrival, order } = lookFromSeed(seed);
  return `${ARRIVALS[arrival].label.toLowerCase()} · ${ORDERS[order].toLowerCase()}`;
};

/** Slide or fade: what two clips overlapping on a track do, for the whole edit. */
export const JoinChoice: React.FC<{ join: Join; locked: boolean; onJoin: (j: Join) => void }> = ({ join, locked, onJoin }) => (
  <div className="seg join-choice">
    <span className="small muted">Overlaps in this edit</span>
    <button className={`small ${join === "slide" ? "" : "ghost"}`} disabled={locked} onClick={() => onJoin("slide")} title="Where two clips on one track overlap, the next one comes in from the right as the first leaves to the left. It takes as long as the overlap.">
      Slide
    </button>
    <button className={`small ${join === "fade" ? "" : "ghost"}`} disabled={locked} onClick={() => onJoin("fade")} title="Where two clips on one track overlap, the next one fades up over the first. It takes as long as the overlap, so a long overlap is a slow fade.">
      Fade
    </button>
  </div>
);

/** How the picked clip meets the clips either side of it on its track, and the edit's slide-or-fade choice. */
const JoinLine: React.FC<{ seq: Sequence; timed: Timed | undefined; reframes?: boolean; locked: boolean; onJoin: (j: Join) => void }> = ({ seq, timed, reframes, locked, onJoin }) => {
  if (!timed) return null;
  const fade = joinOf(seq) === "fade";
  const arrives =
    timed.arrive === "first"
      ? "The first clip on its track."
      : timed.arrive === "slide"
        ? `${fade ? "Fades" : "Slides"} in over the clip before for ${timed.overlap.toFixed(2)}s: as long as they overlap, so more overlap is a slower ${fade ? "fade" : "slide"}.`
        : timed.arrive === "cut"
          ? `A hard cut from the clip before (they touch). Drag it over the clip before and it ${fade ? "fades" : "slides"} in for as long as they overlap.`
          : timed.arrive === "continue"
            ? `Carries straight on from the clip before (same recording, nothing taken out between)${reframes ? "; framed differently, so the camera glides" : ""}.`
            : "After a gap: the track below shows through until it starts.";
  return (
    <>
      <div className="small muted">
        {arrives}
        {timed.leave > 0 ? ` The clip after ${fade ? "fades" : "slides"} in over its last ${timed.leave.toFixed(2)}s.` : ""}
      </div>
      <JoinChoice join={joinOf(seq)} locked={locked} onJoin={onJoin} />
    </>
  );
};

export const VideoClipPanel: React.FC<{
  game: GameInfo;
  api: GameApi;
  /** Banked videos' names, by asset id. */
  names: Map<string, string>;
  seq: Sequence;
  track: number;
  clip: Clip;
  timed: Timed | undefined;
  prev: Clip | undefined;
  shape: string;
  /** The clip shares the frame with another track for some of its run. */
  stackable: boolean;
  frameMode: "alone" | "stacked";
  locked: boolean;
  onFrameMode: (m: "alone" | "stacked") => void;
  onCheckpoint: () => void;
  onPatch: (patch: Partial<Clip>, undoable?: boolean) => void;
  onPatchAll: (patch: (c: Clip) => Partial<Clip>) => void;
  /** Slide or fade, for every overlap in the edit. */
  onJoin: (j: Join) => void;
}> = ({ game, api, names, seq, track, clip, timed, prev, shape, stackable, frameMode, locked, onFrameMode, onCheckpoint, onPatch, onPatchAll, onJoin }) => {
  const size = game.formats[shape] ?? { width: 1080, height: 1920, label: "" };
  const frameAspect = size.width / size.height;
  const regions = stackRegions(frameAspect);
  const regionAspect = (r: Box) => (r.w * size.width) / (r.h * size.height);
  const crop = clip.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const stacked = stackable && frameMode === "stacked";
  const frameKey = stacked ? stackedKey(shape) : shape;
  // Stacked, a clip on the bottom track takes the main half, one on an upper track the other.
  const want = stacked ? regionAspect(track === 0 ? regions.main : regions.over) : frameAspect;
  const framed = stacked ? stackBox(clip, shape, want) : frameBox(clip, shape, want);
  const framedSet = Boolean(clip.frames?.[frameKey]);
  const cropTop = crop.y;
  const cropBottom = Math.max(0, 1 - crop.y - crop.h);
  const others = seq.video.some((t) => t.clips.some((c) => c.id !== clip.id && c.src === clip.src));
  const reframes = Boolean(!stacked && prev && timed?.arrive === "continue" && !sameBoxish(frameBox(prev, shape, want), framed));
  return (
    <>
      <div className="small muted">
        <b>{footageName(game, clip.src, names)}</b> · {fmtSeconds(clip.start)} → {fmtSeconds(clip.end)} of the recording · at {fmtSeconds(clip.at)} on V{track + 1}
      </div>
      <JoinLine seq={seq} timed={timed} reframes={reframes} locked={locked} onJoin={onJoin} />
      <div className="row">
        <div className="field inline">
          <input id="clip-muted" type="checkbox" checked={Boolean(clip.muted)} disabled={locked} onChange={(e) => onPatch({ muted: e.target.checked })} />
          <label htmlFor="clip-muted">Silence this clip</label>
        </div>
        {!clip.muted ? (
          <div className="field" style={{ flex: 1, minWidth: 160 }}>
            <label>Its sound · {Math.round((clip.volume ?? 1) * 100)}%</label>
            <input type="range" min={0} max={1.5} step={0.05} value={clip.volume ?? 1} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onPatch({ volume: Number(e.target.value) }, false)} />
          </div>
        ) : null}
      </div>
      {stackable ? (
        <div className="row" style={{ gap: 6 }}>
          <span className="small muted">Framing</span>
          {(["alone", "stacked"] as const).map((m) => (
            <button key={m} className={`small ${frameMode === m ? "" : "ghost"}`} onClick={() => onFrameMode(m)} title={m === "alone" ? "While it fills the frame on its own" : "While another track plays with it and it has half the frame"}>
              {m === "alone" ? "on its own" : "when stacked"}
            </button>
          ))}
        </div>
      ) : null}
      <div className="field">
        <label title="Drag the window to move it; turn the scroll wheel over it to zoom. Each shape (vertical, square, landscape) has its own: switch shape above the preview.">
          Framing for {shape}
          {stacked ? ", stacked" : ""} {framedSet ? "" : <span className="muted">(not set: {stacked ? "the middle, filling its half" : boxAspect(crop, clip.aspect) > 1 && want < 1 ? "the middle of the picture" : "the whole picture"})</span>}
        </label>
        <Framer img={frameUrl(api, game, clip.src, Math.min(clip.sourceSeconds - 0.05, clip.start + Math.min(1, (clip.end - clip.start) / 2)))} aspect={clip.aspect} box={framed} set={framedSet} want={want} disabled={locked} onStart={onCheckpoint} onChange={(b) => onPatch({ frames: { ...clip.frames, [frameKey]: b } }, false)} />
        <div className="row" style={{ gap: 8 }}>
          <span className="small muted">zoom</span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.01}
            value={Math.abs(boxAspect(framed, clip.aspect) - want) < 0.01 ? framed.h : fitBox(framed, clip.aspect, want).h}
            disabled={locked}
            style={{ flex: 1, direction: "rtl" }}
            onPointerDown={onCheckpoint}
            onChange={(e) => {
              const b = Math.abs(boxAspect(framed, clip.aspect) - want) < 0.01 ? framed : fitBox(framed, clip.aspect, want);
              onPatch({ frames: { ...clip.frames, [frameKey]: sizeBox(b, Number(e.target.value), clip.aspect, want) } }, false);
            }}
          />
          {framedSet ? (
            <button
              className="small ghost"
              disabled={locked}
              onClick={() => {
                const { [frameKey]: _gone, ...rest } = clip.frames ?? {};
                onPatch({ frames: Object.keys(rest).length ? rest : undefined });
              }}
            >
              Reset
            </button>
          ) : null}
        </div>
        {others && framedSet ? (
          <div>
            <button className="small ghost" disabled={locked} onClick={() => onPatchAll((c) => ({ frames: { ...c.frames, [frameKey]: clip.frames![frameKey]! } }))}>
              Same framing on every clip from this recording
            </button>
          </div>
        ) : null}
        {!stacked ? <div className="hint">To pan, split the clip where the view should move and frame the second half somewhere else: the camera glides between them.</div> : null}
      </div>
      <div className="field">
        <label>Shave the top (status bar) · {(cropTop * 100).toFixed(1)}%</label>
        <input type="range" min={0} max={0.2} step={0.005} value={cropTop} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onPatch({ crop: cropBox(Number(e.target.value), cropBottom) }, false)} />
      </div>
      <div className="field">
        <label>Shave the bottom (nav bar) · {(cropBottom * 100).toFixed(1)}%</label>
        <input type="range" min={0} max={0.2} step={0.005} value={cropBottom} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onPatch({ crop: cropBox(cropTop, Number(e.target.value)) }, false)} />
      </div>
      {others ? (
        <div>
          <button className="small ghost" disabled={locked} onClick={() => onPatchAll(() => ({ crop: clip.crop }))}>
            Same shave on every clip from this recording
          </button>
        </div>
      ) : null}
    </>
  );
};
const sameBoxish = (a: Box, b: Box) => Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4 && Math.abs(a.w - b.w) < 1e-4 && Math.abs(a.h - b.h) < 1e-4;

const FONT_NAMES: [GraphicFont, string, string][] = [
  ["sans", "Plain", "The template's plain, heavy type"],
  ["display", "Display", "The template's display face, the one its titles are set in"],
  ["mono", "Typewriter", "Every letter the same width"],
];
const LOOK_NAMES: [GraphicLook, string, string][] = [
  ["shadow", "Shadow", "A soft dark shadow under the letters"],
  ["outline", "Outline", "A dark edge round every letter: reads over anything"],
  ["plate", "Plate", "A solid block behind the words"],
  ["plain", "Nothing", "Just the letters"],
];
const SWATCHES = ["#ffffff", "#000000", "#f2e9d4", "#dcb96f", "#ffe14d", "#ff5a4d", "#7fe0ff", "#9fe0ad"];

/** A colour: a few to click, or any other from the picker. */
const ColorRow: React.FC<{ value: string; locked: boolean; onPick: (c: string) => void; onCheckpoint: () => void; onSlide: (c: string) => void }> = ({ value, locked, onPick, onCheckpoint, onSlide }) => (
  <div className="swatches">
    {SWATCHES.map((c) => (
      <button key={c} className={`swatch${value.toLowerCase() === c ? " on" : ""}`} style={{ background: c }} disabled={locked} onClick={() => onPick(c)} title={c} />
    ))}
    <input type="color" value={value} disabled={locked} onMouseDown={onCheckpoint} onChange={(e) => onSlide(e.target.value)} title="Any other colour" />
  </div>
);

/**
 * A text box or a picture, in the inspector (docs/design/desk-sequence-editor.md
 * § Text boxes and pictures): its words and how they're set, or the picture;
 * how big, how see-through, how it comes and goes. Where it sits is set by
 * dragging it in the preview. `onPatch` with `undoable` false is part of a
 * run (typing, a slider) that `onCheckpoint` already covers.
 */
export const GraphicPanel: React.FC<{
  api: GameApi;
  track: number;
  clip: Clip;
  locked: boolean;
  onCheckpoint: () => void;
  onPatch: (patch: Partial<Graphic>, undoable?: boolean) => void;
  /** Another picture in this one's place. */
  onReplace: () => void;
}> = ({ api, track, clip, locked, onCheckpoint, onPatch, onReplace }) => {
  const g = clip.graphic!;
  const text = g.kind === "text";
  const [lo, hi] = text ? [GRAPHIC_SIZES.text[0], 0.2] : [GRAPHIC_SIZES.image[0], 1.2];
  const seconds = clip.end - clip.start;
  const fade = g.fade ?? GRAPHIC_FADE;
  const slider = (value: number, min: number, max: number, step: number, set: (n: number) => void, title: string) => (
    <input type="range" min={min} max={max} step={step} value={Math.max(min, Math.min(max, value))} disabled={locked} onMouseDown={onCheckpoint} onChange={(e) => set(Number(e.target.value))} title={title} />
  );
  return (
    <div className="stack gfx-panel">
      {text ? (
        <textarea className="gfx-text" rows={3} value={g.text ?? ""} disabled={locked} onFocus={onCheckpoint} onChange={(e) => onPatch({ text: e.target.value }, false)} placeholder="Whatever you want it to say. A new line here is a new line on screen." />
      ) : (
        <>
          <img className="sketch" src={api.publicUrl(clip.src)} alt="" />
          <div className="row">
            <button className="small ghost" disabled={locked} onClick={onReplace} title="Another picture off this Mac in this one's place: same spot, same size, same length">
              Change the picture…
            </button>
          </div>
        </>
      )}
      <div className="small muted">Drag it in the preview to move it (it catches on the middle of the frame; ⌥ stops that), and a corner to resize it.</div>
      <div className="field">
        <label>
          Size <span className="muted">{text ? `type ${(g.size * 100).toFixed(1)}% of the frame's width tall` : `${Math.round(g.size * 100)}% of the frame's width`}</span>
        </label>
        {slider(g.size, lo, hi, 0.001, (n) => onPatch({ size: n }, false), "How big it is. Dragging a corner in the preview does the same.")}
      </div>
      {text ? (
        <>
          <div className="field">
            <label>Type</label>
            <div className="seg join-choice">
              {FONT_NAMES.map(([k, name, title]) => (
                <button key={k} className={`small ${(g.font ?? "sans") === k ? "" : "ghost"}`} disabled={locked} onClick={() => onPatch({ font: k })} title={title}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Colour</label>
            <ColorRow value={g.color ?? GRAPHIC_COLOR} locked={locked} onPick={(c) => onPatch({ color: c })} onCheckpoint={onCheckpoint} onSlide={(c) => onPatch({ color: c }, false)} />
          </div>
          <div className="field">
            <label>Behind the letters</label>
            <div className="seg join-choice">
              {LOOK_NAMES.map(([k, name, title]) => (
                <button key={k} className={`small ${(g.look ?? "shadow") === k ? "" : "ghost"}`} disabled={locked} onClick={() => onPatch({ look: k })} title={title}>
                  {name}
                </button>
              ))}
            </div>
            {g.look === "plate" ? <ColorRow value={g.plate ?? GRAPHIC_PLATE} locked={locked} onPick={(c) => onPatch({ plate: c })} onCheckpoint={onCheckpoint} onSlide={(c) => onPatch({ plate: c }, false)} /> : null}
          </div>
          {(g.text ?? "").includes("\n") ? (
            <div className="field">
              <label>Lines</label>
              <div className="seg join-choice">
                {(["left", "center", "right"] as const).map((k) => (
                  <button key={k} className={`small ${(g.align ?? "center") === k ? "" : "ghost"}`} disabled={locked} onClick={() => onPatch({ align: k })} title={`Its lines ${k === "center" ? "centred on each other" : `lined up on the ${k}`}`}>
                    {k === "center" ? "Centred" : k === "left" ? "Left" : "Right"}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="field">
          <label>
            Corners <span className="muted">{g.round ? `${Math.round((g.round / 0.5) * 100)}% round` : "square"}</span>
          </label>
          {slider(g.round ?? 0, 0, 0.5, 0.01, (n) => onPatch({ round: n }, false), "How round its corners are: all the way is a circle, if the picture is square")}
        </div>
      )}
      <div className="field">
        <label>
          See-through <span className="muted">{Math.round((g.opacity ?? 1) * 100)}% solid</span>
        </label>
        {slider(g.opacity ?? 1, 0.05, 1, 0.01, (n) => onPatch({ opacity: n }, false), "How solid it is over the footage")}
      </div>
      <div className="field">
        <label>
          Fades in and out <span className="muted">{fade > 0 ? `over ${fade.toFixed(2)}s` : "no: it cuts"}</span>
        </label>
        {slider(fade, 0, 2, 0.05, (n) => onPatch({ fade: n }, false), "How long it takes to appear at its start and to go at its end. All the way left: it cuts in and out.")}
      </div>
      <div className="row">
        <button className="link small" disabled={locked || (Math.abs(g.x - 0.5) < 1e-3 && Math.abs(g.y - 0.5) < 1e-3)} onClick={() => onPatch({ x: 0.5, y: 0.5 })}>
          Back to the middle of the frame
        </button>
      </div>
      <div className="small muted">
        {fmtSeconds(clip.at)} for {seconds.toFixed(1)}s on V{track + 1}. It moves, trims and splits on the timeline like any clip: drag its edges for how long it shows. It's drawn over the footage on every track, in every shape.
      </div>
    </div>
  );
};

/**
 * A container, in the inspector (docs/design/desk-sequence-editor.md §
 * Containers): what it is, the frame in miniature with each video in its
 * place, and the way in to its own window (ContainerEditor.tsx), where the
 * videos are picked and everything about it is set. This column is too
 * narrow to do that in.
 */
export const ContainerPanel: React.FC<{
  game: GameInfo;
  api: GameApi;
  /** Banked videos' names, by asset id. */
  names: Map<string, string>;
  track: number;
  clip: Clip;
  shape: string;
  /** The place that's picked on the timeline, if one is. */
  cell: number | undefined;
  locked: boolean;
  /** Open its window, on a place (a video, or the next free place) if one is given. */
  onOpen: (cell?: number) => void;
  seq: Sequence;
  /** How it meets the clips either side of it on its track. */
  timed: Timed | undefined;
  /** Slide or fade, for every overlap in the edit. */
  onJoin: (j: Join) => void;
}> = ({ game, api, names, track, clip, shape, cell, locked, onOpen, seq, timed, onJoin }) => {
  const box = clip.container!;
  const n = box.cells.length;
  const size = game.formats[shape] ?? { width: 1080, height: 1920, label: "" };
  const frameAspect = size.width / size.height;
  const rects = cellRects(n, box.layout, frameAspect, frameAspect, box.gap ?? STACK.gap);
  const seconds = clip.end - clip.start;
  const shortest = [...box.cells].sort((a, b) => a.sourceSeconds - a.from - (b.sourceSeconds - b.from))[0];
  const still = (x: Cell) => frameUrl(api, game, x.src, Math.min(x.sourceSeconds - 0.05, Math.round((cellStart(clip, x) + Math.min(1, seconds / 2)) * 2) / 2));
  return (
    <>
      <div className="small muted">
        {n ? `${n} video${n === 1 ? "" : "s"} at once` : "Nothing in it yet"} · {fmtSeconds(seconds)} long · at {fmtSeconds(clip.at)} on V{track + 1}
        {n && shortest ? `. It can run to ${fmtSeconds(clip.sourceSeconds - clip.start)}: that's where ${footageName(game, shortest.src, names)} ends.` : ". Up to four videos go in it; they share the frame equally and all play for as long as the container is."}
      </div>
      <JoinLine seq={seq} timed={timed} locked={locked} onJoin={onJoin} />
      <div className="cmap" style={{ aspectRatio: String(frameAspect), width: `min(100%, ${Math.round(190 * Math.max(1, frameAspect))}px)` }}>
        {box.cells.map((x, i) => {
          const r = rects[i]!;
          return (
            <button
              key={i}
              className={`ccell${cell === i ? " on" : ""}`}
              disabled={locked}
              style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, backgroundImage: `url("${still(x)}")`, backgroundSize: box.fit === "whole" ? "contain" : "cover", backgroundPosition: `${(x.focus?.x ?? 0.5) * 100}% ${(x.focus?.y ?? 0.5) * 100}%` }}
              title={`${i + 1}: ${footageName(game, x.src, names)}${x.muted ? " · silent" : " · heard"}. Click to open the container on it.`}
              onClick={() => onOpen(i)}
            >
              <span className="cnum">{i + 1}</span>
              {x.muted ? null : <span className="chear">🔊</span>}
            </button>
          );
        })}
        {n ? null : <div className="cnone">empty</div>}
      </div>
      <div>
        <button disabled={locked} onClick={() => onOpen()} title="Its own window: pick the videos inside it, where each starts and what it shows, the layout and the sound. A double-click on the container in the timeline opens it too.">
          {n ? "Open the container…" : "Put footage in it…"}
        </button>
      </div>
      <div className="small muted">Double-click it on the timeline for the same. It moves, trims and splits there like any clip; split it and each half keeps its own videos, so one can be changed without the other.</div>
    </>
  );
};

export const AudioClipPanel: React.FC<{
  seq: Sequence;
  track: number;
  clip: AudioClip;
  locked: boolean;
  whisperReady: boolean;
  onCheckpoint: () => void;
  onPatch: (patch: Partial<AudioClip>, undoable?: boolean) => void;
  onAgain: (take: number) => void;
}> = ({ seq, track, clip, locked, whisperReady, onCheckpoint, onPatch, onAgain }) => {
  const take = seq.takes[clip.take];
  const tr = seq.audio[track];
  return (
    <>
      <div className="small muted">
        Take {clip.take + 1}
        {take ? ` (${fmtSeconds(take.seconds)}, ${take.recordedAt.slice(0, 16).replace("T", " ")})` : ""} · {fmtSeconds(clip.start)} → {fmtSeconds(clip.end)} of it · at {fmtSeconds(clip.at)} on A{track + 1}
        {tr?.muted ? " · the whole track is silent" : ""}
      </div>
      <div className="row">
        <div className="field inline">
          <input id="aclip-muted" type="checkbox" checked={Boolean(clip.muted)} disabled={locked} onChange={(e) => onPatch({ muted: e.target.checked })} />
          <label htmlFor="aclip-muted">Silence this clip</label>
        </div>
        {!clip.muted ? (
          <div className="field" style={{ flex: 1, minWidth: 160 }}>
            <label>Its level · {Math.round((clip.volume ?? 1) * 100)}%</label>
            <input type="range" min={0} max={1.5} step={0.05} value={clip.volume ?? 1} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onPatch({ volume: Number(e.target.value) }, false)} />
          </div>
        ) : null}
      </div>
      {take && whisperReady ? (
        <div>
          <button className="small ghost" disabled={locked} onClick={() => onAgain(clip.take)} title="Runs Whisper over this take again. Words you've fixed are kept if it hears the same number of words.">
            Listen to this take again
          </button>
        </div>
      ) : null}
      {take && !take.words.length && take.transcribed ? <div className="small muted">Whisper heard no words in this take.</div> : null}
    </>
  );
};

export const MusicPanel: React.FC<{
  music: Music | undefined;
  songs: { value: string; label: string }[];
  locked: boolean;
  /** The bed is the score written for this edit: it can be written again to fit where things are now. */
  score?: { fitting: boolean; onFit: () => void };
  onChange: (m: Music | undefined) => void;
  onCheckpoint: () => void;
}> = ({ music, songs, locked, score, onChange, onCheckpoint }) => (
  <div className="stack" id="music-panel">
    <div className="field">
      <label title="One song under the edit. It ducks while you talk. Every video made from this edit plays it; Make's own music fields are hidden when the edit has one.">Song</label>
      <select value={music?.song ?? ""} disabled={locked} onChange={(e) => onChange(e.target.value ? { song: e.target.value, from: music?.from ?? 0, level: music?.level ?? 0.8, ...(music?.at ? { at: music.at } : {}) } : undefined)}>
        {music && !songs.some((s) => s.value === music.song) ? <option value={music.song}>{music.song.startsWith("generated/score-") ? "the score written for this edit" : music.song}</option> : null}
        <option value="">none (Make can still add one per video)</option>
        {songs.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </div>
    {music ? (
      <>
        <div className="field">
          <label title="Where in the edit the music comes in. 0 is with the video, under the title too. Later than that and nothing plays until then, so you can open on footage alone. Dragging the music clip along its lane sets the same thing.">Comes in at (s) · {fmtSeconds(music.at ?? 0)}</label>
          <input type="number" min={0} step={0.5} value={music.at ?? 0} disabled={locked} onChange={(e) => onChange({ ...music, at: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div className="field">
          <label title="The songs build: the heavy part is usually 60s or more in">Start the song from (s) · {fmtSeconds(music.from)}</label>
          <input type="number" min={0} step={1} value={music.from} disabled={locked} onChange={(e) => onChange({ ...music, from: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div className="field">
          <label>Level · {Math.round(music.level * 100)}%</label>
          <input type="range" min={0} max={1} step={0.05} value={music.level} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onChange({ ...music, level: Number(e.target.value) })} />
        </div>
        {score ? (
          <div className="stack" style={{ gap: 6 }}>
            <button className="small" disabled={locked || score.fitting} onClick={score.onFit} title="The same piece (same key, tempo and theme) written again for the edit as it is now, starting where the music comes in. About a minute for ten minutes of video.">
              {score.fitting ? "Writing the score…" : "Fit the score to the edit"}
            </button>
            <div className="small muted">The score was written for where everything sat when it was made. After moving the music or the clips, fit it again so its moods and chapter pauses land in the right places.</div>
          </div>
        ) : null}
      </>
    ) : (
      <div className="small muted">Record with the game's battle music off and lay a song here instead.</div>
    )}
  </div>
);

/**
 * The script: the one (Scripts tab) this edit is making, read while
 * recording. Pick one from the scripts not made yet; its long cut (or
 * its source, before a rewrite) sits here, big enough to read from
 * across the desk. Tick it once the video's made.
 */
export const ScriptPanel: React.FC<{ scripts: ScriptSummary[]; script: Script | null; idea: string; locked: boolean; onPick: (id: string) => void; onTick: (id: string, done: boolean) => void }> = ({ scripts, script, idea, locked, onPick, onTick }) => {
  const current = scripts.find((i) => i.id === idea);
  const choices = scripts.filter((i) => !i.done || i.id === idea);
  return (
    <div className="stack script">
      <div className="row between">
        <select value={current ? idea : ""} disabled={locked} onChange={(e) => onPick(e.target.value)} style={{ width: "auto", maxWidth: 260 }} title="The script this edit is making: read it while you record.">
          <option value="">{scripts.length ? "no script picked" : "no scripts yet"}</option>
          {choices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.done ? "✓ " : ""}
              {i.title}
            </option>
          ))}
        </select>
      </div>
      {current ? (
        <>
          <div className={`title ${current.done ? "done" : ""}`}>{current.title}</div>
          {script ? <ScriptReading s={script} /> : <div className="small muted">loading…</div>}
          <div className="row small muted" style={{ gap: 14 }}>
            <button className="link small" onClick={() => go({ name: "scripts", id: current.id })}>
              Open it on Scripts
            </button>
            <button className="link small" disabled={locked} onClick={() => onTick(current.id, !current.done)}>
              {current.done ? "Not made after all" : "Tick it off: made"}
            </button>
          </div>
        </>
      ) : idea && scripts.length ? (
        <div className="small muted">The script this edit was making has been deleted. Pick another, or leave it.</div>
      ) : (
        <div className="small muted">Pick the script this video is making and it shows here to read from while you record. Scripts live on the Scripts tab.</div>
      )}
    </div>
  );
};

/** The mic and how the takes sound: for every audio clip in the edit. */
export const VoicePanel: React.FC<{
  seq: Sequence;
  locked: boolean;
  recording: boolean;
  micOn: boolean;
  mics: MicDevice[];
  device: string;
  meter: React.RefObject<HTMLDivElement | null>;
  meterText: React.RefObject<HTMLSpanElement | null>;
  clipSound: boolean;
  onClipSound: (on: boolean) => void;
  onMic: (device?: string) => void;
  onSound: (want: { tidy?: boolean; denoise?: number }) => void;
  onVoice: (patch: Partial<Sequence["voice"]>, undoable?: boolean) => void;
  onCheckpoint: () => void;
  onAudioFile: (f: File, sound?: boolean) => void;
  onBackup: () => void;
}> = ({ seq, locked, recording, micOn, mics, device, meter, meterText, clipSound, onClipSound, onMic, onSound, onVoice, onCheckpoint, onAudioFile, onBackup }) => (
  <div className="stack">
    <div className="field">
      <label>Microphone</label>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        {micOn ? (
          <select value={device} style={{ flex: 1, minWidth: 0 }} disabled={locked} onChange={(e) => onMic(e.target.value)}>
            {mics.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        ) : (
          <button className="ghost small" onClick={() => onMic()}>
            Turn the mic on
          </button>
        )}
      </div>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <div className="meter" title="Talk normally: aim for the bar to sit in the green and touch amber on loud words. Red is too hot: back off the mic or turn its gain down.">
          <div ref={meter} />
        </div>
        <span ref={meterText} className="small muted mono" style={{ width: 56, flexShrink: 0 }}>
          {micOn ? "" : "mic off"}
        </span>
      </div>
    </div>
    <div className="field inline">
      <input id="edit-clip-sound" type="checkbox" checked={clipSound} disabled={locked} onChange={(e) => onClipSound(e.target.checked)} />
      <label htmlFor="edit-clip-sound" title="Off: the footage is silent on this screen, and nothing at all plays while you record. On: you hear the footage and your earlier takes while you record, so wear headphones or the mic hears them too. This screen only: it changes nothing in the edit or the video.">
        Play the footage's own sound here <span className="muted">(while recording too: headphones on)</span>
      </label>
    </div>
    <div className="field inline">
      <input id="edit-tidy" type="checkbox" checked={seq.voice.tidy} disabled={locked} onChange={(e) => onSound({ tidy: e.target.checked })} />
      <label htmlFor="edit-tidy" title="Takes out the rumble below your voice and brings every take to the same loudness. The untouched recording is kept, so this can be flipped later.">
        Tidy the sound
      </label>
    </div>
    <div className="field">
      <label title="Turns down what's in the room when you're not speaking: hum, rumble, hiss, a fan. Your voice is left as it is. Learnt from the pauses in each take. The untouched recording is kept, so try each and listen.">Background noise</label>
      <div className="row" style={{ gap: 6 }}>
        {NOISE_LEVELS.map((n) => (
          <button key={n.level} className={`small ${(seq.voice.denoise ?? 0) === n.level ? "" : "ghost"}`} disabled={locked} onClick={() => onSound({ denoise: n.level })} title={n.level ? `Cuts the rumble, and turns the rest of the room down by ${n.reduce} dB` : "The takes as they are"}>
            {n.level ? `${n.label}` : "Leave it"}
          </button>
        ))}
      </div>
    </div>
    <div className="field">
      <label htmlFor="edit-volume" title="How loud your voice is against the footage and the music, in every video made from this edit. A video can turn it down further (voiceVolume in Make).">
        Voice level · {Math.round((seq.voice.volume ?? 1) * 100)}%{(seq.voice.volume ?? 1) < 1 ? ` (${(20 * Math.log10(seq.voice.volume ?? 1)).toFixed(1)} dB)` : ""}
      </label>
      <input id="edit-volume" type="range" min={0.1} max={1} step={0.05} value={seq.voice.volume ?? 1} disabled={recording} onPointerDown={onCheckpoint} onChange={(e) => onVoice({ volume: Number(e.target.value) })} />
    </div>
    <div className="row small muted" style={{ gap: 14 }}>
      <label style={{ cursor: locked ? "default" : "pointer" }}>
        <span style={{ textDecoration: "underline" }}>Add a recording from a file</span>
        <input
          type="file"
          accept="audio/*,.wav,.m4a,.mp3,.aiff,.aif"
          disabled={locked}
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onAudioFile(f);
          }}
        />
      </label>
      <label style={{ cursor: locked ? "default" : "pointer" }} title="A song or a sound effect, onto the audio track you last clicked in, at the playhead. It's kept as it is (no tidying), it never gets captions, and the music and footage don't turn down under it. Cut, move and level it like any clip.">
        <span style={{ textDecoration: "underline" }}>Add music or a sound from a file</span>
        <input
          type="file"
          accept="audio/*,.wav,.m4a,.mp3,.aiff,.aif"
          disabled={locked}
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onAudioFile(f, true);
          }}
        />
      </label>
      {seq.takes.length ? (
        <button className="link small" disabled={locked} onClick={onBackup} title="The recordings only exist on this Mac until you do">
          Back the takes up to Drive
        </button>
      ) : null}
    </div>
  </div>
);

/** How the words show: this screen's caption style, the nudge, Whisper's state. */
export const CaptionsPanel: React.FC<{
  seq: Sequence;
  style: CaptionStyle;
  overlay: boolean;
  whisper: WhisperStatus | null;
  locked: boolean;
  pickedTake: number | undefined;
  onStyle: (s: CaptionStyle) => void;
  onOverlay: (on: boolean) => void;
  onVoice: (patch: Partial<Sequence["voice"]>, undoable?: boolean) => void;
  onInstallWhisper: () => void;
  onAgain: (take: number) => void;
}> = ({ seq, style, overlay, whisper, locked, pickedTake, onStyle, onOverlay, onVoice, onInstallWhisper, onAgain }) => (
  <div className="stack">
    <div className="field">
      <label>Captions on this screen</label>
      <div className="row" style={{ gap: 6 }}>
        {(["tiktok", "regular", "off"] as CaptionStyle[]).map((s) => (
          <button key={s} className={`small ${style === s ? "" : "ghost"}`} onClick={() => onStyle(s)}>
            {s === "tiktok" ? "TikTok style" : s === "regular" ? "Regular" : "Off"}
          </button>
        ))}
      </div>
      <div className="hint">For the preview. Each video picks its own in Make.</div>
    </div>
    {whisper && !whisper.ready ? (
      <div className="small warn">
        {whisper.installing ? (
          <>Setting Whisper up: {whisper.step === "downloading" ? `downloading the model, ${Math.round((whisper.progress ?? 0) * 100)}%` : "building it (a minute or two)"}…</>
        ) : (
          <>
            Captions need Whisper, which isn't set up on this Mac yet (a one-off 1.6 GB download; needs <code>brew install cmake</code>).{" "}
            <button className="small ghost" onClick={onInstallWhisper}>
              Set it up
            </button>
            {whisper.error ? <div>✖ {whisper.error}</div> : null}
          </>
        )}
      </div>
    ) : null}
    <div className="field" style={{ width: 140 }}>
      <label title="Shifts every caption later (+) or earlier (−)">Nudge (ms)</label>
      <input type="number" step={10} value={seq.voice.captionNudgeMs} onChange={(e) => onVoice({ captionNudgeMs: Math.max(-1000, Math.min(1000, Number(e.target.value) || 0)) }, true)} />
    </div>
    <div className="field inline">
      <input id="edit-overlay" type="checkbox" checked={overlay} onChange={(e) => onOverlay(e.target.checked)} />
      <label htmlFor="edit-overlay">Show what TikTok covers</label>
    </div>
    {pickedTake !== undefined && whisper?.ready ? (
      <div>
        <button className="small ghost" disabled={locked} onClick={() => onAgain(pickedTake)} title="Runs Whisper over the selected take again. Words you've fixed are kept if it hears the same number of words.">
          Listen to this take again
        </button>
      </div>
    ) : null}
  </div>
);

/** The edit itself: its name, a note, what an overlap does and its usual length, the bin. */
export const EditPanel: React.FC<{ name: string; note: string; slide: number; join: Join; locked: boolean; onName: (s: string) => void; onNote: (s: string) => void; onSlide: (s: number) => void; onJoin: (j: Join) => void; onBin: () => void }> = ({ name, note, slide, join, locked, onName, onNote, onSlide, onJoin, onBin }) => (
  <div className="stack">
    <div className="field">
      <label>Name</label>
      <input type="text" value={name} disabled={locked} onChange={(e) => onName(e.target.value)} />
    </div>
    <div className="field">
      <label>Note (what happens in it, for you)</label>
      <textarea value={note} disabled={locked} style={{ minHeight: 60 }} onChange={(e) => onNote(e.target.value)} />
    </div>
    <JoinChoice join={join} locked={locked} onJoin={onJoin} />
    <div className="small muted">Two clips on one track can overlap: drag one over the end of the other. The {join === "fade" ? "fade" : "slide"} between them takes as long as the overlap.</div>
    <div className="field" style={{ width: 150 }}>
      <label title="The overlap the editor reaches for by itself: how far a recording added from the library overlaps the clip before it when the playhead is past the end of the track, and a snap point when you drag a clip up to another. Any overlap you drag out yourself is as long as you make it.">Usual overlap (s)</label>
      <input type="number" step={0.1} min={0.1} max={2} value={slide} disabled={locked} onChange={(e) => onSlide(Math.max(0.1, Math.min(2, Number(e.target.value) || 0.4)))} />
    </div>
    <div className="row">
      <span className="small muted" style={{ flex: 1 }}>
        Everything saves itself. Make plays this edit as it is, nothing to export.
      </span>
      <button className="link small" disabled={locked} onClick={onBin}>
        Bin this edit
      </button>
    </div>
  </div>
);

/** A card on the overlay: what it is, its words or picture or note, where it sits. */
export const CardPanel: React.FC<{ api: GameApi; card: Card; locked: boolean; onPatch: (p: Partial<Card>) => void }> = ({ api, card, locked, onPatch }) => (
  <div className="stack card-panel">
    <div className="row" style={{ gap: 8 }}>
      <select value={card.kind} disabled={locked} onChange={(e) => onPatch({ kind: e.target.value as Card["kind"] })} style={{ width: "auto" }} title="What the card is">
        <option value="text">Text card</option>
        <option value="image">Picture</option>
        <option value="broll">B-roll slot</option>
        <option value="build">Glyph picture</option>
        <option value="chapter">Chapter</option>
      </select>
      {card.kind !== "broll" && card.kind !== "build" && card.kind !== "chapter" ? (
        <select value={card.place} disabled={locked} onChange={(e) => onPatch({ place: e.target.value as Card["place"] })} style={{ width: "auto" }} title="full: the frame, on the backdrop, and it gives way to any footage playing. over: small, over whatever is playing.">
          <option value="full">on the backdrop</option>
          <option value="over">over the footage</option>
        </select>
      ) : null}
    </div>
    {card.kind === "text" ? <textarea rows={3} value={card.text ?? ""} disabled={locked} onChange={(e) => onPatch({ text: e.target.value })} placeholder="A few words. A new line is a new line on screen." /> : null}
    {card.kind === "chapter" ? <input type="text" value={card.text ?? ""} disabled={locked} onChange={(e) => onPatch({ text: e.target.value })} placeholder="The chapter's name, two to four words" /> : null}
    {card.kind === "broll" ? <textarea rows={2} value={card.note ?? ""} disabled={locked} onChange={(e) => onPatch({ note: e.target.value })} placeholder="What to film here (the shot list reads this)" /> : null}
    {card.kind === "build" ? (
      card.src ? (
        <>
          <img className="sketch" src={api.publicUrl(card.src)} alt="" />
          <div className="row small" style={{ gap: 10 }}>
            <span className="muted" title={`look seed ${card.seed ?? 1}`}>
              {lookLabel(card.seed ?? 1)}
            </span>
            <button className="link small" disabled={locked} onClick={() => onPatch({ seed: 1 + Math.floor(Math.random() * 9999) })} title="A new look seed: how the glyphs arrive and fill in. The picture stays.">
              reroll look
            </button>
          </div>
        </>
      ) : (
        <div className="small muted">No picture. Drag one of the script's pictures from the library's Cards shelf.</div>
      )
    ) : null}
    {card.kind === "image" ? (
      card.src ? (
        <>
          <img className="sketch" src={api.publicUrl(card.src)} alt="" />
          <div className="small muted mono">{card.src}</div>
        </>
      ) : (
        <div className="small muted">No picture yet. Drag one of the script's sketches from the library's Cards shelf, or the organise step fills it.</div>
      )
    ) : null}
    <div className="small muted">
      {fmtSeconds(card.at)} for {card.seconds.toFixed(1)}s{card.beat ? ` · beat ${card.beat}` : ""}. Drag its edges on the timeline to change how long it shows.
      {card.kind === "broll" ? " A b-roll slot is never drawn: drop footage on the video track under it." : card.kind === "build" ? ` It builds over the start of the card and falls away across its end (the Beats template draws it).${card.pulled?.length ? ` Pulled word: ${card.pulled.join(", ")}.` : ""}` : card.kind === "chapter" ? " The screen clears and the name builds out of glyphs. Keep the voice clear of it." : card.place === "full" ? " On the backdrop it isn't drawn while footage plays." : ""}
    </div>
  </div>
);
