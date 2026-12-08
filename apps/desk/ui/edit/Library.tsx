/**
 * The library, down the editor's left side: the edit's footage (the banked
 * videos picked for it, docs/design/desk-bank-footage.md), the
 * edit's takes, and the cards (a new text card or b-roll slot, the
 * script's sketches, the cards already in the edit). Click one and it
 * lands at the playhead on the track you last clicked in; drag it onto any
 * track to put it exactly where you want.
 */
import { useMemo, useState } from "react";
import type * as React from "react";
import { CONTAINER_SECONDS, GRAPHIC_SECONDS, type Card, type Sequence, bankSrc, cardLabel, cardOf, clipSources } from "@heroic/voiceover";
import type { AssetLite } from "../../lib/bank/types";
import { type Clip as LibraryClip, type GameApi, type GameInfo, fmtDate, fmtSeconds, thumbOf } from "../api";
import { bank } from "../bank";
import { type Focus } from "./Timeline";
import { dragPayload, remember, stem } from "./widgets";

/** A script picture off the shelf: a glyph build with its look seed (an old sketch stays a flat picture). */
const shelfCard = (sk: Sketch): Card => (sk.look !== undefined ? cardOf("build", { src: sk.src, beat: sk.beat, seed: sk.look }) : cardOf("image", { src: sk.src, beat: sk.beat }));

type Tab = "footage" | "takes" | "cards";

/** A picture the script made (stage 3), offered as an image card. */
export type Sketch = { src: string; label: string; beat?: string; look?: number };

