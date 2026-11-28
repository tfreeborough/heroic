import type * as React from "react";
import { Composition } from "remotion";
import { FPS, VERTICAL, formatSize } from "./brand";
import { GameplayClip, gameplayClipDurationSeconds, gameplayClipSchema } from "./GameplayClip";
import { HookClip, hookClipDurationSeconds, hookClipSchema } from "./HookClip";
import { ListClip, listClipDurationSeconds, listClipSchema } from "./ListClip";
import { Spotlight, spotlightSchema, spotlightSeconds } from "./Spotlight";
import { Beats, beatsDurationSeconds, beatsSchema } from "./Beats";
import { Footage, footageDurationSeconds, footageSchema } from "./Footage";
import { Talk, talkDurationSeconds, talkSchema } from "./Talk";
import { APPLE_SHOT_SIZE, BANNER_SIZES, DevNote, FEATURE_SIZE, FeatureGraphic, PREVIEW_SIZES, SHOT_SIZE, StoreBanner, StoreBannerStill, StorePreview, StoreShot } from "./Store";
import { STORE_SHOTS, bannerSeconds, previewSeconds } from "./data/store";
import { BANNER_SIZE, ChannelBanner } from "./Banner";
import { THUMB_FRAME, ThumbMock, thumbMockSchema } from "./experiments/thumbnail/ThumbMock";
import { ThumbReal, thumbRealSchema } from "./experiments/thumbnail/ThumbReal";
import { ATTENTION_CHECKPOINTS, AttentionTest, attentionSchema, attentionSeconds } from "./experiments/attention/AttentionTest";
import { BEATS_LOOK } from "@heroic/ascii-build";
import { LookLab, lookLabSchema } from "./experiments/look/LookLab";
import { HOWTO_FORMATS, HowItsMade, howtoSchema } from "./experiments/howto/HowItsMade";

/**
 * Vertical 1080×1920 by default — the one format TikTok, Reels and Shorts all
 * take natively; `format: "square" | "landscape"` re-lays the same template
 * (brand.ts FORMATS). Every video is cold open → footage with one card → outro.
 */
