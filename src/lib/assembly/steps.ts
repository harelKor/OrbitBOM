import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt, lte, max, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblyAsks, assemblySteps, assemblySubParts, assemblySubs, assemblyTicks, assemblyWorking, robots, systems, type StepCamera } from "@/db/schema";
import { deleteObject } from "@/lib/storage/r2";
import { loadAssembly, systemPartKeys } from "@/lib/data/assembly";
import { applyEachPartChanges } from "@/lib/parts/apply";
import { deleteToTrash } from "@/lib/trash";
import { changedShots, isAskKind, type AskKind } from "./asks";
import { itemKey } from "./copies";
import { cleanCamera, cleanGuide, cleanJob, LOOK, shotsOf, stillKeys, type StepGuide, type Words } from "./guide";
import { nextCode, SUB_CODE } from "./groups";
import { stepMore, stepRobot, type StepRobot } from "./stepRobot";
import { dropSub, MAX_SUB_NAME, setSubParts, trashedSubCodes } from "./subs";

// Writing the Assembly page's steps (CAD, the action checks `instruct`) and ticking them (any
// member with a team, `work`). Plan: plan/assembly-guides.md.
export class StepError extends Error {}
// Someone else saved the step since the editor opened it: the page asks before saving over it.
export class StepChangedError extends StepError {}

export const STILL_PATH = /^assembly-stills\/[0-9a-f-]{36}\.jpg$/;
const SIG = /^[0-9a-z]{1,30}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TITLE = 200;
const MAX_BODY = 4000;
const MAX_PARTS = 2000;

export type StepInput = {
  id?: string | null; // null: a new step
  systemId: string | null; // null: the robot's own column (Harel, 2026-12-20)
  subCode: string | null; // the column it is in: the system's own (null) or a sub-assembly's
  kind: "step" | "sub" | "system";
  subRef: string | null; // kind "sub": the sub-assembly it opens; null on a new one makes a new sub-assembly
  sub?: { name: string; partKeys: string[] }; // kind "sub": the sub-assembly's name and parts (Harel, 2026-12-20)
  systemRef?: string | null; // kind "system" (the robot's column): the system it opens
  title: string;
  body: string;
  critical: boolean;
  partKeys: string[];
  stepRefs?: string[]; // earlier steps of the same column, brought in whole
  needs?: string[] | null; // the earlier steps of the column it waits for; null: every one before it; left out: as it was
  job?: Words | null; // the job it is part of; left out: as it was
  camera: StepCamera | null;
  imageKey: string | null; // a still already uploaded (/api/assembly-stills), or the one it has
  guide?: StepGuide | null; // its pictures, tools and check (guide.ts); left out: as it was
  draft?: boolean; // a new step only CAD sees until it is approved (Claude's); a saved step stays what it was
  seen?: string | null; // the step's updatedAt when the editor opened it; left out: saves over whatever is there
  before?: string | null; // a new step goes before this one; at the end when missing
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function systemOf(robotId: string, systemId: string, exec: typeof db | Tx = db) {
  if (!UUID.test(systemId)) throw new StepError("That system isn't on this robot.");
  const [s] = await exec.select({ id: systems.id }).from(systems).where(and(eq(systems.id, systemId), eq(systems.robotId, robotId)));
  if (!s) throw new StepError("That system isn't on this robot.");
}

async function subOf(systemId: string, code: string, exec: typeof db | Tx = db) {
  if (!SUB_CODE.test(code)) throw new StepError("Unknown sub-assembly.");
  const [s] = await exec.select({ code: assemblySubs.code }).from(assemblySubs).where(and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code)));
  if (!s) throw new StepError("That sub-assembly is gone. Reload the page.");
}

// A column: the robot's own (systemId null), a system's or a sub-assembly's.
const sameColumn = (robotId: string, systemId: string | null, subCode: string | null) =>
  systemId
    ? and(eq(assemblySteps.systemId, systemId), subCode ? eq(assemblySteps.subCode, subCode) : isNull(assemblySteps.subCode))
    : and(isNull(assemblySteps.systemId), eq(assemblySteps.robotId, robotId));

// A step of this robot, in any column.
const ofRobot = (robotId: string) => or(eq(assemblySteps.robotId, robotId), eq(systems.robotId, robotId));

