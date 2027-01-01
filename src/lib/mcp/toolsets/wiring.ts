import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { can, effectiveMode } from "@/components/shell/mode";
import { db } from "@/db";
import { loadWiring } from "@/lib/data/wiring";
import { checkUpload, objectSize, presignUpload, storageConfigured } from "@/lib/storage/r2";
import { takeUpload, UPLOAD_CAP_REACHED } from "@/lib/storage/uploadCap";
import { allKeys, boxKey, countDone, stepKeys } from "@/lib/wiring/ticks";
import { wiringData, wiringLines } from "@/lib/wiring/schema";
import { wiringProblems } from "@/lib/wiring/check";
import { isModelKey, keepWiring, MODEL_MAX_BYTES, newModelKey, showWiring } from "@/lib/wiring/store";
import type { WiringData, WiringLines } from "@/lib/wiring/types";
import { weighWiring } from "@/lib/wiring/weight";
import { read, robots, ToolError, uuid, write } from "../registry";

// A robot's wiring (plan/robot-wiring.md, Harel 2026-12-31): a session with Claude lays every cable and
// writes the instructions, then sends them here. The Wiring page shows them; nothing is worked out in the app.

const robotName = async (id: string) => {
  const [r] = await db.select({ name: robots.name }).from(robots).where(eq(robots.id, id));
  if (!r) throw new ToolError("Unknown robot. Ids come from list_robots.");
  return r.name;
};
const kg = (g: number) => Math.round(g / 10) / 100;

read("wiring_upload_link", "instruct", "A link to upload a wiring's 3D file to (robot.bin, gzipped), before publish_wiring. PUT the file there within 10 minutes, exactly `bytes` long, with no extra headers. Returns model_key for publish_wiring.", z.object({ robot_id: uuid, bytes: z.number().int().positive().describe("The gzipped file's size") }), async ({ robot_id, bytes }, { member }) => {
  await robotName(robot_id);
  if (!storageConfigured()) throw new ToolError("File storage isn't set up here.");
  if (bytes > MODEL_MAX_BYTES) throw new ToolError(`Too big: at most ${MODEL_MAX_BYTES / 2 ** 20} MB gzipped.`);
  if (!(await takeUpload(member.id, bytes))) throw new ToolError(UPLOAD_CAP_REACHED);
  const model_key = newModelKey(robot_id);
  return { model_key, put_url: await presignUpload(model_key, bytes) };
});

write(
  "publish_wiring",
  { cap: "instruct", destructive: false },
  "Sends a robot's whole wiring, made by the wiring tool (wires.json split in two): `data` = cables, steps, boxes, parts, weights, notes; `lines` = the wires, plugs and ties the 3D draws; `model_key` from wiring_upload_link. Kept as a new version that only admins see; `show` puts it on the team's Wiring page at once (admins only, when the member asked for it). Ticks on cables that didn't change stay.",
  z.object({
    robot_id: uuid,
    model_key: z.string().max(200),
    data: wiringData,
    lines: wiringLines,
    note: z.string().trim().max(500).optional().describe("What is new in it, in one or two plain sentences"),
    show: z.boolean().optional(),
  }),
  async (args, { member, aiName }) => {
    const name = await robotName(args.robot_id);
    const [data, lines] = [args.data as WiringData, args.lines as WiringLines];
    if (args.show && !can(effectiveMode(member), "manage")) throw new ToolError("Only an admin can show a wiring to the team.");
    if (!isModelKey(args.robot_id, args.model_key)) throw new ToolError("model_key isn't from wiring_upload_link for this robot.");
    const problems = wiringProblems(data, lines);
    if (problems.length) throw new ToolError(`This wiring doesn't hold together: ${problems.join(". ")}.`);
    const unread = await checkUpload(args.model_key, MODEL_MAX_BYTES, "3D file");
    if (unread) throw new ToolError(unread);
    const was = await loadWiring(args.robot_id, { admin: true });
    const keys = new Set([...allKeys(data), ...data.boxes.map((b) => boxKey(b.name))]);
    const w = weighWiring(data.weight);
    return {
      count: 1,
      summary: `Wiring of ${name}: ${data.cables.length} cables, ${data.steps.length} steps`,
      preview: {
        robot: name,
        cables: data.cables.length,
        steps: data.steps.length,
        boxes: data.boxes.length,
        weight_kg: kg(w.totalG),
        of_it_estimated_kg: kg(w.guessedG),
        replaces: was ? `W${was.version.seq}` : null,
        ticks_lost: was ? Object.keys(was.ticks).filter((k) => !keys.has(k)).length : 0,
        who_sees_it: args.show ? "everyone with the project open" : "admins, until one presses Show to the team",
      },
      apply: async () => {
        const modelBytes = (await objectSize(args.model_key)) ?? 0;
        const row = await keepWiring({ robotId: args.robot_id, data, lines, modelKey: args.model_key, modelBytes, note: args.note || null, aiName: aiName ?? null, memberId: member.id });
        if (args.show) await showWiring(args.robot_id, row.id);
        return { version: `W${row.seq}`, shown: !!args.show, page: `/robots/${args.robot_id}/wiring` };
      },
    };
  },
);

read("get_wiring", "member", "A robot's wiring as its Wiring page lists it: cables (from, to, wire size, breaker, PDP channel, CAN line, lengths to cut in mm), steps with how much is done, boxes with what was assumed about them, parts to prepare, and what the wiring weighs (an estimate unless listed, worked out or weighed). Members get the one shown to the team; admins the newest.", z.object({ robot_id: uuid }), async ({ robot_id }, { member }) => {
  const name = await robotName(robot_id);
  const w = await loadWiring(robot_id, { admin: can(effectiveMode(member), "manage") });
  if (!w) return { robot: name, wiring: null };
  const ticked = new Set(Object.keys(w.ticks));
  const weight = weighWiring(w.data.weight, w.typed);
  return {
    robot: name,
    version: `W${w.version.seq}`,
    made: w.version.at,
    shown_to_team: w.version.shown,
    note: w.version.note,
    cad_changed_since_in: w.moved,
    cables: w.data.cables.map((c) => ({ name: c.name, kind: c.kind, from: c.from, to: c.to, pdp_channel: c.ch, breaker_a: c.breaker, awg: c.awg, can_line: c.bus, cut_mm: c.pieces.map((p) => ({ from: p.from, to: p.to, ...(p.pole && { pole: p.pole }), cut: p.cut })) })),
    steps: w.data.steps.map((s, i) => ({ title: s.t, say: s.say, do: s.do, ...countDone(stepKeys(w.data, i), ticked) })),
    boxes: w.data.boxes.map((b) => ({ name: b.name, group: b.group, at_mm: b.at, assumed: b.assumed })),
    parts: Object.fromEntries(w.data.parts),
    notes: w.data.notes,
    weight: { adds_kg: kg(weight.totalG), of_it_estimated_kg: kg(weight.guessedG), rows: [...weight.groups.flatMap((g) => g.rows), ...weight.apart].map((r) => ({ name: r.name, amount: r.amount, unit: r.unit, g_each: r.eachG, g: Math.round(r.g), from: r.typed ? "weighed" : r.from, ...(r.inCad && { already_in_cad: true }), ...(r.battery && { with_the_battery: true }) })) },
  };
});
