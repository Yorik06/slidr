import { createImage, fitImageRect } from "../model/factory";
import { newId } from "../model/ids";
import { addElement, updateElement } from "../model/ops";
import type { Asset, ImageElement } from "../model/schema";
import { useEditor } from "../state/store";

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
};

export function mimeFromName(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? null;
}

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

function imageSize(asset: Asset): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 600 });
    img.onerror = () => resolve({ width: 800, height: 600 });
    img.src = `data:${asset.mime};base64,${asset.data}`;
  });
}

/**
 * Add an image to the current slide. If `targetId` is an image element (e.g. an empty placeholder),
 * its asset is replaced instead.
 */
export async function insertImage(name: string, mime: string, bytes: Uint8Array, targetId?: string): Promise<void> {
  const asset: Asset = { name, mime, data: bytesToBase64(bytes) };
  const { width, height } = await imageSize(asset);
  const assetId = newId("a");
  const { currentSlideId, update, deck, select } = useEditor.getState();
  const slide = deck.slides.find((s) => s.id === currentSlideId);
  const target = slide?.elements.find((e): e is ImageElement => e.type === "image" && e.id === targetId);
  if (target) {
    update((d) => {
      d.assets[assetId] = asset;
      updateElement<ImageElement>(d, currentSlideId, target.id, { assetId });
    });
    select([target.id]);
    return;
  }
  const el = createImage(assetId, fitImageRect(width, height));
  update((d) => {
    d.assets[assetId] = asset;
    addElement(d, currentSlideId, el);
  });
  select([el.id]);
}

/** Insert an image picked through a browser File object (file input or HTML drag-and-drop). */
export async function insertImageFile(file: File, targetId?: string): Promise<void> {
  const mime = file.type.startsWith("image/") ? file.type : mimeFromName(file.name);
  if (!mime) throw new Error(`Unsupported image type: ${file.name}`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  await insertImage(file.name, mime, bytes, targetId);
}

/** Open a file picker for images (works in the browser and the Tauri webview). */
export function pickImageFile(targetId?: string): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void insertImageFile(f, targetId).catch((e: unknown) => alert(String(e)));
  };
  input.click();
}
