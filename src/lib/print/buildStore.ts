import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { buildPrinters, MARK_TWO_ID } from "@/config/machines";
import { db, schema } from "@/db";
import { packsNow } from "@/lib/fab/printBatch";
import { RefusedError } from "@/lib/refused";
import { deleteObjects } from "@/lib/storage/cleanup";
import { PRINT_BUILD } from "@/lib/storage/uploads";
import { buildOld, buildProblem, type BuildPart, type BuildPlate, type BuildView } from "./build";

// Every write of a pack's print build (plan/print-builds.md). One a pack: a new one takes the old one's place.

const { printBuilds, partGroups, members } = schema;

export const BUILD_MAX_BYTES = 40 * 2 ** 20;
// Bambu: one project for Bambu Studio. Markforged: a zip with an STL per plate, for Eiger.
const fileOf = (machine: string | null) => (buildPrinters(machine).some((p) => p.id === MARK_TWO_ID) ? "zip" : "3mf");
export const newBuildKey = (groupId: string, machine: string | null) => `prints/${groupId}/${randomUUID()}.${fileOf(machine)}`;
export const isBuildKey = (groupId: string, machine: string | null, key: string) => PRINT_BUILD.test(key) && key.startsWith(`prints/${groupId}/`) && key.endsWith(`.${fileOf(machine)}`);
const kindOf = (key: string) => (key.endsWith(".zip") ? "zip" : "3mf");
export const printerName = (machine: string | null, id: string) => buildPrinters(machine).find((p) => p.id === id)?.name ?? id;

export type NewBuild = { groupId: string; fileKey: string; bytes: number; printer: string; plates: BuildPlate[]; parts: BuildPart[]; note: string | null; aiName: string | null; memberId: string };

// Why a build can't be kept on its pack; null when it can. One made from the pack as it was is refused:
// it would be out of date the moment it's saved.
export async function buildRefusal(b: Pick<NewBuild, "groupId" | "printer" | "plates" | "parts">): Promise<string | null> {
  const pack = (await packsNow([b.groupId])).get(b.groupId);
  if (!pack) return "That pack is gone.";
  if (!buildPrinters(pack.machine).some((p) => p.id === b.printer)) return `${b.printer} isn't a printer of this pack.`;
  const problem = buildProblem(b.plates, b.parts);
  if (problem) return problem;
  const old = buildOld(b, pack, (id) => printerName(pack.machine, id));
  return old.length ? `The pack changed since it was taken: ${old.map((r) => [r.part, r.text].filter(Boolean).join(" ")).join("; ")}. Take it again.` : null;
}

export async function keepBuild(b: NewBuild): Promise<string> {
  const refused = await buildRefusal(b);
  if (refused) throw new RefusedError(refused);
  const { id, gone } = await db.transaction(async (tx) => {
    // One at a time a pack, and not one that is being deleted.
    const [group] = await tx.select({ id: partGroups.id, printer: partGroups.printer }).from(partGroups).where(eq(partGroups.id, b.groupId)).for("update");
    if (!group) throw new RefusedError("That pack is gone.");
    const gone = await tx.delete(printBuilds).where(eq(printBuilds.groupId, b.groupId)).returning({ key: printBuilds.fileKey });
    const [row] = await tx
      .insert(printBuilds)
      .values({ groupId: b.groupId, fileKey: b.fileKey, bytes: b.bytes, printer: b.printer, plates: b.plates, parts: b.parts, note: b.note, aiName: b.aiName, createdBy: b.memberId })
      .returning({ id: printBuilds.id });
    // A pack with no printer yet takes the one its build is for.
    if (!group.printer && b.printer !== MARK_TWO_ID) await tx.update(partGroups).set({ printer: b.printer }).where(eq(partGroups.id, b.groupId));
    return { id: row.id, gone: gone.map((g) => g.key).filter((k) => k !== b.fileKey) };
  });
  await deleteObjects(gone);
  return id;
}

// The builds of a robot's packs, each with why it's out of date.
export async function robotBuilds(robotId: string): Promise<Map<string, BuildView>> {
  const rows = await db
    .select({ build: printBuilds, by: members.name, machine: partGroups.machine })
    .from(printBuilds)
    .innerJoin(partGroups, eq(partGroups.id, printBuilds.groupId))
    .leftJoin(members, eq(members.id, printBuilds.createdBy))
    .where(eq(partGroups.robotId, robotId));
  const packs = await packsNow(rows.map((r) => r.build.groupId));
  return new Map(
    rows.map(({ build: b, by, machine }) => {
      const pack = packs.get(b.groupId);
      const names = new Map(pack?.parts.map((p) => [p.id, p.name]));
      return [
        b.groupId,
        {
          id: b.id,
          at: b.createdAt.toISOString(),
          by,
          ai: b.aiName ?? "Claude",
          printer: printerName(machine, b.printer),
          bytes: b.bytes,
          file: kindOf(b.fileKey),
          note: b.note,
          plates: b.plates,
          parts: b.parts.map((p) => ({ id: p.id, name: names.get(p.id) ?? p.name, quantity: p.quantity, special: p.special, why: p.why, ...(p.out && { out: p.out }) })),
          old: pack ? buildOld(b, pack, (id) => printerName(machine, id)) : [],
        },
      ];
    }),
  );
}
