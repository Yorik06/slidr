/**
 * The `.slidr` file format: UTF-8 JSON, documented in docs/FORMAT.md.
 *
 * Loading goes: JSON.parse → version check → migrations → schema validation.
 * Saving is deterministic (stable key order) so diffs in Git stay small.
 */
import { CURRENT_VERSION, deckSchema, type Deck } from "./schema";

export const FILE_EXTENSION = "slidr";
export const MIME_TYPE = "application/x-slidr+json";

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormatError";
  }
}

type RawDeck = Record<string, unknown> & { version: number };

/**
 * Migrations from version N to N+1. Version 1 is the first released format, so the table is
 * empty; when the format changes, bump CURRENT_VERSION and add `[1]: (raw) => upgraded`.
 */
export const MIGRATIONS: Readonly<Record<number, (raw: RawDeck) => RawDeck>> = {};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function migrate(raw: RawDeck): RawDeck {
  let cur = raw;
  while (cur.version < CURRENT_VERSION) {
    const step = MIGRATIONS[cur.version];
    if (!step) throw new FormatError(`Unsupported file version ${cur.version}.`);
    cur = step(cur);
  }
  return cur;
}

/** Parse and validate a `.slidr` document. Throws FormatError with a readable message. */
export function parseDeck(text: string): Deck {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new FormatError(`Not a valid Slidr file: ${(e as Error).message}`);
  }
  if (!isObject(data) || data.format !== "slidr") throw new FormatError("Not a Slidr file (missing \"format\": \"slidr\").");
  const version = data.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new FormatError("Invalid or missing file version.");
  if (version > CURRENT_VERSION) {
    throw new FormatError(`This deck was made with a newer version of Slidr (format v${version}). Please update Slidr.`);
  }
  const migrated = migrate(data as RawDeck);
  const result = deckSchema.safeParse(migrated);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? issue.path.join(".") : "document";
    throw new FormatError(`Invalid Slidr file at ${where}: ${issue?.message ?? "unknown error"}`);
  }
  const deck = result.data;
  for (const slide of deck.slides) {
    for (const el of slide.elements) {
      const refs = el.type === "image" ? [el.assetId] : el.type === "video" ? [el.assetId, el.posterAssetId] : [];
      for (const ref of refs) {
        if (ref && !(ref in deck.assets)) {
          throw new FormatError(`Invalid Slidr file: ${el.type} ${el.id} references missing asset "${ref}".`);
        }
      }
    }
  }
  return deck;
}

/** Recursively sort object keys so output is stable regardless of edit order. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) out[key] = canonical(v);
    }
    return out;
  }
  return value;
}

export function serializeDeck(deck: Deck): string {
  return JSON.stringify(canonical(deck), null, 2) + "\n";
}

/** File name (without folders) for a path on any OS. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function ensureExtension(path: string): string {
  return path.toLowerCase().endsWith(`.${FILE_EXTENSION}`) ? path : `${path}.${FILE_EXTENSION}`;
}

/** Safe file name from a deck title. */
export function suggestedFileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 80);
  return `${clean || "Untitled deck"}.${FILE_EXTENSION}`;
}
