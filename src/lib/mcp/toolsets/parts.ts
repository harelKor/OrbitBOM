import "server-only";
import { and, asc, eq, ilike, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { effectiveMode, partChangesCapability } from "@/components/shell/mode";
import { PRIORITIES } from "@/config/priorities";
import { db, schema } from "@/db";
import { listInventory } from "@/lib/data/inventory";
import { listPlaces } from "@/lib/data/places";
import { devicesOf } from "@/lib/inventory/devices";
import { placeIndex, placeName } from "@/lib/inventory/places";
import { searchProducts } from "@/lib/inventory/search";
import { matchesSearch } from "@/lib/inventory/searchWords";
import { hasNewNeed, hasSeasonNeed, missing } from "@/lib/inventory/season";
import { formatStockExact as formatStock } from "@/lib/inventory/stock";
import { listRobots } from "@/lib/data/robots";
import { OnshapeError } from "@/lib/onshape/client";
import { commitDraft, VersionError } from "@/lib/versions/commit";
import { checkSystem, loadDraft, type DraftRows } from "@/lib/versions/detect";
import { partKey } from "@/lib/onshape/bom";
import { refreshPartData } from "@/lib/onshape/thumbnails";
import { planPartUpdate, UNSHOWN_FIELDS } from "@/lib/parts/changes";
import { applySuggestions } from "@/lib/review/review";
import { cotsLinkDenied } from "@/lib/parts/cotsLink";
import { fabSetupDenied } from "@/lib/parts/fabSetup";
import { statusChangeDeniedFor } from "@/lib/mode";
import { statusBreakdown } from "@/lib/stats";
import { tooManyRemoved } from "@/lib/sync/updateBom";
import { onRobots, partRobotLabels, systemScope } from "@/lib/data/robotScope";
import { STATUS_NAMES, statusFilter } from "../statusFilter";
import { uuid, read, write, ToolError, nameOf, machineId, normaliseChanges, summarise, readable } from "../registry";

const { parts, systems, partFiles, partGroups, groupMembers } = schema;

// Robots, systems and parts: reading them, editing them, and pulling a system from Onshape.

read("list_robots", "member", "Robots with their completion.", z.object({}), async () =>
  (await listRobots()).map((r) => ({
    id: r.id,
    name: r.name,
    year: r.year,
    folder: r.folder === "old" ? "old" : null,
    // robot_a / robot_b share their Onshape documents as branches; project / practice (Harel, 2026-12-16).
    kind: r.kind,
    done: r.breakdown.done,
    total: r.breakdown.total,
    percent: r.breakdown.percent,
  })),
);

read("list_systems", "member", "A robot's systems with their completion.", z.object({ robot_id: uuid }), async ({ robot_id }) => {
  const rows = await db.select().from(systems).where(eq(systems.robotId, robot_id)).orderBy(asc(systems.name));
  const live = await db
    .select()
    .from(parts)
    .where(and(inArray(parts.systemId, rows.length ? rows.map((s) => s.id) : [robot_id]), isNull(parts.removedFromCadAt)));
  return rows.map((s) => {
    const b = statusBreakdown(live.filter((p) => p.systemId === s.id));
    return { id: s.id, name: s.name, assembly_url: s.assemblyUrl, last_synced_at: s.lastSyncedAt, done: b.done, total: b.total };
  });
});

read(
  "find_parts",
  "member",
  "Search BOM parts. All filters are optional and combine. Returns at most `limit` parts (default 200).",
  z.object({
    robot_id: uuid.optional(),
    system_id: uuid.optional(),
    text: z.string().optional().describe("Matches name, part number or description."),
    status: z.string().optional().describe("A name from list_statuses, a numbered one (\"Released P3\") or \"In Robot\"."),
    type: z.enum(["inhouse", "cots", "external", "undefined"]).optional(),
    machine: z.string().optional().describe("Machine name or id in any process slot."),
    material: z.string().optional().describe("Substring of the BOM material."),
    onshape_material: z.string().optional().describe("Substring of Onshape's own material, e.g. 'aluminum'."),
    body_type: z.string().optional().describe("Onshape body type, e.g. 'sheet' or 'solid'."),
    missing_file: z.enum(["drawing", "gcode", "image", "flattened"]).optional(),
    limit: z.number().int().min(1).max(500).optional(),
  }),
  async (f) => {
    const limit = f.limit ?? 200;
    const atStatus = f.status ? statusFilter(f.status) : null;
    if (f.status && !atStatus) throw new ToolError(`Unknown status "${f.status}". Use one of: ${STATUS_NAMES.join(", ")}.`);
    // Status and missing files are worked out here, so only without them can the database stop at the limit.
    const inSql = !f.status && !f.missing_file;
    const where = [isNull(parts.removedFromCadAt)];
    if (f.system_id) where.push(eq(parts.systemId, f.system_id));
    if (f.robot_id) where.push(eq(systems.robotId, f.robot_id));
    if (f.type) where.push(eq(parts.classification, f.type));
    if (f.material) where.push(ilike(parts.material, `%${f.material}%`));
    if (f.onshape_material) where.push(sql`${parts.geometry}->>'onshapeMaterial' ilike ${`%${f.onshape_material}%`}`);
    if (f.body_type) where.push(sql`${parts.geometry}->>'bodyType' = ${f.body_type}`);
    if (f.text) {
      const t = `%${f.text}%`;
      where.push(sql`(${parts.displayName} ilike ${t} or ${parts.onshapeName} ilike ${t} or ${parts.partNumber} ilike ${t} or ${parts.description} ilike ${t})`);
    }
    if (f.machine) {
      const m = machineId(f.machine)!;
      where.push(sql`(${parts.process1} = ${m} or ${parts.addedProcesses} @> ${JSON.stringify([{ machine: m }])}::jsonb)`);
    }
    const query = db
      .select({ part: parts, systemName: systems.name, total: sql<number>`count(*) over ()`.mapWith(Number) })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(and(...where))
      .orderBy(asc(systems.name), asc(parts.partNumber), asc(parts.onshapeName));
    const found = await (inSql ? query.limit(limit) : query);
    const total = inSql ? (found[0]?.total ?? 0) : found.length;
    let rows = found.map((r) => ({ ...r.part, systemName: r.systemName }));
    if (atStatus) rows = rows.filter(atStatus);
    if (f.missing_file) {
      const has = new Set(
        (
          await db
            .select({ partId: partFiles.partId })
            .from(partFiles)
            .where(eq(partFiles.type, f.missing_file))
        ).map((r) => r.partId),
      );
      rows = rows.filter((p) => !has.has(p.id) && !(f.missing_file === "drawing" && p.drawingUrl));
    }
    const count = inSql ? total : rows.length;
    return { total: count, parts: rows.slice(0, limit).map(summarise), truncated: count > limit };
  },
);

read("get_part", "member", "One part with every field, its files, groups and recent history.", z.object({ part_id: uuid }), async ({ part_id }) => {
  const [row] = await db
    .select({ part: parts, systemName: systems.name })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, part_id));
  if (!row) throw new ToolError("No such part.");
  const [files, groups, history] = await Promise.all([
    db.select({ type: partFiles.type, filename: partFiles.filename }).from(partFiles).where(eq(partFiles.partId, part_id)),
    db
      .select({ id: partGroups.id, name: partGroups.name })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .where(eq(groupMembers.partId, part_id)),
    db
      .select()
      .from(schema.partHistory)
      .where(and(eq(schema.partHistory.partId, part_id), notInArray(schema.partHistory.field, UNSHOWN_FIELDS)))
      .orderBy(sql`${schema.partHistory.at} desc`)
      .limit(20),
  ]);
  return {
    ...summarise({ ...row.part, systemName: row.systemName }),
    description: row.part.description,
    note: row.part.note,
    designer: row.part.designerName,
    fabricators: row.part.fabricators,
    done: { process_1: row.part.doneProcess1, ...Object.fromEntries(row.part.addedProcesses.map((a, i) => [`process_${i + 2}`, a.done])) },
    geometry: row.part.geometry,
    overridden_fields: row.part.overriddenFields,
    drawing_url: row.part.drawingUrl,
    files,
    groups,
    history: history.map((h) => ({ field: h.field, from: h.oldValue, to: h.newValue, via: h.via, at: h.at, batch_id: h.batchId })),
  };
});