export const Library: React.FC<{
  api: GameApi;
  game: GameInfo;
  /** The edit's footage: the banked videos picked for it, in the order they were picked. */
  footage: AssetLite[];
  /** On the edit's list, but the bank doesn't have them any more (asset ids). */
  gone: string[];
  /** The game's own recordings: an edit from before the bank still shows the ones it uses. */
  clips: LibraryClip[];
  seq: Sequence;
  focus: Focus;
  t: number;
  locked: boolean;
  /** Put footage at the playhead: a clip `src` ("bank:<id>"), or an older edit's recording by file name. */
  onAddFootage: (ref: string) => void;
  /** Take a banked video off the edit's list (one that isn't on the timeline). */
  onDrop: (id: string) => void;
  onAddTake: (take: number) => void;
  /** A new card at the playhead. */
  onAddCard: (card: Card) => void;
  /** Seek to a card already in the edit. */
  onGoCard: (card: Card) => void;
  /** Open the footage picker: the whole footage bank, to add to this edit's list. */
  onFind: () => void;
  /** A new, empty container at the playhead (several videos at once: desk-sequence-editor.md § Containers). */
  onAddContainer: () => void;
  /** A new text box at the playhead, over the footage (desk-sequence-editor.md § Text boxes and pictures). */
  onAddText: () => void;
  /** A picture off this Mac, at the playhead, over the footage. */
  onAddPicture: () => void;
  /** A container is picked on the timeline: clicked footage goes into it (its `place`, 1 first) rather than onto a track. */
  into?: { place: number; full: boolean };
  sketches: Sketch[];
}> = ({ api, game, footage, gone, clips, seq, focus, t, locked, onAddFootage, onDrop, onAddTake, onAddCard, onGoCard, onFind, onAddContainer, onAddText, onAddPicture, into, sketches }) => {
  const [tab, setTab] = useState<Tab>(() => (remember("library") === "takes" ? "takes" : remember("library") === "cards" ? "cards" : "footage"));
  const pick = (next: Tab) => {
    setTab(next);
    remember("library", next);
  };

  // What's on the timeline, by `src`.
  const used = useMemo(() => new Set(seq.video.flatMap((tr) => tr.clips.flatMap(clipSources))), [seq.video]);
  // An edit from before the bank: the game's recordings it uses, so they can be added again. The rest aren't offered any more.
  const older = useMemo(() => clips.filter((c) => !c.path && !c.file.startsWith("seq:") && used.has(`${game.footagePublic}/${c.file}`)), [clips, used, game.footagePublic]);
  const takeUses = useMemo(() => {
    const n = new Map<number, number>();
    for (const tr of seq.audio) for (const c of tr.clips) n.set(c.take, (n.get(c.take) ?? 0) + 1);
    return n;
  }, [seq.audio]);
  const videoTrack = focus.kind === "video" ? focus.track : 0;
  const audioTrack = focus.kind === "audio" ? focus.track : 0;

  const startDrag = (payload: NonNullable<typeof dragPayload.current>, label: string) => (e: React.DragEvent) => {
    if (locked) return e.preventDefault();
    dragPayload.current = payload;
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("text/plain", label);
  };
  const endDrag = () => {
    dragPayload.current = null;
  };

  return (
    <aside className="lib">
      <div className="lib-tabs">
        <button className={tab === "footage" ? "on" : ""} onClick={() => pick("footage")}>
          Footage <span className="muted">{footage.length + gone.length + older.length}</span>
        </button>
        <button className={tab === "takes" ? "on" : ""} onClick={() => pick("takes")}>
          Takes <span className="muted">{seq.takes.length}</span>
        </button>
        <button className={tab === "cards" ? "on" : ""} onClick={() => pick("cards")}>
          Cards <span className="muted">{seq.overlay?.cards.length ?? 0}</span>
        </button>
      </div>
      {tab === "footage" ? (
        <>
          <div className="lib-top">
            <button className="small" disabled={locked} onClick={onFind} title="The whole footage bank, searched by name, tags, subject and what happens in it. Tick the ones you want for this edit; they play straight from the bank.">
              Find footage…
            </button>
            <button
              className="small ghost"
              disabled={locked}
              draggable={!locked}
              onDragStart={startDrag({ kind: "container", seconds: CONTAINER_SECONDS }, "container")}
              onDragEnd={endDrag}
              onClick={() => !locked && onAddContainer()}
              title={`A container: a clip that plays up to four videos at once, the frame shared equally between them and all cut to one length. Click: an empty one at the playhead on V${videoTrack + 1}, and its window opens to pick the videos. Or drag it onto a track.`}
            >
              + Container
            </button>
          </div>
          <div className="lib-top over">
            <button
              className="small ghost"
              disabled={locked}
              draggable={!locked}
              onDragStart={startDrag({ kind: "text", seconds: GRAPHIC_SECONDS }, "text box")}
              onDragEnd={endDrag}
              onClick={() => !locked && onAddText()}
              title="A text box over the footage: any words, any size and colour, anywhere on the frame. Click: one at the playhead, on a track above the footage. Or drag it onto a track. It moves, trims and splits like any clip; drag it about in the preview."
            >
              + Text
            </button>
            <button className="small ghost" disabled={locked} onClick={() => !locked && onAddPicture()} title="A picture off this Mac (PNG, JPG or WebP) over the footage, at the playhead, on a track above the footage. It moves, trims and splits like any clip; drag it about in the preview, and a corner to resize it.">
              + Picture
            </button>
          </div>
          <div className={`lib-hint${into ? " into" : ""}`}>
            {into
              ? into.full
                ? "The container is full (four videos). Double-click it to change one of them, or press Esc to put footage on a track again."
                : `A container is picked: click a video and it goes in as its video ${into.place}. Esc lets go of the container.`
              : footage.length || older.length
                ? `This edit's footage. Click: at the playhead (${fmtSeconds(t)}) on V${videoTrack + 1}. Drag onto a track to place it.`
                : "Nothing picked for this edit yet. Find footage… looks through the bank."}
          </div>
          <div className="lib-list">
            {footage.map((a) => {
              const src = bankSrc(a.id);
              const on = used.has(src);
              return (
                <div
                  key={a.id}
                  className={`lib-row${on ? " used" : ""}${locked ? " locked" : ""}`}
                  draggable={!locked}
                  onDragStart={startDrag({ kind: "footage", file: src, seconds: a.facts.seconds }, a.name)}
                  onDragEnd={endDrag}
                  onClick={() => !locked && onAddFootage(src)}
                  title={`${a.name}\n${fmtSeconds(a.facts.seconds)}${a.subject ? ` · ${a.subject}` : ""} · ${a.kind}${a.description ? `\n${a.description}` : ""}\n\n${into ? "Click to put it in the picked container" : `Click to add it at the playhead on V${videoTrack + 1}`}; drag it onto a track, or onto a container.`}
                >
                  <img src={bank.thumb(a.id)} alt="" loading="lazy" className="wide" />
                  <div className="what">
                    <div className="name">{a.name}</div>
                    <div className="small muted">
                      {fmtSeconds(a.facts.seconds)}
                      {a.subject ? ` · ${a.subject}` : ""}
                      {on ? " · on the timeline" : ""}
                    </div>
                  </div>
                  {on || locked ? null : (
                    <button className="lib-x" onClick={(e) => (e.stopPropagation(), onDrop(a.id))} title="Take it off this edit's footage. It stays in the bank.">
                      ×
                    </button>
                  )}
                </div>
              );
            })}
            {gone.map((id) => (
              <div key={id} className="lib-row locked" title="This edit had a video on its list that the bank doesn't have any more.">
                <div className="sym">?</div>
                <div className="what">
                  <div className="name">No longer in the bank</div>
                  <div className="small muted">{used.has(bankSrc(id)) ? "still on the timeline, as a hole" : "it was on this edit's list"}</div>
                </div>
                {used.has(bankSrc(id)) || locked ? null : (
                  <button className="lib-x" onClick={() => onDrop(id)} title="Take it off this edit's footage.">
                    ×
                  </button>
                )}
              </div>
            ))}
            {older.length ? <div className="lib-hint">From this Mac (an edit from before the bank)</div> : null}
            {older.map((c) => (
              <div
                key={c.file}
                className={`lib-row used${locked ? " locked" : ""}`}
                draggable={!locked}
                onDragStart={startDrag({ kind: "footage", file: c.file, seconds: c.facts.seconds }, c.file)}
                onDragEnd={endDrag}
                onClick={() => !locked && onAddFootage(c.file)}
                title={`${c.file}\n${fmtSeconds(c.facts.seconds)} · ${fmtDate(c.facts.recordedAt)}${c.note ? `\n${c.note}` : ""}\n\nA recording in this game's footage folder. Click to add it at the playhead on V${videoTrack + 1}; drag it onto a track.`}
              >
                <img src={thumbOf(api, c)} alt="" loading="lazy" className={c.facts.width > c.facts.height ? "wide" : ""} />
                <div className="what">
                  <div className="name">{c.title || stem(c.file)}</div>
                  <div className="small muted">
                    {fmtSeconds(c.facts.seconds)} · {fmtDate(c.facts.recordedAt)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : tab === "cards" ? (
        <>
          <div className="lib-hint">
            Text, sketches and b-roll slots, on the cards row above the footage. Click: at the playhead ({fmtSeconds(t)}). Drag onto the cards row to place one.
          </div>
          <div className="lib-cards">
            <div className="row" style={{ gap: 6 }}>
              <button className="small ghost" disabled={locked} draggable={!locked} onDragStart={startDrag({ kind: "card", card: cardOf("text", { text: "A few words" }), seconds: 4 }, "text card")} onDragEnd={endDrag} onClick={() => !locked && onAddCard(cardOf("text", { text: "A few words" }))} title="A few words on the backdrop (or over the footage: set it on the card). Drag it onto the cards row.">
                + Text
              </button>
              <button className="small ghost" disabled={locked} draggable={!locked} onDragStart={startDrag({ kind: "card", card: cardOf("broll", { note: "what to film" }), seconds: 4 }, "b-roll slot")} onDragEnd={endDrag} onClick={() => !locked && onAddCard(cardOf("broll", { note: "what to film" }))} title="A note of footage to film and drop here. Never drawn in the video.">
                + B-roll slot
              </button>
            </div>
          </div>
          <div className="lib-list">
            {sketches.length ? <div className="lib-hint">The script's sketches</div> : null}
            {sketches.map((sk) => (
              <div key={sk.src} className={`lib-row card${locked ? " locked" : ""}`} draggable={!locked} onDragStart={startDrag({ kind: "card", card: shelfCard(sk), seconds: 4 }, sk.label)} onDragEnd={endDrag} onClick={() => !locked && onAddCard(shelfCard(sk))} title={`${sk.label}\n\nClick to add it at the playhead; drag it onto the cards row.`}>
                <img src={api.publicUrl(sk.src)} alt="" loading="lazy" />
                <div className="what">
                  <div className="name">{sk.label}</div>
                </div>
              </div>
            ))}
            {seq.overlay?.cards.length ? <div className="lib-hint">In this edit</div> : null}
            {[...(seq.overlay?.cards ?? [])]
              .sort((a, b) => a.at - b.at)
              .map((c) => (
                <div key={c.id} className="lib-row card" onClick={() => onGoCard(c)} title={`${cardLabel(c)} at ${fmtSeconds(c.at)}. Click to go there.`}>
                  {(c.kind === "image" || c.kind === "build") && c.src ? <img src={api.publicUrl(c.src)} alt="" loading="lazy" /> : <div className="sym">{c.kind === "text" ? "Aa" : "🎬"}</div>}
                  <div className="what">
                    <div className="name">{cardLabel(c)}</div>
                    <div className="small muted">
                      {fmtSeconds(c.at)} · {c.seconds.toFixed(1)}s{c.place === "over" ? " · over" : ""}
                    </div>
                  </div>
                </div>
              ))}
            {!sketches.length && !seq.overlay?.cards.length ? <div className="small muted" style={{ padding: 12 }}>No cards yet. Add a text card above; a script's sketches show here once it has some.</div> : null}
          </div>
        </>
      ) : (
        <>
          <div className="lib-hint">
            Everything recorded into this edit. Click: at the playhead ({fmtSeconds(t)}) on A{audioTrack + 1}. Drag onto an audio track to place it.
          </div>
          <div className="lib-list">
            {seq.takes.length === 0 ? <div className="small muted" style={{ padding: 12 }}>No takes yet. Press Record, or add an audio file on the Voice tab.</div> : null}
            {seq.takes.map((tk, i) => {
              const uses = takeUses.get(i) ?? 0;
              const words = tk.words
                .filter((w) => !w.hidden)
                .map((w) => w.text)
                .join(" ");
              return (
                <div
                  key={tk.file}
                  className={`lib-row take${uses ? " used" : ""}${locked ? " locked" : ""}`}
                  draggable={!locked}
                  onDragStart={startDrag({ kind: "take", take: i, seconds: tk.seconds }, `take ${i + 1}`)}
                  onDragEnd={endDrag}
                  onClick={() => !locked && onAddTake(i)}
                  title={`Take ${i + 1} · ${fmtSeconds(tk.seconds)} · ${tk.recordedAt.slice(0, 16).replace("T", " ")}${words ? `\n“${words}”` : ""}\n\nClick to add the whole take at the playhead on A${audioTrack + 1}; drag it onto an audio track.`}
                >
                  <div className="num">{i + 1}</div>
                  <div className="what">
                    <div className="name">
                      {fmtSeconds(tk.seconds)} <span className="muted small">{uses ? `· used ${uses === 1 ? "once" : `${uses} times`}` : "· not on the timeline"}</span>
                    </div>
                    <div className="small muted words">{words || (tk.transcribed ? "no words heard" : "listening…")}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
};
