/**
 * "How the 3D ASCII scenes are made": an image slideshow for social posts.
 * Every glyph shot comes off the real build layer, so a slide can't drift
 * from what the videos do. The copy stays at the level of the idea on
 * purpose: nothing here names a tool, a setting, or how a picture is made.
 * Render with `bun scripts/render-howto.ts`.
 */
import { BEATS_GLOW, BEATS_LOOK, type Ink, type Look, PALETTES, RAMP, inkFromImage, sampleGrid } from "@heroic/ascii-build";
import { BuildLayer, type MoveKind } from "@heroic/ascii-build/remotion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AbsoluteFill, Img, Sequence, continueRender, delayRender, staticFile } from "remotion";
import { z } from "zod";
import { GLYPH_FAMILY } from "../../glyphs";

/** `picW` by `picH` is the picture's area, from the top left. `side` puts the words to its right instead of under it. */
export const HOWTO_FORMATS = {
  portrait: { width: 1080, height: 1350, picW: 1080, picH: 860, side: false },
  story: { width: 1080, height: 1920, picW: 1080, picH: 1120, side: false },
  desktop: { width: 1920, height: 1080, picW: 1160, picH: 1080, side: true },
} as const;
export const HOWTO_SLIDES = ["cover", "flat", "depth", "brightness", "grid", "shades", "characters", "edges", "shrink", "rain", "move", "close"] as const;

export const howtoSchema = z.object({
  slide: z.enum(HOWTO_SLIDES),
  format: z.enum(["portrait", "story", "desktop"]),
  src: z.string(),
  depth: z.string(),
  seed: z.number(),
  /** The two moments of the camera slide. */
  from: z.number(),
  to: z.number(),
  rainAt: z.number(),
  closeAt: z.number(),
  /** Measured on the two frames: where the near and far landmarks start and end, px on the 1080 wide shot. */
  nearFrom: z.number(),
  nearTo: z.number(),
  farFrom: z.number(),
  farTo: z.number(),
});
type Props = z.infer<typeof howtoSchema>;

const FPS = 30;
const CARD_SECONDS = 24;
const WIDE_COLS = 240;
/** Every glyph has landed, and the glow under them hasn't started. */
const BUILT = 8.2;
const PAN: MoveKind[] = ["pan"];
/** A little more than a video's move, so the slide reads at a glance. */
const MOVE_SIZE = 0.2;
const pal = PALETTES.matrix;
const GREEN = `rgb(${pal.ink.join(",")})`;
const ASPECT = 1536 / 1024;

type Box = { x: number; y: number; w: number; h: number };
type Layout = (typeof HOWTO_FORMATS)[keyof typeof HOWTO_FORMATS];

/** The picture's box: `h` tall, cropped by the frame's sides, slid to keep both the canister and the doorway in. */
const boxFor = (h: number, width: number): Box => {
  const w = Math.round(h * ASPECT);
  return { x: Math.round((width - w) * 0.5), y: 0, w, h };
};

/** A real glyph frame, `t` seconds into the card. */
const Glyphs: React.FC<{ p: Props; box: Box; t: number; moving?: boolean; cols?: number }> = ({ p, box, t, moving = false, cols }) => {
  const look = { ...BEATS_LOOK, cols: cols ?? Math.round(box.w / 5.4) };
  return (
    <Sequence from={-Math.round(t * FPS)} layout="none">
      <BuildLayer cards={[{ id: "howto", src: p.src, depth: p.depth, seed: p.seed, at: 0, seconds: CARD_SECONDS }]} palette={pal} family={GLYPH_FAMILY} look={look} box={box} glow={BEATS_GLOW} motion={moving ? MOVE_SIZE : 0} moves={moving ? PAN : undefined} />
    </Sequence>
  );
};

const Still: React.FC<{ src: string; box: Box }> = ({ src, box }) => (
  <Img src={staticFile(src)} style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h }} />
);

/** The picture's real ink, as the engine reads it. */
const useInk = (src: string): Ink | null => {
  const [ink, setInk] = useState<Ink | null>(null);
  useEffect(() => {
    const handle = delayRender(`howto ink ${src}`);
    const img = new Image();
    img.onload = () => { setInk(inkFromImage(img, "light", 1536, "auto")); continueRender(handle); };
    img.src = staticFile(src);
  }, [src]);
  return ink;
};

/** Cells across the picture on the demo slides: far coarser than a real video, so each step can be seen. */
const DEMO_COLS = 66;
const EDGE_COLS = 130;
const SHADES = BEATS_LOOK.levels;

