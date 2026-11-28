/**
 * The script page's Pictures stage for a video cut from the maker's OWN
 * FOOTAGE (docs/design/desk-own-footage.md): no pictures at all. What's
 * left of the plan is what the score and YouTube need: each beat's music
 * mood, and where the chapters start. One small Claude call fills them in;
 * every one is Tom's to change.
 *
 * VisualsSwitch is the choice itself, shown at the top of the stage in
 * both modes.
 */
import type * as React from "react";
import { useMemo } from "react";
import type { Script } from "./api";
import { type Beat, CHAPTER_GAP, type PlanState, SCORE_MOODS, type ScoreMood, VISUALS, type Visuals, allowedChapters, beatStarts, visualsOf } from "../lib/scripts";

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;

export const VisualsSwitch: React.FC<{ s: Script; disabled?: boolean; onChange: (v: Visuals) => void }> = ({ s, disabled, onChange }) => {
  const now = visualsOf(s);
  return (
    <div className="row" style={{ gap: 8, alignItems: "center" }}>
      <span className="small muted">On screen while you talk:</span>
      {(Object.keys(VISUALS) as Visuals[]).map((k) => (
        <button
          key={k}
          className={`chip ${now === k ? "on" : ""}`}
          disabled={disabled}
          onClick={() => now !== k && onChange(k)}
          title={k === "footage" ? "You cut your own footage in the editor. No pictures are planned or made; the terminal line, the chapters and the score stay." : "A picture per beat, built out of glyphs while you say it."}
        >
          {VISUALS[k]}
        </button>
      ))}
    </div>
  );
};

export const FootageStep: React.FC<{
  s: Script;
  claude: boolean;
  busy: string;
  planning: PlanState | null;
  onPlan: () => void;
  onBeat: (beatId: string, f: (b: Beat) => Beat) => void;
}> = ({ s, claude, busy, planning, onPlan, onBeat }) => {
  const beats = s.long?.beats ?? [];
  const planned = beats.some((b) => b.mood);
  const running = planning?.state === "running";
  const starts = useMemo(() => beatStarts(beats), [beats]);
  const allowed = useMemo(() => allowedChapters(beats), [beats]);
  const chapters = beats.filter((b) => b.chapter?.trim());
  return (
    <div className="panel stack" style={{ gap: 12 }}>
      <div className="small muted" style={{ maxWidth: 820 }}>
        This video is cut from your own footage, so there are no pictures to plan or make. Record, organise, then open the edit and lay your footage against your voice. The words still run along the foot as the terminal line. All that's planned here is the music's mood for each beat (the score follows them) and where the chapters start.
      </div>
      <div className="row" style={{ gap: 12 }}>
        <button onClick={onPlan} disabled={!claude || Boolean(busy) || running} title={claude ? "One small call over the whole script: a mood for the music under every beat, and chapters where the story turns. Your Doc's headings become chapters." : "Needs ANTHROPIC_API_KEY in apps/desk/.env"}>
          {running ? "planning…" : planned ? "Plan the music and chapters again" : "Plan the music and chapters"}
        </button>
        {planned ? <span className="small muted">Planning again replaces every mood and chapter below.</span> : <span className="small muted">Skip it and every beat plays as "focus", with no chapters.</span>}
      </div>
      <div className="small muted">
        {chapters.length
          ? `Chapters: ${chapters.map((b) => `${b.chapter} (${fmtTime(starts[beats.indexOf(b)]!)})${allowed.has(b.id) ? "" : " ✖ too close"}`).join(" · ")}. YouTube only shows its chapter bar with three or more.`
          : "No chapters yet. Add one on the beat it starts at."}
      </div>
      <div className="stack" style={{ gap: 2 }}>
        {beats.map((b, i) => (
          <div key={b.id} className="stack" style={{ gap: 4, padding: "6px 0", borderTop: i ? "1px solid var(--line)" : undefined }}>
            {b.chapter !== undefined ? (
              <div className="row" style={{ gap: 8 }}>
                <span className="small muted">chapter</span>
                <input type="text" value={b.chapter} onChange={(e) => onBeat(b.id, (x) => ({ ...x, chapter: e.target.value }))} placeholder="Two to four words" style={{ flex: 1, maxWidth: 360 }} />
                {!allowed.has(b.id) && b.chapter.trim() ? <span className="small warn">{`within ${CHAPTER_GAP}s of the chapter before (it won't show)`}</span> : null}
                <button className="link small" onClick={() => onBeat(b.id, (x) => ({ ...x, chapter: undefined }))} title="No chapter here">
                  remove
                </button>
              </div>
            ) : null}
            <div className="row" style={{ gap: 10, alignItems: "baseline", flexWrap: "nowrap" }}>
              <span className="small muted" style={{ width: 64, flex: "none" }}>
                {i + 1} · {fmtTime(starts[i] ?? 0)}
              </span>
              <span className="small" style={{ flex: 1, minWidth: 0 }}>
                {b.text}
              </span>
              <select
                value={b.mood?.mood ?? ""}
                title="What the music under this beat feels like"
                onChange={(e) => onBeat(b.id, (x) => (e.target.value ? { ...x, mood: { intensity: 0.4, ...x.mood, mood: e.target.value as ScoreMood } } : { ...x, mood: undefined }))}
                style={{ flex: "none", width: 120 }}
              >
                <option value="">focus (unset)</option>
                {SCORE_MOODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <label className="small muted" style={{ flex: "none", display: "inline-flex", gap: 4, alignItems: "center" }} title="The one or two beats the whole video turns on: the music steps up a key">
                <input type="checkbox" checked={Boolean(b.mood?.lift)} onChange={(e) => onBeat(b.id, (x) => ({ ...x, mood: { mood: "focus", intensity: 0.4, ...x.mood, lift: e.target.checked || undefined } }))} />
                big moment
              </label>
              {b.chapter === undefined ? (
                <button className="link small" style={{ flex: "none" }} onClick={() => onBeat(b.id, (x) => ({ ...x, chapter: "" }))}>
                  + chapter here
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
