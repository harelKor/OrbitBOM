import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { FITS } from "@/config/drawings";
import { db, schema } from "@/db";
import { OnshapeError } from "@/lib/onshape/client";
import type { DrawingEdits } from "@/db/schema";
import { unpackBody } from "@/lib/drawing/bodyPack";
import { loadBody } from "@/lib/drawing/bodyStore";
import type { Body } from "@/lib/drawing/brep";
import { type ExtraView, extraViews, pictureKey } from "@/lib/drawing/extra";
import { applyEdits, layoutFor, turnViews } from "@/lib/drawing/layout";
import { LOCKED_MESSAGE, saveDrawingEdits } from "@/lib/drawing/lockDb";
import { LOOKS } from "@/lib/drawing/looks";
import { loadDrawing, makeDrawings, rereadDrawing } from "@/lib/drawing/make";
import { keptMeshes, sameShape } from "@/lib/drawing/partMesh";
import { sheetPng } from "@/lib/drawing/sheetPng";
import { drawingSummary } from "@/lib/drawing/summary";
import { EditError, type FitsWhat, type NewDim, type NewNote, type NewView, type Shape, toolEdits } from "@/lib/drawing/toolEdits";
import { processMachines } from "@/lib/status";
import { getObject } from "@/lib/storage/r2";
import { uuid, read, write, ToolError, WithPicture, nameOf } from "../registry";

const { parts, systems, inventoryItems } = schema;

// Drawings: reading, seeing, making and editing them. Claude makes a part's drawing with these; the
// app's own is its first draft (Harel, 2026-12-23). How the team draws:
// .claude/skills/setup-system/knowledge/drawings.md.

type Loaded = NonNullable<Awaited<ReturnType<typeof loadDrawing>>>;

// The geometry kept with the drawing and its added views, angled ones as their pictures' own bytes
// (the sheet is drawn here, where nothing is fetched).
async function viewsOf(partId: string, edits: DrawingEdits, body: Body | null): Promise<ExtraView[]> {
  const extra = edits.extra ?? [];
  const pictures = await Promise.all(
    extra
      .filter((x) => x.pic)
      .map(async (x) => {
        const res = await getObject(pictureKey(partId, x.key)).catch(() => null);
        return [x.key, res ? `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}` : null] as const;
      }),
  );
  return extraViews(body, extra, Object.fromEntries(pictures));
}
const bodyOf = async (partId: string) => {
  const packed = await loadBody(partId).catch(() => null);
  return packed ? unpackBody(packed) : null;
};
const picture = (d: Loaded, edits: DrawingEdits, extras: ExtraView[]) => sheetPng(turnViews(applyEdits(layoutFor(d.drawing.part, d.title, edits, extras), edits)));

read(
  "get_drawing",
  "member",
  "A part's fabrication drawing, as a picture of the sheet and in words: the stock it's read as, its exact sizes, each view, every hole (id, view, place in the view's mm from its bottom left, diameter, depth, what tap or fit its size means), pockets, the notes and dimensions with their ids, what overlaps, and the drawing checklist's open lines. Look at the picture after every change. corners: true also lists every drawn corner a new dimension can go to.",
  z.object({ part_id: uuid, picture: z.boolean().optional().describe("The sheet as a picture (default true)."), corners: z.boolean().optional() }),
  async ({ part_id, picture: draw = true, corners }) => {
    const d = await loadDrawing(part_id);
    if (!d) throw new ToolError("This part has no drawing yet. Make one with create_drawings.");
    const { part, edits } = d.drawing;
    // The kept geometry is the working copy's; the shop's kept copy may be of an older shape.
    const body = await bodyOf(part_id);
    const extras = await viewsOf(part_id, edits, body);
    // The drawing as the shop has it; `lock` says whether CAD unlocked it since release (plan/drawing-lock.md).
    const words = { part: d.title.name, outdated: d.outdated, lock: d.lock, ...drawingSummary(part, edits, d.title, { extras, body: d.kept ? null : body, machines: processMachines(d.part), points: corners }) };
    if (!draw) return words;
    const png = await picture(d, edits, extras).catch((err) => (console.error("get_drawing: no picture", part_id, err), null));
    return png ? new WithPicture(words, png) : words;
  },
);

