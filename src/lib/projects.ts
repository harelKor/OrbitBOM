import "server-only";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";

// A Project (robots.kind = "project", Harel 2026-12-13) has no systems of its own: its parts sit
// straight in it. Under the hood they live in one hidden system named after the project, holding
// its Onshape assembly, so Update System, versions, To Fab and the 3D model work as for any system.
// The side panel shows no systems for it and its system page opens the project's dashboard.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// The project's system (its first, should it ever have more), or null.
export async function projectSystemId(robotId: string, exec: Tx | typeof db = db): Promise<string | null> {
  const [row] = await exec.select({ id: schema.systems.id }).from(schema.systems).where(eq(schema.systems.robotId, robotId)).orderBy(asc(schema.systems.createdAt)).limit(1);
  return row?.id ?? null;
}

// Makes the project's hidden system when it has none, with the project's name and assembly.
export async function ensureProjectSystem(exec: Tx | typeof db, robot: { id: string; name: string; mainAssemblyUrl: string | null }): Promise<string> {
  const id = await projectSystemId(robot.id, exec);
  if (id) return id;
  const [system] = await exec.insert(schema.systems).values({ robotId: robot.id, name: robot.name, assemblyUrl: robot.mainAssemblyUrl }).returning({ id: schema.systems.id });
  return system.id;
}

// A robot became a Project: its one system (or a new one) becomes the project's. The system keeps
// its own assembly, which is the project's from now on, so the robot's copy is set to it in the
// same transaction: otherwise the robot still shows its old main assembly and the next save of
// the robot's details would put that one on the system (often none, or the whole robot's), and
// the next Update BOM would read the wrong BOM.
export async function becomeProject(exec: Tx | typeof db, robot: { id: string; name: string; mainAssemblyUrl: string | null }) {
  const id = await ensureProjectSystem(exec, robot);
  const [system] = await exec.select({ assemblyUrl: schema.systems.assemblyUrl }).from(schema.systems).where(eq(schema.systems.id, id));
  if (system?.assemblyUrl && system.assemblyUrl !== robot.mainAssemblyUrl) {
    await exec.update(schema.robots).set({ mainAssemblyUrl: system.assemblyUrl }).where(eq(schema.robots.id, robot.id));
  }
  return id;
}

// The project's name (and, when the form sent one, its assembly) changed: its system follows. The
// assembly moves only when `assembly` is set, so renaming a project or changing its year never
// touches the system's BOM source. A new assembly is a new document, so the next background check
// mustn't skip it (as updateSystem does).
export async function syncProjectSystem(exec: Tx | typeof db, robot: { id: string; name: string; mainAssemblyUrl: string | null }, { assembly }: { assembly: boolean }) {
  const id = await ensureProjectSystem(exec, robot);
  const [current] = await exec.select({ name: schema.systems.name, assemblyUrl: schema.systems.assemblyUrl }).from(schema.systems).where(eq(schema.systems.id, id));
  if (!current) return;
  const moved = assembly && current.assemblyUrl !== robot.mainAssemblyUrl;
  if (!moved && current.name === robot.name) return;
  await exec
    .update(schema.systems)
    .set({ name: robot.name, ...(moved ? { assemblyUrl: robot.mainAssemblyUrl, docMicroversions: {}, followedVersionId: null } : {}) })
    .where(eq(schema.systems.id, id));
}