type Stage = "brightness" | "cells" | "shades" | "characters";

/** The engine's own conversion, stopped at a stage. The cells come straight from sampleGrid. */
const Demo: React.FC<{ ink: Ink | null; box: Box; w: number; h: number; stage: Stage; cols?: number; look?: Partial<Look>; y0?: number }> = ({ ink, box, w, h, stage, cols = DEMO_COLS, look, y0 = 0 }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g || !ink) return;
    g.fillStyle = pal.bg;
    g.fillRect(0, 0, w, h);
    if (stage === "brightness") {
      const c = new OffscreenCanvas(ink.w, ink.h), x = c.getContext("2d")!, d = x.createImageData(ink.w, ink.h);
      for (let p = 0; p < ink.w * ink.h; p++) { const v = ink.data[p]! * 255; d.data[p * 4] = d.data[p * 4 + 1] = d.data[p * 4 + 2] = v; d.data[p * 4 + 3] = 255; }
      x.putImageData(d, 0, 0);
      g.drawImage(c, box.x, box.y, box.w, box.h);
      return;
    }
    const cw = box.w / cols, ch = cw / 0.6, rows = Math.floor(box.h / ch);
    const tone = new Float32Array(cols * rows);
    const stepped = sampleGrid(ink, cols, rows, { ...BEATS_LOOK, cols, edge: "hard", ...look }, tone);
    g.textBaseline = "top";
    g.font = `700 ${ch * 0.92}px ${GLYPH_FAMILY}`;
    for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
      const v = stepped[gy * cols + gx]!, x = box.x + gx * cw, y = box.y + gy * ch - y0;
      if (stage === "characters") {
        if (v <= 0) continue;
        g.globalAlpha = 0.35 + 0.65 * v;
        g.fillStyle = GREEN;
        g.fillText(RAMP[Math.max(1, Math.round(v * (RAMP.length - 1)))]!, x, y);
        g.globalAlpha = 1;
        continue;
      }
      const shade = Math.round((stage === "cells" ? tone[gy * cols + gx]! : v) * 255);
      g.fillStyle = `rgb(${shade},${shade},${shade})`;
      g.fillRect(x, y, cw - 1.5, ch - 1.5);
    }
  }, [ink, box.x, box.y, box.w, box.h, w, h, stage, cols, look, y0]);
  return <canvas ref={canvas} width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }} />;
};

/** Which character each shade becomes, as the engine picks it. */
const Legend: React.FC = () => (
  <div style={{ position: "absolute", left: 36, top: 36, display: "flex", gap: 12, background: pal.bg, padding: 14, outline: `3px solid ${GREEN}`, fontFamily: GLYPH_FAMILY }}>
    {Array.from({ length: SHADES - 1 }, (_, i) => (i + 1) / (SHADES - 1)).map((v) => (
      <div key={v} style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ width: 44, height: 44, background: `rgb(${v * 255},${v * 255},${v * 255})` }} />
        <div style={{ color: GREEN, fontSize: 40, fontWeight: 800, width: 28, textAlign: "center" }}>{RAMP[Math.round(v * (RAMP.length - 1))]}</div>
      </div>
    ))}
  </div>
);

/** What snapping does: the smooth run of greys over the same run in steps. */
const ShadeBar: React.FC = () => (
  <div style={{ position: "absolute", left: 36, top: 36, width: 520, background: pal.bg, padding: 14, outline: `3px solid ${GREEN}` }}>
    <div style={{ height: 52, background: "linear-gradient(to right, #000, #fff)" }} />
    <div style={{ display: "flex", marginTop: 10 }}>
      {Array.from({ length: SHADES }, (_, i) => (i / (SHADES - 1)) * 255).map((v) => <div key={v} style={{ flex: 1, height: 52, background: `rgb(${v},${v},${v})` }} />)}
    </div>
  </div>
);

/** Fades a picture into the slide's black where the words start. */
const Fade: React.FC<{ f: Layout }> = ({ f }) =>
  f.side ? (
    <div style={{ position: "absolute", top: 0, bottom: 0, left: f.picW - 220, width: 220, background: `linear-gradient(to right, transparent, ${pal.bg})` }} />
  ) : (
    <div style={{ position: "absolute", left: 0, right: 0, top: f.picH - 220, height: 220, background: `linear-gradient(to bottom, transparent, ${pal.bg})` }} />
  );

