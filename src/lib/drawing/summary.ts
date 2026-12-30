// A drawing in words, for the MCP tools: the part's sizes, its views, its holes (what they match, where
// they are and how deep), the notes and dimensions as the member sees them, and what's still open.

import { FIT_BORES, HOLE_MATCH_MM, SHAFT_TAPS, TAPS } from "@/config/drawings";
import type { DrawingEdits } from "@/db/schema";
import type { Body } from "./brep";
import { drawingChecks, qaMarks } from "./checks";
import type { ExtraView } from "./extra";
import { applyEdits, clashes, dimLabel, fmt, layoutFor, noteLabel, turnViews } from "./layout";
import { mainAxes, mainKey, pockets } from "./looks";
import { holesOf, type Part } from "./read";
import type { TitleBlock } from "./types";

const near = (a: number, b: number) => Math.abs(a - b) <= HOLE_MATCH_MM;
const mm = (n: number | undefined) => (n == null ? undefined : Number(fmt(n)));

function sizes(part: Part) {
  const steps = "steps" in part && part.steps ? { steps: part.steps.map((s) => ({ diameter_mm: mm(s.d), length_mm: mm(s.to - s.from), from_left_mm: mm(s.from) })) } : {};
  switch (part.kind) {
    case "plate":
      return { thickness_mm: mm(part.thickness), outline_mm: [mm(part.front.w), mm(part.front.h)], max_tool_mm: mm(part.minInnerRadius && 2 * part.minInnerRadius) };
    case "square-tube":
      return { size_mm: part.size.map(mm), wall_mm: mm(part.wall), solid: !!part.solid, length_mm: mm(part.length), max_tool_mm: mm(part.minInnerRadius && 2 * part.minInnerRadius) };
    case "hex-shaft":
      return { across_flats_mm: mm(part.acrossFlats), bore_mm: mm(part.bore), length_mm: mm(part.length), ...steps };
    case "block":
      return { width_height_depth_mm: part.size.map(mm), round: !!part.round };
    default:
      return { od_mm: mm(part.od), id_mm: mm(part.id), length_mm: mm(part.length), ...steps };
  }
}

// `more`: its added views, its kept geometry (depths and pockets), its machines (the checklist) and
// whether to list every corner a dimension can go to.
export function drawingSummary(part: Part, edits: DrawingEdits, title: TitleBlock, more: { extras?: ExtraView[]; body?: Body | null; machines?: string[]; points?: boolean } = {}) {
  const base = layoutFor(part, title, edits, more.extras);
  const shown = applyEdits(base, edits);
  const hidden = new Set(edits.hidden ?? []);
  const shaft = part.kind === "hex-shaft" || part.kind === "round-tube";
  const deep = new Map(more.body ? holesOf(more.body).map((f) => [f.id, f.area / (2 * Math.PI * f.radius!)]) : []);
  const offAxis = new Set("drilled" in part ? part.drilled?.flatMap((h) => h.faceIds) : []);
  const axes = mainAxes(part);
  const main = mainKey(part);
  const allHoles = [part.kind === "square-tube" ? part.long : part.kind === "plate" || part.kind === "block" ? [part.front] : [part.side, part.end]].flat().flatMap((v) => v.holes);
  const added = new Set((more.extras ?? []).map((x) => x.key));
  const marked = new Set(qaMarks(shown, edits));
  const local = (view: string, at: [number, number]) => {
    const v = base.views.find((x) => x.key === view)!;
    return { x: mm((at[0] - v.x) / v.s), y: mm(v.h - (at[1] - v.y) / v.s) };
  };
  const floors = more.body && axes ? pockets(part, more.body).slice(0, 20) : [];
  return {
    kind: part.kind,
    ...sizes(part),
    // Where each view sits (its centre, sheet mm from the top left; the sheet is 297 × 210) and its size
    // in the part's own mm, which is what holes' x and y are in, from the view's bottom left.
    views: base.views.map((v) => ({ key: v.key, center_mm: [mm(v.x + (v.w * v.s) / 2), mm(v.y + (v.h * v.s) / 2)], scale: mm(v.s), ...(v.r ? { turn_deg: v.r } : {}), size_mm: [mm(v.w), mm(v.h)], ...(v.key === main ? { main: true } : {}), ...(added.has(v.key) ? { added: true } : {}) })),
    holes: base.holes
      .filter((h) => !h.circle)
      .map((h) => {
        const seen = allHoles.find((x) => x.faceId === h.id);
        return {
          id: h.id,
          view: h.view,
          ...local(h.view, h.at),
          diameter_mm: mm(h.d),
          depth_mm: mm(deep.get(h.id)),
          ...(seen?.back ? { opens: "only to the back" } : {}),
          tap: (shaft && !offAxis.has(h.id) ? SHAFT_TAPS : TAPS).find((t) => near(h.d, t.drillMm))?.note,
          fits: FIT_BORES.find((b) => near(h.d, b.boreMm))?.name,
        };
      }),
    ...(floors.length ? { pockets: floors.map((p) => ({ open_to: p.from, depth_mm: mm(p.depth), x: mm(p.at[0]), y: mm(p.at[1]), area_mm2: Math.round(p.area) })) } : {}),
    notes: [
      ...base.notes.map((n) => {
        const s = shown.notes.find((x) => x.id === n.id);
        return { id: n.id, text: s ? noteLabel(s) : (edits.text?.[n.id] ?? n.text), hidden: hidden.has(n.id), ...(marked.has(n.id) ? { qa: true } : {}) };
      }),
      ...(edits.added ?? []).map((a) => {
        const n = shown.notes.find((x) => x.id === a.id);
        return { id: a.id, text: n ? noteLabel(n) : a.text, added: true, ...(hidden.has(a.id) ? { hidden: true } : {}), ...(marked.has(a.id) ? { qa: true } : {}) };
      }),
    ],
    // Sizes drawn as dimensions; any can be retyped or hidden like a note (edit_drawing).
    dimensions: [
      ...base.dims.map((d) => {
        const s = shown.dims.find((x) => x.id === d.id);
        return { id: d.id, text: s ? dimLabel(s) : (edits.text?.[d.id] ?? d.text), hidden: hidden.has(d.id), ...(marked.has(d.id) ? { qa: true } : {}) };
      }),
      ...(edits.dims ?? []).map((d) => {
        const s = shown.dims.find((x) => x.id === d.id);
        return { id: d.id, view: d.a.v, text: s ? dimLabel(s) : (d.text ?? ""), added: true, ...(hidden.has(d.id) ? { hidden: true } : {}), ...(marked.has(d.id) ? { qa: true } : {}) };
      }),
    ],
    // What the part's new shape put in doubt (`was`: what it said before). Changing one, or ticking "look", settles it.
    ...(edits.look?.length ? { needs_a_look: edits.look } : {}),
    shown_notes: shown.notes.length,
    overlaps: clashes(turnViews(shown)),
    ...(more.machines ? { checklist: drawingChecks(part, edits, more.machines, more.extras).map((c) => ({ id: c.id, line: c.text, done: c.done, ...(c.seen ? { by_the_app: true } : {}) })) } : {}),
    ...(more.points
      ? {
          corners: Object.fromEntries(
            base.views.map((v) => [
              v.key,
              base.snaps
                .filter((s) => s.view === v.key && s.kind === "vertex")
                .slice(0, 150)
                .map((s) => local(v.key, s.at))
                .map((p) => [p.x, p.y]),
            ]),
          ),
        }
      : {}),
  };
}