read("system_stats", "member", "A system's completion and count per status.", z.object({ system_id: uuid }), async ({ system_id }) => {
  const live = await db.select().from(parts).where(and(eq(parts.systemId, system_id), isNull(parts.removedFromCadAt)));
  const b = statusBreakdown(live);
  return { done: b.done, total: b.total, percent: b.percent, statuses: b.statuses.filter((s) => s.count).map(({ name, count }) => ({ name, count })) };
});

read(
  "search_inventory",
  "member",
  "Inventory items with stock, category and specs (use them to match BOM parts to items when setting up parts: pass the id to set_up_parts as inventory_item_id). All active robots share one shelf: need is what every robot's linked parts need together, short what the stock doesn't cover, free what no part needs. Sheet items (plates) count sheets and pieces (2.75 = 2 ¾ sheets) and have no need. season_need is a separate shelf target for the season, season_need_new how many of it must be New (items with variants), and season_short what the shelf misses of either, whichever is more; on_order is the status of a COTS card already ordering it. The PC stations (Scouting PC, CAD PC, Build PC) count their PCs, listed under pcs with each one's name, GPU, CPU, RAM, condition (1-5) and note. An item with variants (the same item in several conditions) lists them under variants: each one's id, condition, count, note and whether it counts (Defective ones count toward nothing, so in_stock is the counting ones' sum); pass a variant to adjust_stock. where is the item's place on the shop map (zone, then drawer, shelf or bin).",
  z.object({ text: z.string().optional().describe("Every word must be in the name, in any order, in English or Hebrew, as in the site's search."), limit: z.number().int().min(1).max(500).optional().describe("At most this many items (default 200).") }),
  async ({ text, limit = 200 }) => {
    const [{ items, conditions }, places] = await Promise.all([listInventory(), listPlaces()]);
    const found = items.filter((i) => !text || matchesSearch(i.name, text));
    const placeOf = placeIndex(places);
    const condition = (id: string | null) => conditions.find((c) => c.id === id);
    // The PC stations list their PCs (read only here).
    const devices = await devicesOf(found.slice(0, limit).filter((i) => i.station).map((i) => i.id));
    return {
      total: found.length,
      truncated: found.length > limit,
      items: found.slice(0, limit).map((i) => ({
        id: i.id,
        name: i.name,
        in_stock: i.inStock,
        in_stock_text: formatStock(i.inStock, i.sheet),
        sheet: i.sheet,
        need: i.usage?.need ?? 0,
        short: i.usage?.short ?? 0,
        season_need: i.seasonNeed,
        ...(i.variants.length ? { season_need_new: i.seasonNeedNew } : {}),
        season_short: hasSeasonNeed(i) || hasNewNeed(i) ? missing(i, "season") : 0,
        on_order: i.openOrder?.status ?? null,
        free: i.usage?.free ?? i.inStock,
        category: i.category,
        where: placeName(i.locationId, placeOf),
        specs: i.specs,
        product_link: i.cotsLinks[0]?.url ?? null,
        has_image: Boolean(i.imagePath),
        image_path: i.imagePath,
        per_robot: i.usage?.robots.map((r) => ({ robot: r.robotName, needed: r.needed, covered: r.allocated })) ?? [],
        condition: i.variants.length ? undefined : (condition(i.conditionId)?.label ?? null),
        ...(i.variants.length ? { variants: i.variants.map((v) => ({ id: v.id, condition: condition(v.conditionId)?.label ?? null, count: v.count, note: v.note, counts: !condition(v.conditionId)?.uncounted })) } : {}),
        ...(devices.has(i.id) ? { pcs: devices.get(i.id)!.map((d, n) => ({ number: n + 1, name: d.name ?? `PC ${n + 1}`, gpu: d.gpu, cpu: d.cpu, ram: d.ram, condition_out_of_5: d.condition, note: d.note })) } : {}),
      })),
    };
  },
);

