import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { ENOUGH } from "@/config/fabTimes";
import { areaOfMachine } from "@/config/machines";
import { db, schema } from "@/db";
import type { FabTimeWork } from "@/db/schema";
import { batchGcode, pastBatches, shopBatch, waitingWork, workAmount, type PastBatch, type WaitingPart } from "@/lib/data/fabWork";
import { workOf } from "@/lib/fab/batchTimes";
import { minutesFor, rateOf, type Rate, type Work } from "@/lib/fab/estimate";
import { statusQuantity } from "@/lib/status";
import { ToolError, groupMembers, machineId, machineName, nameOf, parts, read, uuid, write } from "../registry";

// Fab time estimates (plan/fab-time-estimates.md, Harel 2026-12-24: tools for Claude, nothing new on
// the pages). The skill that uses them: .claude/skills/fab-times.

const { fabTimes } = schema;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const cutText = (c: NonNullable<FabTimeWork[number]["cut"]>) => ({ cut_m: r2(c.mm / 1000), thickness_mm: c.t, round_holes: c.holes.map(([d, n]) => `${n} x Ø${d}`), other_openings: c.cutouts, pocketed_cm3: c.clearedCm3 });

// Work in words: metres per thickness for plates, pieces for the rest.
function describe(list: FabTimeWork) {
  const byT = new Map<number, number>();
  for (const w of list) if (w.cut) byT.set(w.cut.t, (byT.get(w.cut.t) ?? 0) + (w.cut.mm / 1000) * w.qty);
  const sum = (ws: FabTimeWork) => ws.reduce((n, w) => n + w.qty, 0);
  return { pieces: sum(list), plate_cut: [...byT].sort((a, b) => a[0] - b[0]).map(([t, m]) => ({ thickness_mm: t, cut_m: r1(m) })), pieces_not_plates: sum(list.filter((w) => !w.cut)) };
}

const rateText = (r: Rate) => ({
  per: r.unit === "cut" ? "metre cut x mm thick" : "piece",
  minutes: { low: r2(r.low), middle: r2(r.middle), high: r2(r.high) },
  from_batches: r.batches,
  enough_to_trust: r.enough,
  left_out_as_far_off: r.farOff.length,
  typical_miss_percent: r.typicalMiss === null ? null : Math.round(r.typicalMiss * 100),
});

// The past-batch pace applied to a list of parts, plates and the rest each at their own pace.
function fromPast(machine: string, list: FabTimeWork, past: PastBatch[]) {
  const plates = list.filter((w) => w.cut);
  const groups = workAmount(machine, plates)?.unit === "cut" ? [plates, list.filter((w) => !w.cut)] : [list];
  const works = groups.map((g) => workAmount(machine, g)).filter((w): w is Work => !!w);
  const known = works.map((w) => ({ w, rate: rateOf(past, machine, w.unit) }));
  const missing = known.filter((k) => !k.rate?.enough);
  if (missing.length || !known.length)
    return { hours: null, why: known.length ? `Fewer than ${ENOUGH} good timed batches of ${missing.map((k) => (k.w.unit === "cut" ? "plates" : "parts counted by the piece")).join(" and ")} on this machine.` : "Nothing waits." };
  const total = { low: 0, middle: 0, high: 0 };
  for (const { w, rate } of known) {
    const m = minutesFor(rate!, w.amount);
    for (const k of ["low", "middle", "high"] as const) total[k] += m[k];
  }
  return { hours: { low: r1(total.low / 60), middle: r1(total.middle / 60), high: r1(total.high / 60) }, why: null };
}

const asWork = (list: WaitingPart[]): FabTimeWork => list.map((w) => ({ partId: w.part.id, qty: w.left, cut: w.part.geometry?.cut }));

const partText = (w: WaitingPart) => ({
  id: w.part.id,
  name: nameOf(w.part),
  robot: w.robot,
  system: w.system,
  material: w.part.material,
  pieces_left: w.left,
  of: statusQuantity(w.part),
  being_made: w.making,
  batch: w.batch,
  size_mm: w.part.geometry?.bbox?.map(r1) ?? null,
  volume_cm3: w.part.geometry?.cm3 ?? null,
  ...(w.part.geometry?.cut ? { plate: cutText(w.part.geometry.cut) } : { shape: w.part.geometry?.shape ?? null }),
  ...(!w.part.geometry?.sizedFrom && { not_measured: "No saved 3D shape: don't guess its size." }),
});

const pastText = (b: PastBatch) => ({
  id: b.id,
  batch_id: b.groupId,
  name: b.name,
  stock: b.stock,
  started: b.startedAt,
  finished: b.finishedAt,
  minutes: b.took === null ? null : r1(b.took),
  minutes_from: b.minutes !== null ? "a member" : b.cutShort ? "its start to the next batch's start" : "its start to its last part made",
  work: describe(b.parts),
  learned_from: !b.why,
  why_not: b.why,
  note: b.note,
});

const HOW = [
  "Give a range and say what it rests on, never one sure number.",
  `from_past_batches is the app's own maths on this shop's timed batches: use it when it has hours. Below ${ENOUGH} batches it has none.`,
  "A batch's minutes run from its start to its last part made, so they hold loading, tool changes and breaks. Cutting time worked out from feeds or G-code doesn't: compare the two on past batches before trusting it.",
  "Endmill, feed and number of passes aren't stored: ask whoever runs the machine, don't invent them.",
];