// `outer`: a new step written with others in one go (apartSave.ts).
export async function saveStep(robotId: string, memberId: string, input: StepInput, outer?: Tx): Promise<{ id: string; subRef: string | null; unticked?: boolean }> {
  const systemId = input.systemId ?? null;
  const exec = outer ?? db;
  if (systemId) await systemOf(robotId, systemId, exec);
  else if (input.subCode !== null) throw new StepError("Unknown sub-assembly.");
  if (systemId && input.subCode !== null) await subOf(systemId, input.subCode, exec);
  if (input.kind !== "step" && input.kind !== "sub" && input.kind !== "system") throw new StepError("Unknown step kind.");
  // A sub-assembly step makes its sub-assembly (Harel, 2026-12-20): its name and parts come with it.
  let sub: { name: string; keys: string[]; inBom: Set<string> } | null = null;
  if (input.kind === "sub") {
    if (!systemId || input.subCode !== null) throw new StepError("A sub-assembly step goes in its system's column.");
    if (input.subRef) await subOf(systemId, input.subRef, exec);
    else if (input.id) throw new StepError("Unknown sub-assembly.");
    const name = String(input.sub?.name ?? "").trim().slice(0, MAX_SUB_NAME);
    if (!name) throw new StepError("Give the sub-assembly a name.");
    const inSystem = await systemPartKeys(systemId, exec);
    const keys = [...new Set((Array.isArray(input.sub?.partKeys) ? input.sub.partKeys : []).filter((k): k is string => typeof k === "string" && k.length < 300 && inSystem.has(itemKey(k))))].slice(0, MAX_PARTS);
    sub = { name, keys, inBom: inSystem };
  }
  if (input.kind === "system") {
    if (systemId || !input.systemRef) throw new StepError("A system step goes in the robot's column.");
    await systemOf(robotId, input.systemRef, exec);
  }
  const title = String(input.title ?? "").trim().slice(0, MAX_TITLE);
  const body = String(input.body ?? "").slice(0, MAX_BODY);
  if (input.kind === "step" && !title) throw new StepError("Give the step a title.");
  const partKeys = [...new Set((Array.isArray(input.partKeys) ? input.partKeys : []).filter((k): k is string => typeof k === "string" && k.length < 300))].slice(0, MAX_PARTS);
  if (input.imageKey !== null && !STILL_PATH.test(input.imageKey)) throw new StepError("That picture didn't upload.");
  let stepRefs = [...new Set((Array.isArray(input.stepRefs) ? input.stepRefs : []).filter((id): id is string => typeof id === "string" && UUID.test(id) && id !== input.id))].slice(0, 50);
  if (stepRefs.length) {
    const found = await exec
      .select({ id: assemblySteps.id, systemId: assemblySteps.systemId, robotId: assemblySteps.robotId, subCode: assemblySteps.subCode })
      .from(assemblySteps)
      .where(inArray(assemblySteps.id, stepRefs));
    if (found.some((s) => s.systemId !== systemId || s.subCode !== input.subCode || (!systemId && s.robotId !== robotId))) throw new StepError("A step it brings in isn't in this column any more. Reload the page.");
    // A brought-in step deleted since is left out: refused, the step could never be saved again (ASM-4).
    stepRefs = stepRefs.filter((id) => found.some((s) => s.id === id));
  }
  const needs = input.needs ? await earlierOf(robotId, input, input.needs, exec) : input.needs;
  const guide = input.guide === undefined ? undefined : cleanGuide(input.guide);
  const values = {
    kind: input.kind,
    subRef: input.kind === "sub" ? input.subRef : null,
    systemRef: input.kind === "system" ? (input.systemRef ?? null) : null,
    title: sub ? "" : title, // a sub-assembly step is called by its sub-assembly's name
    body,
    critical: !!input.critical,
    partKeys: sub ? [] : partKeys,
    stepRefs,
    camera: cleanCamera(input.camera),
    imageKey: input.imageKey,
    // Saved by somebody who looked: pictures that waited are in it or dropped, and what CAD changes counts from now.
    ...(guide !== undefined && { guide, nextGuide: null, drawnOf: null }),
    ...(needs !== undefined && { needs }),
    ...(input.job !== undefined && { job: cleanJob(input.job) }),
    updatedAt: new Date(),
  };

  if (input.id) {
    const { unused, ...saved } = await db.transaction(async (tx) => {
      const [old] = await tx.select().from(assemblySteps).where(and(eq(assemblySteps.id, input.id!), sameColumn(robotId, systemId, input.subCode))).for("update");
      if (!old) throw new StepError("That step is gone. Reload the page.");
      if (sub && (old.kind !== "sub" || old.subRef !== input.subRef)) throw new StepError("That step changed meanwhile. Reload the page.");
      if (input.seen && old.updatedAt.toISOString() !== input.seen) throw new StepChangedError("Someone else saved this step meanwhile.");
      await tx.update(assemblySteps).set(values).where(eq(assemblySteps.id, old.id));
      // A sub-assembly step's parts are its sub-assembly's.
      let had: string[] | null = null;
      if (sub && old.subRef) {
        await tx.update(assemblySubs).set({ name: sub.name }).where(and(eq(assemblySubs.systemId, systemId!), eq(assemblySubs.code, old.subRef)));
        had = (await tx.select({ key: assemblySubParts.partKey }).from(assemblySubParts).where(and(eq(assemblySubParts.systemId, systemId!), eq(assemblySubParts.code, old.subRef)))).map((r) => r.key).filter((k) => sub.inBom.has(itemKey(k)));
        await setSubParts(tx, systemId!, old.subRef, sub.keys);
      }
      // New parts make it a different step: it isn't built any more (Harel, 2026-11-10).
      const same = (a: string[], b: string[]) => [...a].sort().join("\n") === [...b].sort().join("\n");
      // A ref to a step deleted since doesn't count as a change.
      const alive = old.stepRefs.length ? new Set((await tx.select({ id: assemblySteps.id }).from(assemblySteps).where(inArray(assemblySteps.id, old.stepRefs))).map((r) => r.id)) : new Set<string>();
      const changed = !same(old.partKeys, partKeys) || !same(old.stepRefs.filter((r) => alive.has(r)), stepRefs) || (!!had && !same(had, sub!.keys));
      const ticks = changed ? await tx.delete(assemblyTicks).where(eq(assemblyTicks.stepId, old.id)).returning({ id: assemblyTicks.stepId }) : [];
      const kept = stillKeys({ imageKey: values.imageKey, guide: guide === undefined ? old.guide : guide, nextGuide: guide === undefined ? old.nextGuide : null });
      if (guide !== undefined) await closeAsks(tx, old.id, changedShots(old, { ...values, id: old.id, guide }));
      return { id: old.id, subRef: old.subRef, unticked: ticks.length > 0, unused: stillKeys(old).filter((k) => !kept.includes(k)) };
    });
    // Only once the step is saved without them.
    for (const key of unused) await deleteObject(key).catch(() => {});
    return saved;
  }

  const add = async (tx: Tx) => {
    // One writer per column at a time, so two new steps don't take the same place.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assembly:${systemId ?? `robot:${robotId}`}:${input.subCode ?? ""}`}))`);
    let position: number;
    const column = sameColumn(robotId, systemId, input.subCode);
    const at = input.before ? (await tx.select({ p: assemblySteps.position }).from(assemblySteps).where(and(eq(assemblySteps.id, input.before), column)))[0] : undefined;
    if (at) {
      position = at.p;
      await tx
        .update(assemblySteps)
        .set({ position: sql`${assemblySteps.position} + 1` })
        .where(and(column, sql`${assemblySteps.position} >= ${at.p}`));
    } else {
      const [m] = await tx.select({ p: max(assemblySteps.position) }).from(assemblySteps).where(column);
      position = (m?.p ?? -1) + 1;
    }
    if (sub && !values.subRef) {
      // A new sub-assembly (the column's lock keeps two from taking one code).
      const codes = (await tx.select({ code: assemblySubs.code }).from(assemblySubs).where(eq(assemblySubs.systemId, systemId!))).map((r) => r.code);
      values.subRef = nextCode([...codes, ...(await trashedSubCodes(tx, systemId!))]);
      await tx.insert(assemblySubs).values({ systemId: systemId!, code: values.subRef, name: sub.name, position: codes.length });
    } else if (sub && values.subRef) await tx.update(assemblySubs).set({ name: sub.name }).where(and(eq(assemblySubs.systemId, systemId!), eq(assemblySubs.code, values.subRef)));
    if (sub && values.subRef) await setSubParts(tx, systemId!, values.subRef, sub.keys);
    const [row] = await tx
      .insert(assemblySteps)
      .values({ ...values, systemId, robotId: systemId ? null : robotId, subCode: input.subCode, position, draft: !!input.draft, createdBy: memberId })
      .returning({ id: assemblySteps.id, subRef: assemblySteps.subRef });
    return row;
  };
  return outer ? add(outer) : db.transaction(add);
}