read(
  "search_online_products",
  "work",
  "Search the vendors' stores (WCP, AndyMark, ThriftyBot, SDS, CTRE and more) for a product, the same search as the inventory's product search. web: true also searches the wider web; the team has only so many of those searches, so use it when the stores found nothing. Each result is one store's offer with its page, price in US dollars and picture. Stores that can't be searched (REV, Redux, VEX...) come back as search links under elsewhere. Use the exact product or variant page with link_inventory_products.",
  z.object({ query: z.string().trim().min(3).max(80).describe("In English works best, e.g. '4in Colson wheel 1/2 hex'."), web: z.boolean().default(false).describe("Also search the wider web (few searches a day for the whole team).") }),
  async ({ query, web: wide }) => {
    const { groups, elsewhere, web } = await searchProducts(query, { web: wide });
    return {
      results: groups.flatMap((g) => g.offers.map((o) => ({ title: o.title, url: o.url, site: o.vendor, price: o.price, imageUrl: o.image ?? g.image }))),
      elsewhere,
      ...(web === "used-up" ? { note: "Today's web searches are used up; only the vendors' stores were searched." } : {}),
    };
  },
);

// ---------- write ----------

const changesInput = z
  .object({
    classification: z.enum(["inhouse", "cots", "external", "undefined"]).optional(),
    material: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    process1: z.string().nullable().optional().describe("Machine name or id, \"COTS\" (bought, then QA, then the added processes), or null."),
    process2: z.string().nullable().optional().describe("The first added process's machine (Onshape's Process 2), or null to take it away."),
    addedProcesses: z
      .array(z.object({ machine: z.string().describe("Machine name or id."), qa: z.boolean().optional().describe("QA is needed before this process starts.") }))
      .max(20)
      .optional()
      .describe("Every process after Process 1, in order (Process 2, 3...). Replaces the list; a process keeps its done count while its machine stays."),
    appendProcess: z.object({ machine: z.string(), qa: z.boolean().optional() }).optional().describe("Add one process after the part's last one."),
    status: z
      .string()
      .optional()
      .describe("A name from list_statuses; Released P2+ / In Process 2+ are given with the process number (\"Released P3\", \"In Process 3\"). Resets the done counters. Released on a part not released yet is refused: a person releases parts in the app's Release window, after the release checklist."),
    qa: z.enum(["approve", "reopen"]).optional().describe("reopen takes a QA approval back (CAD). approve is refused: QA is approved in the app's QA checklist, every line checked by a person."),
    priority: z.enum(PRIORITIES).optional(),
    deadline: z.string().nullable().optional().describe("YYYY-MM-DD"),
    designerName: z.string().nullable().optional(),
    fabricators: z.record(z.string(), z.string()).optional().describe("Per process: process1, process2, process3..."),
    note: z.string().nullable().optional(),
    doneProcess1: z.number().int().min(0).optional(),
    addedDone: z.array(z.number().int().min(0)).max(20).optional().describe("Done counts of the added processes, in order (Process 2 first)."),
    estMinutes: z.number().int().min(0).nullable().optional(),
    actualMinutes: z.number().int().min(0).nullable().optional(),
    inventoryItemId: z.string().nullable().optional().describe("Tie the part to an inventory item (search_inventory)."),
  })
  .describe("Only the fields to change.");