write(
  "create_drawings",
  { cap: "draw", destructive: true },
  "Make fabrication drawings for parts of one system from their exact Onshape geometry (2 Onshape calls per Part Studio, with the member's account). Plates, square tubes, hex shafts and round parts are read as such; anything else (a cut gear, a hub, a bent sheet, a block) is drawn from the 3D model OrbitParts keeps, when it has the part. A first drawing comes with a small isometric, and a back view when a plate is worked from its back. It's a first draft: look at each with get_drawing and finish it with edit_drawing. Notes and views already added are kept.",
  z.object({ system_id: uuid, part_ids: z.array(uuid).min(1).max(200) }),
  async ({ system_id, part_ids }, { member }) => {
    const rows = await db
      .select({ id: parts.id, displayName: parts.displayName, onshapeName: parts.onshapeName, partNumber: parts.partNumber })
      .from(parts)
      .where(and(eq(parts.systemId, system_id), inArray(parts.id, part_ids)));
    if (!member.onshapeConnected) throw new ToolError("Connect Onshape on your OrbitParts profile first.");
    return {
      count: rows.length,
      summary: `Made drawings for ${rows.length} ${rows.length === 1 ? "part" : "parts"}`,
      preview: { parts: rows.map(nameOf), note: "Uses 2 of your Onshape API calls per Part Studio." },
      apply: async () => {
        try {
          const s = await makeDrawings(system_id, rows.map((r) => r.id), member.id, Date.now() + 45_000);
          return { made: s.made.length, skipped: s.skipped, left_for_next_call: s.left };
        } catch (err) {
          if (err instanceof OnshapeError) throw new ToolError(err.message);
          throw err;
        }
      },
    };
  },
);

const mm = z.number().finite();
const tolerance = z.union([z.number().min(0).max(50), z.tuple([mm.min(-50).max(50), mm.min(-50).max(50)])]).describe("In mm: 0.1 is ±0.1, [0.05, 0.02] is +0.05/+0.02, 0 takes it off.");
const what = { part_id: uuid.optional().describe("A BOM part."), item_id: uuid.optional().describe("An inventory item."), name: z.string().trim().min(1).max(200).optional().describe("Its name, when it's in neither.") };
const point = z.union([z.object({ hole: z.string() }), z.object({ x: mm, y: mm })]).describe("A hole's centre, or a drawn corner in the view's mm from its bottom left (corners in get_drawing).");
const line = z.enum(["vertical", "horizontal"]).describe("The cutting line on the main view.");
const plusMinus = (t: number | [number, number]): [number, number] => (typeof t === "number" ? [t, -t] : [Math.max(...t), Math.min(...t)]);
const DIRS = { horizontal: "h", vertical: "v", aligned: "a" } as const;

