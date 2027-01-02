// Rules for files members upload straight to R2 (presigned PUTs), kept pure so they're tested on
// their own. The storage side is in r2.ts, the daily cap in uploadCap.ts, the clean-up in sweep.ts.

import { PART_FILE_TYPES } from "@/config/fileTypes";

export const tooBig = (what: string, maxBytes: number) => `That ${what} is too big (at most ${Math.round(maxBytes / 2 ** 20)} MB).`;

// A page from before uploads sent their size can't start one: its PUT is signed with the size.
export const RELOAD_TO_UPLOAD = "Not saved: OrbitParts was updated. Reload the page and try again.";

// The size a browser says its upload is, checked before its PUT is signed with it (r2.ts
// presignUpload): a whole number of bytes, at most `maxBytes`.
export function startSize(size: unknown, maxBytes: number, what = "photo"): { bytes: number } | { error: string } {
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) return { error: RELOAD_TO_UPLOAD };
  if (size > maxBytes) return { error: tooBig(what, maxBytes) };
  return { bytes: size };
}

// Why an arrived upload of `size` bytes isn't kept: "kind" = bigger than its kind allows, "started"
// = bigger than the size its upload was started (and counted) at; null = fine.
export function uploadSizeProblem(size: number, maxBytes: number, startedAt: number | null): "kind" | "started" | null {
  if (size > maxBytes) return "kind";
  if (startedAt !== null && size > startedAt) return "started";
  return null;
}

// The keys browser uploads are stored under (files-actions.ts fileKey, the photo and picture
// actions). Only keys of exactly these shapes are ever swept; the server's own files under the same
// folders (exports, drawings made from Onshape, product photos) have other shapes.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const FILE_TYPES = PART_FILE_TYPES.map((t) => t.id).join("|");
// A QA fail's photo (qa_checks.photo_key).
export const QA_PHOTO = new RegExp(`^qa/photos/${UUID}\\.jpg$`);
// A part's note's photo (parts.note_photo).
export const NOTE_PHOTO = new RegExp(`^notes/photos/${UUID}\\.jpg$`);
// A prototype test's photo (prototype_tests.photo_key).
export const TEST_PHOTO = new RegExp(`^prototypes/photos/${UUID}\\.jpg$`);
// A wiring's 3D file (robot_wirings.model_key), sent by a session with Claude.
export const WIRING_MODEL = new RegExp(`^wiring/${UUID}/${UUID}\\.bin\\.gz$`);
// A pack's print build (print_builds.file_key), sent by a session with Claude.
export const PRINT_BUILD = new RegExp(`^prints/${UUID}/${UUID}\\.(3mf|zip)$`);
// A member's picture (members.photo_key), written by the server when an admin gives it.
export const MEMBER_PHOTO = new RegExp(`^members/photos/${UUID}\\.jpg$`);
const UPLOAD_SHAPES = [
  new RegExp(`^(parts|groups)/${UUID}/(${FILE_TYPES})/[0-9a-f]{8}-[\\w.\\-]{1,120}$`),
  new RegExp(`^inventory/photos/${UUID}\\.jpg$`),
  new RegExp(`^issues/photos/${UUID}\\.jpg$`),
  QA_PHOTO,
  NOTE_PHOTO,
  MEMBER_PHOTO,
  TEST_PHOTO,
  WIRING_MODEL,
  PRINT_BUILD,
  new RegExp(`^map/zones/${UUID}\\.(webp|jpg)$`),
];
// The folders to list for them.
export const UPLOAD_PREFIXES = ["parts/", "groups/", "inventory/photos/", "issues/photos/", "qa/photos/", "notes/photos/", "members/photos/", "prototypes/photos/", "wiring/", "prints/", "map/zones/"];
export const isUploadKey = (key: string) => UPLOAD_SHAPES.some((re) => re.test(key));

// An upload nothing took within a day: started, maybe sent, never finished (or its row is gone
// without it). A day is far longer than any upload and its finish take.
export const STRAY_AFTER_MS = 24 * 3600 * 1000;

// Of the listed objects, the uploads old enough that no row points at (`used` = every key a row
// holds). The caller checks each one against Recently deleted too before deleting it.
export function strayUploads(listed: { key: string; modified: Date }[], used: ReadonlySet<string>, now: number): string[] {
  return listed.filter((o) => isUploadKey(o.key) && now - o.modified.getTime() > STRAY_AFTER_MS && !used.has(o.key)).map((o) => o.key);
}