const Words: React.FC<{ f: Layout; step?: number; head: string; body: string; size?: number; lift?: number; foot?: string }> = ({ f, step, head, body, size = 62, lift = 0, foot }) => {
  const scale = f.side ? 0.76 : 1;
  const place: React.CSSProperties = f.side ? { left: f.picW + 56, right: 64, top: 0, bottom: 0, display: "flex", flexDirection: "column", justifyContent: "center" } : { left: 64, right: 64, top: f.picH + 24 - lift };
  return (
    <div style={{ position: "absolute", ...place, fontFamily: GLYPH_FAMILY }}>
      {step ? <div style={{ color: `rgb(${pal.trail.join(",")})`, fontSize: 30, fontWeight: 700, marginBottom: 22 }}>step {step}</div> : null}
      <div style={{ color: pal.head, fontSize: Math.round(size * scale), fontWeight: 800, lineHeight: 1.14, letterSpacing: -1, whiteSpace: f.side ? "normal" : "pre-line", textWrap: "balance" }}>{f.side ? head.replace(/\n/g, " ") : head}</div>
      <div style={{ color: GREEN, fontSize: f.side ? 32 : 37, fontWeight: 400, lineHeight: 1.36, marginTop: 28, opacity: 0.92 }}>{body}</div>
      {foot ? <div style={{ color: pal.head, fontSize: 32, fontWeight: 700, marginTop: 32 }}>{foot}</div> : null}
    </div>
  );
};

/** Where the brightness readouts sit: a lit bit of the doorway and a shadow on the shelves. */
const LIT = [0.525, 0.3] as const, DIM = [0.25, 0.42] as const;
const valueAt = (ink: Ink, fx: number, fy: number) => ink.data[Math.floor(fy * ink.h) * ink.w + Math.floor(fx * ink.w)]!.toFixed(2);
/** The engine's edge treatment, as the look sets it. */
const FRAYED: Partial<Look> = { edge: BEATS_LOOK.edge };

const Tag: React.FC<{ x: number; y: number; children: string }> = ({ x, y, children }) => (
  <div style={{ position: "absolute", left: x, top: y, transform: "translate(-50%, -50%)", fontFamily: GLYPH_FAMILY, fontSize: 34, fontWeight: 800, color: "#020603", background: GREEN, padding: "6px 18px", whiteSpace: "nowrap" }}>{children}</div>
);

/** The same glyph grid blown up in a square, so you can read the characters. `fx`,`fy` is the point of the picture it looks at. */
const Loupe: React.FC<{ p: Props; box: Box; x: number; y: number; size: number; zoom: number; fx: number; fy: number }> = ({ p, box, x, y, size, zoom, fx, fy }) => {
  const big = { x: size / 2 - fx * box.w * zoom, y: size / 2 - fy * box.h * zoom, w: box.w * zoom, h: box.h * zoom };
  return (
    <div style={{ position: "absolute", left: x, top: y, width: size, height: size, overflow: "hidden", background: pal.bg, outline: `4px solid ${GREEN}` }}>
      <Glyphs p={p} box={big} t={BUILT} cols={Math.round(box.w / 5.4)} />
    </div>
  );
};

/** Keeps a picture above the words (falling rain runs past its box). */
const Clip: React.FC<{ f: Layout; children: React.ReactNode }> = ({ f, children }) => (
  <div style={{ position: "absolute", left: 0, top: 0, width: f.picW, height: f.picH, overflow: "hidden" }}>{children}</div>
);

/** A slice of a frame, `y0` down from its top, drawn at the slide's `top`. */
const Frame: React.FC<{ w: number; top: number; h: number; y0: number; children: React.ReactNode }> = ({ w, top, h, y0, children }) => (
  <div style={{ position: "absolute", left: 0, width: w, top, height: h, overflow: "hidden" }}>
    <div style={{ position: "absolute", left: 0, right: 0, top: -y0, height: 2000 }}>{children}</div>
  </div>
);

