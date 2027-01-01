import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { deleteObject } from "./r2";

const { partFiles, groupFiles, partGroups, parts, systems, robotIssues, prototypeTests, robotWirings, printBuilds } = schema;

// The database cascades file rows when a part, system or robot goes; this removes the R2
// objects behind them. Call it before the delete, then run the delete.
export async function fileKeysFor(scope: { partId: string } | { systemId: string } | { robotId: string }) {
  const where =
    "partId" in scope
      ? eq(partFiles.partId, scope.partId)
      : "systemId" in scope
        ? inArray(partFiles.partId, db.select({ id: parts.id }).from(parts).where(eq(parts.systemId, scope.systemId)))
        : inArray(
            partFiles.partId,
            db
              .select({ id: parts.id })
              .from(parts)
              .innerJoin(systems, eq(systems.id, parts.systemId))
              .where(eq(systems.robotId, scope.robotId)),
          );
  const rows = await db.select({ key: partFiles.r2Key }).from(partFiles).where(where);
  const groupRows =
    "robotId" in scope
      ? await db
          .select({ key: groupFiles.r2Key })
          .from(groupFiles)
          .innerJoin(partGroups, eq(partGroups.id, groupFiles.groupId))
          .where(eq(partGroups.robotId, scope.robotId))
      : [];
  // Its packs' print builds.
  const builds = "robotId" in scope ? await db.select({ key: printBuilds.fileKey }).from(printBuilds).innerJoin(partGroups, eq(partGroups.id, printBuilds.groupId)).where(eq(partGroups.robotId, scope.robotId)) : [];
  // A robot's issues go with it, and their photos.
  const issues = "robotId" in scope ? await db.select({ photos: robotIssues.photos }).from(robotIssues).where(eq(robotIssues.robotId, scope.robotId)) : [];
  // Its wirings, and their 3D files.
  const wirings = "robotId" in scope ? await db.select({ key: robotWirings.modelKey }).from(robotWirings).where(eq(robotWirings.robotId, scope.robotId)) : [];
  // A prototype's tests go with it, and their photos.
  const tests =
    "partId" in scope
      ? []
      : await db
          .select({ key: prototypeTests.photoKey })
          .from(prototypeTests)
          .where(and(isNotNull(prototypeTests.photoKey), "systemId" in scope ? eq(prototypeTests.systemId, scope.systemId) : inArray(prototypeTests.systemId, db.select({ id: systems.id }).from(systems).where(eq(systems.robotId, scope.robotId)))));
  return [...[...rows, ...groupRows, ...tests, ...wirings, ...builds].map((r) => r.key!), ...issues.flatMap((i) => i.photos)];
}

export async function deleteObjects(keys: string[]) {
  await Promise.allSettled(keys.map(deleteObject));
}

export async function fileKeysForGroup(groupId: string) {
  const [files, builds] = await Promise.all([
    db.select({ key: groupFiles.r2Key }).from(groupFiles).where(eq(groupFiles.groupId, groupId)),
    db.select({ key: printBuilds.fileKey }).from(printBuilds).where(eq(printBuilds.groupId, groupId)),
  ]);
  return [...files, ...builds].map((r) => r.key);
}
