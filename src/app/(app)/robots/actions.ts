"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { OLD_FOLDER } from "@/config/robotFolders";
import { isProject, isPrototypes, isRobotKind, isRobotPhase, type RobotKind, type RobotPhase } from "@/config/robotKinds";
import { becomeProject, ensureProjectSystem, syncProjectSystem } from "@/lib/projects";
import { checkCapability, requireCapability } from "@/lib/mode";
import { markBuildProject } from "@/lib/projectAccess";
import { copyTwinSetup, dismissTwinOffer } from "@/lib/parts/twinSetup";
import { applyUndo, planUndo } from "@/lib/parts/undo";
import { isUuid } from "@/lib/uuid";
import { fileKeysFor } from "@/lib/storage/cleanup";
import { deleteToTrash } from "@/lib/trash";
import { saveLayoutsDocument } from "@/lib/fab/layoutsDocument";
import { onshapeUrl, parseOnshapeUrl } from "@/lib/onshape/url";

export type FormState = { error?: string; saved?: boolean } | undefined;

const optionalText = z
  .string()
  .trim()
  .transform((v) => v || null);

// An optional Onshape element URL, normalised; anything else is an error.
const optionalOnshapeUrl = optionalText.refine(
  (v) => v === null || !!parseOnshapeUrl(v)?.eid,
  "Paste an Onshape link to an assembly (…/documents/…/w/…/e/…).",
);
const normaliseUrl = (v: string | null) => (v ? onshapeUrl(parseOnshapeUrl(v)!) : null);

const robotForm = z.object({
  kind: z.string().refine(isRobotKind, "Pick what it is: Robot A, Robot B, Project, Practice or Prototypes.").default("robot_a"),
  name: z.string().trim().min(1, "A name is required."),
  year: z.coerce.number().int().min(2000, "Competition year is required.").max(2100),
  mainAssemblyUrl: optionalOnshapeUrl,
});


export async function createRobot(_: FormState, formData: FormData): Promise<FormState> {
  await requireCapability("manage");
  const parsed = robotForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const kind = parsed.data.kind as RobotKind;
  const robot = await db.transaction(async (tx) => {
    // A new project starts in CAD (Harel, 2026-12-13).
    const [row] = await tx
      .insert(schema.robots)
      .values({ ...parsed.data, kind, phase: "cad", mainAssemblyUrl: normaliseUrl(parsed.data.mainAssemblyUrl) })
      .returning();
    if (isProject(kind)) await ensureProjectSystem(tx, row);
    return row;
  });
  revalidatePath("/", "layout");
  redirect(`/robots/${robot.id}`);
}

const robotDetails = z.object({
  name: z.string().trim().min(1, "Robot name is required.").optional(),
  year: z.coerce.number().int().min(2000, "Enter a competition year.").max(2100).optional(),
  deadline: optionalText
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Invalid date")
    .optional(),
  mainAssemblyUrl: optionalOnshapeUrl.optional(),
});

export async function updateRobot(robotId: string, formData: FormData): Promise<FormState> {
  await requireCapability("manage");
  const parsed = robotDetails.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { mainAssemblyUrl, ...data } = parsed.data;
  const url = mainAssemblyUrl !== undefined ? normaliseUrl(mainAssemblyUrl) : undefined;
  await db.transaction(async (tx) => {
    const [before] = await tx.select({ mainAssemblyUrl: schema.robots.mainAssemblyUrl }).from(schema.robots).where(eq(schema.robots.id, robotId)).for("update");
    const [robot] = await tx
      .update(schema.robots)
      .set({ ...data, ...(url !== undefined ? { mainAssemblyUrl: url } : {}) })
      .where(eq(schema.robots.id, robotId))
      .returning();
    // A project's name and assembly are its hidden system's. The assembly moves only when the form
    // changed it: a rename or a new year never re-points the system's BOM source.
    if (robot && isProject(robot.kind)) await syncProjectSystem(tx, robot, { assembly: url !== undefined && url !== before?.mainAssemblyUrl });
  });
  revalidatePath("/", "layout");
  return { saved: true };
}

