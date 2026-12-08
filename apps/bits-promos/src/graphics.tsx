/**
 * An edit's GRAPHICS, drawn: the text boxes and pictures on its video
 * tracks (docs/design/desk-sequence-editor.md § Text boxes and pictures).
 * Each shows for as long as its clip runs, where its own `x`/`y` put its
 * middle, fading in and out. They aren't footage: every one is drawn over
 * every track's picture, a higher track's over a lower one's.
 *
 * A text box is set exactly as typed (a new line is a new line; nothing
 * wraps), its type a fraction of the frame's width, so words that fit
 * across one shape fit across them all. A picture is as wide as its `size`
 * says and keeps its own shape.
 *
 * Each is marked `data-graphic="<clip id>"`, and the layer
 * `data-graphics`, so the Desk's preview can find one on screen to put
 * its handles round.
 */
import type * as React from "react";
import { AbsoluteFill, Img, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { type Clip, GRAPHIC_COLOR, GRAPHIC_FADE, GRAPHIC_PLATE, type Graphic, type Playable, graphicClips, sortClips } from "@heroic/voiceover";
import { mediaSrc } from "@heroic/voiceover/remotion";
import { CINZEL, SANS } from "./brand";
import { useFormat } from "./components";
import { GLYPH_FAMILY } from "./glyphs";

const ends = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const FONTS: Record<NonNullable<Graphic["font"]>, { family: string; weight: number; spacing: string }> = {
  sans: { family: SANS, weight: 800, spacing: "-0.01em" },
  display: { family: `${CINZEL}, serif`, weight: 700, spacing: "0.02em" },
  mono: { family: GLYPH_FAMILY, weight: 700, spacing: "0" },
};
const hex = (c: string | undefined, fallback: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : fallback);
/** A dark edge round every letter, as a ring of shadows (a text stroke eats into thin type). */
const outline = (px: number): string => {
  const r = Math.max(1, px);
  const ring = Array.from({ length: 16 }, (_, i) => `${(Math.cos((i / 16) * Math.PI * 2) * r).toFixed(2)}px ${(Math.sin((i / 16) * Math.PI * 2) * r).toFixed(2)}px 0 #000`);
  return [...ring, `0 ${(r * 1.5).toFixed(2)}px ${(r * 3).toFixed(2)}px rgba(0,0,0,0.55)`].join(", ");
};

/** Inside its own Sequence: `useCurrentFrame` counts from the clip's start. */
const OneGraphic: React.FC<{ clip: Clip & { graphic: Graphic }; frames: number }> = ({ clip, frames }) => {
  const local = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { width } = useFormat();
  const g = clip.graphic;
  const fade = Math.min(Math.round((g.fade ?? GRAPHIC_FADE) * fps), Math.floor(frames / 2));
  const k = fade > 0 ? Math.min(interpolate(local, [0, fade], [0, 1], ends), interpolate(local, [frames - fade, frames], [1, 0], ends)) : 1;
  const place: React.CSSProperties = { position: "absolute", left: `${g.x * 100}%`, top: `${g.y * 100}%`, transform: "translate(-50%, -50%)", opacity: k * Math.max(0, Math.min(1, g.opacity ?? 1)) };
  if (g.kind === "image") {
    const w = g.size * width;
    return <Img data-graphic={clip.id} src={mediaSrc(clip.src)} style={{ ...place, width: w, height: w / clip.aspect, maxWidth: "none", objectFit: "fill", borderRadius: `${Math.max(0, Math.min(0.5, g.round ?? 0)) * 100}%` }} />;
  }
  const size = g.size * width;
  const font = FONTS[g.font ?? "sans"] ?? FONTS.sans;
  const look = g.look ?? "shadow";
  return (
    <div
      data-graphic={clip.id}
      style={{
        ...place,
        whiteSpace: "pre",
        textAlign: g.align ?? "center",
        fontFamily: font.family,
        fontWeight: font.weight,
        letterSpacing: font.spacing,
        fontSize: size,
        lineHeight: 1.18,
        color: hex(g.color, GRAPHIC_COLOR),
        ...(look === "shadow" ? { textShadow: `0 ${(size * 0.04).toFixed(2)}px ${(size * 0.22).toFixed(2)}px rgba(0,0,0,0.75), 0 0 ${(size * 0.06).toFixed(2)}px rgba(0,0,0,0.6)` } : {}),
        ...(look === "outline" ? { textShadow: outline(size * 0.055) } : {}),
        ...(look === "plate" ? { backgroundColor: hex(g.plate, GRAPHIC_PLATE), padding: `${(size * 0.22).toFixed(2)}px ${(size * 0.42).toFixed(2)}px`, borderRadius: size * 0.18 } : {}),
      }}
    >
      {/* An empty line still takes its height. */}
      {(g.text ?? "").split("\n").map((line, i) => (
        <div key={i}>{line || " "}</div>
      ))}
    </div>
  );
};

/** Every text box and picture of the sequence, bottom track first, each in its own Sequence so it only exists while it shows. `offset` = the sequence frame at this layer's frame zero. */
export const GraphicClips: React.FC<{ seq: Playable; offset: number }> = ({ seq, offset }) => {
  const { fps, durationInFrames } = useVideoConfig();
  const all = seq.video.flatMap((t) => sortClips(graphicClips(t.clips)));
  if (!all.length) return null;
  return (
    <AbsoluteFill data-graphics="" style={{ pointerEvents: "none", overflow: "hidden" }}>
      {all.map((c) => {
        const from = Math.round(c.at * fps) - offset;
        const frames = Math.max(1, Math.round((c.end - c.start) * fps));
        if (from + frames <= 0 || from >= durationInFrames) return null;
        return (
          <Sequence key={c.id} from={from} durationInFrames={frames} layout="none">
            <OneGraphic clip={c} frames={frames} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
