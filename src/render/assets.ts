import type { Asset } from "../model/schema";

const cache = new WeakMap<Asset, string>();

/** data: URL for an embedded asset, memoized per asset object. */
export function assetUrl(asset: Asset | undefined): string | null {
  if (!asset) return null;
  let url = cache.get(asset);
  if (!url) {
    url = `data:${asset.mime};base64,${asset.data}`;
    cache.set(asset, url);
  }
  return url;
}