// What the robot is (Robot A, Robot B, Project, Practice; Harel 2026-12-13). Only a robot with at
// most one system becomes a Project: that system turns into the project's hidden one, keeping its
// parts. A Project made a robot shows its system as an ordinary one.
export async function setRobotKind(robotId: string, kind: RobotKind): Promise<FormState> {
  await requireCapability("manage");
  if (!isRobotKind(kind)) return { error: "Unknown kind." };
  const [robot] = await db.select().from(schema.robots).where(eq(schema.robots.id, robotId));
  if (!robot) return { error: "Unknown robot." };
  if (isProject(kind) && !isProject(robot.kind)) {
    const own = await db.select({ id: schema.systems.id }).from(schema.systems).where(eq(schema.systems.robotId, robotId));
    if (own.length > 1) return { error: "A project has no systems: only a robot with one system or none can become a Project." };
  }
  await db.transaction(async (tx) => {
    await tx.update(schema.robots).set({ kind }).where(eq(schema.robots.id, robotId));
    // Its one system keeps its own assembly (copied onto the robot); with none the project's
    // assembly makes one.
    if (isProject(kind)) await becomeProject(tx, robot);
  });
  revalidatePath("/", "layout");
  return { saved: true };
}

// The season's phase (CAD → FAB → Assembly → Playing), an admin's; it changes the dashboard.
export async function setRobotPhase(robotId: string, phase: RobotPhase): Promise<FormState> {
  await requireCapability("manage");
  if (!isRobotPhase(phase)) return { error: "Unknown phase." };
  await db.update(schema.robots).set({ phase }).where(eq(schema.robots.id, robotId));
  revalidatePath("/", "layout");
  return { saved: true };
}

// A Prototypes entry's main assemblies (Harel, 2026-12-20): each combines the prototypes that tick it
// into one big prototype in the 3D view. Admins and Edit mode add, rename and remove them; a
// removed main's prototypes stand alone again. The robot row is locked so two edits don't lose one.
const mainName = z.string().trim().min(1, "Name the main assembly.").max(80);

