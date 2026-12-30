import "server-only";
import type { DrawingEdits } from "@/db/schema";
import { type ExtraView, extraViews } from "./extra";
import { bodyOf } from "./sheet";

// A drawing's added views (section, back, side, angled) laid out as the sheet has them, for what reads
// the sheet without drawing it: the QA checklist's lines and the drawing checklist. Their dimensions
// and notes are the drawing's too. Only a straight view is measured from the kept geometry (one R2
// read); a section or a view read from the mesh carries its own lines, and an angled picture keeps its
// place on the sheet without its picture, which nothing here draws.
const NOT_DRAWN = "about:blank";
export async function addedViews(partId: string, edits: Pick<DrawingEdits, "extra">): Promise<ExtraView[] | undefined> {
  const extra = edits.extra ?? [];
  if (!extra.length) return undefined;
  const body = extra.some((x) => !x.pic && !x.sec && !x.out) ? await bodyOf(partId) : null;
  return extraViews(body, extra, Object.fromEntries(extra.filter((x) => x.pic).map((x) => [x.key, NOT_DRAWN])));
}
