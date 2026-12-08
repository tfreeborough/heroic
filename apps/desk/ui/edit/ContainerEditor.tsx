/**
 * A container, opened up (docs/design/desk-sequence-editor.md § Containers):
 * a window over the editor with room to work in. On the left the frame as
 * the container shares it out, each video in its place and cut the way it
 * will show; click a place to pick it. Under it, the picked video's own
 * settings (where in it the container opens, what its space shows, its
 * sound, its place) and the container's (layout, fill, gap, sound). On the
 * right the edit's footage as cards, the way Find footage shows the bank:
 * click one and it goes into the picked place.
 *
 * It opens when a container is added, on a double-click of one on the
 * timeline, and from the inspector. Everything it changes is an ordinary
 * edit: saved as it's made, undone with ⌘Z.
 */
import { useEffect, useMemo, useState } from "react";
import type * as React from "react";
import { type Box, type Cell, type Clip, type Container, MAX_CELLS, STACK, cellBox, cellRects, cellStart, focusOf, layoutFor } from "@heroic/voiceover";
import { type AssetLite, clock } from "../../lib/bank/types";
import { fuzzyScore, prepare } from "../../lib/fuzzy";
import { type Clip as LibraryClip, type GameApi, type GameInfo, fmtSeconds, thumbOf } from "../api";
import { bank } from "../bank";
import { footageName, frameUrl } from "./footage";
import { Framer, dragPayload, stem } from "./widgets";

const LAYOUTS: { id: NonNullable<Container["layout"]>; label: string; title: string }[] = [
  { id: "auto", label: "Auto", title: "Side by side in a wide video, one over another in a tall one, two rows of two for four" },
  { id: "columns", label: "Side by side", title: "All in one row" },
  { id: "rows", label: "Stacked", title: "One over another" },
  { id: "grid", label: "Grid", title: "Rows of two (the last one is as wide as the frame when there are three)" },
];
const LAYOUT_WORDS = { columns: "side by side", rows: "one over another", grid: "a grid" } as const;

/** One thing a place can be filled with: a banked video, or (an edit from before the bank) a recording on this Mac. */
type Choice = { ref: string; name: string; seconds: number; thumb: string; video?: string; wide: boolean; subject?: string; kind?: string; description?: string; words: string };

/** What the window's buttons do: the Editor's own edits, for this container. */
export type ContainerActions = {
  onCell: (cell: number) => void;
  onCheckpoint: () => void;
  /** The container's own sound. */
  onPatch: (patch: Partial<Clip>, undoable?: boolean) => void;
  onOptions: (patch: Partial<Omit<Container, "cells">>, undoable?: boolean) => void;
  /** Footage into a place (instead of what's there). */
  onPut: (cell: number, ref: string) => void;
  onSlip: (cell: number, from: number) => void;
  onPatchCell: (cell: number, patch: Partial<Pick<Cell, "focus" | "muted" | "volume">>, undoable?: boolean) => void;
  onSwap: (a: number, b: number) => void;
  onRemove: (cell: number) => void;
  /** Open the footage finder (the whole bank). */
  onFind: () => void;
  onUndo: () => void;
  onClose: () => void;
};

export const ContainerEditor: React.FC<
  {
    game: GameInfo;
    api: GameApi;
    /** Banked videos' names, by asset id. */
    names: Map<string, string>;
    track: number;
    clip: Clip;
    shape: string;
    /** The place that's picked: one of the videos, or the next free place (to put one in). */
    cell: number;
    /** The edit's footage, to pick from. */
    footage: AssetLite[];
    /** This Mac's recordings the edit already uses (an edit from before the bank). */
    older: LibraryClip[];
    locked: boolean;
    canUndo: boolean;
    /** Something else is open over it (the footage finder): Escape is that one's. */
    covered: boolean;
  } & ContainerActions