export const Root: React.FC = () => (
  <>
    <Composition
      id="WeaponSpotlight"
      component={Spotlight}
      schema={spotlightSchema}
      durationInFrames={FPS * 13}
      fps={FPS}
      {...VERTICAL}
      defaultProps={{ kind: "weapon" as const, id: "blade", ending: "pitch" as const }}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.round(spotlightSeconds(props) * FPS), ...formatSize(props.format) })}
    />
    <Composition
      id="AbilitySpotlight"
      component={Spotlight}
      schema={spotlightSchema}
      durationInFrames={FPS * 13}
      fps={FPS}
      {...VERTICAL}
      defaultProps={{ kind: "ability" as const, id: "sinkhole", ending: "pitch" as const }}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.round(spotlightSeconds(props) * FPS), ...formatSize(props.format) })}
    />
    <Composition
      id="GameplayClip"
      component={GameplayClip}
      schema={gameplayClipSchema}
      durationInFrames={FPS * 17}
      fps={FPS}
      {...VERTICAL}
      defaultProps={{ clip: "", title: "Match point", line: "He had one HP left. Then the Harpoon.", durationSeconds: 12, startFrom: 0, muted: false, ending: "signoff" as const, push: 0 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(gameplayClipDurationSeconds(props) * FPS),
        ...formatSize(props.format),
      })}
    />
    <Composition
      id="HookClip"
      component={HookClip}
      schema={hookClipSchema}
      durationInFrames={FPS * 17}
      fps={FPS}
      {...VERTICAL}
      defaultProps={{ clip: "", hook: "He had 1 HP. Then the Harpoon.", hookFor: 3, look: "bold" as const, follow: "", tail: "", durationSeconds: 12, startFrom: 0, muted: false, ending: "loop" as const, push: 0 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(hookClipDurationSeconds(props) * FPS),
        ...formatSize(props.format),
      })}
    />
    <Composition
      id="ListClip"
      component={ListClip}
      schema={listClipSchema}
      durationInFrames={FPS * 30}
      fps={FPS}
      {...VERTICAL}
      defaultProps={{ clip: "", hook: "3 mistakes I made making my game", items: ["I built a map editor first", "No bots until month four", "I ignored the first three seconds"], order: "down" as const, durationSeconds: 30, startFrom: 0, muted: false, ending: "loop" as const, push: 0 }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(listClipDurationSeconds(props) * FPS),
        ...formatSize(props.format),
      })}
    />
    <Composition
      id="Talk"
      component={Talk}
      schema={talkSchema}
      durationInFrames={FPS * 66}
      fps={FPS}
      {...formatSize("landscape")}
      defaultProps={{ clip: "", title: "Three things I changed my mind about", durationSeconds: 60, startFrom: 0, muted: false, ending: "signoff" as const, format: "landscape" as const }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(talkDurationSeconds(props) * FPS),
        ...formatSize(props.format),
      })}
    />
    <Composition
      id="Beats"
      component={Beats}
      schema={beatsSchema}
      durationInFrames={FPS * 61}
      fps={FPS}
      {...formatSize("landscape")}
      defaultProps={{ clip: "", title: "", durationSeconds: 60, startFrom: 0, palette: "matrix" as const, cols: BEATS_LOOK.cols, opening: "title" as const, ending: "card" as const, captions: "terminal" as const, format: "landscape" as const }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(beatsDurationSeconds(props) * FPS),
        ...formatSize(props.format),
      })}
    />
    <Composition
      id="Footage"
      component={Footage}
      schema={footageSchema}
      durationInFrames={FPS * 80}
      fps={FPS}
      {...formatSize("landscape")}
      defaultProps={{ clip: "", title: "", durationSeconds: 60, startFrom: 0, opening: "none" as const, chapters: "glyphs" as const, ending: "card" as const, captions: "terminal" as const, format: "landscape" as const }}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(footageDurationSeconds(props) * FPS),
        ...formatSize(props.format),
      })}
    />
    {/* Experiments: one-off videos built to test the algorithm, not formats to reuse (docs/design/social-experiments.md). */}
    {/* The look lab: one Beats picture, the glyph look's knobs as props (glow, punch, outline, columns, camera move). */}
    {/* The how-it's-made slideshow: stills only, one prop per slide (scripts/render-howto.ts). */}
    <Composition id="HowItsMade" component={HowItsMade} schema={howtoSchema} durationInFrames={1} fps={FPS} width={1080} height={1350} defaultProps={{ slide: "cover" as const, format: "portrait" as const, src: "", depth: "", seed: 7, from: 12, to: 23.5, rainAt: 24, closeAt: 24.3, nearFrom: 0, nearTo: 0, farFrom: 0, farTo: 0 }} calculateMetadata={({ props }) => ({ width: HOWTO_FORMATS[props.format].width, height: HOWTO_FORMATS[props.format].height })} />
    <Composition id="LookLab" component={LookLab} schema={lookLabSchema} durationInFrames={FPS * 12} fps={FPS} width={1920} height={1080} defaultProps={{ src: "", seconds: 11 }} calculateMetadata={({ props }) => ({ durationInFrames: Math.round((props.seconds + 1) * FPS) })} />
    <Composition
      id="AttentionTest"
      component={AttentionTest}
      schema={attentionSchema}
      durationInFrames={FPS * 90}
      fps={FPS}
      {...VERTICAL}
      defaultProps={{ clip: "", durationSeconds: 90, startFrom: 0, facts: [], checkpoints: ATTENTION_CHECKPOINTS, curve: 1.6, floor: 1 }}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.round(attentionSeconds(props) * FPS), ...formatSize(props.format) })}
    />
    <Composition
      id="ThumbMock"
      component={ThumbMock}
      schema={thumbMockSchema}
      durationInFrames={THUMB_FRAME + 1}
      fps={FPS}
      width={1280}
      height={720}
      defaultProps={{ src: "experiments/thumb-mock/face.png", cols: 140, text: "NOT LAG", accent: "bone" as const, font: "anton" as const, textCols: 80, seed: 3 }}
    />
    <Composition
      id="ThumbReal"
      component={ThumbReal}
      schema={thumbRealSchema}
      durationInFrames={1}
      fps={FPS}
      width={1280}
      height={720}
      defaultProps={{ src: "experiments/thumb-mock/eye.png", words: "I SEE YOU", accent: "red" as const, shade: true, outline: true, body: true }}
    />
    {/* Store listing stills (bun run render:store) — one frame each. */}
    <Composition id="FeatureGraphic" component={FeatureGraphic} durationInFrames={1} fps={FPS} {...FEATURE_SIZE} />
    <Composition id="DevNote" component={DevNote} durationInFrames={1} fps={FPS} {...SHOT_SIZE} />
    <Composition id="StoreShot" component={StoreShot} durationInFrames={1} fps={FPS} {...SHOT_SIZE} defaultProps={STORE_SHOTS[0]!} />
    {/* The same cards at App Store Connect's 6.5" iPhone size (bun run render:store -- --apple). */}
    <Composition id="DevNoteApple" component={DevNote} durationInFrames={1} fps={FPS} {...APPLE_SHOT_SIZE} />
    <Composition id="StoreShotApple" component={StoreShot} durationInFrames={1} fps={FPS} {...APPLE_SHOT_SIZE} defaultProps={STORE_SHOTS[0]!} />
    {/* The store preview video (bun run render:store -- --video): the same cut for App Store Connect (portrait, ≤30s) and YouTube/Play (landscape). */}
    <Composition id="StorePreviewApple" component={StorePreview} durationInFrames={Math.round(previewSeconds() * FPS)} fps={FPS} {...PREVIEW_SIZES.apple} defaultProps={{ platform: "apple" as const }} />
    <Composition id="StorePreviewPlay" component={StorePreview} durationInFrames={Math.round(previewSeconds() * FPS)} fps={FPS} {...PREVIEW_SIZES.play} defaultProps={{ platform: "play" as const }} />
    <Composition id="StoreHeader" component={StoreBanner} durationInFrames={Math.round(bannerSeconds() * FPS)} fps={FPS} {...BANNER_SIZES.header} defaultProps={{ placement: "header" as const }} />
    <Composition id="StoreSearch" component={StoreBanner} durationInFrames={Math.round(bannerSeconds() * FPS)} fps={FPS} {...BANNER_SIZES.search} defaultProps={{ placement: "search" as const }} />
    <Composition id="StoreHeaderStill" component={StoreBannerStill} durationInFrames={1} fps={FPS} {...BANNER_SIZES.header} defaultProps={{ placement: "header" as const }} />
    <Composition id="StoreSearchStill" component={StoreBannerStill} durationInFrames={1} fps={FPS} {...BANNER_SIZES.search} defaultProps={{ placement: "search" as const }} />
    {/* YouTube channel banner (bun run render:banner); guides=true marks the device crops. */}
    <Composition id="ChannelBanner" component={ChannelBanner} durationInFrames={1} fps={FPS} {...BANNER_SIZE} defaultProps={{ guides: false }} />
  </>
);
