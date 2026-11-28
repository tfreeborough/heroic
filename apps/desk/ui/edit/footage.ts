/**
 * What a clip on the timeline is cut from, whichever kind it is
 * (docs/design/desk-bank-footage.md): a video in the footage bank
 * ("bank:<id>", played and pictured straight from R2), or, in an edit
 * from before that, a recording in the game's own footage folder.
 */
import { bankIdOf } from "@heroic/voiceover";
import type { GameApi, GameInfo } from "../api";
import { bank } from "../bank";
import { stem } from "./widgets";

/** The file in the game's footage folder a `src` names (an older edit's clip). */
const fileOf = (game: GameInfo, src: string): string => (src.startsWith(`${game.footagePublic}/`) ? src.slice(game.footagePublic.length + 1) : src);

/** The filmstrip of what a clip is cut from, `frames` pictures across. */
export const stripUrl = (api: GameApi, game: GameInfo, src: string, frames: number): string => {
  const id = bankIdOf(src);
  return id ? bank.strip(id, frames) : api.clipStrip(fileOf(game, src), frames);
};

/** The picture `at` seconds into what a clip is cut from. */
export const frameUrl = (api: GameApi, game: GameInfo, src: string, at: number): string => {
  const id = bankIdOf(src);
  return id ? bank.frameAt(id, at) : api.clipThumb(fileOf(game, src), at);
};

/** What to call it: a banked video's name (`names`: asset id → name), or the recording's file name. */
export const footageName = (game: GameInfo, src: string, names: Map<string, string>): string => {
  const id = bankIdOf(src);
  return id ? (names.get(id) ?? "a video that's no longer in the bank") : stem(fileOf(game, src));
};
