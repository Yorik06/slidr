/** Adding images and videos to slides. */
import { createImage, createVideo, fitImageRect } from "../model/factory";
import { newId } from "../model/ids";
import { addElement, updateElement } from "../model/ops";
import type { Asset, ImageElement, SlideElement } from "../model/schema";
import { useEditor } from "../state/store";

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  avif: "image/avif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

/** Videos are embedded in the deck; beyond this the file gets unwieldy (and GitHub rejects >100 MB). */
export const MAX_VIDEO_BYTES = 80 * 1024 * 1024;

export function mimeFromName(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? null;
}

export const isVideoMime = (mime: string) => mime.startsWith("video/");
export const isMediaMime = (mime: string) => mime.startsWith("image/") || isVideoMime(mime);

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 600 });
    img.onerror = () => resolve({ width: 800, height: 600 });
    img.src = url;
  });
}

/** Read a video's size and grab a JPEG still frame for previews and exports. */
export function videoInfo(bytes: Uint8Array, mime: string): Promise<{ width: number; height: number; poster: string | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    let done = false;
    const finish = (poster: string | null) => {
      if (done) return;
      done = true;
      const width = v.videoWidth || 1280;
      const height = v.videoHeight || 720;
      URL.revokeObjectURL(url);
      resolve({ width, height, poster });
    };
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 1) / 10);
    };
    v.onseeked = () => {
      try {
        const c = document.createElement("canvas");
        c.width = v.videoWidth || 1280;
        c.height = v.videoHeight || 720;
        c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
        const data = c.toDataURL("image/jpeg", 0.85);
        finish(data.startsWith("data:image/jpeg") ? data.slice(data.indexOf(",") + 1) : null);
      } catch {
        finish(null);
      }
    };
    v.onerror = () => finish(null);
    window.setTimeout(() => finish(null), 8000);
    v.src = url;
  });
}

export interface PreparedMedia {
  /** Assets to add to the deck, keyed by id. */
  assets: Record<string, Asset>;
  /** Builds the element for a given rect (or full-bleed when omitted). */
  element: (fullBleed: boolean) => SlideElement;
  isVideo: boolean;
}

/** Turn raw bytes into deck assets plus an element factory. */
export async function prepareMedia(name: string, mime: string, bytes: Uint8Array): Promise<PreparedMedia> {
  const assetId = newId("a");
  const asset: Asset = { name, mime, data: bytesToBase64(bytes) };
  if (isVideoMime(mime)) {
    if (bytes.length > MAX_VIDEO_BYTES) {
      throw new Error(`${name} is ${(bytes.length / 1048576).toFixed(0)} MB. Videos up to ${MAX_VIDEO_BYTES / 1048576} MB can be embedded.`);
    }
    const info = await videoInfo(bytes, mime);
    const assets: Record<string, Asset> = { [assetId]: asset };
    let posterId = "";
    if (info.poster) {
      posterId = newId("a");
      assets[posterId] = { name: `${name}.poster.jpg`, mime: "image/jpeg", data: info.poster };
    }
    return {
      assets,
      isVideo: true,
      element: (full) => createVideo(assetId, posterId, fitImageRect(info.width, info.height, full ? 1 : 0.7)),
    };
  }
  const { width, height } = await imageSize(`data:${mime};base64,${asset.data}`);
  return {
    assets: { [assetId]: asset },
    isVideo: false,
    element: (full) => {
      const el = createImage(assetId, fitImageRect(width, height, full ? 1 : 0.7));
      return el;
    },
  };
}

/**
 * Add an image or video to the current slide. If `targetId` is an image element (e.g. an empty
 * placeholder) and the media is an image, that element's picture is replaced instead.
 */
export async function insertMedia(name: string, mime: string, bytes: Uint8Array, targetId?: string): Promise<void> {
  const prepared = await prepareMedia(name, mime, bytes);
  const { currentSlideId, update, deck, select } = useEditor.getState();
  const slide = deck.slides.find((s) => s.id === currentSlideId);
  const target = slide?.elements.find((e): e is ImageElement => e.type === "image" && e.id === targetId);
  if (target && !prepared.isVideo) {
    const assetId = Object.keys(prepared.assets)[0]!;
    update((d) => {
      Object.assign(d.assets, prepared.assets);
      updateElement<ImageElement>(d, currentSlideId, target.id, { assetId });
    });
    select([target.id]);
    return;
  }
  const el = prepared.element(false);
  if (target) Object.assign(el, { x: target.x, y: target.y, w: target.w, h: target.h });
  update((d) => {
    Object.assign(d.assets, prepared.assets);
    addElement(d, currentSlideId, el);
  });
  select([el.id]);
}

/** Back-compat name used by drop handlers. */
export const insertImage = insertMedia;

/** Insert from a browser File object (file input or HTML drag-and-drop). */
export async function insertMediaFile(file: File, targetId?: string): Promise<void> {
  const mime = isMediaMime(file.type) ? file.type : mimeFromName(file.name);
  if (!mime) throw new Error(`Unsupported file type: ${file.name}`);
  await insertMedia(file.name, mime, new Uint8Array(await file.arrayBuffer()), targetId);
}
export const insertImageFile = insertMediaFile;

export function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

/** Open a file picker for an image or video (works in the browser and the Tauri webview). */
export function pickImageFile(targetId?: string, accept = "image/*"): void {
  void pickFiles(accept, false).then((files) => {
    const f = files[0];
    if (f) void insertMediaFile(f, targetId).catch((e: unknown) => alert(e instanceof Error ? e.message : String(e)));
  });
}

export function pickVideoFile(): void {
  pickImageFile(undefined, "video/*,.mp4,.m4v,.mov,.webm");
}