// Of these ids, the steps that come before the step in its column: it can only wait for those, so no two
// steps ever wait for each other.
async function earlierOf(robotId: string, at: Pick<StepInput, "id" | "systemId" | "subCode" | "before">, ids: unknown, exec: typeof db | Tx): Promise<string[]> {
  const want = new Set(Array.isArray(ids) ? ids : []);
  const column = await exec.select({ id: assemblySteps.id }).from(assemblySteps).where(sameColumn(robotId, at.systemId ?? null, at.subCode)).orderBy(asc(assemblySteps.position), asc(assemblySteps.createdAt));
  const end = column.findIndex((s) => s.id === (at.id ?? at.before));
  return (end < 0 ? column : column.slice(0, end)).flatMap((s) => (want.has(s.id) ? [s.id] : []));
}

// What steps wait for and the jobs they are in, and nothing else of them (Harel, 2027-01-01): approved steps
// too, as no word, part or picture changes.
export type StepPlan = { id: string; needs?: string[] | null; job?: Words | null };
export async function planSteps(robotId: string, systemId: string | null, plan: readonly StepPlan[]) {
  if (systemId) await systemOf(robotId, systemId);
  await db.transaction(async (tx) => {
    for (const p of plan) {
      const [s] = await tx
        .select({ id: assemblySteps.id, subCode: assemblySteps.subCode })
        .from(assemblySteps)
        .where(and(eq(assemblySteps.id, p.id), systemId ? eq(assemblySteps.systemId, systemId) : and(isNull(assemblySteps.systemId), eq(assemblySteps.robotId, robotId))))
        .for("update");
      if (!s) throw new StepError("That step is gone. Reload the page.");
      const needs = p.needs ? await earlierOf(robotId, { id: s.id, systemId, subCode: s.subCode }, p.needs, tx) : p.needs;
      if (needs === undefined && p.job === undefined) continue;
      await tx
        .update(assemblySteps)
        .set({ ...(needs !== undefined && { needs }), ...(p.job !== undefined && { job: cleanJob(p.job) }), updatedAt: new Date() })
        .where(eq(assemblySteps.id, s.id));
    }
  });
}

