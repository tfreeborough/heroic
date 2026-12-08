/**
 * A text box or a picture, moved and resized where it shows: in the
 * preview (docs/design/desk-sequence-editor.md § Text boxes and pictures).
 *
 * The preview draws each graphic marked `data-graphic="<clip id>"` inside a
 * layer marked `data-graphics` (bits-promos/src/graphics.tsx). This reads
 * those off the page: press on one and it's picked and follows the pointer
 * (its middle catching on the frame's middle, ⌥ to stop that); the picked
 * one wears an outline with a handle on each corner, and dragging a corner
 * makes it bigger or smaller about its middle. Nothing here is in the
 * render: it's drawn over the player, not in it.
 */
import { useEffect, useRef, useState } from "react";
import type * as React from "react";
import { type Graphic, type Sequence, findClip } from "@heroic/voiceover";

type Rect = { x: number; y: number; w: number; h: number };
/** How near the frame's middle (as a fraction of the frame) a graphic's middle catches on it. */
const CATCH = 0.012;

export const GraphicHandles: React.FC<{
  /** The element the player sits in: presses on it are read, and the outline is laid over it. */
  host: React.RefObject<HTMLDivElement | null>;
  seq: Sequence;
  /** The picked graphic's clip, if one is picked alone. */
  selected: string | undefined;
  locked: boolean;
  onPick: (id: string) => void;
  /** Before a drag: everything it does undoes as one. */
  onCheckpoint: () => void;
  onPatch: (id: string, patch: Partial<Graphic>) => void;
}> = ({ host, seq, selected, locked, onPick, onCheckpoint, onPatch }) => {
  const [rect, setRect] = useState<Rect | null>(null);
  const [guide, setGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const live = useRef({ seq, selected, locked, onPick, onCheckpoint, onPatch });
  live.current = { seq, selected, locked, onPick, onCheckpoint, onPatch };
  /** A press on a graphic has just been handled: the click that follows mustn't play or pause the preview. */
  const swallow = useRef(false);

  // The picked one's outline follows it (it moves with every edit, the preview's size, the shape, and it's only there while it shows).
  useEffect(() => {
    if (!selected) return setRect(null);
    let raf = 0;
    const tick = () => {
      const h = host.current;
      const el = h?.querySelector<HTMLElement>(`[data-graphic="${selected}"]`);
      if (h && el) {
        const a = h.getBoundingClientRect();
        const b = el.getBoundingClientRect();
        const next = { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height };
        setRect((p) => (p && Math.abs(p.x - next.x) < 0.5 && Math.abs(p.y - next.y) < 0.5 && Math.abs(p.w - next.w) < 0.5 && Math.abs(p.h - next.h) < 0.5 ? p : next));
      } else setRect((p) => (p ? null : p));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [selected, host]);

  /** Follow the pointer until it's let go. The click that ends it (wherever it lands) isn't a click on the preview. */
  const track = (move: (e: MouseEvent) => void) => {
    swallow.current = true;
    const up = () => {
      removeEventListener("mousemove", move);
      removeEventListener("mouseup", up);
      setGuide({ x: false, y: false });
      // The click comes straight after the mouse-up, if it comes at all (let go outside the preview, it doesn't).
      setTimeout(() => (swallow.current = false), 0);
    };
    addEventListener("mousemove", move);
    addEventListener("mouseup", up);
  };

  // A press on a graphic in the preview: pick it, and drag it about.
  useEffect(() => {
    const h = host.current;
    if (!h) return;
    const down = (e: MouseEvent) => {
      const now = live.current;
      if (e.button !== 0 || now.locked || (e.target as HTMLElement).closest(".gfx-handle")) return;
      // The topmost graphic under the pointer (the last drawn).
      const under = [...h.querySelectorAll<HTMLElement>("[data-graphic]")].filter((el) => {
        const r = el.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      });
      const el = under[under.length - 1];
      const id = el?.dataset.graphic;
      const g = id ? findClip(now.seq, id)?.clip.graphic : undefined;
      const frame = h.querySelector<HTMLElement>("[data-graphics]")?.getBoundingClientRect();
      if (!id || !g || !frame?.width) return;
      e.preventDefault();
      if (now.selected !== id) now.onPick(id);
      const from = { x: e.clientX, y: e.clientY };
      let moved = false;
      track((m) => {
        if (!moved && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 3) return;
        if (!moved) live.current.onCheckpoint();
        moved = true;
        let x = g.x + (m.clientX - from.x) / frame.width;
        let y = g.y + (m.clientY - from.y) / frame.height;
        const cx = !m.altKey && Math.abs(x - 0.5) < CATCH;
        const cy = !m.altKey && Math.abs(y - 0.5) < CATCH;
        if (cx) x = 0.5;
        if (cy) y = 0.5;
        setGuide({ x: cx, y: cy });
        live.current.onPatch(id, { x, y });
      });
    };
    const click = (e: MouseEvent) => {
      if (!swallow.current) return;
      swallow.current = false;
      e.stopPropagation();
    };
    h.addEventListener("mousedown", down, true);
    h.addEventListener("click", click, true);
    return () => {
      h.removeEventListener("mousedown", down, true);
      h.removeEventListener("click", click, true);
    };
  }, [host]);

  /** A corner dragged: bigger or smaller about its middle, by how far the pointer is from it. */
  const onCorner = (e: React.MouseEvent) => {
    const now = live.current;
    const g = now.selected ? findClip(now.seq, now.selected)?.clip.graphic : undefined;
    const h = host.current;
    if (e.button !== 0 || now.locked || !g || !rect || !h) return;
    e.preventDefault();
    e.stopPropagation();
    const id = now.selected!;
    const a = h.getBoundingClientRect();
    const mid = { x: a.left + rect.x + rect.w / 2, y: a.top + rect.y + rect.h / 2 };
    const d0 = Math.max(4, Math.hypot(e.clientX - mid.x, e.clientY - mid.y));
    now.onCheckpoint();
    track((m) => live.current.onPatch(id, { size: g.size * (Math.max(4, Math.hypot(m.clientX - mid.x, m.clientY - mid.y)) / d0) }));
  };

  if (!selected || !rect || locked) return null;
  const corners: [string, React.CSSProperties][] = [
    ["nw", { left: -6, top: -6, cursor: "nwse-resize" }],
    ["ne", { right: -6, top: -6, cursor: "nesw-resize" }],
    ["sw", { left: -6, bottom: -6, cursor: "nesw-resize" }],
    ["se", { right: -6, bottom: -6, cursor: "nwse-resize" }],
  ];
  return (
    <>
      {guide.x ? <div className="gfx-guide v" /> : null}
      {guide.y ? <div className="gfx-guide h" /> : null}
      <div className="gfx-outline" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
        {corners.map(([k, style]) => (
          <div key={k} className="gfx-handle" style={style} onMouseDown={onCorner} title="Drag to make it bigger or smaller" />
        ))}
      </div>
    </>
  );
};
