import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Asset, type AssetLite, type BankJob, type Hit, KINDS, STEP_LABEL, type Subject, clock, transcriptLines } from "../lib/bank/types";
import type { GameApi, GameInfo } from "./api";
import { type BankState, type Waiting, bank, gb } from "./bank";

/**
 * The footage bank (docs/design/desk-assets.md): every video the studio
 * has to cut from, kept in R2, each one described and tagged on the way in
 * so a search in plain words finds it. One bank for every game; the game
 * you're in only matters for Use in this game.
 */
export const Assets: React.FC<{ game: GameInfo; api: GameApi }> = ({ game, api }) => {
  const [state, setState] = useState<BankState | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [subject, setSubject] = useState("");
  const [kind, setKind] = useState("");
  const [whose, setWhose] = useState("");
  const [open, setOpen] = useState<{ id: string; at?: number } | null>(null);
  const [adding, setAdding] = useState<File[] | null>(null);
  const [linking, setLinking] = useState(false);
  const [editingSubjects, setEditingSubjects] = useState(false);
  const [uploads, setUploads] = useState<{ name: string; progress: number; error?: string }[]>([]);
  const [dropping, setDropping] = useState(false);
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [toast, setToast] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      bank
        .state()
        .then((s) => (setState(s), setErr("")))
        .catch((e: Error) => setErr(e.message)),
    [],
  );
  useEffect(() => void load(), [load]);
  useEffect(() => void bank.waiting(game.id).then(setWaiting, () => setWaiting(null)), [game.id, state?.assets.length]);

  // While anything's on its way in, keep looking.
  const busy = (state?.jobs ?? []).some((j) => j.state !== "done" && j.state !== "failed");
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 1500);
    return () => clearInterval(t);
  }, [busy, load]);

  // Search as you type, a beat behind the keys.
  useEffect(() => {
    if (!q.trim()) return setHits(null), setSearching(false);
    setSearching(true);
    let live = true;
    const t = setTimeout(
      () =>
        void bank
          .search(q)
          .then((r) => live && setHits(r.hits))
          .catch((e: Error) => live && setErr(e.message))
          .finally(() => live && setSearching(false)),
      220,
    );
    return () => ((live = false), clearTimeout(t));
  }, [q, state?.assets.length]);

  const assets = state?.assets ?? [];
  const shown = useMemo(() => {
    const byId = new Map(assets.map((a) => [a.id, a]));
    const rows: { a: AssetLite; hit?: Hit }[] = hits ? hits.flatMap((h) => (byId.has(h.id) ? [{ a: byId.get(h.id)!, hit: h }] : [])) : assets.map((a) => ({ a }));
    return rows.filter(({ a }) => (!subject || (subject === "-" ? !a.subject : a.subject === subject)) && (!kind || a.kind === kind) && (!whose || (whose === "found" ? a.source.kind === "youtube" : a.source.kind !== "youtube")));
  }, [assets, hits, subject, kind, whose]);
  const subjectsInUse = useMemo(() => [...new Set([...(state?.subjects.map((s) => s.name) ?? []), ...assets.map((a) => a.subject).filter(Boolean)])].sort(), [assets, state?.subjects]);

  const sendFiles = async (files: File[], opts: { subject?: string; hint?: string }) => {
    setUploads(files.map((f) => ({ name: f.name, progress: 0 })));
    // One after another: the uploads are local, it's the jobs behind them that take the time.
    for (const f of files) {
      try {
        await bank.upload(f, opts, (p) => setUploads((u) => u.map((x) => (x.name === f.name ? { ...x, progress: p } : x))));
        setUploads((u) => u.filter((x) => x.name !== f.name));
        void load();
      } catch (e) {
        setUploads((u) => u.map((x) => (x.name === f.name ? { ...x, error: (e as Error).message } : x)));
      }
    }
  };

  const use = async (id: string, range?: { start: number; end: number }) => {
    try {
      const job = await bank.use(game.id, id, range);
      setToast(`Bringing it down for ${game.name}…`);
      for (;;) {
        await new Promise((r) => setTimeout(r, 1200));
        const now = (await api.imports()).find((x) => x.id === job.id);
        if (!now) break;
        if (now.state === "failed") return setToast(`It didn't come down: ${now.error ?? "the convert failed"}`);
        if (now.state === "done") return setToast(`${now.file} is on the Clips page.`);
        setToast(`Bringing it down for ${game.name}… ${Math.round(now.progress * 100)}%`);
      }
    } catch (e) {
      setToast((e as Error).message);
    }
  };

  if (!state) return <div className="muted">{err || "loading…"}</div>;
  if (!state.ready)
    return (
      <div className="panel stack">
        <h2>The footage bank</h2>
        <div>
          It keeps its videos in R2, and the Desk can't see your R2 keys. Four lines go in <span className="mono">apps/desk/.env</span>, then restart the Desk:
        </div>
        <pre className="log">{"R2_ACCOUNT_ID=…\nR2_ACCESS_KEY_ID=…\nR2_SECRET_ACCESS_KEY=…\nR2_BUCKET=…"}</pre>
      </div>
    );

  const jobs = state.jobs.filter((j) => j.state !== "done");
  return (
    <div
      className={`stack${dropping ? " dropping" : ""}`}
      style={{ gap: 18 }}
      onDragOver={(e) => (e.preventDefault(), setDropping(true))}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|mkv|webm)$/i.test(f.name));
        if (files.length) setAdding(files);
      }}
    >
      {dropping ? <div className="dropzone">Drop to add to the footage bank</div> : null}

      <div className="row between" style={{ alignItems: "flex-end" }}>
        <div className="stack" style={{ gap: 4 }}>
          <h2>Footage bank</h2>
          <span className="small muted">
            {assets.length} video{assets.length === 1 ? "" : "s"} · {gb(state.bytes)} in R2{state.spent ? ` · $${state.spent.toFixed(2)} spent describing them` : ""} ·{" "}
            <button className="link small" title="Something added from another machine shows up after this" onClick={() => void bank.refresh().then(load, (e: Error) => setErr(e.message))}>
              Look in R2 again
            </button>
          </span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button onClick={() => picker.current?.click()} title="Videos from this Mac. Or drop them anywhere on this page.">
            Add footage
          </button>
          <input ref={picker} type="file" accept="video/*,.mkv" multiple hidden onChange={(e) => (e.target.files?.length && setAdding([...e.target.files]), (e.target.value = ""))} />
          <button className="ghost" onClick={() => setLinking(true)} title="Paste a YouTube link and the Desk fetches the video into the bank.">
            From a link…
          </button>
          <button className="ghost" onClick={() => setEditingSubjects(true)} title="The games and things the Desk should recognise in footage, so every clip of one gets filed under its name.">
            Known subjects ({state.subjects.length})
          </button>
        </div>
      </div>

      {err ? <div className="warn">{err}</div> : null}
      {!state.claude ? <div className="warn small">There's no ANTHROPIC_API_KEY in apps/desk/.env, so videos go in without a description or tags.</div> : null}
      {!state.whisper ? <div className="warn small">Whisper isn't installed on this Mac yet, so videos go in without a transcript. Open any edit's voice tools to install it.</div> : null}

      {waiting && waiting.waiting > 0 ? (
        <div className="panel row between" style={{ padding: "12px 16px" }}>
          <span>
            {game.name} has {waiting.waiting} recording{waiting.waiting === 1 ? "" : "s"} on its Clips page that {waiting.waiting === 1 ? "isn't" : "aren't"} in the bank ({gb(waiting.bytes)}, {clock(waiting.seconds)} of video). They stay on the Clips page either way.
          </span>
          <span className="row" style={{ gap: 8 }}>
            <button className="ghost small" onClick={() => void bank.adopt(game.id, 3).then(load, (e: Error) => setErr(e.message))} title="The three smallest, to see what the descriptions are like and what they cost.">
              Try 3
            </button>
            <button
              className="ghost small"
              onClick={() => confirm(`Describe and add all ${waiting.waiting} to the bank?\n\nA rough guide is 3 cents a minute of video, so about $${Math.max(1, Math.round((waiting.seconds / 60) * 0.03))} for these.`) && void bank.adopt(game.id).then(load, (e: Error) => setErr(e.message))}
            >
              Add them all
            </button>
          </span>
        </div>
      ) : null}

      {uploads.length || jobs.length ? (
        <div className="panel jobs">
          {uploads.map((u) => (
            <div className="job" key={`u-${u.name}`}>
              <span className={u.error ? "warn" : ""}>{u.error ? `✖ ${u.name}: ${u.error}` : `${u.name} · uploading`}</span>
              <div className="progress">
                <div style={{ width: `${Math.round(u.progress * 100)}%`, height: "100%", background: "var(--sand)" }} />
              </div>
              <span className="small muted">{Math.round(u.progress * 100)}%</span>
            </div>
          ))}
          {jobs.map((j) => (
            <JobRow job={j} key={j.id} />
          ))}
        </div>
      ) : null}

      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in your own words: a game, what happens, something said…" style={{ flex: 1, fontSize: 16, padding: "11px 14px" }} autoFocus />
        <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ width: "auto" }} title="Which game or subject">
          <option value="">Any subject</option>
          {subjectsInUse.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
          <option value="-">No subject</option>
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: "auto" }}>
          <option value="">Any kind</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <select value={whose} onChange={(e) => setWhose(e.target.value)} style={{ width: "auto" }} title="Your own recordings, or videos fetched from the web">
          <option value="">Mine and found</option>
          <option value="mine">Mine</option>
          <option value="found">Found online</option>
        </select>
      </div>

      {assets.length === 0 ? (
        <div className="panel muted">Nothing in the bank yet. Drop videos on this page, or paste a YouTube link with From a link. Each one is watched, transcribed, described and tagged as it goes in, which takes a minute or two a video.</div>
      ) : shown.length === 0 ? (
        <div className="muted">{searching ? "searching…" : q.trim() ? "Nothing in the bank matches that." : "Nothing in the bank fits those filters."}</div>
      ) : (
        <>
          {hits ? (
            <div className="small muted">
              {shown.length} match{shown.length === 1 ? "" : "es"}
              {shown.some((r) => r.hit?.why === "meaning") ? ". The ones marked close are near in meaning rather than word for word." : ""}
            </div>
          ) : null}
          <div className="grid bank-grid">
            {shown.map(({ a, hit }) => (
              <div className="card pick" key={a.id} onClick={() => setOpen({ id: a.id, at: hit?.at })}>
                <div className="thumb wide" style={{ position: "relative" }}>
                  <img src={bank.thumb(a.id)} alt="" loading="lazy" />
                  <span className="bank-len">{clock(a.facts.seconds)}</span>
                </div>
                <div className="body">
                  <div className="title" title={a.name}>
                    {a.name}
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {a.subject ? <span className="badge">{a.subject}</span> : null}
                    <span className="small muted">{a.kind}</span>
                    {a.source.kind === "youtube" ? <span className="small muted">· {a.source.channel ?? "found online"}</span> : null}
                    {hit?.why === "meaning" ? <span className="small muted">· close</span> : null}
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
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {adding ? <AddDialog files={adding} subjects={state.subjects} onClose={() => setAdding(null)} onAdd={(opts) => (setAdding(null), void sendFiles(adding, opts))} /> : null}
      {linking ? <LinkDialog subjects={state.subjects} ytdlp={state.ytdlp} onClose={() => setLinking(false)} onDone={() => (setLinking(false), void load())} /> : null}
      {editingSubjects ? <SubjectsDialog subjects={state.subjects} onClose={() => (setEditingSubjects(false), void load())} /> : null}
      {open ? <AssetView key={open.id} id={open.id} at={open.at} game={game} subjects={state.subjects} busy={state.jobs.some((j) => j.asset === open.id && j.state === "tagging")} onClose={() => setOpen(null)} onChanged={load} onUse={(range) => void use(open.id, range)} /> : null}
      {toast ? (
        <div className="toast" onClick={() => setToast("")}>
          {toast}
        </div>
      ) : null}
    </div>
  );
};

const JobRow: React.FC<{ job: BankJob }> = ({ job }) => (
  <div className="job">
    <span className={job.state === "failed" ? "warn" : ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
      {job.state === "failed" ? `✖ ${job.name}: ${job.error}` : `${job.name} · ${STEP_LABEL[job.state]}`}
    </span>
    <div className="progress">{job.state !== "failed" ? <div className={job.progress === undefined && job.state !== "waiting" ? "bank-pulse" : ""} style={{ width: `${Math.round((job.state === "waiting" ? 0 : job.progress ?? 1) * 100)}%`, height: "100%", background: "var(--sand)" }} /> : null}</div>
    <span className="small muted">{job.progress !== undefined && job.state !== "failed" ? `${Math.round(job.progress * 100)}%` : ""}</span>
  </div>
);

/** The subject picker and the "these are…" line, shared by Add footage and From a link. */
const About: React.FC<{ subjects: Subject[]; subject: string; hint: string; onSubject: (s: string) => void; onHint: (h: string) => void; many: boolean }> = ({ subjects, subject, hint, onSubject, onHint, many }) => (
  <>
    <label className="field">
      <span className="small muted">{many ? "These are footage of" : "This is footage of"}</span>
      <select value={subject} onChange={(e) => onSubject(e.target.value)}>
        <option value="">Work it out from the video</option>
        {subjects.map((s) => (
          <option key={s.name} value={s.name}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
    <label className="field">
      <span className="small muted">Anything worth knowing (optional). It's read when the video is described.</span>
      <textarea value={hint} onChange={(e) => onHint(e.target.value)} placeholder={many ? "What these are, where they're from, what you'd want to find them by" : "What this is, where it's from, what you'd want to find it by"} />
    </label>
  </>
);

const AddDialog: React.FC<{ files: File[]; subjects: Subject[]; onAdd: (opts: { subject?: string; hint?: string }) => void; onClose: () => void }> = ({ files, subjects, onAdd, onClose }) => {
  const [subject, setSubject] = useState("");
  const [hint, setHint] = useState("");
  const total = files.reduce((s, f) => s + f.size, 0);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" style={{ width: "min(560px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <h2>
          Add {files.length} video{files.length === 1 ? "" : "s"} to the bank
        </h2>
        <div className="small muted" style={{ maxHeight: 110, overflow: "auto" }}>
          {files.map((f) => f.name).join(" · ")} ({gb(total)})
        </div>
        <About subjects={subjects} subject={subject} hint={hint} onSubject={setSubject} onHint={setHint} many={files.length > 1} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button onClick={() => onAdd({ subject: subject || undefined, hint: hint.trim() || undefined })}>Add to the bank</button>
        </div>
      </div>
    </div>
  );
};

const LinkDialog: React.FC<{ subjects: Subject[]; ytdlp: boolean; onDone: () => void; onClose: () => void }> = ({ subjects, ytdlp, onDone, onClose }) => {
  const [url, setUrl] = useState("");
  const [subject, setSubject] = useState("");
  const [hint, setHint] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" style={{ width: "min(560px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <h2>A video from a link</h2>
        {ytdlp ? (
          <>
            <div className="small muted">Paste a YouTube link. The Desk fetches the video (up to 1080p), keeps the channel and the link with it so you know whose it is, then describes it like any other.</div>
            <input type="text" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" autoFocus />
            <About subjects={subjects} subject={subject} hint={hint} onSubject={setSubject} onHint={setHint} many={false} />
            {err ? <div className="warn small">{err}</div> : null}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="ghost" onClick={onClose}>
                Cancel
              </button>
              <button disabled={!url.trim()} onClick={() => void bank.link(url, { subject: subject || undefined, hint: hint.trim() || undefined }).then(onDone, (e: Error) => setErr(e.message))}>
                Fetch it
              </button>
            </div>
          </>
        ) : (
          <>
            <div>Fetching from a link needs a small tool called yt-dlp, which isn't on this Mac yet. One line in a terminal, then come back:</div>
            <pre className="log">brew install yt-dlp</pre>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="ghost" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const SubjectsDialog: React.FC<{ subjects: Subject[]; onClose: () => void }> = ({ subjects, onClose }) => {
  const [list, setList] = useState<Subject[]>(subjects.length ? subjects : [{ name: "", looks: "", refs: [] }]);
  const [err, setErr] = useState("");
  const set = (i: number, patch: Partial<Subject>) => setList((l) => l.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" style={{ width: "min(760px, 100%)" }} onClick={(e) => e.stopPropagation()}>
        <h2>Known subjects</h2>
        <div className="small muted">
          The games and things the Desk should recognise on sight, so every clip of one is filed under its name and a search for the name finds them all. Say what each looks like in a sentence or two. A reference picture or two helps a lot: open any video of it in the bank and press Use as a reference under a frame. Videos already in the bank only pick up a new subject when you Re-tag them.
        </div>
        <div className="modal-body stack">
          {list.map((s, i) => (
            <div className="panel stack" style={{ padding: 12, gap: 8 }} key={i}>
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <input type="text" value={s.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Its name, as you'd search for it" />
                <button className="danger small" onClick={() => setList((l) => l.filter((_, n) => n !== i))}>
                  Remove
                </button>
              </div>
              <textarea value={s.looks} onChange={(e) => set(i, { looks: e.target.value })} placeholder="What it looks like: the view, the art style, the setting, anything always on screen" />
              {s.refs.length ? (
                <div className="row" style={{ gap: 8 }}>
                  {s.refs.map((r) => (
                    <span key={r} style={{ position: "relative" }}>
                      <img src={bank.ref(r)} alt="" style={{ height: 72, borderRadius: 6, display: "block" }} />
                      <button className="small bank-x" title="Take this picture off" onClick={() => set(i, { refs: s.refs.filter((x) => x !== r) })}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          <button className="ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setList((l) => [...l, { name: "", looks: "", refs: [] }])}>
            Add a subject
          </button>
        </div>
        {err ? <div className="warn small">{err}</div> : null}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button onClick={() => void bank.saveSubjects(list).then(onClose, (e: Error) => setErr(e.message))}>Save</button>
        </div>
      </div>
    </div>
  );
};

/** One video: play it, read what's known about it, correct that, take it (or a stretch of it) into the game. */
const AssetView: React.FC<{ id: string; at?: number; game: GameInfo; subjects: Subject[]; busy: boolean; onClose: () => void; onChanged: () => void; onUse: (range?: { start: number; end: number }) => void }> = ({ id, at, game, subjects, busy, onClose, onChanged, onUse }) => {
  const [a, setA] = useState<Asset | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"moments" | "said" | "frames">("moments");
  const [range, setRange] = useState<{ start: number; end: number } | null>(null);
  const [tags, setTags] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const read = useCallback(() => bank.asset(id).then((x) => (setA(x), setTags(x.tags.join(", "))), (e: Error) => setErr(e.message)), [id]);
  useEffect(() => void read(), [read]);
  // A re-tag that's just finished: show what it wrote.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) void read().then(onChanged);
    wasBusy.current = busy;
  }, [busy, read, onChanged]);

  const seek = (t: number) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = t;
    void v.play().catch(() => {});
  };
  const save = (patch: Parameters<typeof bank.save>[1]) =>
    void bank.save(id, patch).then(
      (x) => (setA(x), setTags(x.tags.join(", ")), onChanged()),
      (e: Error) => setErr(e.message),
    );
  const now = () => video.current?.currentTime ?? 0;

  if (!a)
    return (
      <div className="modal-back" onClick={onClose}>
        <div className="modal muted">{err || "loading…"}</div>
      </div>
    );
  const lines = a.spoken === "none" ? [] : transcriptLines(a.transcript);
  const locked = (k: string) => a.locked.includes(k);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal bank-view" onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ flexWrap: "nowrap" }}>
          <input type="text" className="bank-name" defaultValue={a.name} key={a.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== a.name && save({ name: e.target.value })} />
          <button className="ghost small" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="bank-cols">
          <div className="stack" style={{ minWidth: 0 }}>
            <video ref={video} src={bank.video(a.id)} poster={bank.thumb(a.id)} controls playsInline className="bank-video" onLoadedMetadata={() => at !== undefined && at > 0 && video.current && (video.current.currentTime = at)} />
            <div className="row" style={{ gap: 8 }}>
              <button onClick={() => onUse()} title={`Bring the whole video into ${game.name}'s Clips page, ready to edit`}>
                Use in {game.name}
              </button>
              <button className="ghost small" onClick={() => setRange((r) => ({ start: Math.min(now(), (r?.end ?? a.facts.seconds) - 0.5), end: r?.end ?? Math.min(a.facts.seconds, now() + 10) }))} title="Use only a stretch: this is where it starts">
                Start here
              </button>
              <button className="ghost small" onClick={() => setRange((r) => ({ start: r?.start ?? Math.max(0, now() - 10), end: Math.max(now(), (r?.start ?? 0) + 0.5) }))} title="Use only a stretch: this is where it ends">
                End here
              </button>
              {range ? (
                <>
                  <button className="small" onClick={() => onUse(range)}>
                    Use {clock(range.start)} to {clock(range.end)}
                  </button>
                  <button className="link small" onClick={() => setRange(null)}>
                    clear
                  </button>
                </>
              ) : null}
            </div>
            <div className="row" style={{ gap: 4 }}>
              {(["moments", "said", "frames"] as const).map((t) => (
                <button key={t} className={`chip${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>
                  {t === "moments" ? `What happens (${a.moments.length})` : t === "said" ? `What's said (${lines.length})` : `Frames looked at (${a.frames.length})`}
                </button>
              ))}
            </div>
            <div className="bank-list">
              {tab === "moments" ? (
                a.moments.length ? (
                  a.moments.map((m, i) => (
                    <div className="bank-line" key={i} onClick={() => seek(m.start)}>
                      <b>{clock(m.start)}</b>
                      <span>{m.what}</span>
                      <button
                        className="link small"
                        title="Use just this moment, with a couple of seconds either side"
                        onClick={(e) => (e.stopPropagation(), setRange({ start: Math.max(0, m.start - 2), end: Math.min(a.facts.seconds, m.end + 2) }))}
                      >
                        take
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="muted small">No moments written down yet.</div>
                )
              ) : tab === "said" ? (
                lines.length ? (
                  lines.map((l, i) => (
                    <div className="bank-line" key={i} onClick={() => seek(l.at)}>
                      <b>{clock(l.at)}</b>
                      <span>{l.text}</span>
                    </div>
                  ))
                ) : (
                  <div className="muted small">Nobody's talking in this one.</div>
                )
              ) : (
                <div className="bank-frames">
                  {a.frames.map((t, i) => (
                    <div key={i} className="stack" style={{ gap: 3 }}>
                      <img src={bank.frame(a.id, i)} alt="" loading="lazy" onClick={() => seek(t)} title={`Go to ${clock(t)}`} />
                      <span className="small muted row" style={{ gap: 4, justifyContent: "space-between" }}>
                        {clock(t)}
                        {subjects.length ? (
                          <select
                            value=""
                            className="bank-refpick"
                            title="Use this frame as a reference picture for a known subject"
                            onChange={(e) => e.target.value && void bank.addRef(e.target.value, a.id, i).then(() => (setErr(""), onChanged()), (x: Error) => setErr(x.message))}
                          >
                            <option value="">Use as a reference…</option>
                            {subjects.map((s) => (
                              <option key={s.name} value={s.name}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="stack bank-side">
            {a.untagged ? <div className="warn small">Not described yet: {a.untagged}</div> : null}
            <div className="fields">
              <label className="field">
                <span className="small muted">Subject{locked("subject") ? " (yours)" : ""}</span>
                <select value={a.subject} onChange={(e) => save({ subject: e.target.value })}>
                  <option value="">None</option>
                  {[...new Set([...subjects.map((s) => s.name), ...(a.subject ? [a.subject] : [])])].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="small muted">Kind{locked("kind") ? " (yours)" : ""}</span>
                <select value={a.kind} onChange={(e) => save({ kind: e.target.value as Asset["kind"] })}>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span className="small muted">Tags, with commas between{locked("tags") ? " (yours)" : ""}</span>
              <textarea
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                onBlur={() => {
                  const next = tags.split(",").map((t) => t.toLowerCase().trim()).filter(Boolean);
                  if (next.join("|") !== a.tags.join("|")) save({ tags: next });
                }}
                style={{ minHeight: 58 }}
              />
            </label>
            <label className="field">
              <span className="small muted">What it is{locked("description") ? " (yours)" : ""}</span>
              <textarea defaultValue={a.description} key={a.description} onBlur={(e) => e.target.value.trim() !== a.description && save({ description: e.target.value })} style={{ minHeight: 120 }} />
            </label>
            <label className="field">
              <span className="small muted">Your note. Searched, and never rewritten.</span>
              <textarea defaultValue={a.note} key={`n${a.note}`} onBlur={(e) => e.target.value !== a.note && save({ note: e.target.value })} />
            </label>
            <label className="field">
              <span className="small muted">What the Desk is told before it describes this one</span>
              <textarea defaultValue={a.hint} key={`h${a.hint}`} onBlur={(e) => e.target.value !== a.hint && save({ hint: e.target.value })} style={{ minHeight: 48 }} />
            </label>
            <div className="small muted stack" style={{ gap: 3 }}>
              <span>
                {clock(a.facts.seconds)} · {a.facts.width}×{a.facts.height} · {a.facts.fps} fps · {gb(a.facts.bytes)} · added {a.addedAt.slice(0, 10)}
              </span>
              {a.source.kind === "youtube" ? (
                <span>
                  Found online, from {a.source.channel ?? "an unknown channel"}
                  {a.source.uploadedAt ? ` (${a.source.uploadedAt})` : ""}:{" "}
                  <a href={a.source.url} target="_blank" rel="noreferrer">
                    the original
                  </a>
                </span>
              ) : a.source.kind === "desk" ? (
                <span>From the Clips page: {a.source.file}</span>
              ) : (
                <span>Added from this Mac as {a.fileName}</span>
              )}
              {a.usage ? <span>Describing it cost ${a.usage.cost.toFixed(3)}</span> : null}
            </div>
            {err ? <div className="warn small">{err}</div> : null}
            <div className="row" style={{ gap: 8, marginTop: "auto" }}>
              <button className="ghost small" disabled={busy} onClick={() => void bank.retag(a.id).then(onChanged, (e: Error) => setErr(e.message))} title="Look at it again and rewrite the description, tags and moments. Anything marked (yours) is kept.">
                {busy ? "Describing it again…" : "Re-tag"}
              </button>
              {a.locked.length ? (
                <button className="link small" onClick={() => save({ unlock: a.locked })} title="Let the next Re-tag rewrite the fields you set by hand">
                  hand it all back
                </button>
              ) : null}
              <a className="small" href={`${bank.video(a.id)}?original=1`} target="_blank" rel="noreferrer" style={{ marginLeft: "auto" }}>
                the original file
              </a>
              <button
                className="danger small"
                onClick={async () => {
                  if (!confirm(`Delete "${a.name}" from the bank?\n\nIt's removed from R2 for good. Copies already on a game's Clips page stay.`)) return;
                  try {
                    let r = await bank.remove(a.id);
                    // An edit plays it straight from the bank: say which, and ask again.
                    if ("used" in r) {
                      if (!confirm(`${r.error}\n\nDelete it from the bank anyway?`)) return;
                      r = await bank.remove(a.id, true);
                    }
                    onChanged();
                    onClose();
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
