/**
 * The Site stage (docs/design/desk-writeup.md): the long
 * video as an article for the studio site's dev log. Claude drafts it from
 * the long cut in Tom's voice (nothing about watching, subscribing, the
 * screen), Tom edits the words here, pastes the video's link once it's up,
 * and Save to the site writes the markdown and the chosen thumbnail as its
 * cover into the site's content folder for him to commit. Render builds it.
 * The pictures go in as the video shows them (glyphs in BEATS_LOOK), not the
 * stills they were made from: the page draws each one with the real engine
 * (glyphStill, coverStill) and sends it up just before the save.
 *
 * Stills from the video (§ 6 of the doc): a line `![what it shows](video:1:23)`
 * in the article is that frame of the finished long video. Claude puts them
 * in where the words need one; each shows here as a card (the frame, its
 * words, its moment to nudge) and Tom can add his own at the cursor.
 */
import { useEffect, useRef, useState } from "react";
import type { GameApi, Script } from "./api";
import { Markdown } from "./markdown";
import { GlyphPicture, type Palette, glyphStill } from "./Pictures";
import { coverStill } from "./Thumbnails";

import { type ArticleStill, type Writeup, addStillAt, articlePictures, articleStills, setStill, slugify, stillClock, stillTime, youtubeId } from "../lib/scripts";

type Busy = "" | string;
type StillSource = { key: string; name: string; seconds: number; renderedAt: string };

/**
 * A frame of the finished video: the quick one straight off the file at once
 * (subtitles and all), then the same frame drawn again without them when
 * it's ready (a few seconds; asked for once the moment has stopped moving).
 */
const StillFrame: React.FC<{ api: GameApi; id: string; at: number; source: StillSource }> = ({ api, id, at, source }) => {
  const [clean, setClean] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    let live = true;
    setClean(null);
    setFailed(false);
    const url = api.stillUrl(id, at, source.key);
    const t = setTimeout(
      () => {
        const img = new Image();
        img.onload = () => live && setClean(url);
        img.onerror = () => live && setFailed(true);
        img.src = url;
      },
      first.current ? 0 : 1200,
    );
    first.current = false;
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [api, id, at, source.key]);
  return (
    <div className="still-frame">
      <img src={clean ?? api.stillUrl(id, at, source.key, true)} alt="" />
      {clean ? null : <span className={`still-note${failed ? " warn" : ""}`}>{failed ? "couldn't draw it without the subtitles" : "drawing it without the subtitles…"}</span>}
    </div>
  );
};

/** One still: its frame, what it shows (the alt text) and its moment in the video, each Tom's to change. */
const StillCard: React.FC<{ api: GameApi; id: string; still: ArticleStill; source: StillSource | null; onChange: (to: { alt?: string; at?: number } | null) => void }> = ({ api, id, still, source, onChange }) => {
  const [alt, setAlt] = useState(still.alt);
  const [clock, setClock] = useState(stillClock(still.at));
  useEffect(() => setAlt(still.alt), [still.alt]);
  useEffect(() => setClock(stillClock(still.at)), [still.at]);
  const to = (at: number) => onChange({ at: Math.max(0, Math.min(source ? source.seconds - 0.1 : Infinity, Math.round(at * 10) / 10)) });
  const typed = () => {
    const t = stillTime(clock);
    if (t === undefined) setClock(stillClock(still.at));
    else if (t !== still.at) to(t);
  };
  const step = (by: number, label: string, title: string) => (
    <button className="ghost small" onClick={() => to(still.at + by)} title={title}>
      {label}
    </button>
  );
  return (
    <div className="still-card">
      {source ? <StillFrame api={api} id={id} at={still.at} source={source} /> : <div className="still-frame" />}
      <textarea rows={3} className="small" value={alt} onChange={(e) => setAlt(e.target.value)} onBlur={() => alt.trim() !== still.alt && onChange({ alt })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())} placeholder="What the picture shows (read out to someone who can't see it)" style={{ resize: "vertical" }} />
      <div className="still-time small">
        {step(-1, "−1s", "A second earlier")}
        {step(-0.1, "−0.1", "A tenth of a second earlier")}
        <input type="text" value={clock} onChange={(e) => setClock(e.target.value)} onBlur={typed} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} title="Where it is in the video, as YouTube counts it (m:ss)" />
        {step(0.1, "+0.1", "A tenth of a second later")}
        {step(1, "+1s", "A second later")}
        <span style={{ flex: 1 }} />
        <button className="link small" onClick={() => onChange(null)} title="Take this still out of the article">
          remove
        </button>
      </div>
    </div>
  );
};