write(
  "update_parts",
  { cap: ({ changes }) => partChangesCapability(changes), destructive: true },
  "Change fields on one or more parts, the same as the BOM's editors and Bulk edit.",
  z.object({ part_ids: z.array(uuid).min(1).max(1000), changes: changesInput }),
  async ({ part_ids, changes }, { member, aiName }) => {
    const normal = normaliseChanges(changes);
    const rows = await db.select().from(parts).where(inArray(parts.id, part_ids));
    if (rows.length !== new Set(part_ids).size) throw new ToolError("Some part ids don't exist.");
    for (const p of rows) {
      const denied = cotsLinkDenied(p, normal) ?? fabSetupDenied(p, normal);
      if (denied) throw new ToolError(`${nameOf(p)}: ${denied}`);
    }
    // The team's status rules, as the BOM's editors apply them.
    const denied = await statusChangeDeniedFor(effectiveMode(member), part_ids, normal, { via: "mcp" });
    if (denied) throw new ToolError(denied);
    const diffs = rows
      .map((p) => ({ part: nameOf(p), id: p.id, changes: planPartUpdate(p, normal, "mcp").history }))
      .filter((d) => d.changes.length);
    const fields = [...new Set(diffs.flatMap((d) => d.changes.map((c) => c.field)))];
    // Robot B and Robot A share the CAD as branches: say which robot's parts change (Harel, 2026-12-16).
    const robotOf = await partRobotLabels(diffs.map((d) => d.id));
    return {
      count: diffs.length,
      summary: `Changed ${fields.join(", ") || "nothing"} on ${diffs.length} ${diffs.length === 1 ? "part" : "parts"}${onRobots(robotOf.values())}`,
      preview: diffs.map((d) => ({ id: d.id, ...(robotOf.has(d.id) ? { robot: robotOf.get(d.id) } : {}), part: d.part, changes: d.changes.map(readable) })),
      apply: async () => {
        // Changed fields wait in To Review for the designer, like set_up_parts.
        const { batchId, changed } = await applySuggestions(
          part_ids.map((id) => ({ id, changes: normal, reason: null })),
          { memberId: member.id, source: "ai", via: "mcp", aiName },
        );
        return { changed, batch_id: batchId, undo: `undo_batch with batch_id ${batchId}`, next: "The changed parts also wait in To Review for their designer." };
      },
    };
  },
);

