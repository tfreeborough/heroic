/**
 * Find footage, from inside the editor (docs/design/desk-bank-footage.md):
 * everything in the footage bank in one grid, searched as you type. Tick
 * as many as you want and they go on the edit's footage list; nothing is
 * brought down, the edit keeps a reference and plays them from R2.
 *
 * The search forgives (a start of a word, a slip, letters missing) across
 * a video's name, subject, tags, kind, description and notes; behind it
 * the bank's own search adds what's close in meaning, and the moment that
 * matched.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type * as React from "react";
import { type AssetLite, type Hit, clock } from "../../lib/bank/types";
import { fuzzyScore, prepare } from "../../lib/fuzzy";
import { type BankState, bank } from "../bank";

/** How near in meaning (the bank's search, 0–1) a video has to be to sit under ones found by what was typed. Measured on the first 14 videos: a real likeness scores 0.4 and up, chance about 0.3. */
const CLOSE_ENOUGH = 0.36;

/** `close` = only the bank's search found it, and by meaning, not by a word. */
type Row = { asset: AssetLite; hit?: Hit; close?: boolean };

export const FootagePicker: React.FC<{
  /** The bank as the editor last saw it (null while it's being asked). */
  state: BankState | null;
  /** Why the bank couldn't be asked, when it couldn't. */
  err: string;
  /** Asset ids already on this edit's footage list. */
  inEdit: Set<string>;
  /** Put these on the edit's footage list. */
  onAdd: (assets: AssetLite[]) => void;
  onClose: () => void;
}> = ({ state, err, inEdit, onAdd, onClose }) => {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [subject, setSubject] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);

  const assets = state?.ready ? state.assets : [];

  // The bank's own search (meaning, and the moment that matched), a beat behind the keys.
  useEffect(() => {
    if (!q.trim() || !assets.length) return setHits(null), setSearching(false);
    setSearching(true);
    let live = true;
    const t = setTimeout(
      () =>
        void bank
          .search(q)
          .then((r) => live && setHits(r.hits))
          .catch(() => live && setHits(null))
          .finally(() => live && setSearching(false)),
      220,
    );
    return () => ((live = false), clearTimeout(t));
  }, [q, assets.length]);

  const items = useMemo(
    () =>
      [...assets]
        .sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1))
        .map((a) => ({
          asset: a,
          fields: prepare([
            [a.name, 4],
            [`${a.subject} ${a.tags.join(" ")} ${a.kind}`, 3],
            [`${a.description} ${a.note}`, 2],
            [`${a.fileName} ${a.source.title ?? ""} ${a.source.channel ?? ""}`, 1.5],
          ]),
        })),
    [assets],
  );

  const matched: Row[] = useMemo(() => {
    if (!q.trim()) return items.map(({ asset }) => ({ asset }));
    const hitOf = new Map((hits ?? []).map((h) => [h.id, h]));
    const scored = items.map((it) => ({ it, score: fuzzyScore(q, it.fields), hit: hitOf.get(it.asset.id) }));
    const typed = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
    // What only the bank's search found (a word in a moment or in what's said, or something close in meaning), in its order.
    const order = new Map((hits ?? []).map((h, i) => [h.id, i]));
    // A faint likeness is noise beside real matches: it's only offered when it's strong, or when there's nothing else.
    const more = scored.filter((s) => s.score === 0 && s.hit && (s.hit.why === "words" || s.hit.score >= CLOSE_ENOUGH || !typed.length)).sort((a, b) => order.get(a.hit!.id)! - order.get(b.hit!.id)!);
    return [...typed, ...more].map((s) => ({ asset: s.it.asset, hit: s.hit, close: s.score === 0 && s.hit?.why === "meaning" }));
  }, [items, q, hits]);
  const subjects = useMemo(() => [...new Set(assets.map((a) => a.subject).filter(Boolean))].sort(), [assets]);
  const fits = (r: Row, s: string) => !s || (s === "-" ? !r.asset.subject : r.asset.subject === s);
  const shown = matched.filter((r) => fits(r, subject));

  // A new search starts at the top.
  useEffect(() => void body.current?.scrollTo({ top: 0 }), [q, subject]);

  const tick = (id: string) => !inEdit.has(id) && setTicked((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  /** These onto the edit's list, in the order they were ticked. */
  const add = (ids: string[]) => {
    const picked = ids.flatMap((id) => assets.find((a) => a.id === id) ?? []);
    if (picked.length) onAdd(picked);
  };
  // Enter adds what's ticked; with nothing ticked, the first result.
  const enter = () => {
    const first = shown.find((r) => !inEdit.has(r.asset.id));
    if (ticked.length) add(ticked);
    else if (first) add([first.asset.id]);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const chips: [string, string][] = [["", "Everything"], ...subjects.map((s): [string, string] => [s, s]), ...(assets.some((a) => !a.subject) && subjects.length ? [["-", "No subject"] as [string, string]] : [])];

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal find" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2>Find footage</h2>
          <button className="ghost small" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
          <input type="text" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && enter()} placeholder="A name, a tag, a game, what happens in it…" style={{ flex: 1, fontSize: 16, padding: "11px 14px" }} autoFocus />
          {chips.length > 1 ? (
            <div className="chips" style={{ flexWrap: "nowrap" }}>
              {chips.map(([s, label]) => (
                <button key={s} className={`chip${subject === s ? " on" : ""}`} onClick={() => setSubject(s)}>
                  {label} <span className="muted">{matched.filter((r) => fits(r, s)).length}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="small muted">
          Tick the ones you want and add them to this edit's footage. They play straight from the bank, so nothing is copied onto this Mac. Not here? Add it on the Assets tab first.
          {searching ? " Still looking by meaning…" : ""}
          {err ? <span className="warn"> The bank can't be reached: {err}</span> : null}
          {state && !state.ready ? <span className="warn"> The footage bank isn't set up on this Desk. The Assets tab says how.</span> : null}
        </div>
        <div className="modal-body" ref={body}>
          {shown.length === 0 ? (
            <div className="panel muted">{!state && !err ? "Looking in the bank…" : q.trim() ? (searching ? "Nothing by name yet. Looking by meaning…" : "Nothing in the bank matches that.") : "Nothing in the bank yet. Add videos on the Assets tab."}</div>
          ) : (
            <div className="grid find-grid">
              {shown.map(({ asset: a, hit, close }) => {
                const have = inEdit.has(a.id);
                const on = ticked.includes(a.id);
                return (
                  <div
                    className={`card pick${on ? " on" : ""}${have ? " have" : ""}`}
                    key={a.id}
                    onClick={() => tick(a.id)}
                    onDoubleClick={() => !have && add([a.id])}
                    onMouseEnter={() => setHover(a.id)}
                    onMouseLeave={() => setHover((h) => (h === a.id ? null : h))}
                    title={have ? "Already in this edit's footage." : "Click to tick it; double-click to add just this one."}
                  >
                    <div className="thumb wide" style={{ position: "relative" }}>
                      {hover === a.id ? <video src={`${bank.video(a.id)}${hit?.at ? `#t=${hit.at}` : ""}`} autoPlay muted loop playsInline poster={bank.thumb(a.id)} /> : <img src={bank.thumb(a.id)} alt="" loading="lazy" />}
                      <span className="bank-len">{clock(a.facts.seconds)}</span>
                      {on ? <span className="find-tick">✓</span> : null}
                    </div>
                    <div className="body">
                      <div className="title" title={a.name}>
                        {a.name}
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        {a.subject ? <span className="badge">{a.subject}</span> : null}
                        {have ? <span className="badge ok">in this edit</span> : null}
                        <span className="small muted">{a.kind}</span>
                        {a.source.kind === "youtube" ? <span className="small muted">· {a.source.channel ?? "found online"}</span> : null}
                        {close ? (
                          <span className="small muted" title="Near in meaning to what you typed, not word for word.">
                            · close
                          </span>
                        ) : null}
                      </div>
                      {hit?.what ? (
                        <div className="small bank-hit">
                          <b>{clock(hit.at ?? 0)}</b> {hit.what}
                        </div>
                      ) : a.untagged ? (
                        <div className="small warn">Not described yet: {a.untagged}</div>
                      ) : (
                        <div className="small muted bank-desc">{a.description}</div>
                      )}
                      {a.tags.length ? <div className="small muted find-tags">{a.tags.join(" · ")}</div> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="row between">
          <span className="small muted">{ticked.length ? `${ticked.length} ticked` : "Nothing ticked yet. Enter adds the first result."}</span>
          <span className="row" style={{ gap: 8 }}>
            {ticked.length ? (
              <button className="ghost small" onClick={() => setTicked([])}>
                Untick
              </button>
            ) : null}
            <button disabled={!ticked.length} onClick={() => add(ticked)} title="Put them on this edit's footage list. From there, click one to place it at the playhead, or drag it onto a track.">
              {ticked.length > 1 ? `Add ${ticked.length} to this edit` : "Add to this edit"}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
};