/** A thumbnail picture as the cover will be saved: glyphs, full bleed, no words. */
const CoverStill: React.FC<{ api: GameApi; src: string; height?: number }> = ({ api, src: picture, height = 72 }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setSrc(null);
    void coverStill(api.publicUrl(picture))
      .then((blob) => {
        made = URL.createObjectURL(blob);
        if (live) setSrc(made);
        else URL.revokeObjectURL(made);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [api, picture]);
  return src ? <img src={src} alt="" style={{ height, borderRadius: 4, display: "block" }} /> : <span className="small muted" style={{ display: "inline-block", height, lineHeight: `${height}px` }}>drawing…</span>;
};

export const WriteupStep: React.FC<{
  s: Script;
  api: GameApi;
  claude: boolean;
  palette: Palette;
  busy: Busy;
  onChange: (w: Writeup) => void;
  onWrite: (instruction: string) => void;
  /** Stills from the video found for the article as it stands (the words are left alone). */
  onFind: (instruction: string) => void;
  /** `prepare` draws and sends the glyph stills; the save runs after it. */
  onSave: (prepare: () => Promise<void>) => void;
}> = ({ s, api, claude, palette, busy, onChange, onWrite, onFind, onSave }) => {
  const [ask, setAsk] = useState("");
  const [preview, setPreview] = useState(false);
  const [link, setLink] = useState("");
  const [drawing, setDrawing] = useState("");
  const [dating, setDating] = useState(false);
  // The finished long video the stills are frames of (null: not in the library; undefined: not asked yet).
  const [source, setSource] = useState<StillSource | null | undefined>(undefined);
  const [want, setWant] = useState("");
  const [addAt, setAddAt] = useState("");
  // Where the cursor last was in the article, for a still added by hand.
  const caret = useRef<number | null>(null);
  useEffect(() => {
    let live = true;
    void api
      .stillSource(s.id)
      .then((r) => live && setSource(r.source))
      .catch(() => live && setSource(null));
    return () => {
      live = false;
    };
  }, [api, s.id]);
  // The video's publish date off YouTube, into the date field (the dev log orders by it).
  const dateFrom = (video: string) => {
    setDating(true);
    void api
      .videoDate(s.id, video)
      .then((r) => r.date && onChange({ ...(w as Writeup), youtube: video, date: r.date }))
      .catch(() => {})
      .finally(() => setDating(false));
  };
  const w = s.writeup;
  const write = () => {
    onWrite(ask);
    setAsk("");
  };
  const set = (p: Partial<Writeup>) => w && onChange({ ...w, ...p });
  // The cover: any thumbnail try, Tom's pick or the chosen thumbnail's picture, drawn with no words.
  const tries = [...new Set((s.thumbnails ?? []).flatMap((t) => t.candidates))];
  const cover = w?.cover && tries.includes(w.cover) ? w.cover : (s.thumbnails ?? []).find((t) => t.chosen)?.chosen;
  const pictureOf = (beat: string) => s.long?.beats.find((b) => b.id === beat)?.pictures?.find((p) => p.chosen);
  // Draw every picture the article uses (and the cover) as glyphs with the real engine and send them up, then save.
  const save = () =>
    onSave(async () => {
      if (!w) return;
      const list = articlePictures(s, w.body);
      for (const [n, p] of list.entries()) {
        setDrawing(`drawing picture ${n + 1} of ${list.length}…`);
        await api.siteStill(s.id, p.beat, await glyphStill(api.publicUrl(p.src), pictureOf(p.beat)?.look ?? 1, palette));
      }
      if (cover) {
        setDrawing("drawing the cover…");
        await api.siteStill(s.id, "cover", await coverStill(api.publicUrl(cover)));
      }
      setDrawing("");
    });
  const stills = w ? articleStills(w.body) : [];
  const stillLines = new Set(stills.map((x) => x.line));
  const addTime = stillTime(addAt);
  const addStill = () => {
    if (!w || addTime === undefined) return;
    set({ body: addStillAt(w.body, caret.current ?? w.body.length, "", addTime) });
    setAddAt("");
  };
  const words = w
    ? w.body
        .split("\n")
        .filter((_, i) => !stillLines.has(i))
        .join(" ")
        .split(/\s+/)
        .filter(Boolean).length
    : 0;
  const headings = w ? w.body.split("\n").filter((l) => /^##\s+\S/.test(l)).length : 0;
  const pics = w ? articlePictures(s, w.body) : [];
  const unsaved = w?.saved && w.saved.at < w.writtenAt;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <h4 style={{ margin: 0 }}>The write-up for the dev log on the site</h4>
        {w?.saved ? (
          <span className="small muted" title={w.saved.file}>
            on the site as /log/{w.slug}/ · saved {w.saved.at.slice(0, 16).replace("T", " ")}
          </span>
        ) : null}
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <button onClick={write} disabled={!claude || Boolean(busy)} title="Claude turns the long cut into an article in your voice: every point kept, nothing about watching or the channel, headings from the chapters">
          {busy === "writeup" ? "writing…" : w ? "Write it again" : "Write the article"}
        </button>
        <input type="text" value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === "Enter" && claude && !busy && write()} placeholder='Steer it, or leave blank: "shorter", "keep the bit about the netcode"…' style={{ flex: 1, minWidth: 220, maxWidth: 460 }} />
      </div>
      {!w ? (
        <div className="small muted">Claude writes the video up as an article for the dev log on the site: the same words, written rather than spoken, with the video at the top of the page. It gives Google something to read and sends people who search for the game across to the site.</div>
      ) : (
        <>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
            <label className="stack" style={{ gap: 4, flex: 2, minWidth: 240 }}>
              <span className="row between small">
                <strong>Title</strong>
                <span className={w.title.length > 70 ? "warn" : "muted"}>{w.title.length}/70</span>
              </span>
              <input type="text" value={w.title} onChange={(e) => set({ title: e.target.value })} />
            </label>
            <label className="stack" style={{ gap: 4, flex: 1, minWidth: 200 }}>
              <span className="small">
                <strong>The URL</strong> <span className="muted">/log/{slugify(w.slug) || "…"}/</span>
              </span>
              <input type="text" value={w.slug} onChange={(e) => set({ slug: e.target.value })} onBlur={() => set({ slug: slugify(w.slug) })} />
            </label>
          </div>
          <label className="stack" style={{ gap: 4 }}>
            <span className="row between small">
              <strong>Description</strong>
              <span className={w.description.length > 160 ? "warn" : "muted"}>{w.description.length}/160 (the listing, the search snippet, the social card)</span>
            </span>
            <textarea rows={2} value={w.description} onChange={(e) => set({ description: e.target.value })} />
          </label>
          <label className="stack" style={{ gap: 4 }}>
            <span className="row between small">
              <strong>Summary</strong>
              <span className="muted">the answer to the title, shown above the video, what AI search quotes</span>
            </span>
            <textarea rows={3} value={w.summary ?? ""} onChange={(e) => set({ summary: e.target.value })} />
          </label>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <strong className="small">Dated</strong>
            <input type="date" value={w.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} title="The post's date, which the dev log orders by: the video's publish date once its link is pasted, or the day it's first saved" />
            {dating ? <span className="small muted">asking YouTube…</span> : w.youtube ? (
              <button className="link small" onClick={() => dateFrom(w.youtube!)} title="Read the publish date off the video's page again">
                from the video
              </button>
            ) : (
              <span className="small muted">{w.date ? "" : w.saved ? `the first save's, ${w.saved.date}` : "blank = the day it's first saved; pasting the video's link fills it in"}</span>
            )}
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <strong className="small">The video</strong>
            {w.youtube ? (
              <span className="row small" style={{ gap: 8 }}>
                <a href={`https://www.youtube.com/watch?v=${w.youtube}`} target="_blank" rel="noopener">
                  youtube.com/watch?v={w.youtube}
                </a>
                <button className="link small" onClick={() => set({ youtube: undefined })}>
                  clear
                </button>
              </span>
            ) : (
              <input
                type="text"
                value={link}
                onChange={(e) => {
                  setLink(e.target.value);
                  const id = youtubeId(e.target.value);
                  if (id) {
                    set({ youtube: id });
                    setLink("");
                    dateFrom(id);
                  }
                }}
                placeholder="Paste the YouTube link once it's up: the page gets the player"
                style={{ flex: 1, minWidth: 260, maxWidth: 460 }}
              />
            )}
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <strong className="small">The cover</strong>
              {cover ? (
                <>
                  <CoverStill api={api} src={cover} />
                  <span className="small muted">as glyphs with no words: the page's poster and social card{w.cover ? "" : " (the chosen thumbnail's picture; pick another below)"}</span>
                </>
              ) : (
                <span className="small muted">no thumbnail pictures yet (make some on Publish), so the page shows a plain plate (nothing is fetched from YouTube before play)</span>
              )}
            </div>
            {tries.length > 1 ? (
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {tries.map((src) => (
                  <button key={src} className={`link${src === cover ? " on" : ""}`} style={{ padding: 2, border: src === cover ? "2px solid var(--sand)" : "2px solid transparent", borderRadius: 6, background: "none" }} onClick={() => set({ cover: src })} title={src === cover ? "the cover" : "use this picture as the cover"}>
                    <CoverStill api={api} src={src} height={54} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div className="stack" style={{ gap: 4 }}>
            <div className="row between small">
              <strong>The article</strong>
              <span className="row" style={{ gap: 10 }}>
                <span className="muted">
                  {words} words · {headings ? `${headings} heading${headings === 1 ? "" : "s"}, ${pics.length === headings ? "a picture under each" : pics.length ? `pictures under ${pics.length} of them` : "no glyph pictures to go under them"}` : "no headings, so no glyph pictures"}
                  {stills.length ? ` · ${stills.length} still${stills.length === 1 ? "" : "s"} from the video` : ""}
                </span>
                <button className="link small" onClick={() => setPreview(!preview)}>
                  {preview ? "edit" : "preview"}
                </button>
              </span>
            </div>
            {preview ? (
              <Markdown
                text={w.body}
                className="panel"
                image={(src) => {
                  const t = src.startsWith("video:") ? stillTime(src.slice(6)) : undefined;
                  return source && t !== undefined ? api.stillUrl(s.id, t, source.key) : undefined;
                }}
              />
            ) : (
              <textarea
                rows={22}
                value={w.body}
                onChange={(e) => {
                  caret.current = e.target.selectionStart;
                  set({ body: e.target.value });
                }}
                onSelect={(e) => (caret.current = e.currentTarget.selectionStart)}
                style={{ fontFamily: "inherit", lineHeight: 1.5 }}
              />
            )}
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
              <strong>Stills from the video</strong>
              <span className="muted">
                {source
                  ? `frames of "${source.name}", drawn again without the subtitles; in the article each is a line like ![what it shows](video:1:23)`
                  : source === null
                    ? "the finished long video isn't in the library, and the stills are frames of it: render it and they can go in"
                    : ""}
              </span>
            </div>
            {source ? (
              <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <button className="small" onClick={() => onFind(want)} disabled={!claude || Boolean(busy)} title="Claude reads the article for places where the words depend on something the video showed, and picks the frame for each. The words are left as they are.">
                  {busy === "writeup-stills" ? "looking through the video…" : stills.length ? "Find more" : "Find stills"}
                </button>
                <input type="text" value={want} onChange={(e) => setWant(e.target.value)} onKeyDown={(e) => e.key === "Enter" && claude && !busy && onFind(want)} placeholder="What you want a picture of, or leave blank" style={{ flex: 1, minWidth: 200, maxWidth: 320 }} />
                <span className="small muted">or your own:</span>
                <input type="text" value={addAt} onChange={(e) => setAddAt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addStill()} placeholder="m:ss" title="Where it is in the video, as YouTube counts it" style={{ width: 70, textAlign: "center" }} />
                <button className="ghost small" onClick={addStill} disabled={addTime === undefined || addTime >= source.seconds} title="Puts a still of that moment after the paragraph the cursor was last in (on the end if it hasn't been in the article)">
                  Add at the cursor
                </button>
              </div>
            ) : null}
            {stills.length ? (
              <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                {stills.map((st, n) => (
                  <StillCard key={n} api={api} id={s.id} still={st} source={source ?? null} onChange={(to) => set({ body: setStill(w.body, st.line, to) })} />
                ))}
              </div>
            ) : null}
          </div>
          {pics.length ? (
            <div className="stack" style={{ gap: 6 }}>
              <strong className="small">The pictures, as glyphs, one under each heading</strong>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {pics.map((p) => (
                  <div key={p.beat} className="stack" style={{ gap: 2, width: 200 }} title={p.alt}>
                    <GlyphPicture url={api.publicUrl(p.src)} look={pictureOf(p.beat)?.look ?? 1} palette={palette} />
                    <span className="small muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      under "{p.heading}"
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button onClick={save} disabled={Boolean(busy) || !w.title.trim() || !w.body.trim()} title="Draws the pictures as glyphs, then writes the markdown, the pictures, the stills and the cover into the site's content folder. Then commit and push: Render builds the page.">
              {busy === "writeup-save" ? drawing || "saving…" : w.saved ? "Save to the site again" : "Save to the site"}
            </button>
            {w.saved ? (
              <span className="small muted">
                {unsaved ? "written again since it was saved. " : ""}
                {w.saved.file}
                {w.saved.cover ? ` + ${w.saved.cover}` : ""} · commit and push, and Render builds it{w.youtube ? "" : " (no video on the page until you paste the link and save again)"}
              </span>
            ) : (
              <span className="small muted">nothing on the site yet</span>
            )}
          </div>
        </>
      )}
    </div>
  );
};