// The preview reads Onshape and shows what would change, like the app's Update System; applying
// commits exactly that list, with no second read.
write(
  "update_bom_from_onshape",
  { cap: "sync", destructive: true },
  "Update a system's BOM from Onshape with the member's Onshape account, as Update System does in the app. The preview reads Onshape (it uses the team's Onshape calls, so don't repeat it for nothing) and lists every added, changed and removed part; applying commits that list as the system's next version. Changes not applied stay waiting in the app's Update System.",
  z.object({ system_id: uuid }),
  async ({ system_id }, { member, applying }) => {
    const [system] = await db.select().from(systems).where(eq(systems.id, system_id));
    if (!system) throw new ToolError("No such system.");
    if (!member.onshapeConnected) throw new ToolError("Connect Onshape on your OrbitParts profile first.");
    // "Robot B · Intake": Robot B and Robot A read the same documents on their own branches, so
    // the preview, the AI log and the result name the robot (Harel, 2026-12-16).
    const scope = await systemScope(system_id);
    const where = scope ?? system.name;
    const inWords = async <T>(run: () => Promise<T>) => {
      try {
        return await run();
      } catch (err) {
        if (err instanceof OnshapeError || err instanceof VersionError) throw new ToolError(err.message);
        throw err;
      }
    };
    const check = applying ? null : await inWords(() => checkSystem(system_id, member.id));
    const draft = check ? check.draft : await loadDraft(system_id);
    // The rows a commit takes: an added part's quantity isn't in the list of changes, so it is read and
    // shown from here, and a row that moved since the preview asks for a new one.
    const v = schema.systemVersions;
    const [kept] = draft
      ? await db.select({ bom: sql<DraftRows["bom"] | null>`${v.rows}->'bom'`, sum: sql<string | null>`md5((${v.rows}->'bom')::text)` }).from(v).where(eq(v.id, draft.id))
      : [];
    const quantity = new Map<string, number>();
    for (const r of kept?.bom ?? []) quantity.set(partKey(r), (quantity.get(partKey(r)) ?? 0) + r.quantity);
    const removed = draft?.changes.filter((c) => c.change === "removed") ?? [];
    // An empty or cut-off BOM from Onshape: a member looks at it in the app first.
    const review = removed.length > 0 && (await tooManyRemoved(system_id, removed.length));
    const seen = draft?.detectedAt.toISOString();
    return {
      count: draft && !review ? draft.changes.length : 0,
      state: draft ? `${draft.id} ${seen} ${kept?.sum}` : "none",
      summary: `Updated ${where}'s BOM from Onshape`,
      preview: {
        system: where,
        assembly: system.assemblyUrl,
        ...(check ? { onshape_calls: check.calls } : {}),
        ...(draft
          ? {
              onshape_version: draft.onshape,
              changes: draft.changes.map((c) => ({
                change: c.change,
                part: c.partNumber ? `${c.partNumber} ${c.name}` : c.name,
                ...(c.change === "added" && quantity.has(c.key) ? { quantity: quantity.get(c.key) } : {}),
                ...(c.geometry ? { shape_changed: true } : {}),
                ...(Object.keys(c.fields).length ? { fields: Object.entries(c.fields).map(([field, v]) => readable({ field, oldValue: v.from, newValue: v.to })) } : {}),
                ...(c.note ? { note: c.note } : {}),
              })),
            }
          : { note: check?.applied ? "Only the same shapes in newer Onshape versions: already taken." : "The BOM is up to date with Onshape." }),
        ...(review ? { note: `Onshape's BOM leaves out ${removed.length} parts, so it can't be committed from here. A member reviews it in the app (Update System).` } : {}),
      },
      apply: async () => {
        if (!draft) throw new ToolError("Nothing is waiting to be committed. Preview again.");
        const c = await inWords(() => commitDraft(system_id, member.id, { draftId: draft.id, seen, name: draft.name }));
        // Sheet metal and body types for the export files; pictures are drawn from the 3D model. The
        // BOM is committed by now: Onshape failing here is only said.
        const t = await refreshPartData(system_id, member.id).catch((err) => {
          if (!(err instanceof OnshapeError)) console.error("Part data after an MCP update failed", err);
          return { calls: 0, note: `The BOM is updated, but the parts' sheet metal and body types weren't read: ${err instanceof OnshapeError ? err.message : "the server failed"}` };
        });
        return { system: where, version: c.label, added: c.added, updated: c.updated, removed: c.removed, unknownMachines: c.unknownMachines, calls: t.calls, ...("note" in t ? { note: t.note } : {}) };
      },
    };
  },
);