async function editMains(robotId: string, edit: (mains: { id: string; name: string }[], tx: Tx) => Promise<{ id: string; name: string }[] | string>): Promise<FormState> {
  await requireCapability("manage");
  const result = await db.transaction(async (tx) => {
    const [robot] = await tx.select({ kind: schema.robots.kind, mains: schema.robots.prototypeMains }).from(schema.robots).where(eq(schema.robots.id, robotId)).for("update");
    if (!robot) return "Unknown robot.";
    if (!isPrototypes(robot.kind)) return "Only a Prototypes entry has main assemblies.";
    const mains = await edit(robot.mains, tx);
    if (typeof mains === "string") return mains;
    await tx.update(schema.robots).set({ prototypeMains: mains }).where(eq(schema.robots.id, robotId));
    return null;
  });
  if (result) return { error: result };
  revalidatePath("/", "layout");
  return { saved: true };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function addPrototypeMain(robotId: string, name: string): Promise<FormState> {
  const parsed = mainName.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return editMains(robotId, async (mains) => [...mains, { id: randomUUID(), name: parsed.data }]);
}

export async function renamePrototypeMain(robotId: string, mainId: string, name: string): Promise<FormState> {
  const parsed = mainName.safeParse(name);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return editMains(robotId, async (mains) => (mains.some((m) => m.id === mainId) ? mains.map((m) => (m.id === mainId ? { ...m, name: parsed.data } : m)) : "That main assembly is gone."));
}

export async function removePrototypeMain(robotId: string, mainId: string): Promise<FormState> {
  return editMains(robotId, async (mains, tx) => {
    await tx.update(schema.systems).set({ prototypeMain: null }).where(and(eq(schema.systems.robotId, robotId), eq(schema.systems.prototypeMain, mainId)));
    return mains.filter((m) => m.id !== mainId);
  });
}

// Which main assembly a prototype is part of (null: it stands alone). One at most: a prototype is
// drawn once in the 3D view.
export async function setPrototypeMain(systemId: string, mainId: string | null): Promise<FormState> {
  await requireCapability("manage");
  const [row] = await db.select({ kind: schema.robots.kind, mains: schema.robots.prototypeMains }).from(schema.systems).innerJoin(schema.robots, eq(schema.robots.id, schema.systems.robotId)).where(eq(schema.systems.id, systemId));
  if (!row) return { error: "Unknown prototype." };
  if (!isPrototypes(row.kind)) return { error: "Only a prototype can be part of a main assembly." };
  if (mainId !== null && !row.mains.some((m) => m.id === mainId)) return { error: "That main assembly is gone." };
  await db.update(schema.systems).set({ prototypeMain: mainId }).where(eq(schema.systems.id, systemId));
  revalidatePath("/", "layout");
  return { saved: true };
}

// Moves a project into the Projects panel's Old folder or back out. Old ones are left out of pickers
// and background jobs (Harel, 2026-11-24), so one can't stay the Build Team's.
export async function setRobotOld(robotId: string, old: boolean) {
  await requireCapability("manage");
  await db.update(schema.robots).set(old ? { folder: OLD_FOLDER, buildTeam: false } : { folder: null }).where(eq(schema.robots.id, robotId));
  revalidatePath("/", "layout");
}

// The project the Build Team works on (Harel, 2026-12-23), one at a time, or none.
export async function setBuildProject(robotId: string, on: boolean): Promise<FormState> {
  await requireCapability("manage");
  const [robot] = await db.select({ folder: schema.robots.folder }).from(schema.robots).where(eq(schema.robots.id, robotId));
  if (!robot) return { error: "That project is gone." };
  if (on && robot.folder === OLD_FOLDER) return { error: "Move it out of Old first." };
  await markBuildProject(robotId, on);
  revalidatePath("/", "layout");
  return { saved: true };
}

// Deleting keeps a copy in Recently deleted (Settings) for 30 days, with its files and its
// built 3D model (lib/trash.ts), so an admin can bring the robot back.
export async function deleteRobot(robotId: string) {
  const member = await requireAdmin();
  const [robot] = await db.select({ name: schema.robots.name }).from(schema.robots).where(eq(schema.robots.id, robotId));
  if (!robot) redirect("/");
  const fileKeys = await fileKeysFor({ robotId });
  const where = eq(schema.robots.id, robotId);
  await db.transaction((tx) => deleteToTrash(tx, { kind: "robot", label: robot.name, root: schema.robots, where, memberId: member.id, fileKeys }));
  revalidatePath("/", "layout");
  redirect("/");
}

const systemForm = z.object({
  name: z.string().trim().min(1, "System name is required."),
  assemblyUrl: optionalOnshapeUrl,
  followVersions: z.string().optional(),
});

export async function createSystem(
  robotId: string,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireCapability("manage");
  const parsed = systemForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const [robot] = await db.select({ kind: schema.robots.kind }).from(schema.robots).where(eq(schema.robots.id, robotId));
  if (robot && isProject(robot.kind)) return { error: "A project has no systems: its parts come from its own assembly." };
  // Subassembly and part-studio discovery runs once Onshape is connected (sync milestone).
  const [system] = await db
    .insert(schema.systems)
    .values({
      robotId,
      name: parsed.data.name,
      assemblyUrl: normaliseUrl(parsed.data.assemblyUrl),
    })
    .returning({ id: schema.systems.id });
  revalidatePath("/", "layout");
  redirect(`/robots/${robotId}/systems/${system.id}`);
}

export async function updateSystem(systemId: string, _: FormState, formData: FormData): Promise<FormState> {
  await requireCapability("manage");
  const parsed = systemForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const assemblyUrl = normaliseUrl(parsed.data.assemblyUrl);
  const followVersions = parsed.data.followVersions === "1";
  const [current] = await db
    .select({ assemblyUrl: schema.systems.assemblyUrl, followVersions: schema.systems.followVersions })
    .from(schema.systems)
    .where(eq(schema.systems.id, systemId));
  await db
    .update(schema.systems)
    .set({
      name: parsed.data.name,
      assemblyUrl,
      followVersions,
      // A new assembly is a new document, and following versions reads another state of it:
      // the next background check must not skip it.
      ...(current?.assemblyUrl !== assemblyUrl || current?.followVersions !== followVersions ? { docMicroversions: {}, followedVersionId: null } : {}),
    })
    .where(eq(schema.systems.id, systemId));
  revalidatePath("/", "layout");
  return { saved: true };
}

// Kept in Recently deleted for 30 days, like a robot.
export async function deleteSystem(robotId: string, systemId: string) {
  const member = await requireAdmin();
  const [system] = await db.select({ name: schema.systems.name }).from(schema.systems).where(eq(schema.systems.id, systemId));
  if (system) {
    const fileKeys = await fileKeysFor({ systemId });
    const where = eq(schema.systems.id, systemId);
    await db.transaction((tx) => deleteToTrash(tx, { kind: "system", label: system.name, root: schema.systems, where, memberId: member.id, fileKeys }));
  }
  revalidatePath("/", "layout");
  redirect(`/robots/${robotId}`);
}

// Settings: the robot's Batch Layouts document (src/lib/fab/layoutsDocument.ts). Empty clears it,
// so Onshape Layout goes back to the system's own document.
export async function setLayoutsDocument(robotId: string, link: string): Promise<FormState> {
  const member = await requireCapability("manage");
  const r = await saveLayoutsDocument(robotId, link, member);
  if (!r.error) revalidatePath("/", "layout");
  return r;
}

// ---------- Copy setup from the twin system (plan/onshape-branches.md, Harel 2026-12-16) ----------
// Setting up parts is the CAD Team's, as for set_up_parts and the part type (classify).

export type TwinSetupResult = { error?: string; message?: string; batchId?: string };

export async function copyTwinSetupAction(systemId: string): Promise<TwinSetupResult> {
  const { member, error } = await checkCapability("classify");
  if (error !== undefined) return { error };
  if (!isUuid(systemId)) return { error: "Unknown system." };
  const r = await copyTwinSetup(systemId, member.id);
  if ("error" in r) return r;
  revalidatePath("/robots", "layout");
  const left = r.changed ? ` ${r.changed} changed ${r.changed === 1 ? "part was" : "parts were"} left as ${r.changed === 1 ? "it is" : "they are"}.` : "";
  if (!r.copied) return { message: `Nothing left to copy from ${r.twin}.${left}` };
  return { batchId: r.batchId, message: `Copied setup from ${r.twin} to ${r.copied} ${r.copied === 1 ? "part" : "parts"}.${left}` };
}

// Not now: the card goes for this member; the system keeps its Copy setup button.
export async function dismissTwinSetupAction(systemId: string): Promise<TwinSetupResult> {
  const { member, error } = await checkCapability("classify");
  if (error !== undefined) return { error };
  if (!isUuid(systemId)) return { error: "Unknown system." };
  await dismissTwinOffer(systemId, member.id);
  return {};
}

// The card's Undo: the copy's own batch, only the member's own (Ctrl+Z and Recent actions undo it too).
export async function undoTwinSetupAction(batchId: string): Promise<TwinSetupResult> {
  const { member, error } = await checkCapability("classify");
  if (error !== undefined) return { error };
  if (!isUuid(batchId)) return { error: "Nothing to undo." };
  const [own] = await db
    .select({ batchId: schema.partHistory.batchId })
    .from(schema.partHistory)
    .where(and(eq(schema.partHistory.batchId, batchId), eq(schema.partHistory.memberId, member.id)))
    .limit(1);
  const plan = own ? await planUndo(batchId) : null;
  if (!plan?.reverts.length) return { error: "Nothing to undo: it was changed again since." };
  await applyUndo(plan.reverts, member.id, "ui", plan.batches);
  revalidatePath("/robots", "layout");
  const kept = plan.skipped.length ? ` ${plan.skipped.length} ${plan.skipped.length === 1 ? "field was" : "fields were"} edited since and kept.` : "";
  return { message: `Copy undone.${kept}` };
}
