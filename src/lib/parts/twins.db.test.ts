// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
// R2 as if set up: copies and deletes are recorded, nothing leaves the machine.
const r2 = vi.hoisted(() => ({ copies: [] as [string, string][], deleted: [] as string[] }));
vi.mock("@/lib/storage/r2", async (original) => ({
  ...(await original<typeof import("@/lib/storage/r2")>()),
  storageConfigured: () => true,
  imageUrl: async () => null,
  copyObject: async (from: string, to: string) => {
    r2.copies.push([from, to]);
    return true;
  },
  deleteObject: async (key: string) => {
    r2.deleted.push(key);
  },
}));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("copy setup from the twin system (database): set TEST_DATABASE_URL", () => {});
else
  describe("copy setup from the twin system (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { copyTwinSetup, dismissTwinOffer, twinOffer } = await import("./twinSetup");
    const { applyUndo, planUndo, COPIED_SETUP } = await import("./undo");

    const hex = () => randomUUID().replace(/-/g, "").slice(0, 24);
    const [did, eid] = [hex(), hex()];
    const link = (wid: string) => `https://cad.onshape.com/documents/${did}/w/${wid}/e/${eid}`;
    const tag = randomUUID().slice(0, 8);

    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${tag}-a@t.org`, name: "Twin Copier" }).returning();
    const [other] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${tag}-b@t.org`, name: "Twin Other" }).returning();
    const [cat] = await db.insert(schema.inventoryCategories).values({ id: `twin-${tag}`, label: `Twin ${tag}`, group: "consumables" }).returning();
    const [item] = await db.insert(schema.inventoryItems).values({ name: `Aluminium 3mm ${tag}`, category: cat.id }).returning();
    const [robotB] = await db.insert(schema.robots).values({ name: `Twin B ${tag}`, year: 2027, kind: "robot_b" }).returning();
    const [robotA] = await db.insert(schema.robots).values({ name: `Twin A ${tag}`, year: 2027, kind: "robot_a" }).returning();
    const [systemB] = await db.insert(schema.systems).values({ robotId: robotB.id, name: "Intake", assemblyUrl: link(hex()) }).returning();
    const [systemA] = await db.insert(schema.systems).values({ robotId: robotA.id, name: "Intake", assemblyUrl: link(hex()) }).returning();

    const onshape = { sourceDid: did, sourceEid: "e1" };
    const [bPlate] = await db
      .insert(schema.parts)
      .values({
        ...onshape,
        systemId: systemB.id,
        onshapePartId: "JHD",
        onshapeName: "Side plate",
        shapeSig: "s1",
        displayName: "Intake side plate",
        partNumber: "1690-27-421-01",
        classification: "inhouse",
        material: item.name,
        inventoryItemId: item.id,
        process1: "laser",
        addedProcesses: [{ machine: "cnc", qa: true, done: 3, qaDone: true }],
        note: "deburr",
        designerName: "Noa",
        overriddenFields: ["material"],
        designState: "In Stock",
        doneProcess1: 3,
        priority: "high",
        spareQty: 2,
        quantity: 3,
      })
      .returning();
    const [bGusset] = await db.insert(schema.parts).values({ ...onshape, systemId: systemB.id, onshapePartId: "JKD", onshapeName: "Gusset", shapeSig: "s2", note: "old gusset" }).returning();
    await db.insert(schema.parts).values({ systemId: systemB.id, isManual: true, displayName: "Zip ties", note: "black ones" });
    await db.insert(schema.parts).values({ systemId: systemB.id, isManual: true, displayName: "Zip ties", note: "a spare", spareOf: bPlate.id });
    await db.insert(schema.partDrawings).values({ partId: bPlate.id, rev: "g1", part: {} as never, edits: { added: [{ id: "n1", text: "fits", at: [1, 1], fitPartId: bGusset.id, fitTargetName: "Gusset" }] } });
    await db.insert(schema.partFiles).values({ partId: bPlate.id, type: "image", r2Key: `parts/${bPlate.id}/image/x-photo.jpg`, filename: "photo.jpg", contentType: "image/jpeg" });

    // Its own QA lines, one written by Claude and approved, and a team line it took off.
    await db.insert(schema.partQaItems).values([
      { partId: bPlate.id, text: "Holes are deburred", createdAt: new Date("2027-01-01") },
      { partId: bPlate.id, text: "Bearing slides in", aiName: "Claude", why: "fit", shapeSig: "s1", confirmedAt: new Date(), createdAt: new Date("2027-01-02") },
    ]);
    await db.insert(schema.partQaOff).values({ partId: bPlate.id, lineKey: "team:1", why: "no thread", aiName: "Claude", shapeSig: "s1" });

    const [aPlate] = await db
      .insert(schema.parts)
      .values({ ...onshape, systemId: systemA.id, onshapePartId: "JHD", onshapeName: "Side plate", shapeSig: "s1", material: "6061", process1: "laser", designerName: "Robot A's own", quantity: 3 })
      .returning();
    const [aGusset] = await db.insert(schema.parts).values({ ...onshape, systemId: systemA.id, onshapePartId: "JKD", onshapeName: "Gusset", shapeSig: "s3" }).returning();
    const [aTies] = await db.insert(schema.parts).values({ systemId: systemA.id, isManual: true, displayName: "Zip ties" }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robotA.id, robotB.id]));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, cat.id));
      await db.delete(schema.dismissedActions).where(inArray(schema.dismissedActions.memberId, [member.id, other.id]));
      await db.delete(schema.members).where(inArray(schema.members.id, [member.id, other.id]));
    });

    const part = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    let batchId = "";

    it("offers the unchanged parts once, until Not now", async () => {
      const offer = await twinOffer(systemA.id, member.id);
      expect(offer).toMatchObject({ twin: "Robot B's Intake", robot: "Robot B", total: 3, unchanged: 2, copyable: 2, changed: ["Gusset"], card: true });
      // Works both ways; Robot B has nothing Robot A could give it.
      expect(await twinOffer(systemB.id, member.id)).toMatchObject({ twin: "Robot A's Intake", copyable: 0, card: false });
      await dismissTwinOffer(systemA.id, member.id);
      expect((await twinOffer(systemA.id, member.id))?.card).toBe(false);
      expect((await twinOffer(systemA.id, other.id))?.card).toBe(true);
    });

    it("copies the setup in one batch, never over what Robot A set", async () => {
      const r = await copyTwinSetup(systemA.id, member.id);
      if ("error" in r) throw new Error(r.error);
      expect(r).toMatchObject({ copied: 2, changed: 1, twin: "Robot B's Intake" });
      batchId = r.batchId;

      const plate = await part(aPlate.id);
      expect(plate).toMatchObject({
        displayName: "Intake side plate",
        partNumber: "1690-27-421-01",
        classification: "inhouse",
        material: item.name,
        inventoryItemId: item.id,
        process1: "laser",
        addedProcesses: [{ machine: "cnc", qa: true, done: 0, qaDone: false }],
        note: "deburr",
        designerName: "Robot A's own",
        // Not copied: status, counts, priority, spares.
        designState: null,
        doneProcess1: 0,
        priority: "normal",
        spareQty: 0,
      });
      expect(plate.overriddenFields).toContain("material");
      expect((await part(aTies.id)).note).toBe("black ones");
      expect((await part(aGusset.id)).note).toBeNull();

      const [drawing] = await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, aPlate.id));
      expect(drawing.rev).toBe("g1");
      expect(drawing.edits.added?.[0].fitPartId).toBe(bGusset.id); // the gusset changed: no copy to point at
      const files = await db.select().from(schema.partFiles).where(eq(schema.partFiles.partId, aPlate.id));
      expect(files).toHaveLength(1);
      expect(files[0].r2Key).toMatch(new RegExp(`^parts/${aPlate.id}/image/`));
      expect(r2.copies).toContainEqual([`parts/${bPlate.id}/image/x-photo.jpg`, files[0].r2Key]);
      expect(r2.copies).toContainEqual([`drawings/${bPlate.id}/body.json.gz`, `drawings/${aPlate.id}/body.json.gz`]);

      const lines = await db.select().from(schema.partQaItems).where(eq(schema.partQaItems.partId, aPlate.id)).orderBy(schema.partQaItems.createdAt);
      expect(lines.map((l) => [l.text, l.aiName, l.confirmedAt])).toEqual([["Holes are deburred", null, null], ["Bearing slides in", "Claude", null]]);
      expect(await db.select().from(schema.partQaOff).where(eq(schema.partQaOff.partId, aPlate.id))).toMatchObject([{ lineKey: "team:1", confirmedAt: null }]);

      const history = await db.select().from(schema.partHistory).where(eq(schema.partHistory.batchId, batchId));
      expect(new Set(history.map((h) => h.partId))).toEqual(new Set([aPlate.id, aTies.id]));
      expect(history.every((h) => h.visitId === batchId && h.via === "ui" && h.memberId === member.id)).toBe(true);
      expect(history.filter((h) => h.field === COPIED_SETUP)).toHaveLength(2);
      // A member chose it: nothing waits in To Review.
      expect(await db.select().from(schema.partReviews).where(inArray(schema.partReviews.partId, [aPlate.id, aTies.id]))).toHaveLength(0);

      const after = await twinOffer(systemA.id, other.id);
      expect(after).toMatchObject({ copyable: 0, card: false });
      // Twice is a no-op.
      expect(await copyTwinSetup(systemA.id, member.id)).toMatchObject({ copied: 0 });
      expect(await db.select().from(schema.partQaItems).where(eq(schema.partQaItems.partId, aPlate.id))).toHaveLength(2);
    });

    it("undoes the whole copy, drawing and files too", async () => {
      const plan = (await planUndo(batchId))!;
      await applyUndo(plan.reverts, member.id, "ui", plan.batches);
      const plate = await part(aPlate.id);
      expect(plate).toMatchObject({ displayName: null, partNumber: null, material: "6061", inventoryItemId: null, addedProcesses: [], note: null, designerName: "Robot A's own", overriddenFields: [] });
      expect((await part(aTies.id)).note).toBeNull();
      expect(await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, aPlate.id))).toHaveLength(0);
      const files = await db.select().from(schema.partFiles).where(eq(schema.partFiles.partId, aPlate.id));
      expect(files).toHaveLength(0);
      expect(r2.deleted.some((k) => k.startsWith(`parts/${aPlate.id}/image/`))).toBe(true);
      for (const t of [schema.partQaItems, schema.partQaOff]) expect(await db.select().from(t).where(eq(t.partId, aPlate.id))).toHaveLength(0);
      expect(await db.select().from(schema.partQaItems).where(eq(schema.partQaItems.partId, bPlate.id))).toHaveLength(2);
      // The twin's own drawing and file are untouched.
      expect(await db.select().from(schema.partFiles).where(eq(schema.partFiles.partId, bPlate.id))).toHaveLength(1);
      // Copyable again, from the button (the parts were edited, so no card).
      expect(await twinOffer(systemA.id, other.id)).toMatchObject({ copyable: 2, card: false });
    });
  });
