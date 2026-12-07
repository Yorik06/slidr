/**
 * "Slideshow from media": one full-screen slide per photo or video, black background,
 * auto-advancing (photos after a delay, videos when they end), looping.
 */
import { createSlide } from "../model/factory";
import { baseName } from "../model/format";
import type { Asset, Slide } from "../model/schema";
import { isTauri } from "../platform";
import { setStatus } from "../state/status";
import { useEditor } from "../state/store";
import { isMediaMime, mimeFromName, pickFiles, prepareMedia } from "../io/images";
import { readBinaryFile } from "../io/fs";

export interface MediaFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export interface SlideshowOptions {
  photoSeconds: number;
  loop: boolean;
}

export const DEFAULT_SLIDESHOW: SlideshowOptions = { photoSeconds: 5, loop: true };

/** Natural sort so IMG_2 comes before IMG_10. */
export function sortMedia<T extends { name: string }>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
}

/** True when the deck is still the untouched starter deck (so the slideshow can replace it). */
function isPristine(): boolean {
  const { deck, savedDeck, filePath } = useEditor.getState();
  return !filePath && deck === savedDeck && deck.slides.length === 1;
}

export async function buildMediaSlides(files: readonly MediaFile[], opts: SlideshowOptions): Promise<{ slides: Slide[]; assets: Record<string, Asset>; skipped: string[] }> {
  const slides: Slide[] = [];
  const assets: Record<string, Asset> = {};
  const skipped: string[] = [];
  for (const f of sortMedia(files)) {
    try {
      const prepared = await prepareMedia(f.name, f.mime, f.bytes);
      const el = prepared.element(true);
      if (el.type === "video") el.advanceOnEnd = true;
      const slide = createSlide("blank");
      slide.background = "#000000";
      slide.elements = [el];
      slide.transition = { type: "fade", durationMs: 600 };
      slide.autoAdvanceMs = prepared.isVideo ? null : Math.round(opts.photoSeconds * 1000);
      Object.assign(assets, prepared.assets);
      slides.push(slide);
    } catch (e) {
      skipped.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { slides, assets, skipped };
}

/** Add the slides after the current one (or replace the untouched starter deck). */
export async function addMediaSlideshow(files: readonly MediaFile[], opts: SlideshowOptions = DEFAULT_SLIDESHOW): Promise<number> {
  if (!files.length) return 0;
  setStatus(`Adding ${files.length} file${files.length > 1 ? "s" : ""}…`);
  const { slides, assets, skipped } = await buildMediaSlides(files, opts);
  const replace = isPristine();
  const st = useEditor.getState();
  if (slides.length) {
    st.update((d) => {
      Object.assign(d.assets, assets);
      if (replace) {
        d.slides = slides;
        d.meta.title = "Slideshow";
        d.themeId = "midnight";
      } else {
        const at = d.slides.findIndex((s) => s.id === st.currentSlideId);
        d.slides.splice(at + 1, 0, ...slides);
      }
      d.loop = opts.loop;
    });
    st.selectSlide(slides[0]!.id);
  }
  setStatus(skipped.length ? `Added ${slides.length} slides; skipped ${skipped.length}: ${skipped.join("; ")}` : `Added ${slides.length} slides`, skipped.length ? "error" : "info");
  return slides.length;
}

/** Ask for photos/videos and build the slideshow. */
export async function pickMediaSlideshow(opts: SlideshowOptions = DEFAULT_SLIDESHOW): Promise<void> {
  let files: MediaFile[] = [];
  if (isTauri) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({
      multiple: true,
      filters: [{ name: "Photos and videos", extensions: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg", "mp4", "m4v", "mov", "webm"] }],
    });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    for (const p of paths) {
      const mime = mimeFromName(p);
      if (mime) files.push({ name: baseName(p), mime, bytes: await readBinaryFile(p) });
    }
  } else {
    const picked = await pickFiles("image/*,video/*,.mp4,.mov,.m4v,.webm", true);
    files = await Promise.all(
      picked
        .map((f) => ({ f, mime: isMediaMime(f.type) ? f.type : mimeFromName(f.name) }))
        .filter((x): x is { f: File; mime: string } => !!x.mime)
        .map(async ({ f, mime }) => ({ name: f.name, mime, bytes: new Uint8Array(await f.arrayBuffer()) })),
    );
  }
  await addMediaSlideshow(files, opts);
}
