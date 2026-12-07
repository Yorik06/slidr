import type { Asset } from "../model/schema";
import { base64ToBytes } from "../io/images";

const cache = new WeakMap<Asset, string>();

/**
 * URL for an embedded asset, memoized per asset object. Images use data: URLs (so exports can
 * inline them); videos use blob: URLs, which seek and stream far better than huge data: URLs.
 */
export function assetUrl(asset: Asset | undefined): string | null {
  if (!asset) return null;
  let url = cache.get(asset);
  if (!url) {
    url = asset.mime.startsWith("video/")
      ? URL.createObjectURL(new Blob([base64ToBytes(asset.data) as BlobPart], { type: asset.mime }))
      : `data:${asset.mime};base64,${asset.data}`;
    cache.set(asset, url);
  }
  return url;
}
