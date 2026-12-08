/**
 * From the bank into a game (docs/design/desk-assets.md). The editor and
 * the templates read footage as files in the game's footage dir, so using a
 * banked video means bringing it down: ffmpeg reads the original straight
 * from R2 (only the stretch asked for, when it's a stretch) and converts it
 * the way a dropped recording is. And the other way: a game's own
 * recordings offered to the bank.
 */
import { join } from "node:path";
import { bankSrc, clipSources } from "@heroic/voiceover";
import type { GameConfig } from "../../game";
import { footageDir, listClips } from "../footage";
import { type ImportJob, convert, newImportJob } from "../imports";
import { listSequences } from "../sequences";
import { startLocal } from "./ingest";
import * as r2 from "./r2";
import { listAssets, mediaPath, readAsset, readSubjects } from "./store";
import { type BankJob, clock } from "./types";

/** Start bringing an asset (or `start`–`end` seconds of it) into `g`'s footage. Answers with the job the Clips page shows. */
export const useInGame = (g: GameConfig, id: string, range: { start?: number; end?: number } = {}, shelf = ""): ImportJob => {
  const a = readAsset(id);
  if (!a) throw new Error(`no asset ${id}`);
  const start = Math.max(0, range.start ?? 0);
  const end = Math.min(a.facts.seconds, range.end ?? a.facts.seconds);
  if (end - start < 0.2) throw new Error("that stretch is too short to use");
  const ranged = start > 0.05 || end < a.facts.seconds - 0.05;
  // The ".mp4" keeps a dot in the name ("v1.2 trailer") from being read as its extension.
  const name = `${a.name || a.fileName}${ranged ? ` ${clock(start).replace(/:/g, "m")}-${clock(end).replace(/:/g, "m")}` : ""}.mp4`;
  const job = newImportJob(g, name, shelf);
  void convert(g, job, r2.signed(mediaPath(id, `original${a.ext}`), 6), {
    seconds: a.facts.seconds,
    ...(ranged ? { start, end } : {}),
    recordedAt: a.addedAt.slice(0, 19),
    sidecar: {
      title: a.name,
      note: [a.description, a.source.kind === "youtube" ? `From ${a.source.channel ?? "YouTube"}: ${a.source.url}` : ""].filter(Boolean).join("\n"),
      bank: { id, ...(ranged ? { start, end } : {}) },
    },
  }).catch((e) => {
    job.state = "failed";
    job.error = (e as Error).message;
  });
  return job;
};

/** The edits, in any of `games`, with this banked video on their timeline (docs/design/desk-bank-footage.md): deleting it from the bank would leave a hole in each. */
export const editsUsing = (games: GameConfig[], id: string): { game: string; name: string }[] =>
  games.flatMap((g) =>
    listSequences(g)
      .filter((s) => s.video.some((t) => t.clips.some((c) => clipSources(c).includes(bankSrc(id)))))
      .map((s) => ({ game: g.name, name: s.name })),
  );

/** A game's recordings that aren't in the bank yet: its own footage (not the cuts made from it, not what came from the bank). */
export const notInBank = (g: GameConfig) => {
  const have = new Set(listAssets().filter((a) => a.source.kind === "desk" && a.source.game === g.id).map((a) => a.source.file));
  return listClips(g).filter((c) => !c.source && !c.bank && !have.has(c.file));
};

/** Offer up to `limit` of a game's recordings to the bank, smallest first (so a first trial is quick and cheap). The files stay where they are. */
export const adopt = (g: GameConfig, limit?: number): BankJob[] => {
  const subject = readSubjects().find((s) => s.name.toLowerCase() === g.name.toLowerCase())?.name;
  return notInBank(g)
    .sort((a, b) => a.facts.bytes - b.facts.bytes)
    .slice(0, limit ?? Infinity)
    .map((c) =>
      startLocal(join(footageDir(g), c.file), c.file, { kind: "desk", game: g.id, file: c.file }, {
        hint: [`It's from the footage library for ${g.name}${subject ? "" : " (a game)"}, which also holds screen recordings and talking, so it isn't necessarily gameplay.`, c.shelf ? `It's filed on the shelf "${c.shelf}".` : ""].filter(Boolean).join(" "),
        note: [c.title, c.note].filter(Boolean).join(". "),
      }),
    );
};
