/**
 * The Scripts tab's Thumbnail step (docs/design/desk-thumbnails.md): ideas
 * for the long video's thumbnail, each a fresh picture built out of green
 * glyphs plus one to four words built out of glyphs in red or white. The
 * rule (Tom, 11-30): always words, the words on the left, the picture on
 * the right. An idea with no words yet isn't a thumbnail: it's flagged,
 * and kept out of the feed and the download until it has some. Each idea
 * is made for one of the titles (the pair is what Test & compare tries),
 * and its picture is made as soon as the idea lands. Drawn
 * with the real engine at YouTube's 1280×720, and the download is that
 * same canvas. Below, every idea as YouTube would show it next to its
 * title: the phone home feed and the up next list, dark and light. Three of
 * them go to Test & compare.
 */
import { THUMB, type ThumbAccent, drawThumbnail, inkFromImage, planCover, planThumbnail } from "@heroic/ascii-build";
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { useEffect, useRef, useState } from "react";
import type { GameApi, Script } from "./api";
import type { ThumbnailIdea, TitleIdea } from "../lib/scripts";

const mono = loadMono("normal", { weights: ["700"], subsets: ["latin"] });
const anton = loadAnton("normal", { weights: ["400"], subsets: ["latin"] });
const FAMILY = `"${mono.fontFamily}", ui-monospace, monospace`;
const WORDS_FAMILY = `"${anton.fontFamily}", Impact, sans-serif`;

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => no(new Error(`couldn't load ${src}`));
    img.src = src;
  });

/** A thumbnail's picture drawn once, offscreen, as a PNG, full bleed with no words: what the Site stage saves as the article's cover (a cover isn't a thumbnail, so it has none). */
export const coverStill = async (url: string): Promise<Blob> => {
  const [img] = await Promise.all([loadImage(url), document.fonts.load(`700 12px ${FAMILY}`)]);
  const canvas = Object.assign(document.createElement("canvas"), { width: THUMB.w, height: THUMB.h });
  drawThumbnail(canvas.getContext("2d")!, planCover({ picture: inkFromImage(img, "light", 512, "auto", "auto"), seed: 3 }), { accent: "red", family: FAMILY });
  return new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("the cover didn't draw"))), "image/png"));
};

/** The feed's title choice: each thumbnail beside the title it was made for. */
const OWN = "own";
/** The select's value for an idea with no title. */
const NO_TITLE = "none";

/** A picture dragged from one idea's card to another's. */
const PICTURE = "application/x-desk-thumb-picture";

/** A file name from the title: "how-does-cheating-work-thumbnail-2.png". */
const fileName = (title: string, n: number) =>
  `${
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "video"
  }-thumbnail-${n}.png`;

/**
 * One thumbnail drawn at full size. Hands the finished PNG up (an object
 * URL) for the feed preview and the download, each time it's redrawn, and
 * whether the picture was mirrored to put its subject on the right.
 */
const ThumbCanvas: React.FC<{ url: string; words: string; accent: ThumbAccent; mirror?: boolean; onDrawn: (png: string | null, mirrored: boolean | null) => void }> = ({ url, words, accent, mirror, onDrawn }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;
  useEffect(() => {
    let live = true;
    setImg(null);
    void Promise.all([loadImage(url), document.fonts.load(`700 12px ${FAMILY}`), document.fonts.load(`400 40px ${WORDS_FAMILY}`)])
      .then(([i]) => live && setImg(i))
      .catch(() => drawn.current(null, null));
    return () => {
      live = false;
    };
  }, [url]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !img) return;
    // The words wait a moment while they're being typed: planning the glyphs isn't free.
    const t = setTimeout(() => {
      const plan = planThumbnail({ picture: inkFromImage(img, "light", 512, "auto", "auto"), words, seed: 3, mirror, family: WORDS_FAMILY });
      drawThumbnail(ctx, plan, { accent, family: FAMILY });
      canvas.current?.toBlob((b) => drawn.current(b ? URL.createObjectURL(b) : null, plan.mirrored), "image/png");
    }, 150);
    return () => clearTimeout(t);
  }, [img, words, accent, mirror]);
  return <canvas ref={canvas} width={THUMB.w} height={THUMB.h} />;
};