/** Where something started (a line down both frames) and how far it went (an arrow on the lower frame). */
const Guide: React.FC<{ w: number; x: number; to: number; h: number; label: string; left?: boolean }> = ({ w, x, to, h, label, left = false }) => (
  <svg width={w} height={h} style={{ position: "absolute", left: 0, top: 0 }}>
    <line x1={x} y1={0} x2={x} y2={h} stroke="#fff" strokeWidth={2} strokeDasharray="10 8" opacity={0.75} />
    <line x1={to} y1={h / 2 + 3} x2={to} y2={h} stroke={GREEN} strokeWidth={3} />
    <line x1={x} y1={h - 46} x2={to - Math.sign(to - x) * 14} y2={h - 46} stroke={GREEN} strokeWidth={6} />
    <path d={`M ${to} ${h - 46} l ${-Math.sign(to - x) * 22} -14 v 28 z`} fill={GREEN} />
    <rect x={left ? x - label.length * 21 - 34 : to + 10} y={h - 70} width={label.length * 21 + 24} height={48} fill={pal.bg} />
    <text x={left ? x - 22 : to + 22} y={h - 34} fill="#fff" textAnchor={left ? "end" : "start"} style={{ fontFamily: GLYPH_FAMILY, fontSize: 34, fontWeight: 800 }}>{label}</text>
  </svg>
);