// Drafts become steps everyone sees (CAD's Approve). A step inside a sub-assembly that is itself a
// draft takes that one along: it couldn't be seen without it. Returns how many.
export async function approveSteps(robotId: string, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: assemblySteps.id, systemId: assemblySteps.systemId, subCode: assemblySteps.subCode })
      .from(assemblySteps)
      .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
      .where(and(inArray(assemblySteps.id, ids), ofRobot(robotId)));
    const holders = rows.flatMap((r) => (r.systemId && r.subCode ? [and(eq(assemblySteps.systemId, r.systemId), eq(assemblySteps.kind, "sub"), eq(assemblySteps.subRef, r.subCode))] : []));
    const done = await tx
      .update(assemblySteps)
      .set({ draft: false, updatedAt: new Date() })
      .where(and(eq(assemblySteps.draft, true), or(inArray(assemblySteps.id, rows.map((r) => r.id)), ...holders)))
      .returning({ id: assemblySteps.id });
    return done.length;
  });
}

// The stills of a step written without a browser, drawn by the first CAD member who opens it. Only
// where there is none yet, one in an older look (LOOK in guide.ts), or one of what the picture showed
// before (`sigs`, stillSig). `was`: the still this browser had for each, so an old page never puts its own
// over a newer one. A still sent and not kept goes from R2 again.
export type FilledStills = { shots: Record<string, string>; ok?: string | null; bad?: string | null; sigs?: Record<string, string>; was?: Record<string, string | null>; flipSig?: string; flipWas?: string | null; next?: boolean }; // next: of the pictures that wait for CAD
export async function fillStills(robotId: string, id: string, got: FilledStills) {
  const good = (k: unknown) => (typeof k === "string" && STILL_PATH.test(k) ? k : null);
  const sent = [...Object.values(got.shots ?? {}), got.ok, got.bad].flatMap((k) => good(k) ?? []);
  const sigOf = (v: unknown) => (typeof v === "string" && SIG.test(v) ? v : undefined);
  const old = await db.transaction(async (tx) => {
    const [s] = await tx
      .select({ step: assemblySteps, robot: systems.robotId })
      .from(assemblySteps)
      .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
      .where(and(eq(assemblySteps.id, id), ofRobot(robotId)))
      .for("update", { of: assemblySteps });
    const from = got.next ? s?.step.nextGuide : s?.step.guide;
    if (!s || !from) return sent;
    const g = structuredClone(from);
    for (const x of g.shots) {
      const key = good(got.shots?.[x.id]);
      const sig = sigOf(got.sigs?.[x.id]);
      if (key && (!x.imageKey || x.look !== LOOK || (sig && sig !== x.sig && got.was?.[x.id] === x.imageKey))) Object.assign(x, { imageKey: key, look: LOOK, sig });
    }
    const f = g.flip;
    const [ok, bad] = [good(got.ok), good(got.bad)];
    const flipSig = sigOf(got.flipSig);
    if (f && ok && bad && (!f.okKey || !f.badKey || f.look !== LOOK || (flipSig && flipSig !== f.sig && got.flipWas === f.okKey))) Object.assign(f, { okKey: ok, badKey: bad, look: LOOK, sig: flipSig });
    const now = got.next ? { imageKey: s.step.imageKey, guide: s.step.guide, nextGuide: g } : { imageKey: g.shots[0]?.imageKey ?? s.step.imageKey, guide: g, nextGuide: s.step.nextGuide };
    await tx.update(assemblySteps).set(now).where(eq(assemblySteps.id, id));
    const kept = stillKeys(now);
    return [...stillKeys(s.step), ...sent].filter((k) => !kept.includes(k));
  });
  for (const key of new Set(old)) if (!(await usedStill(key))) await deleteObject(key).catch(() => {});
}

