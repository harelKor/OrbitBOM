import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { withCopies } from "@/lib/assembly/copies";
import { partKey } from "@/lib/model/assembly";
import { robotModel } from "@/lib/model/build";
import { read, summarise, ToolError, uuid } from "../registry";

const { parts, partReviews, robots, systems } = schema;

// A system's CAD for a Claude Code session in this repo (plan/claude-setup.md, Harel 2026-12-22):
// scripts/cad reads it, not a chat. The kept 3D model, so no Onshape calls.
read(
  "get_system_model",
  "member",
  "One system's 3D model as data: every placed copy (part key, 4x4 matrix in metres), the moving joints between them, and links to the mesh files that work for a short while, with the system's BOM parts by key. Long and meant for a script (`npm run cad` in the OrbitParts repo), not for reading in a chat.",
  z.object({ system_id: uuid }),
  async ({ system_id }) => {
    const [system] = await db
      .select({ id: systems.id, name: systems.name, robotId: robots.id, robot: robots.name, year: robots.year, kind: robots.kind })
      .from(systems)
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(eq(systems.id, system_id));
    if (!system) throw new ToolError("No such system. See list_systems.");
    const [model, rows] = await Promise.all([
      robotModel(system.robotId, system.id, "bom"),
      db
        .select({ part: parts, waiting: partReviews.partId })
        .from(parts)
        .leftJoin(partReviews, eq(partReviews.partId, parts.id))
        .where(and(eq(parts.systemId, system.id), isNull(parts.removedFromCadAt), isNull(parts.spareOf))),
    ]);
    if (!model) throw new ToolError("This robot has no 3D model yet. Press Update BOM with \"Update 3D views\" on, then try again.");
    // Copies are named as the Assembly page names them: in a model built before they had an id of their
    // own, by their number in the whole robot (assembly/copies.ts).
    let { placements } = model;
    if (placements.some((p) => !p.o) && model.groups.length) {
      const whole = await robotModel(system.robotId, undefined, "bom");
      const named = whole && withCopies(whole).placements.filter((p) => whole.groups[p.g ?? 0]?.systemIds.includes(system.id));
      if (named?.length === placements.length) placements = placements.map((p, i) => ({ ...p, o: named[i].o }));
    }
    return {
      system,
      model: { builtAt: model.builtAt, keys: model.keys, studios: model.studios, placements, joints: model.joints ?? [], relations: model.relations ?? [], fixed: model.fixed ?? [] },
      parts: rows.map(({ part, waiting }) => ({
        ...summarise(part),
        key: part.sourceDid && part.sourceEid && part.onshapePartId ? partKey(part.sourceDid, part.sourceEid, part.onshapePartId) : null,
        // The name alone (summarise's has the part number in front).
        title: part.displayName ?? part.onshapeName ?? "",
        manual: part.isManual,
        waiting_in_review: !!waiting,
      })),
    };
  },
);