export const ThumbnailsStep: React.FC<{
  s: Script;
  api: GameApi;
  claude: boolean;
  images: boolean;
  busy: string;
  pending: string[];
  onIdea: (id: string, f: (t: ThumbnailIdea) => ThumbnailIdea) => void;
  onRemove: (id: string) => void;
  onPlan: (instruction: string) => void;
  onMake: (only?: string[]) => void;
  onOwn: (idea: string, file: File) => void;
}> = ({ s, api, claude, images, busy, pending, onIdea, onRemove, onPlan, onMake, onOwn }) => {
  const ideas = s.thumbnails ?? [];
  const working = s.long?.title || s.title;
  // The titles a thumbnail can be for: the working one ("" as its id) and each title to test.
  const titles = [{ id: "", text: working }, ...(s.titles ?? []).filter((t) => t.text.trim())];
  // The feed shows each thumbnail beside its own title, or all of them beside one title.
  const [feedTitle, setFeedTitle] = useState(OWN);
  const onFeed = titles.find((t) => t.id === feedTitle);
  const titleOf = (t: ThumbnailIdea) => (onFeed ?? titles.find((x) => x.id === t.forTitle) ?? titles[0]!).text;
  // One idea for every title that hasn't a thumbnail; once they all have, another for each.
  const without = titles.filter((t) => !ideas.some((i) => i.forTitle === t.id)).length;
  const round = without || titles.length;
  const [ask, setAsk] = useState("");
  // The drawn PNG of each idea, for the feed and the download.
  const [pngs, setPngs] = useState<Record<string, string>>({});
  // Whether each idea's picture came out mirrored (for the auto chip).
  const [mirrored, setMirrored] = useState<Record<string, boolean>>({});
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const toMake = ideas.filter((t) => t.prompt.trim() && !t.candidates.length && !pending.includes(`thumb:${t.id}`)).length;
  const making = ideas.filter((t) => pending.includes(`thumb:${t.id}`)).length;
  const own = useRef<HTMLInputElement>(null);
  const drawnFor = (id: string) => (png: string | null, flipped: boolean | null) => {
    setPngs((cur) => {
      if (cur[id]) URL.revokeObjectURL(cur[id]!);
      const next = { ...cur };
      if (png) next[id] = png;
      else delete next[id];
      return next;
    });
    if (flipped !== null) setMirrored((cur) => (cur[id] === flipped ? cur : { ...cur, [id]: flipped }));
  };
  // Only finished thumbnails go in the feed: a picture and words.
  const shown = ideas.filter((t) => t.chosen && t.words.trim() && pngs[t.id]);
  const wordless = ideas.filter((t) => !t.words.trim()).length;
  // Every picture made for any idea, to borrow onto another.
  const pictures = [...new Set(ideas.flatMap((t) => t.candidates))];
  const plan = () => {
    onPlan(ask);
    setAsk("");
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      <h4 style={{ margin: 0 }}>Thumbnails</h4>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <button onClick={plan} disabled={!claude || Boolean(busy)} title={`Claude reads the script and comes up with a thumbnail for ${without ? "each title that hasn't one yet" : "each title again"}: a picture and a few words, made to be tested with that title. ${images ? "The pictures are made straight away. " : ""}The ones you have stay.`}>
          {busy === "thumbs" ? "thinking…" : without ? `A thumbnail for ${round === 1 ? (titles.length === 1 ? "the title" : "1 title") : `each of ${round} titles`}` : `Another for ${round === 1 ? "the title" : `each of ${round} titles`}`}
        </button>
        <input type="text" value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && claude && !busy && plan()} placeholder='Steer them, or leave blank: "use the part about the lawsuit", "no faces"…' style={{ flex: 1, minWidth: 220, maxWidth: 460 }} />
        {toMake ? (
          <button className="ghost" onClick={() => onMake()} disabled={!images} title={images ? "A picture for every idea that hasn't one (one that failed, or one you wrote yourself); each lands here as it finishes." : "Needs OPENAI_API_KEY in apps/desk/.env"}>
            Make {toMake} picture{toMake === 1 ? "" : "s"}
          </button>
        ) : making ? (
          <span className="small muted">making {making} picture{making === 1 ? "" : "s"}…</span>
        ) : null}
        <button className="link small" onClick={() => own.current?.click()} title="Your own picture as a new thumbnail idea">
          my own picture
        </button>
        <input ref={own} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => (e.target.files?.[0] && onOwn("", e.target.files[0]), (e.target.value = ""))} />
        {!images ? <span className="small warn">Pictures need OPENAI_API_KEY in apps/desk/.env.</span> : null}
      </div>
      <div className="small muted">
        Each thumbnail is made for one of the titles, and the pair is what gets tested. Every thumbnail has words: the words on the left, the picture on the right. They should add to the title, never repeat it. Upload three pairs to YouTube Studio's Test & compare and let it pick.
        {titles.length === 1 ? " Only the working title so far: add titles to test above and each gets a thumbnail of its own." : ""}
      </div>
      {wordless ? <div className="small warn">{wordless === 1 ? "One idea has" : `${wordless} ideas have`} no words yet. Give {wordless === 1 ? "it" : "them"} some to use {wordless === 1 ? "it" : "them"}.</div> : null}

      {ideas.length ? (
        <div className="thumb-grid">
          {ideas.map((t, i) => (
            <ThumbCard
              key={t.id}
              api={api}
              n={i + 1}
              t={t}
              title={working}
              titles={titles}
              png={pngs[t.id]}
              mirrored={mirrored[t.id]}
              others={pictures.filter((c) => !t.candidates.includes(c))}
              images={images}
              making={pending.includes(`thumb:${t.id}`)}
              onChange={(f) => onIdea(t.id, f)}
              onRemove={() => onRemove(t.id)}
              onMake={() => onMake([t.id])}
              onOwn={(f) => onOwn(t.id, f)}
              onDrawn={drawnFor(t.id)}
            />
          ))}
        </div>
      ) : (
        <div className="small muted">No ideas yet. Press the button and Claude comes up with a thumbnail for each title, with a few words on the left and the picture on the right{images ? ", and the pictures are made straight away" : ""}.</div>
      )}

      {shown.length ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 10 }}>
            <h4 style={{ margin: 0 }}>In the feed</h4>
            <span className="small muted">the size most people see it, next to its title</span>
            <span className="row" style={{ gap: 4 }}>
              {(["dark", "light"] as const).map((x) => (
                <button key={x} className={`chip ${theme === x ? "on" : ""}`} onClick={() => setTheme(x)}>
                  {x}
                </button>
              ))}
            </span>
          </div>
          {titles.length > 1 ? (
            <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
              <span className="small muted">title:</span>
              <button className={`chip ${onFeed ? "" : "on"}`} onClick={() => setFeedTitle(OWN)} title="Each thumbnail beside the title it was made for">
                its own
              </button>
              {titles.map((t) => (
                <button key={t.id} className={`chip ${onFeed?.id === t.id ? "on" : ""}`} onClick={() => setFeedTitle(t.id)} title={t.text}>
                  {t.text.length > 34 ? `${t.text.slice(0, 32)}…` : t.text}
                </button>
              ))}
            </div>
          ) : null}
          <div className={`yt yt-${theme}`}>
            <div className="yt-home">
              {shown.map((t) => (
                <div key={t.id} className="yt-card">
                  <div className="yt-thumb">
                    <img src={pngs[t.id]} alt="" />
                    <span className="yt-dur">11:42</span>
                  </div>
                  <div className="yt-meta">
                    <div className="yt-avatar" />
                    <div>
                      <div className="yt-title">{titleOf(t)}</div>
                      <div className="yt-sub">Your channel · 1.2K views · 2 days ago</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="yt-next">
              {shown.map((t) => (
                <div key={t.id} className="yt-row">
                  <div className="yt-thumb">
                    <img src={pngs[t.id]} alt="" />
                    <span className="yt-dur">11:42</span>
                  </div>
                  <div>
                    <div className="yt-title">{titleOf(t)}</div>
                    <div className="yt-sub">Your channel · 1.2K views</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

/**
 * YouTube titles to test against the working one (Test & compare does
 * titles too). Claude's, or Tom's own; the working title is the long
 * cut's, the one the video builds on screen, and stays as it is.
 */
export const Titles: React.FC<{ working: string; titles: TitleIdea[]; claude: boolean; busy: string; onChange: (f: (t: TitleIdea[]) => TitleIdea[]) => void; onPlan: (instruction: string) => void }> = ({ working, titles, claude, busy, onChange, onPlan }) => {
  const [ask, setAsk] = useState("");
  const plan = () => {
    onPlan(ask);
    setAsk("");
  };
  const length = (text: string) => <span className={`small ${text.length > 60 ? "warn" : "muted"}`} title="A phone shows about 60 characters before it cuts a title off">{text.length}</span>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h4 style={{ margin: 0 }}>Titles</h4>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <button onClick={plan} disabled={!claude || Boolean(busy)} title="Claude reads the script (and the thumbnails' words) and comes up with three titles to test against the working one. The ones you have stay.">
          {busy === "titles" ? "thinking…" : titles.length ? "Three more titles" : "Three titles"}
        </button>
        <input type="text" value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && claude && !busy && plan()} placeholder='Steer them, or leave blank: "more personal", "use a number"…' style={{ flex: 1, minWidth: 220, maxWidth: 460 }} />
        <button className="link small" onClick={() => onChange((t) => [...t, { id: Math.random().toString(36).slice(2, 10), text: "" }])}>
          my own title
        </button>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <div className="row small" style={{ gap: 8 }}>
          <span className="muted" style={{ width: 64 }}>working</span>
          <span style={{ flex: 1 }}>{working}</span>
          {length(working)}
        </div>
        {titles.map((t) => (
          <div key={t.id} className="stack" style={{ gap: 2 }}>
            <div className="row" style={{ gap: 8 }}>
              <span className="small muted" style={{ width: 64 }}>to test</span>
              <input type="text" value={t.text} maxLength={100} onChange={(e) => onChange((all) => all.map((x) => (x.id === t.id ? { ...x, text: e.target.value } : x)))} placeholder="Your own title" style={{ flex: 1 }} />
              {length(t.text)}
              <button className="link small" onClick={() => void navigator.clipboard.writeText(t.text)} disabled={!t.text.trim()}>
                copy
              </button>
              <button className="link small" onClick={() => onChange((all) => all.filter((x) => x.id !== t.id))} title="Drop this title">
                ×
              </button>
            </div>
            {t.why ? <div className="small muted" style={{ marginLeft: 72 }}>{t.why}</div> : null}
          </div>
        ))}
      </div>
      {titles.length ? <div className="small muted">Test & compare tries up to three. Pick the ones you'd click, and check them against the thumbnails in the feed.</div> : null}
    </div>
  );
};

const ThumbCard: React.FC<{
  api: GameApi;
  n: number;
  t: ThumbnailIdea;
  title: string;
  /** The titles it can be for ("" = the working title). */
  titles: { id: string; text: string }[];
  png?: string;
  /** Whether the picture came out mirrored when it was last drawn. */
  mirrored?: boolean;
  /** The other ideas' pictures, to borrow. */
  others: string[];
  images: boolean;
  making: boolean;
  onChange: (f: (t: ThumbnailIdea) => ThumbnailIdea) => void;
  onRemove: () => void;
  onMake: () => void;
  onOwn: (f: File) => void;
  onDrawn: (png: string | null, mirrored: boolean | null) => void;
}> = ({ api, n, t, title, titles, png, mirrored, others, images, making, onChange, onRemove, onMake, onOwn, onDrawn }) => {
  // A title dropped since reads as no title.
  const paired = titles.some((x) => x.id === t.forTitle) ? t.forTitle! : NO_TITLE;
  const hasWords = Boolean(t.words.trim());
  const file = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [borrowing, setBorrowing] = useState(false);
  const take = (files: FileList | null) => {
    const f = files?.[0];
    if (f && f.type.startsWith("image/")) onOwn(f);
  };
  // Any idea's picture under this idea's words: it joins this idea's tries (the server keeps it there too).
  const use = (c: string) => onChange((x) => ({ ...x, chosen: c, candidates: x.candidates.includes(c) ? x.candidates : [...x.candidates, c] }));
  const drag = (c: string) => (e: React.DragEvent) => {
    e.dataTransfer.setData(PICTURE, c);
    e.dataTransfer.effectAllowed = "copy";
  };
  return (
    <div
      className={`pic-card thumb-card ${over ? "over" : ""}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const c = e.dataTransfer.getData(PICTURE);
        if (c) use(c);
        else take(e.dataTransfer.files);
      }}
    >
      <label className="row small" style={{ gap: 6 }} title="The title this thumbnail is made for: the two are tested as a pair.">
        <span className="muted">for</span>
        <select value={paired} onChange={(e) => onChange((x) => ({ ...x, forTitle: e.target.value === NO_TITLE ? undefined : e.target.value }))} style={{ flex: 1, minWidth: 0 }}>
          {titles.map((x) => (
            <option key={x.id} value={x.id}>
              {x.id ? x.text : `${x.text} (working)`}
            </option>
          ))}
          <option value={NO_TITLE}>no title yet</option>
        </select>
      </label>
      <div className="glyphs" draggable={Boolean(t.chosen)} onDragStart={t.chosen ? drag(t.chosen) : undefined} title={t.chosen ? "Drag onto another idea to try this picture under its words" : undefined}>
        {t.chosen ? <ThumbCanvas url={api.publicUrl(t.chosen)} words={t.words} accent={t.accent} mirror={t.mirror} onDrawn={onDrawn} /> : <div className="glyphs empty small muted">{making ? "making…" : t.error ? "" : "not made yet · drop an image here"}</div>}
      </div>
      {t.candidates.length > 1 ? (
        <div className="pic-cands">
          {t.candidates.map((c) => (
            <button key={c} className={c === t.chosen ? "on" : ""} onClick={() => onChange((x) => ({ ...x, chosen: c }))} draggable onDragStart={drag(c)} title="Use this one (or drag it onto another idea)">
              <img src={api.publicUrl(c)} alt="" />
            </button>
          ))}
        </div>
      ) : null}
      {borrowing && others.length ? (
        <div className="stack" style={{ gap: 4 }}>
          <span className="small muted">the other ideas' pictures, under these words:</span>
          <div className="pic-cands">
            {others.map((c) => (
              <button key={c} onClick={() => (use(c), setBorrowing(false))} title="Use this picture with this idea's words">
                <img src={api.publicUrl(c)} alt="" />
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {t.why ? <div className="small muted">{t.why}</div> : null}
      <div className="row" style={{ gap: 8, alignItems: "flex-start", flexWrap: "wrap" }}>
        <textarea rows={2} value={t.words} onChange={(e) => onChange((x) => ({ ...x, words: e.target.value }))} placeholder="The words: every thumbnail has them. A new line breaks the line." className="thumb-words" />
        <div className="stack" style={{ gap: 6 }}>
          <span className="row" style={{ gap: 4 }} title="The words' colour">
            {(["red", "white"] as const).map((a) => (
              <button key={a} className={`chip accent-${a} ${t.accent === a ? "on" : ""}`} onClick={() => onChange((x) => ({ ...x, accent: a }))}>
                {a}
              </button>
            ))}
          </span>
          <span className="row" style={{ gap: 4 }} title="The words are always on the left and the picture on the right. Mirrored flips the picture so its subject lands on the right; auto does that when the subject is on the picture's left.">
            {(
              [
                ["auto", undefined],
                ["as made", false],
                ["mirrored", true],
              ] as const
            ).map(([label, value]) => (
              <button key={label} className={`chip ${t.mirror === value ? "on" : ""}`} onClick={() => onChange((y) => ({ ...y, mirror: value }))}>
                {label === "auto" && t.mirror === undefined && mirrored ? "auto (mirrored)" : label}
              </button>
            ))}
          </span>
        </div>
      </div>
      <textarea rows={3} value={t.prompt} onChange={(e) => onChange((x) => ({ ...x, prompt: e.target.value }))} placeholder="What the picture shows: one subject, close, where the light falls" />
      <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
        <span className="muted">idea {n}</span>
        <button className="link small" disabled={!images || making || !t.prompt.trim()} onClick={onMake} title={t.candidates.length ? "Another picture from the prompt (the others stay to pick from)" : "Make this one now"}>
          {making ? "making…" : t.candidates.length ? "again" : "make"}
        </button>
        <button className="link small" onClick={() => file.current?.click()} title="Use your own picture (or drop one on the card)">
          my own
        </button>
        <input ref={file} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => (take(e.target.files), (e.target.value = ""))} />
        {others.length ? (
          <button className="link small" onClick={() => setBorrowing((b) => !b)} title="Try a picture from another idea under these words (or drag one onto this card)">
            {borrowing ? "close" : "borrow"}
          </button>
        ) : null}
        {png && hasWords ? (
          <a className="small" href={png} download={fileName(title, n)} title="The 1280×720 PNG for YouTube">
            download
          </a>
        ) : null}
        <button className="link small" onClick={onRemove} title="Drop this idea (its pictures stay on disk)">
          ×
        </button>
      </div>
      {!hasWords ? <div className="small warn">Needs words before it can go up: every thumbnail has them.</div> : null}
      {t.error ? <div className="small warn">✖ {t.error}</div> : null}
    </div>
  );
};