read(
  "get_fab_work",
  "member",
  "What waits at the shop's machines and how long past batches took, to estimate fab time: 'how long will the CNC be busy?', 'when will this batch be done?', 'should these plates go to a factory?'. With no arguments: each machine's queue over all robots in use. With `machine`: every part waiting there with its cutting work (plates: metres cut, thickness, holes, pocketed volume; others: size and shape) and the machine's timed batches. With `batch_id`: that batch alone, with its G-code read for cutting time when it has one. 3D prints and outside factories aren't here. Costs no Onshape calls.",
  z.object({
    robot_id: uuid.optional().describe("Only this robot's parts. The machine is shared, so leave it out to know how long the machine is busy."),
    machine: z.string().optional().describe("Machine name or id, e.g. 'CNC'."),
    batch_id: uuid.optional(),
  }),
  async (a) => {
    const batch = a.batch_id ? await shopBatch(a.batch_id) : null;
    if (a.batch_id && !batch) throw new ToolError("That isn't a Shop Fab batch.");
    const machine = batch?.machine ?? machineId(a.machine) ?? undefined;
    if (machine && areaOfMachine(machine)) throw new ToolError(`${machineName(machine)} isn't a shop machine: only Shop Fab batches are timed.`);
    const [waiting, past] = await Promise.all([waitingWork({ robotId: a.robot_id, machine, batchId: a.batch_id }), pastBatches(machine)]);
    const about = (m: string) => {
      const list = asWork(waiting.filter((w) => w.machine === m));
      return { machine: machineName(m), waiting: { parts: list.length, ...describe(list) }, from_past_batches: fromPast(m, list, past) };
    };
    if (!machine) {
      const machines = [...new Set([...waiting.map((w) => w.machine), ...past.map((b) => b.machine)])];
      return { machines: machines.map((m) => ({ ...about(m), timed_batches: past.filter((b) => b.machine === m && !b.why).length })), next: "Call again with `machine` for its parts and its past batches.", how_to_estimate: HOW };
    }
    const own = batch && past.find((b) => b.groupId === batch.id);
    return {
      ...(batch && { batch: { id: batch.id, name: batch.name, time: own ? pastText(own) : null, gcode: await batchGcode(batch.id) } }),
      ...about(machine),
      pace: (["cut", "pieces"] as const).flatMap((unit) => rateOf(past, machine, unit) ?? []).map(rateText),
      parts: waiting.map(partText),
      past_batches: past.slice(0, 40).map(pastText),
      how_to_estimate: HOW,
    };
  },
);

write(
  "set_fab_time",
  { cap: "work", destructive: true },
  "Correct how long a Shop Fab batch took, when a member tells you: `minutes` replaces the clock (it was started late, left overnight or never started in the app), or learn: false leaves the batch out of future estimates. Only what a person said or measured, never your own estimate: the estimates learn from it.",
  z.object({
    batch_id: uuid,
    minutes: z.number().positive().max(6000).nullable().optional().describe("Real minutes at the machine, loading included. null goes back to the app's clock."),
    learn: z.boolean().optional(),
    note: z.string().trim().max(300).optional().describe("Why, in a few words."),
  }),
  async (a) => {
    const batch = await shopBatch(a.batch_id);
    if (!batch) throw new ToolError("That isn't a Shop Fab batch.");
    if (a.minutes === undefined && a.learn === undefined && a.note === undefined) throw new ToolError("Give minutes, learn or note.");
    const [now] = await db.select().from(fabTimes).where(eq(fabTimes.groupId, batch.id));
    if (!now && a.minutes == null) throw new ToolError("This batch has no time yet: give its minutes.");
    const set = { ...(a.minutes !== undefined && { minutes: a.minutes }), ...(a.learn !== undefined && { leftOut: !a.learn }), ...(a.note !== undefined && { note: a.note || null }) };
    const say = `${batch.name}: ${[a.minutes != null ? `took ${a.minutes} min` : a.minutes === null ? "back to the app's clock" : "", a.learn === false ? "left out of estimates" : a.learn ? "used in estimates" : "", a.note ? `note "${a.note}"` : ""].filter(Boolean).join(", ")}`;
    return {
      preview: { batch: batch.name, machine: machineName(batch.machine), from: now ? { minutes: now.minutes, started: now.startedAt, finished: now.finishedAt, learn: !now.leftOut, note: now.note } : null, to: { minutes: a.minutes, learn: a.learn, note: a.note } },
      count: 1,
      summary: say,
      apply: async () => {
        if (now) await db.update(fabTimes).set(set).where(eq(fabTimes.id, now.id));
        else {
          const members = await db
            .select({ part: parts })
            .from(groupMembers)
            .innerJoin(parts, eq(parts.id, groupMembers.partId))
            .where(and(eq(groupMembers.groupId, batch.id), isNull(parts.removedFromCadAt)));
          if (!members.length) throw new ToolError("This batch has no parts to learn from.");
          const row = { groupId: batch.id, name: batch.name, machine: batch.machine, finishedAt: new Date(), ...workOf(members.map((m) => m.part)), ...set };
          // The clock may have started it since the preview.
          await db.insert(fabTimes).values(row).onConflictDoUpdate({ target: fabTimes.groupId, set });
        }
        return { saved: say };
      },
    };
  },
);