write(
  "edit_drawing",
  { cap: "draw", destructive: true },
  "Change a part's drawing. The preview comes with a picture of the sheet as it would be: look at it before applying. Notes go in free space with an arrow to each hole. For a fit use add's fit (with the part or item it fits, so it's linked and checked at QA), not typed text; for a recess that only gives room, clearance. A new dimension's number always comes from the part. Ids come from get_drawing; sheet positions are mm from the top left of a 297 × 210 sheet.",
  z.object({
    part_id: uuid,
    add: z
      .array(
        z.object({
          text: z.string().max(300).optional().describe("The words; with fit or clearance, an extra line under them."),
          holes: z.array(z.string()).min(1).max(60).optional().describe("Hole ids: one note, an arrow to each, counted (3× …)."),
          hole_diameter_mm: z.number().positive().optional().describe("Instead of ids: every hole of this size in one view."),
          fit: z.object({ strength: z.enum(FITS).optional().describe("Default light press (bearings). Tubes: +0.1 mm precise slip, +0.2 slip."), ...what }).optional(),
          clearance_for: z.object(what).optional(),
          size: z.boolean().optional().describe("The holes' diameter as a dimension (Ø…), which can carry a tolerance and words."),
          tolerance_mm: tolerance.optional(),
          words: z.string().max(200).optional().describe("With size: words under the number."),
        }),
      )
      .max(20)
      .optional(),
    add_dimensions: z
      .array(z.object({ view: z.string(), from: point, to: point, direction: z.enum(["horizontal", "vertical", "aligned"]), tolerance_mm: tolerance.optional(), words: z.string().max(200).optional().describe("Words after the number.") }))
      .max(20)
      .optional(),
    add_views: z
      .array(
        z.union([
          z.object({ look: z.enum(LOOKS).describe("Seen from there, relative to the main view.") }),
          z.object({ look: z.literal("section"), line, through_hole: z.string().optional(), at_mm: mm.optional().describe("From the main view's left (vertical) or bottom (horizontal).") }),
        ]),
      )
      .max(6)
      .optional(),
    remove_views: z.array(z.string()).optional(),
    set_views: z.record(z.string(), z.object({ x: mm.min(0).max(297).optional(), y: mm.min(0).max(210).optional(), scale: z.number().positive().max(100).optional(), turn_deg: mm.optional() })).optional().describe("View key → its centre on the sheet, scale and turn (clockwise)."),
    move: z.array(z.object({ id: z.string(), right_mm: mm.default(0), down_mm: mm.default(0) })).max(60).optional().describe("Slide a note or dimension on the sheet."),
    set_text: z.record(z.string(), z.string().max(300)).optional().describe("Retype a note, or a dimension's number (never to a size the part doesn't have)."),
    set_tolerance_mm: z.record(z.string(), tolerance).optional().describe("Dimension id → tolerance."),
    set_words: z.record(z.string(), z.string().max(200)).optional().describe("Dimension id → words after its number; empty takes them off."),
    hide: z.array(z.string()).optional(),
    show: z.array(z.string()).optional(),
    remove: z.array(z.string()).optional().describe("Added notes and dimensions to delete."),
    tick: z.array(z.string()).optional().describe("Checklist lines you checked yourself."),
    untick: z.array(z.string()).optional(),
    check_at_qa: z.array(z.string()).optional(),
    not_at_qa: z.array(z.string()).optional(),
  }),
  async (args, ctx) => {
    const { part_id } = args;
    // As the editor does on opening: a drawing an older reader made is read again (no Onshape call).
    await rereadDrawing(part_id).catch((err) => console.error("Drawing not read again", part_id, err));
    const d = await loadDrawing(part_id, { live: true });
    if (!d) throw new ToolError("This part has no drawing yet. Make one with create_drawings.");
    if (d.lock.state === "locked") throw new ToolError(LOCKED_MESSAGE);
    const { part } = d.drawing;
    const before = d.drawing.edits ?? {};
    const body = await bodyOf(part_id);
    const extras = await viewsOf(part_id, before, body);
    const shape = args.add_views?.length ? await shapeOf(d, body) : null;
    const names = await namesFor((args.add ?? []).flatMap((a) => [a.fit, a.clearance_for]));
    const machines = processMachines(d.part);
    const taken = new Set([...(before.added ?? []), ...(before.dims ?? [])].map((x) => x.id));
    let n = 0;
    // The same ids in the preview and when it's applied.
    const newId = () => {
      do n++;
      while (taken.has(`ai:${n}`));
      return `ai:${n}`;
    };
    let made: ReturnType<typeof toolEdits>;
    try {
      made = toolEdits(
        { part, edits: before, title: d.title, extras, machines, shape, newId },
        {
          addViews: args.add_views?.map((v): NewView => {
            if (v.look !== "section") return { look: v.look };
            if (v.through_hole) return { look: "section", line: v.line, hole: v.through_hole };
            if (v.at_mm == null) throw new EditError("A section needs through_hole or at_mm.");
            return { look: "section", line: v.line, at: v.at_mm };
          }),
          removeViews: args.remove_views,
          setViews: args.set_views && Object.fromEntries(Object.entries(args.set_views).map(([k, { turn_deg, ...v }]) => [k, { ...v, ...(turn_deg != null ? { turn: turn_deg } : {}) }])),
          addNotes: args.add?.map((a): NewNote => ({
            text: a.text,
            holes: a.holes,
            diameter: a.hole_diameter_mm,
            size: a.size,
            words: a.words,
            ...(a.fit ? { fit: { strength: a.fit.strength, to: names(a.fit) } } : {}),
            ...(a.clearance_for ? { clearance: names(a.clearance_for) } : {}),
            ...(a.tolerance_mm != null ? { tolerance: plusMinus(a.tolerance_mm) } : {}),
          })),
          addDims: args.add_dimensions?.map((m): NewDim => ({ view: m.view, from: m.from, to: m.to, dir: DIRS[m.direction], words: m.words, ...(m.tolerance_mm != null ? { tolerance: plusMinus(m.tolerance_mm) } : {}) })),
          setText: args.set_text,
          setTolerance: args.set_tolerance_mm && Object.fromEntries(Object.entries(args.set_tolerance_mm).map(([id, t]) => [id, plusMinus(t)])),
          setWords: args.set_words,
          move: args.move?.map((m) => ({ id: m.id, right: m.right_mm, down: m.down_mm })),
          hide: args.hide,
          show: args.show,
          remove: args.remove,
          tick: args.tick,
          untick: args.untick,
          qa: args.check_at_qa,
          qaOff: args.not_at_qa,
        },
      );
    } catch (err) {
      if (err instanceof EditError) throw new ToolError(err.message);
      throw err;
    }
    const { edits, did } = made;
    const after = drawingSummary(part, edits, d.title, { extras: made.extras, body, machines });
    const apart = (args.add_dimensions ?? []).some((m) => "hole" in m.from || "hole" in m.to);
    return {
      count: did.length ? 1 : 0,
      summary: `Edited the drawing of ${d.title.name}`,
      preview: {
        part: d.title.name,
        changes: did,
        views: after.views,
        notes_after: after.notes,
        dimensions_after: after.dimensions,
        overlaps: after.overlaps,
        checklist_open: after.checklist?.filter((c) => !c.done),
        ...(apart ? { warning: "The team doesn't put hole positions on drawings (the DXF has them). Keep a dimension to a hole only if someone asked for it." } : {}),
      },
      picture: () => picture(d, edits, made.extras),
      apply: async () => {
        const saved = await saveDrawingEdits(part_id, edits, ctx.member.id);
        if (saved.error) throw new ToolError(saved.error);
        return { saved: true, changes: did, overlaps: after.overlaps };
      },
    };
  },
);