// ---------- What builders ask, and pictures drawn again (Harel, 2027-01-01) ----------

const closeAsks = async (tx: Tx, stepId: string, shots?: string[]) => {
  if (shots && !shots.length) return;
  await tx.update(assemblyAsks).set({ closedAt: new Date() }).where(and(eq(assemblyAsks.stepId, stepId), isNull(assemblyAsks.closedAt), shots && inArray(assemblyAsks.shotId, shots)));
};
async function lockStep(tx: Tx, robotId: string, id: string) {
  const [s] = await tx.select({ step: assemblySteps }).from(assemblySteps).leftJoin(systems, eq(systems.id, assemblySteps.systemId)).where(and(eq(assemblySteps.id, id), ofRobot(robotId))).for("update", { of: assemblySteps });
  if (!s) throw new StepError("That step is gone. Reload the page.");
  return s.step;
}

// "?" on a picture's sentence: one open answer a member and a picture, so another one takes its place.
// `kind` null takes it back.
export async function askAbout(robotId: string, memberId: string, id: string, shot: string, kind: AskKind | null) {
  if (kind !== null && !isAskKind(kind)) throw new StepError("Unknown question.");
  await db.transaction(async (tx) => {
    const s = await lockStep(tx, robotId, id);
    if (s.draft || !shotsOf(s).some((x) => x.id === shot)) throw new StepError("That picture changed meanwhile. Reload the page.");
    await tx.delete(assemblyAsks).where(and(eq(assemblyAsks.stepId, id), eq(assemblyAsks.shotId, shot), eq(assemblyAsks.memberId, memberId), isNull(assemblyAsks.closedAt)));
    if (kind) await tx.insert(assemblyAsks).values({ stepId: id, shotId: shot, memberId, kind });
  });
}

// CAD's "Fixed": what was asked about this picture is answered (the part was moved, somebody was shown).
export async function answerAsks(robotId: string, id: string, shot: string) {
  await db.transaction(async (tx) => {
    await lockStep(tx, robotId, id);
    await closeAsks(tx, id, [shot]);
  });
}

