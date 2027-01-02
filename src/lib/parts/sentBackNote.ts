// Why a part went to Reproduction or Secondary Production, kept in its note as a paragraph of its own:
// "Secondary Production: the bore is too small". Pure.
const REASON = /^(Reproduction|Secondary Production): /;

export const withReason = (note: string | null, status: string, reason: string) => [note?.trim(), `${status}: ${reason}`].filter(Boolean).join("\n\n").slice(-2000);

// The newest reason's first line, without the status in front; null when the note has none.
export const newestReason = (note: string | null | undefined): string | null => note?.split("\n").findLast((l) => REASON.test(l))?.replace(REASON, "") ?? null;

// The note as a sent back part's cloud says it: the newest reason first, and never the status again, which
// the card already shows (Harel, 2027-01-02).
export function sentBackNote(note: string | null | undefined): string {
  const blocks = (note ?? "").trim().split(/\n{2,}/);
  const at = blocks.findLastIndex((b) => REASON.test(b));
  if (at > 0) blocks.unshift(...blocks.splice(at, 1));
  return blocks.map((b) => b.split("\n").map((l) => l.replace(REASON, "")).join("\n")).join("\n\n");
}