// The part's mesh and geometry for new views, when the kept 3D model has it as the drawing does.
async function shapeOf(d: Loaded, body: Body | null): Promise<Shape | null> {
  if (!body || (d.outdated && !d.oldViews) || !d.part.systemId) return null;
  const [system] = await db.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, d.part.systemId));
  const mesh = system && (await keptMeshes(system.robotId, [d.part])).get(d.part.id);
  return mesh && sameShape(mesh, body) ? { mesh, body, rev: d.drawing.rev } : null;
}

// The names of the parts and items notes fit, looked up once.
type What = { part_id?: string; item_id?: string; name?: string };
async function namesFor(list: (What | undefined)[]): Promise<(w: What) => FitsWhat> {
  const ids = (k: "part_id" | "item_id") => [...new Set(list.flatMap((w) => w?.[k] ?? []))];
  const [p, i] = [ids("part_id"), ids("item_id")];
  const [ps, is] = await Promise.all([
    p.length ? db.select({ id: parts.id, a: parts.displayName, b: parts.onshapeName }).from(parts).where(inArray(parts.id, p)) : [],
    i.length ? db.select({ id: inventoryItems.id, name: inventoryItems.name }).from(inventoryItems).where(inArray(inventoryItems.id, i)) : [],
  ]);
  return (w) => {
    if (w.part_id) {
      const row = ps.find((x) => x.id === w.part_id);
      if (!row) throw new EditError(`No part ${w.part_id}.`);
      return { name: row.a ?? row.b ?? "Unnamed part", partId: row.id };
    }
    if (w.item_id) {
      const row = is.find((x) => x.id === w.item_id);
      if (!row) throw new EditError(`No inventory item ${w.item_id}. Find it with search_inventory.`);
      return { name: row.name, itemId: row.id };
    }
    if (!w.name) throw new EditError("Say what it fits: part_id, item_id or name.");
    return { name: w.name };
  };
}