// An approved step's pictures drawn again: they wait for CAD, and everyone else builds from the old ones.
export async function proposePictures(robotId: string, id: string, next: StepGuide) {
  const guide = cleanGuide(next);
  const unused = await db.transaction(async (tx) => {
    const s = await lockStep(tx, robotId, id);
    if (s.draft) throw new StepError("That step is a draft: change it itself.");
    if (!guide?.shots.length) throw new StepError("No pictures.");
    await tx.update(assemblySteps).set({ nextGuide: guide, updatedAt: new Date() }).where(eq(assemblySteps.id, id));
    const kept = stillKeys({ ...s, nextGuide: guide });
    return stillKeys(s).filter((k) => !kept.includes(k));
  });
  for (const key of unused) await deleteObject(key).catch(() => {});
}

// CAD's answer to them: everyone's from now, or dropped. Used, what was asked about a picture that is
// another one now is answered.
export async function settlePictures(robotId: string, id: string, use: boolean) {
  const unused = await db.transaction(async (tx) => {
    const s = await lockStep(tx, robotId, id);
    if (!s.nextGuide) throw new StepError("Those pictures aren't waiting any more. Reload the page.");
    const first = s.nextGuide.shots[0];
    const now = use ? { guide: s.nextGuide, camera: first?.camera ?? s.camera, imageKey: first ? first.imageKey : s.imageKey } : { guide: s.guide, camera: s.camera, imageKey: s.imageKey };
    await tx.update(assemblySteps).set({ ...now, nextGuide: null, ...(use && { drawnOf: null }), updatedAt: new Date() }).where(eq(assemblySteps.id, id));
    if (use) await closeAsks(tx, id, changedShots(s, { ...now, id }));
    const kept = stillKeys(now);
    return stillKeys(s).filter((k) => !kept.includes(k));
  });
  for (const key of unused) await deleteObject(key).catch(() => {});
}

// "Still right": CAD looked at a step whose parts changed, and its pictures hold. Counts from now (drawnSave.ts).
export async function picturesHold(robotId: string, id: string) {
  await db.transaction(async (tx) => {
    await lockStep(tx, robotId, id);
    await tx.update(assemblySteps).set({ drawnOf: null }).where(eq(assemblySteps.id, id));
  });
}

// Whether any step still shows it: a key a browser sends could name another step's.
async function usedStill(key: string): Promise<boolean> {
  const [hit] = await db.select({ id: assemblySteps.id }).from(assemblySteps).where(or(eq(assemblySteps.imageKey, key), sql`${assemblySteps.guide}::text like ${`%${key}%`}`, sql`${assemblySteps.nextGuide}::text like ${`%${key}%`}`)).limit(1);
  return !!hit;
}

// The column's steps in this order (every id must be one of its steps).
export async function reorderSteps(robotId: string, systemId: string | null, subCode: string | null, ids: string[]) {
  if (systemId) await systemOf(robotId, systemId);
  else if (subCode) throw new StepError("Unknown sub-assembly.");
  await db.transaction(async (tx) => {
    const rows = await tx.select({ id: assemblySteps.id, stepRefs: assemblySteps.stepRefs, needs: assemblySteps.needs }).from(assemblySteps).where(sameColumn(robotId, systemId, subCode)).for("update");
    const have = new Set(rows.map((r) => r.id));
    if (ids.length !== have.size || !ids.every((id) => have.has(id))) throw new StepError("The steps changed meanwhile. Reload the page.");
    for (let i = 0; i < ids.length; i++) await tx.update(assemblySteps).set({ position: i }).where(eq(assemblySteps.id, ids[i]));
    // A step brings in, and waits for, earlier steps only: one that comes after it now is let go of (the
    // editor doesn't list it, so nobody could take it out).
    for (const r of rows) {
      const before = (id: string) => !have.has(id) || ids.indexOf(id) < ids.indexOf(r.id);
      const [stepRefs, needs] = [r.stepRefs.filter(before), r.needs?.filter(before) ?? null];
      if (stepRefs.length < r.stepRefs.length || (r.needs && needs!.length < r.needs.length)) await tx.update(assemblySteps).set({ stepRefs, needs }).where(eq(assemblySteps.id, r.id));
    }
  });
}

