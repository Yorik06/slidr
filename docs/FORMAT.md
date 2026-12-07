# The `.slidr` file format (version 2)

A `.slidr` file is a UTF-8 JSON document describing a slideshow. It **references** media files; it never embeds them. Slidr writes keys sorted, two-space indented, with a trailing newline, so files diff cleanly in Git. See [example.slidr](example.slidr).

Version 1 was the retired slide-deck editor format; Slidr 0.2+ refuses it with a clear message.

```jsonc
{
  "format": "slidr",            // always "slidr"
  "version": 2,                 // files with a higher version are refused
  "name": "Lisbon weekend",
  "createdAt": "2026-11-20T18:00:00.000Z",
  "updatedAt": "2026-11-21T09:30:00.000Z",
  "settings": { ... },          // show settings, below
  "items": [ ... ],             // media items in play order, below
  "github": { ... }             // optional: linked repository, below
}
```

## Media references

`{ "path": "photos/IMG_0012.HEIC" }`

- Relative to the folder containing the `.slidr` file, always with `/` separators.
- Absolute when the file is on another drive or volume, or when the show hasn't been saved yet.
- Save As rewrites relative paths for the new location.

When a file can't be found, Slidr marks it **missing**. It can relink it by searching a folder for the same name (and size, when several files share the name) or by locating it by hand.

## Items

| Field | Type | Meaning |
|-------|------|---------|
| `id` | string | Unique within the file |
| `kind` | `"image"` \| `"video"` | |
| `src` | media reference | |
| `name` | string | File name (display and relinking) |
| `size` | integer | Bytes, `0` if unknown (relinking) |
| `modifiedAt` | ISO 8601 | File date (sort by date) |
| `durationMs` | integer \| null | Video length, measured on import |
| `imageDurationMs` | integer \| null | Photo display time, 500–3 600 000; `null` = show default |
| `video.mode` | `"full"` \| `"first"` \| `"loop"` | Whole video / first `seconds` / loop for `seconds` |
| `video.seconds` | number | 1–3600 |
| `video.muted` | boolean | |
| `fit` | `"fit"` \| `"fill"` \| `"blur"` \| null | `blur` = fit over a blurred copy; `null` = show default |
| `caption` | string | Shown over the item when captions are on |

Image extensions: jpg, jpeg, png, heic, heif, webp, gif. Video: mp4, m4v, mov, webm. Music: mp3, m4a, aac, wav, ogg, flac.

## Show settings

| Field | Type | Default |
|-------|------|---------|
| `imageDurationMs` | integer | `5000` |
| `transition` | `"crossfade"` \| `"slide"` \| `"zoom"` \| `"none"` | `"crossfade"` |
| `transitionMs` | integer 0–5000 | `900` |
| `kenBurns` | boolean | `true` |
| `fit` | `"fit"` \| `"fill"` \| `"blur"` | `"blur"` |
| `shuffle` | boolean | `false` |
| `loop` | boolean | `true` |
| `showCaptions` | boolean | `true` |
| `music` | media reference \| null | `null` |
| `musicVolume` | number 0–1 | `0.6` |
| `exportResolution` | `"1080p"` \| `"4k"` | `"1080p"` |

## GitHub link (optional)

`{ "owner": "me", "repo": "shows", "branch": "main", "path": "trips/lisbon.slidr" }`

In the repository, a show is stored as:

```
trips/lisbon.slidr          this file; media paths relative to trips/
trips/lisbon.media.json     manifest (below)
trips/photos/IMG_0012.HEIC  Git LFS pointer (media inside the project folder keep their paths)
trips/media/song.mp3        Git LFS pointer (media from elsewhere; clashes get " (2)")
.gitattributes              LFS rules for the media extensions
```

Manifest:

```json
{
  "format": "slidr-media",
  "version": 1,
  "files": [
    { "path": "photos/IMG_0012.HEIC", "size": 2481220, "sha256": "…64 hex…", "kind": "image" }
  ]
}
```

`sha256` is the Git LFS object id. Pull and "open from GitHub" download each listed file next to the show and check its hash.
