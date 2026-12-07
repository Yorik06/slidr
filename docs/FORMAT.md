# The `.slidr` file format (version 1)

A `.slidr` file is a single UTF-8 JSON document. Images and videos are embedded, so one file is the whole deck and is easy to commit to Git. Slidr writes keys in sorted order with 2-space indentation so diffs stay small and stable. See [`example.slidr`](example.slidr).

The source of truth is the zod schema in [`src/model/schema.ts`](../src/model/schema.ts); loading and migrations are in [`src/model/format.ts`](../src/model/format.ts).

## Top level

| Key | Type | Notes |
|-----|------|-------|
| `format` | `"slidr"` | Required marker. |
| `version` | integer | Format version. Currently `1`. Files with a higher version are rejected with an "update Slidr" message. |
| `meta` | object | `title` (string), `createdAt` and `updatedAt` (ISO-8601 strings). |
| `themeId` | string | One of `paper`, `midnight`, `ocean`, `sunset`, `forest`. |
| `size` | object | Always `{ "width": 1920, "height": 1080 }`. All coordinates are in this space. |
| `slides` | array | At least one slide, in presentation order. |
| `assets` | object | Map of asset id → `{ name, mime, data }`, where `data` is base64 and `mime` starts with `image/` or `video/`. Videos are limited to 80 MB each when added in the app. |
| `loop` | boolean | When presenting, go back to the first slide after the last one. |
| `github` | object, optional | Link to a file in a repo: `{ owner, repo, branch, path }`. |

## Slide

| Key | Type | Notes |
|-----|------|-------|
| `id` | string | Unique within the deck. |
| `layout` | string | The layout it was created from: `title`, `titleContent`, `twoColumn`, `imageCaption`, `blank`. |
| `background` | string or `null` | CSS color; `null` uses the theme background. |
| `elements` | array | Drawn in order: first is the back-most layer. |
| `notes` | string | Speaker notes (plain text). |
| `transition` | object | `{ type: "none" \| "fade" \| "slide", durationMs: 0–5000 }`, played when entering the slide. |
| `autoAdvanceMs` | integer or `null` | When presenting, go to the next slide after this many milliseconds (500–3 600 000). `null` = manual. Ignored on slides with a video marked `advanceOnEnd`. |

## Elements

Every element has `id`, `type`, `x`, `y`, `w` (>0), `h` (>0) and `rotation` (degrees, clockwise around the center).

**Text** (`type: "text"`): `role` (`title`, `subtitle`, `body` or `caption`, which picks the theme font and color), `text` (plain text, `\n` for line breaks) and `style`:

| Key | Type |
|-----|------|
| `fontFamily` | CSS font stack, or `null` for the theme font |
| `fontSize` | number, in slide pixels |
| `color` | CSS color, or `null` for the theme color |
| `bold`, `italic`, `underline` | boolean |
| `align` | `left`, `center` or `right` |
| `valign` | `top`, `middle` or `bottom` |
| `lineHeight` | number, as a multiple of the font size |

**Image** (`type: "image"`): `assetId` (key into `assets`, or `""` for an empty placeholder), `fit` (`contain` or `cover`), `opacity` (0–1).

**Video** (`type: "video"`): `assetId` (a `video/*` asset), `posterAssetId` (an `image/*` still frame used in the editor, thumbnails and exports, or `""`), `fit` (`contain` or `cover`), `muted`, `loop`, `advanceOnEnd` (booleans). Videos play automatically when their slide is shown.

**Shape** (`type: "shape"`): `shape` (`rect`, `roundRect`, `ellipse`, `triangle`, `line`, `arrow`), `fill` (CSS color, `"transparent"`, or `null` for the theme accent), `stroke` (CSS color), `strokeWidth` (≥0).

## Compatibility rules

- Unknown keys are dropped on load.
- Every image's `assetId` and every video's `assetId`/`posterAssetId` must exist in `assets` (an image's may be `""` for a placeholder; a video's poster may be `""`).
- When the format changes, `CURRENT_VERSION` is bumped and a migration `N → N+1` is added to `MIGRATIONS` in `format.ts`, so older files keep opening.