// Into Settings → Recently deleted (lib/trash.ts), with its tick; its still stays in R2 until the
// entry is purged (Harel, 2026-12-21: written guides are hours of work).
export async function deleteStep(robotId: string, memberId: string | null, id: string) {
  const [s] = await db
    .select({ id: assemblySteps.id, imageKey: assemblySteps.imageKey, guide: assemblySteps.guide, nextGuide: assemblySteps.nextGuide, kind: assemblySteps.kind, subRef: assemblySteps.subRef, systemId: assemblySteps.systemId, title: assemblySteps.title, place: systems.name })
    .from(assemblySteps)
    .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
    .where(and(eq(assemblySteps.id, id), ofRobot(robotId)));
  if (!s) return;
  await db.transaction(async (tx) => {
    // A sub-assembly step takes its sub-assembly with it, steps and all (the page asks first).
    if (s.kind === "sub" && s.subRef && s.systemId) {
      await dropSub(tx, s.systemId, s.subRef, memberId);
      return;
    }
    // What waited for it waits for what it waited for (for the step before it, when nobody said).
    const [own] = await tx.select({ needs: assemblySteps.needs, position: assemblySteps.position, subCode: assemblySteps.subCode }).from(assemblySteps).where(eq(assemblySteps.id, s.id));
    if (!own) return;
    const column = sameColumn(robotId, s.systemId, own.subCode);
    const waiting = await tx.select({ id: assemblySteps.id, needs: assemblySteps.needs }).from(assemblySteps).where(and(column, sql`${s.id}::uuid = any(${assemblySteps.needs})`));
    const instead = own.needs ?? (waiting.length ? await tx.select({ id: assemblySteps.id }).from(assemblySteps).where(and(column, lt(assemblySteps.position, own.position))).orderBy(desc(assemblySteps.position)).limit(1) : []).map((x) => x.id);
    for (const r of waiting) await tx.update(assemblySteps).set({ needs: [...new Set([...r.needs!, ...instead])] }).where(eq(assemblySteps.id, r.id));
    const [robot] = s.place ? [] : await tx.select({ name: robots.name }).from(robots).where(eq(robots.id, robotId));
    await deleteToTrash(tx, {
      kind: "step",
      label: `${s.title || "Step"} · ${s.place ?? robot?.name ?? "robot"}`,
      root: assemblySteps,
      where: eq(assemblySteps.id, s.id),
      // Later steps that brought it in let go of it, so they can still be saved (ASM-4).
      arrays: [assemblySteps.stepRefs, assemblySteps.needs].map((c) => ({ table: assemblySteps, column: c, values: [s.id] })),
      memberId,
      fileKeys: stillKeys(s),
    });
  });
}

// Ticks a step or takes its tick back, with its parts' In Robot counts in the same save (Harel,
// 2026-12-25; stepRobot.ts). Ticked already (two phones): nothing is counted again, unless CAD asked for
// more of a part since: then "They're in" counts those and the step is built as of now (Harel, 2026-12-29).
export async function tickStep(robotId: string, memberId: string, id: string, done: boolean, via: "ui" | "mcp" = "ui"): Promise<StepRobot> {
  const [s] = await db
    .select({ id: assemblySteps.id, draft: assemblySteps.draft })
    .from(assemblySteps)
    .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
    .where(and(eq(assemblySteps.id, id), ofRobot(robotId)));
  if (!s) throw new StepError("That step is gone. Reload the page.");
  if (s.draft) throw new StepError("That step is a draft. Approve it first.");
  const data = await loadAssembly(robotId, { stock: true });
  const built = data.steps.find((x) => x.id === id)?.tick?.at;
  const more = done && built && stepMore(data, id)?.here;
  const counts = stepRobot(data, id, done);
  return db.transaction(async (tx) => {
    const moved = more
      ? await tx.update(assemblyTicks).set({ memberId, doneAt: new Date() }).where(and(eq(assemblyTicks.stepId, id), lte(assemblyTicks.doneAt, new Date(Date.parse(built!) + 1)))).returning({ id: assemblyTicks.stepId })
      : done
      ? await tx.insert(assemblyTicks).values({ stepId: id, memberId }).onConflictDoNothing().returning({ id: assemblyTicks.stepId })
      : await tx.delete(assemblyTicks).where(eq(assemblyTicks.stepId, id)).returning({ id: assemblyTicks.stepId });
    if (done) await tx.delete(assemblyWorking).where(eq(assemblyWorking.stepId, id)); // built: nobody is on it any more
    if (!moved.length) return { add: [], left: 0 };
    await applyEachPartChanges(
      counts.add.map(({ id: part, n }) => ({ id: part, changes: { add: { inRobot: n } } })),
      { memberId, via, tx },
    );
    return counts;
  });
}