> = ({ game, api, names, track, clip, shape, cell, footage, older, locked, canUndo, covered, onCell, onCheckpoint, onPatch, onOptions, onPut, onSlip, onPatchCell, onSwap, onRemove, onFind, onUndo, onClose }) => {
  const [q, setQ] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const box = clip.container!;
  const n = box.cells.length;
  const size = game.formats[shape] ?? { width: 1080, height: 1920, label: "" };
  const frameAspect = size.width / size.height;
  const gap = box.gap ?? STACK.gap;
  const rects = cellRects(n, box.layout, frameAspect, frameAspect, gap);
  const seconds = clip.end - clip.start;
  const most = clip.sourceSeconds - clip.start;
  const shortest = [...box.cells].sort((a, b) => a.sourceSeconds - a.from - (b.sourceSeconds - b.from))[0];
  const sel = box.cells[cell];
  const adding = !sel && n < MAX_CELLS;
  // A picture of each video a moment after the container opens (to the half second, so sliding where it starts doesn't ask for a new one every step).
  const still = (x: Cell) => frameUrl(api, game, x.src, Math.min(x.sourceSeconds - 0.05, Math.round((cellStart(clip, x) + Math.min(1, seconds / 2)) * 2) / 2));
  const spaceOf = (r: Box) => (r.w / r.h) * frameAspect;
  const want = sel ? spaceOf(rects[cell]!) : 1;
  const view = sel ? cellBox(sel, want) : undefined;
  const room = sel ? Math.max(0, sel.sourceSeconds - seconds) : 0;
  /** A video's picture inside its place, cut the way the video will be. */
  const cut = (x: Cell, r: Box): React.CSSProperties => {
    if (box.fit === "whole") return { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" };
    const b = cellBox(x, spaceOf(r));
    return { position: "absolute", left: `${(-b.x / b.w) * 100}%`, top: `${(-b.y / b.h) * 100}%`, width: `${100 / b.w}%`, height: `${100 / b.h}%`, objectFit: "fill" };
  };

  const choices: Choice[] = useMemo(
    () => [
      ...footage.map((a) => ({ ref: `bank:${a.id}`, name: a.name, seconds: a.facts.seconds, thumb: bank.thumb(a.id), video: bank.video(a.id), wide: a.facts.width >= a.facts.height, subject: a.subject, kind: a.kind, description: a.description, words: `${a.subject} ${a.tags.join(" ")} ${a.kind} ${a.description}` })),
      ...older.map((c) => ({ ref: `${game.footagePublic}/${c.file}`, name: c.title || stem(c.file), seconds: c.facts.seconds, thumb: thumbOf(api, c), wide: c.facts.width >= c.facts.height, kind: "on this Mac", description: c.note, words: c.note ?? "" })),
    ],
    [footage, older, api, game.footagePublic],
  );
  const shown = useMemo(() => {
    if (!q.trim()) return choices;
    return choices
      .map((c) => ({ c, score: fuzzyScore(q, prepare([[c.name, 4], [c.words, 2]])) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((s) => s.c);
  }, [choices, q]);
  /** Where a piece of footage already is in this container (places, 1 first). */
  const placesOf = (ref: string) => box.cells.flatMap((x, i) => (x.src === ref ? [i + 1] : []));

  // Escape closes it; ⌘Z undoes. (The editor's own keys are off while it's open.)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (covered) return;
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" && (el as HTMLInputElement).type === "text";
      if (e.key === "Escape") onClose();
      else if ((e.metaKey || e.ctrlKey) && e.key === "z" && !typing) {
        e.preventDefault();
        onUndo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [covered, onClose, onUndo]);

  /** Footage (a card from the right, or a row from the library behind) held over the frame: it can be dropped in. */
  const over = (e: React.DragEvent) => {
    if (locked || dragPayload.current?.kind !== "footage") return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const dropOn = (i: number) => (e: React.DragEvent) => {
    const p = dragPayload.current;
    if (locked || p?.kind !== "footage") return;
    e.preventDefault();
    e.stopPropagation();
    dragPayload.current = null;
    if (i < MAX_CELLS) onPut(i, p.file);
  };
  const put = (ref: string) => {
    if (locked || (sel && sel.src === ref)) return;
    onPut(Math.min(cell, n), ref);
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal box" onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ flexWrap: "nowrap" }}>
          <div className="row" style={{ gap: 14, alignItems: "baseline", minWidth: 0 }}>
            <h2>Container</h2>
            <span className="small muted">
              {n ? `${n} video${n === 1 ? "" : "s"} at once` : "Nothing in it yet"} · {fmtSeconds(seconds)} long · at {fmtSeconds(clip.at)} on V{track + 1}
              {n && shortest ? ` · it can run to ${fmtSeconds(most)}, where ${footageName(game, shortest.src, names)} ends` : " · up to four videos share the frame equally and all play for as long as the container is"}
            </span>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
            <button className="ghost small" disabled={locked || !canUndo} onClick={onUndo} title="⌘Z">
              Undo
            </button>
            <button className="small" onClick={onClose} title="Esc. Everything is already saved.">
              Done
            </button>
          </div>
        </div>

        <div className="box-cols">
          {/* ── the frame, and what's picked in it ── */}
          <div className="box-left">
            <div className="box-frame">
              <div className="cmap big" style={{ aspectRatio: String(frameAspect), width: `min(100%, calc(44vh * ${frameAspect.toFixed(4)}))` }} onDragOver={over} onDrop={dropOn(n)}>
                {box.cells.map((x, i) => {
                  const r = rects[i]!;
                  return (
                    <button
                      key={i}
                      className={`ccell${cell === i ? " on" : ""}`}
                      disabled={locked}
                      style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                      title={`${i + 1}: ${footageName(game, x.src, names)}, from ${fmtSeconds(cellStart(clip, x))} of it${x.muted ? " · silent" : " · heard"}. Click to pick it, then click other footage on the right to put that here instead.`}
                      onClick={() => onCell(i)}
                      onDragOver={over}
                      onDrop={dropOn(i)}
                    >
                      <img src={still(x)} alt="" draggable={false} style={cut(x, r)} />
                      <span className="cnum">{i + 1}</span>
                      <span className="cname">{footageName(game, x.src, names)}</span>
                      {x.muted ? null : <span className="chear">🔊</span>}
                    </button>
                  );
                })}
                {n ? null : <div className="cnone">Nothing in it yet. Click footage on the right to put it in.</div>}
              </div>
            </div>
            <div className="row" style={{ gap: 6, justifyContent: "center" }}>
              {box.cells.map((x, i) => (
                <button key={i} className={`small ${cell === i ? "" : "ghost"}`} disabled={locked} onClick={() => onCell(i)} title={footageName(game, x.src, names)}>
                  Video {i + 1}
                </button>
              ))}
              {n < MAX_CELLS ? (
                <button className={`small ${adding ? "" : "ghost"}`} disabled={locked} onClick={() => onCell(n)} title="Another video in the container: pick this, then click its footage on the right.">
                  + Add a video
                </button>
              ) : (
                <span className="small muted">Full: four videos.</span>
              )}
            </div>

            <div className="box-under">
              {/* the picked video */}
              <div className="csel">
                {sel && view ? (
                  <>
                    <div className="box-head">
                      Video {cell + 1} <span className="muted">· {footageName(game, sel.src, names)}</span>
                    </div>
                    <div className="field">
                      <label title="Which moment of this video the container opens on. Sliding it moves this video only; the others stay where they are.">
                        Starts from · {fmtSeconds(cellStart(clip, sel))} <span className="muted">of {fmtSeconds(sel.sourceSeconds)}</span>
                      </label>
                      <input type="range" min={0} max={Math.max(0.1, room)} step={0.1} value={Math.min(room, cellStart(clip, sel))} disabled={locked || room < 0.1} onPointerDown={onCheckpoint} onChange={(e) => onSlip(cell, Number(e.target.value))} />
                      {room < 0.1 ? <div className="hint">The container uses all of this video. Shorten the container to choose which part of it plays.</div> : null}
                    </div>
                    {box.fit === "whole" ? null : (
                      <div className="field">
                        <label title="Drag the window to move it; turn the scroll wheel over it to zoom. It's the same for every shape and layout.">
                          What its space shows {sel.focus ? "" : <span className="muted">(not set: the middle)</span>}
                        </label>
                        <Framer img={still(sel)} aspect={sel.aspect} box={view} set={Boolean(sel.focus)} want={want} disabled={locked} onStart={onCheckpoint} onChange={(b) => onPatchCell(cell, { focus: focusOf(sel, b, want) }, false)} />
                        <div className="row" style={{ gap: 8 }}>
                          <span className="small muted">zoom</span>
                          <input
                            type="range"
                            min={1}
                            max={4}
                            step={0.05}
                            value={sel.focus?.zoom ?? 1}
                            disabled={locked}
                            style={{ flex: 1 }}
                            onPointerDown={onCheckpoint}
                            onChange={(e) => onPatchCell(cell, { focus: { x: sel.focus?.x ?? view.x + view.w / 2, y: sel.focus?.y ?? view.y + view.h / 2, zoom: Number(e.target.value) } }, false)}
                          />
                          {sel.focus ? (
                            <button className="small ghost" disabled={locked} onClick={() => onPatchCell(cell, { focus: undefined })}>
                              Reset
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )}
                    <div className="row">
                      <div className="field inline">
                        <input id="cell-muted" type="checkbox" checked={Boolean(sel.muted)} disabled={locked} onChange={(e) => onPatchCell(cell, { muted: e.target.checked || undefined })} />
                        <label htmlFor="cell-muted">Silence this video</label>
                      </div>
                      {!sel.muted ? (
                        <div className="field" style={{ flex: 1, minWidth: 140 }}>
                          <label>Its sound · {Math.round((sel.volume ?? 1) * 100)}%</label>
                          <input type="range" min={0} max={1.5} step={0.05} value={sel.volume ?? 1} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onPatchCell(cell, { volume: Number(e.target.value) }, false)} />
                        </div>
                      ) : null}
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {n > 1 ? (
                        <>
                          <button className="small ghost" disabled={locked || cell === 0} onClick={() => onSwap(cell, cell - 1)} title="Swap places with the video before it">
                            ‹ Earlier
                          </button>
                          <button className="small ghost" disabled={locked || cell === n - 1} onClick={() => onSwap(cell, cell + 1)} title="Swap places with the video after it">
                            Later ›
                          </button>
                        </>
                      ) : null}
                      <div className="grow" />
                      <button className="link small" disabled={locked} onClick={() => onRemove(cell)} title="Out of the container. The rest share the frame.">
                        Take it out
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="box-head">Video {Math.min(n + 1, MAX_CELLS)}</div>
                    <div className="small muted">
                      Click its footage on the right, or drag it onto the frame. {n ? "It goes in silent: turn its sound on once it's in if it's the one to hear." : "The first one in is the one you hear; the rest go in silent."}
                    </div>
                  </>
                )}
              </div>

              {/* the container itself */}
              <div className="stack">
                <div className="box-head">The container</div>
                {n > 1 ? (
                  <div className="field">
                    <label>How they share the frame</label>
                    <div className="row" style={{ gap: 6 }}>
                      {LAYOUTS.map((l) => (
                        <button key={l.id} className={`small ${(box.layout ?? "auto") === l.id ? "" : "ghost"}`} disabled={locked} onClick={() => onOptions({ layout: l.id === "auto" ? undefined : l.id })} title={l.title}>
                          {l.label}
                        </button>
                      ))}
                    </div>
                    {(box.layout ?? "auto") === "auto" ? (
                      <div className="hint">
                        Auto: {LAYOUT_WORDS[layoutFor(n, "auto", frameAspect)]} for {n} in a {shape} video.
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="field">
                  <label>Each video</label>
                  <div className="row" style={{ gap: 6 }}>
                    <button className={`small ${box.fit === "whole" ? "ghost" : ""}`} disabled={locked} onClick={() => onOptions({ fit: undefined })} title="Each video is cut to fill its space edge to edge (set what it looks at per video)">
                      Fills its space
                    </button>
                    <button className={`small ${box.fit === "whole" ? "" : "ghost"}`} disabled={locked} onClick={() => onOptions({ fit: "whole" })} title="Each video shows all of its picture, as big as its space takes, with bars where the shapes differ">
                      Shows all of its picture
                    </button>
                  </div>
                </div>
                {n > 1 ? (
                  <div className="field">
                    <label>Gap between them · {(gap * 100).toFixed(1)}%</label>
                    <input type="range" min={0} max={0.04} step={0.002} value={gap} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onOptions({ gap: Number(e.target.value) }, false)} />
                  </div>
                ) : null}
                <div className="row">
                  <div className="field inline">
                    <input id="box-muted" type="checkbox" checked={Boolean(clip.muted)} disabled={locked} onChange={(e) => onPatch({ muted: e.target.checked || undefined })} />
                    <label htmlFor="box-muted">Silence the whole container</label>
                  </div>
                  {!clip.muted ? (
                    <div className="field" style={{ flex: 1, minWidth: 140 }}>
                      <label>Its sound · {Math.round((clip.volume ?? 1) * 100)}%</label>
                      <input type="range" min={0} max={1.5} step={0.05} value={clip.volume ?? 1} disabled={locked} onPointerDown={onCheckpoint} onChange={(e) => onPatch({ volume: Number(e.target.value) }, false)} />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {/* ── the footage to put in it ── */}
          <div className="box-right">
            <div className="box-head">{sel ? `Video ${cell + 1}: click other footage to put it here instead` : adding ? `Video ${n + 1}: click its footage` : "Footage"}</div>
            <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
              <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="This edit's footage: a name, a tag…" style={{ flex: 1 }} />
              <button className="small ghost" style={{ whiteSpace: "nowrap" }} disabled={locked} onClick={onFind} title="The whole footage bank. What you add there shows up here.">
                Find more footage…
              </button>
            </div>
            <div className="modal-body">
              {shown.length === 0 ? (
                <div className="panel muted">{choices.length ? "None of this edit's footage matches that." : "This edit has no footage yet. Find more footage… looks through the bank."}</div>
              ) : (
                <div className="grid box-grid">
                  {shown.map((c) => {
                    const places = placesOf(c.ref);
                    const here = Boolean(sel && sel.src === c.ref);
                    return (
                      <div
                        className={`card pick${here ? " on" : ""}${locked ? " have" : ""}`}
                        key={c.ref}
                        draggable={!locked}
                        onDragStart={(e) => {
                          dragPayload.current = { kind: "footage", file: c.ref, seconds: c.seconds };
                          e.dataTransfer.effectAllowed = "copy";
                          e.dataTransfer.setData("text/plain", c.name);
                        }}
                        onDragEnd={() => (dragPayload.current = null)}
                        onClick={() => put(c.ref)}
                        onMouseEnter={() => setHover(c.ref)}
                        onMouseLeave={() => setHover((h) => (h === c.ref ? null : h))}
                        title={here ? `This is video ${cell + 1}.` : sel ? `Click to put it in as video ${cell + 1}, instead of ${footageName(game, sel.src, names)}. Or drag it onto a place in the frame.` : `Click to put it in as video ${Math.min(n + 1, MAX_CELLS)}. Or drag it onto the frame.`}
                      >
                        <div className={`thumb${c.wide ? " wide" : ""}`} style={{ position: "relative" }}>
                          {hover === c.ref && c.video ? <video src={c.video} autoPlay muted loop playsInline poster={c.thumb} /> : <img src={c.thumb} alt="" loading="lazy" draggable={false} />}
                          <span className="bank-len">{clock(c.seconds)}</span>
                          {places.length ? <span className="find-tick">{places.join(" ")}</span> : null}
                        </div>
                        <div className="body">
                          <div className="title" title={c.name}>
                            {c.name}
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            {c.subject ? <span className="badge">{c.subject}</span> : null}
                            {places.length ? <span className="badge ok">video {places.join(", ")}</span> : null}
                            {c.kind ? <span className="small muted">{c.kind}</span> : null}
                          </div>
                          {c.description ? <div className="small muted bank-desc">{c.description}</div> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