export const HowItsMade: React.FC<Props> = (p) => {
  const { picW: width } = HOWTO_FORMATS[p.format];
  const f = HOWTO_FORMATS[p.format];
  const box = boxFor(f.picH, width);
  const at = (fx: number, fy: number) => ({ x: box.x + fx * box.w, y: box.y + fy * box.h });
  const bandH = Math.round((f.picH - 6) / 2);
  const zoom = bandH / 427, wideW = Math.round(1080 * zoom); // The landmarks were measured on a 1080 wide shot, whatever the format.
  const wide = { x: Math.round((width - wideW) / 2), y: 0, w: wideW, h: Math.round(wideW / ASPECT) };
  const mark = (x: number) => Math.round(wide.x + x * zoom);
  const closeW = Math.round(2400 * zoom);
  const close = { x: Math.round(-0.06 * closeW), y: Math.round(56 * zoom), w: closeW, h: Math.round(closeW / ASPECT) };
  const split = Math.round(width * 0.42), spot = at(0.7, 0.43);
  const near = at(0.24, 0.74), far = at(0.66, 0.2), lit = at(LIT[0], LIT[1]), dim = at(DIM[0], DIM[1]);
  const ink = useInk(p.src);
  return (
    <AbsoluteFill style={{ backgroundColor: pal.bg }}>
      {p.slide === "cover" ? (
        <>
          <Clip f={f}><Glyphs p={p} box={box} t={14} /></Clip>
          <Fade f={f} />
          <Words f={f} lift={30} head={"How I make my ASCII\nscenes look 3D"} body="People keep asking how it's done." size={66} />
        </>
      ) : null}
      {p.slide === "flat" ? (
        <>
          <Clip f={f}><Still src={p.src} box={box} /></Clip>
          <Fade f={f} />
          <Words f={f} step={1} head={"It starts as one\nflat picture"} body="A single black and white still. Nothing 3D about it yet." />
        </>
      ) : null}
      {p.slide === "depth" ? (
        <>
          <Clip f={f}><Still src={p.depth} box={box} /></Clip>
          <Tag x={near.x} y={near.y}>near</Tag>
          <Tag x={far.x} y={far.y}>far</Tag>
          <Fade f={f} />
          <Words f={f} step={2} head={"Then I make\na depth map"} body="I run the picture through a depth estimation model, which works out how far away each pixel is. White is close, black is far." />
        </>
      ) : null}
      {p.slide === "brightness" ? (
        <>
          <Clip f={f}><Demo ink={ink} box={box} w={f.picW} h={f.picH} stage="brightness" /></Clip>
          {ink ? <Tag x={lit.x} y={lit.y}>{valueAt(ink, LIT[0], LIT[1])}</Tag> : null}
          {ink ? <Tag x={dim.x} y={dim.y}>{valueAt(ink, DIM[0], DIM[1])}</Tag> : null}
          <Fade f={f} />
          <Words f={f} step={3} head={"Turn every pixel\ninto a number"} body="ASCII only cares about brightness, so each pixel becomes a value from 0 for black to 1 for the brightest point." />
        </>
      ) : null}
      {p.slide === "grid" ? (
        <>
          <Clip f={f}><Demo ink={ink} box={box} w={f.picW} h={f.picH} stage="cells" /></Clip>
          <Tag x={width / 2} y={56}>cells shown much bigger than real</Tag>
          <Fade f={f} />
          <Words f={f} step={4} head={"Chop the picture\ninto a grid"} body="Each cell will hold one character, so cells are taller than they are wide. Everything inside a cell gets averaged into one value." />
        </>
      ) : null}
      {p.slide === "shades" ? (
        <>
          <Clip f={f}><Demo ink={ink} box={box} w={f.picW} h={f.picH} stage="shades" /></Clip>
          <ShadeBar />
          <Fade f={f} />
          <Words f={f} step={5} head={"Snap each cell to\na few shades"} body="Fewer shades give you harder shapes, and that's most of the retro terminal feel." />
        </>
      ) : null}
      {p.slide === "characters" ? (
        <>
          <Clip f={f}><Demo ink={ink} box={box} w={f.picW} h={f.picH} stage="characters" /></Clip>
          <Legend />
          <Fade f={f} />
          <Words f={f} step={6} head={"Swap each shade\nfor a character"} body="Dense characters read as bright and sparse ones read as dark. Black cells stay empty." />
        </>
      ) : null}
      {p.slide === "edges" ? (
        <>
          <Frame w={f.picW} top={0} h={bandH} y0={0}><Demo ink={ink} box={close} w={f.picW} h={bandH} stage="characters" cols={EDGE_COLS} /></Frame>
          <Frame w={f.picW} top={bandH + 6} h={bandH} y0={0}><Demo ink={ink} box={close} w={f.picW} h={bandH} stage="characters" cols={EDGE_COLS} look={FRAYED} /></Frame>
          <Tag x={width - 120} y={bandH - 44}>before</Tag>
          <Tag x={width - 120} y={bandH * 2 - 38}>after</Tag>
          <Words f={f} step={7} head="Fray the edges" body="A hard border makes it look like a picture in a box. So near the edge, cells drop out in a pattern and the scene melts into the black." />
        </>
      ) : null}
      {p.slide === "shrink" ? (
        <>
          <Clip f={f}><Glyphs p={p} box={box} t={BUILT} /></Clip>
          <div style={{ position: "absolute", left: 0, top: 0, width: split, height: f.picH, overflow: "hidden" }}>
            <div style={{ position: "absolute", inset: 0, background: pal.bg }} />
            <Still src={p.src} box={box} />
          </div>
          <div style={{ position: "absolute", left: split - 2, top: 0, width: 4, height: f.picH, background: GREEN }} />
          <svg width={f.picW} height={f.picH} style={{ position: "absolute", left: 0, top: 0 }}>
            <line x1={36 + 384} y1={36 + 384} x2={spot.x - 22} y2={spot.y - 22} stroke={GREEN} strokeWidth={3} />
            <rect x={spot.x - 22} y={spot.y - 22} width={44} height={44} fill="none" stroke={GREEN} strokeWidth={3} />
          </svg>
          <Loupe p={p} box={box} x={36} y={36} size={384} zoom={4} fx={0.7} fy={0.43} />
          <Fade f={f} />
          <Words f={f} step={8} head={"Then shrink the\ngrid right down"} body="Same steps, far more characters. From a distance it's a picture, and up close it's just text." />
        </>
      ) : null}
      {p.slide === "rain" ? (
        <>
          <Clip f={f}><Glyphs p={p} box={box} t={p.rainAt} /></Clip>
          <Fade f={f} />
          <Words f={f} step={9} head={"It rains in, a\ncharacter at a time"} body="Each scene builds itself on screen, and rains away again when it's done." />
        </>
      ) : null}
      {p.slide === "move" ? (
        <>
          <Frame w={f.picW} top={0} h={bandH} y0={wide.h * 0.37}><Glyphs p={p} box={wide} t={p.from} moving cols={WIDE_COLS} /></Frame>
          <Frame w={f.picW} top={bandH + 6} h={bandH} y0={wide.h * 0.37}><Glyphs p={p} box={wide} t={p.to} moving cols={WIDE_COLS} /></Frame>
          <Guide w={f.picW} x={mark(p.nearFrom)} to={mark(p.nearTo)} h={bandH * 2 + 6} label="near" left />
          <Guide w={f.picW} x={mark(p.farFrom)} to={mark(p.farTo)} h={bandH * 2 + 6} label="far" />
                    <Words f={f} step={10} head={"Near things slide\nfurther than far things"} body="The depth map comes in here. As the camera drifts, each part moves by how close it is, so the canister slides far more than the doorway. Your brain reads that as 3D." size={56} />
        </>
      ) : null}
      {p.slide === "close" ? (
        <>
          <Clip f={f}><Glyphs p={p} box={box} t={p.closeAt} /></Clip>
          <Fade f={f} />
          <Words f={f} lift={30} head="That's the gist" body="Well, most of it. There's a lot of fiddling I've left out, and that part I'm keeping to myself." size={66} foot="Free the Borough Games" />
        </>
      ) : null}
    </AbsoluteFill>
  );
};
