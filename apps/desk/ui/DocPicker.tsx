import { useCallback, useEffect, useRef, useState } from "react";
import { type GameApi, fmtDate } from "./api";
import { type DocEntry, type DocTab, docLink } from "../lib/doc";

/**
 * The Google Docs in the game's Video Scripts folder and any extra folders it
 * names (docs/design/desk-docs.md), newest first, to pull one into a script. When the Desk can't see the folder
 * yet, the one-time setup line, ready to copy.
 *
 * A Doc with tabs (a version of the script in each) asks which tab before it's
 * pulled; a Doc with one tab goes straight through.
 *
 * Drive can take a minute to list the folders (rclone's shared login is
 * rationed), so the server hands back the list it last had when Drive is slow
 * and this asks again behind it. A Doc's link pasted into the search box skips
 * the list altogether: that Doc is pulled by its id, on the link's tab if it
 * names one, whether or not it's in the scripts folders.
 */
export const DocPicker: React.FC<{ api: GameApi; current?: string; currentTab?: string; onPick: (doc: DocEntry, tab?: DocTab) => void; onClose: () => void }> = ({ api, current, currentTab, onPick, onClose }) => {
  const [docs, setDocs] = useState<DocEntry[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  /** The Doc that's been clicked, while its tabs are looked up (`tabs` null) and then chosen from. */
  const [chosen, setChosen] = useState<{ doc: DocEntry; tabs: DocTab[] | null; err?: string } | null>(null);
  /** The list on show is an older one: Drive hadn't answered in time, and is being asked again behind it. */
  const [checking, setChecking] = useState(false);
  /** The newest ask: an older one that lands late is dropped. */
  const asks = useRef(0);
  const load = useCallback(
    (fresh: boolean) => {
      const mine = ++asks.current;
      setErr("");
      setChecking(false);
      void api
        .docs(fresh)
        .then((r) => {
          if (asks.current !== mine) return;
          setDocs(r.docs);
          if (!r.stale) return;
          // Wait for Drive behind the list that's showing; if it fails, the older list stays.
          setChecking(true);
          void api
            .docs(true)
            .then((now) => asks.current === mine && setDocs(now.docs))
            .catch(() => {})
            .finally(() => asks.current === mine && setChecking(false));
        })
        .catch((e: Error) => asks.current === mine && (setErr(e.message), setDocs([])));
    },
    [api],
  );
  useEffect(() => {
    load(false);
    return () => void asks.current++;
  }, [load]);
  /** The Doc whose tabs are being asked for: an answer for any other (he went back, or clicked another) is dropped. */
  const asked = useRef("");
  /** `wantTab`: the tab a pasted link is on. If the Doc still has it, that's the pick and nothing is asked. */
  const choose = (picked: DocEntry, wantTab?: string) => {
    asked.current = picked.id;
    setChosen({ doc: picked, tabs: null });
    void api
      .docTabs(picked.id)
      .then((r) => {
        if (asked.current !== picked.id) return;
        // Its name as Google has it now: a Doc from a pasted link comes with none.
        const doc = { ...picked, name: r.name || picked.name || "Untitled Doc" };
        const want = wantTab ? r.tabs.find((t) => t.id === wantTab) : undefined;
        if (r.tabs.length > 1 && want) onPick(doc, want);
        else if (r.tabs.length > 1) setChosen({ doc, tabs: r.tabs });
        else onPick(doc);
      })
      .catch((e: Error) => asked.current === picked.id && setChosen({ doc: picked, tabs: [], err: e.message }));
  };
  const back = () => {
    asked.current = "";
    setChosen(null);
  };
  // The setup line, when that's what's wrong: it's the part after the colon that starts "rclone config".
  const setup = /rclone config create .*/.exec(err)?.[0];
  // A Doc's link in the search box: that Doc, straight from Google, listed here or not.
  const link = docLink(q);
  const linked: DocEntry | undefined = link ? ((docs ?? []).find((d) => d.id === link.id) ?? { id: link.id, name: "", path: "", modified: "" }) : undefined;
  const needle = q.trim().toLowerCase();
  // Where a Doc sits: the extra folder's name (if it's in one), then any subfolders.
  const where = (d: DocEntry) => [d.folder?.name, d.path.includes("/") ? d.path.slice(0, d.path.lastIndexOf("/")) : ""].filter(Boolean).join("/");
  const shown = (docs ?? []).filter((d) => !needle || `${d.name} ${where(d)}`.toLowerCase().includes(needle));
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal doc-picker" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2>{chosen?.tabs?.length ? "Which tab?" : "Pull a Google Doc"}</h2>
          <span className="row" style={{ gap: 8 }}>
            {chosen ? (
              <button className="ghost small" onClick={back}>
                Back to the Docs
              </button>
            ) : (
              <button className="ghost small" onClick={() => (setDocs(null), load(true))}>
                Look again
              </button>
            )}
            <button className="ghost small" onClick={onClose}>
              Close
            </button>
          </span>
        </div>
        {chosen ? (
          <div className="modal-body stack" style={{ gap: 4 }}>
            <div className="small muted" style={{ marginBottom: 6 }}>
              {chosen.doc.name || "The Doc at that link"}
              {chosen.tabs?.length ? " has more than one tab. Only the one you pick is pulled, and Pull the latest keeps to it." : ""}
            </div>
            {chosen.tabs === null ? (
              <div className="muted small">Looking at its tabs…</div>
            ) : chosen.err ? (
              <div className="stack small" style={{ gap: 8 }}>
                <div className="warn">Couldn't open this Doc: {chosen.err}</div>
                <div className="row" style={{ gap: 12 }}>
                  <button className="small" onClick={() => choose(chosen.doc)}>
                    Try again
                  </button>
                  <button className="ghost small" onClick={() => onPick(chosen.doc)} title="Every tab of the Doc, one after another, as it was before the Desk knew about tabs.">
                    Pull the whole Doc
                  </button>
                </div>
              </div>
            ) : (
              chosen.tabs.map((t) => (
                <button key={t.id} className={`doc-row${chosen.doc.id === current && t.id === currentTab ? " on" : ""}`} style={t.depth ? { marginLeft: t.depth * 18 } : undefined} onClick={() => onPick(chosen.doc, t)}>
                  <span className="first">{t.name}</span>
                </button>
              ))
            )}
          </div>
        ) : (
          <>
            <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="search your scripts folders, or paste a Doc's link…" autoFocus />
            <div className="modal-body stack" style={{ gap: 4 }}>
              {checking && !linked ? <div className="small muted">Drive is slow to answer just now, so this is the list from earlier. Still checking for anything new: a Doc that's missing can be pulled by pasting its link above.</div> : null}
              {linked && link ? (
                <button className={`doc-row${linked.id === current ? " on" : ""}`} onClick={() => choose(linked, link.tab)}>
                  <span className="first">{linked.name || "Pull the Doc at this link"}</span>
                  <span className="small muted">{link.tab ? "the tab the link is on" : "from its link"}</span>
                </button>
              ) : docs === null ? (
                <div className="muted small">Looking in Drive…</div>
              ) : err ? (
                <div className="stack small" style={{ gap: 8 }}>
                  <div className="warn">{setup ? err.slice(0, err.indexOf(setup)).replace(/[:\s]+$/, ".") : err}</div>
                  {setup ? (
                    <>
                      <pre className="log">{setup}</pre>
                      <div className="row" style={{ gap: 12 }}>
                        <button className="small" onClick={() => void navigator.clipboard.writeText(setup)}>
                          Copy it
                        </button>
                        <span className="muted">Run it in a terminal, say yes in the browser it opens, then Look again.</span>
                      </div>
                    </>
                  ) : null}
                </div>
              ) : shown.length === 0 ? (
                <div className="muted small">{needle ? "No Doc matches that." : "No Google Docs in your scripts folders yet."}</div>
              ) : (
                shown.map((d) => (
                  <button key={d.id} className={`doc-row${d.id === current ? " on" : ""}`} onClick={() => choose(d)}>
                    <span className="first">{d.name}</span>
                    <span className="small muted">
                      {where(d) ? `${where(d)} · ` : ""}edited {fmtDate(d.modified)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
