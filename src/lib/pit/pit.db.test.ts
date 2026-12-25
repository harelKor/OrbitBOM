// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { TEAM_TOOLS } from "@/config/pitTools";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("pit lists (database): set TEST_DATABASE_URL", () => {});
else
  describe("pit lists (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const pit = await import("./events");
    const { listPitEvents, listPitLines } = await import("@/lib/data/pit");
    const { restoreFromTrash } = await import("@/lib/trash");

    const tag = randomUUID().slice(0, 6);
    const [dana, noam] = await db
      .insert(schema.members)
      .values([
        { userId: randomUUID(), email: `dana-${tag}@example.com`, name: "Dana" },
        { userId: randomUUID(), email: `noam-${tag}@example.com`, name: "Noam" },
      ])
      .returning();
    const [robot, other] = await db.insert(schema.robots).values([{ name: `Pit bot ${tag}`, year: 2027 }, { name: `Other bot ${tag}`, year: 2027 }]).returning();
    const [system, otherSystem] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Arm" }, { robotId: other.id, name: "Arm" }]).returning();
    const made = { classification: "inhouse", process1: "laser", quantity: 2, designState: "In Stock" } as const;
    const [plate, , foreign] = await db
      .insert(schema.parts)
      .values([
        { systemId: system.id, onshapeName: "Plate", ...made, spareQty: 1 },
        { systemId: system.id, onshapeName: "No spare needed", ...made },
        { systemId: otherSystem.id, onshapeName: "Foreign", ...made, spareQty: 1 },
      ])
      .returning();
    await db.insert(schema.parts).values({ systemId: system.id, onshapeName: "Plate", ...made, quantity: 1, isManual: true, spareOf: plate.id });

    const made_ids: string[] = [];
    const start = async (name: string, copyFrom: string | null = null, robotId: string | null = robot.id) => {
      const id = await pit.startEvent({ name: `${name} ${tag}`, startsOn: "2027-03-02", robotId }, copyFrom, dana.id);
      made_ids.push(id);
      return { id, robotId };
    };
    const tool = { section: "Hand tools", name: "Allen keys", amount: "2", box: "Drawer 1", itemId: null };

    afterAll(async () => {
      await db.delete(schema.pitEvents).where(inArray(schema.pitEvents.id, made_ids));
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robot.id, other.id]));
      await db.delete(schema.members).where(inArray(schema.members.id, [dana.id, noam.id]));
    });

    it("lists the robot's parts that need spares by themselves, one row once touched", async () => {
      const event = await start("Spares");
      const [spare, ...rest] = await listPitLines(event);
      expect(rest).toEqual([]);
      expect(spare).toMatchObject({ id: null, name: "Plate", section: "Arm", amount: "1", list: "spares", ticks: {}, spare: { need: 1, ready: 1, match: "unknown" } });
      await Promise.all([pit.setTick(event.id, { partId: plate.id }, "packed", true, dana.id), pit.setTick(event.id, { partId: plate.id }, "checked", true, noam.id)]);
      const after = await listPitLines(event);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({ key: spare.key, ticks: { packed: { by: "Dana" }, checked: { by: "Noam" } } });
      await expect(pit.setTick(event.id, { partId: foreign.id }, "packed", true, dana.id)).rejects.toThrow("isn't on this event's robot");
      await expect(pit.deleteLine(event.id, after[0].id!, dana.id)).rejects.toThrow("comes from the BOM");
    });

    it("keeps the first name when two people tick the same line, and unticks", async () => {
      const event = await start("Ticks", null, null);
      await pit.saveLine(event.id, null, "tools", tool, dana.id);
      const [line] = await listPitLines(event);
      const ref = { id: line.id! };
      expect(await pit.setTick(event.id, ref, "packed", true, dana.id)).toMatchObject({ by: "Dana" });
      expect(await pit.setTick(event.id, ref, "packed", true, noam.id)).toMatchObject({ by: "Dana" });
      expect(await pit.setTick(event.id, ref, "packed", false, noam.id)).toBeNull();
      expect((await listPitLines(event))[0].ticks).toEqual({});
    });

    it("copies the last event's lines without ticks and photos", async () => {
      const first = await start("First");
      await pit.saveLine(first.id, null, "tools", tool, dana.id);
      await pit.addLines(first.id, "tools", "Tape", [{ name: "Duct tape", amount: "a roll" }], dana.id);
      await pit.saveLine(first.id, { partId: plate.id }, "spares", { ...tool, name: "ignored", box: "Box 7" }, dana.id);
      const lines = await listPitLines(first);
      expect(lines.map((l) => [l.name, l.box])).toEqual([["Plate", "Box 7"], ["Allen keys", "Drawer 1"], ["Duct tape", null]]);
      await pit.setTick(first.id, { id: lines[1].id! }, "packed", true, dana.id);
      await pit.setPhoto(first.id, { id: lines[1].id! }, "inventory/photos/x.jpg", dana.id);

      const second = await listPitLines(await start("Second", first.id));
      expect(second.map((l) => [l.name, l.box, l.amount])).toEqual([["Plate", "Box 7", "1"], ["Allen keys", "Drawer 1", "2"], ["Duct tape", null, "a roll"]]);
      expect(second.every((l) => !Object.keys(l.ticks).length)).toBe(true);
      const photos = await db.select({ p: schema.pitLines.photoPath }).from(schema.pitLines).where(inArray(schema.pitLines.id, second.map((l) => l.id!)));
      expect(photos.every((r) => r.p === null)).toBe(true);

      // Another robot: its own spares, not the first one's.
      const third = await listPitLines(await start("Third", first.id, other.id));
      expect(third.map((l) => l.name)).toEqual(["Foreign", "Allen keys", "Duct tape"]);
    });

    it("a closed event is read only until it's opened again, and is listed after the open ones", async () => {
      const event = await start("Closed", null, null);
      await pit.saveLine(event.id, null, "tools", tool, dana.id);
      const [line] = await listPitLines(event);
      const ref = { id: line.id! };
      await pit.closeEvent(event.id, true);
      const all = await listPitEvents();
      expect(all.findIndex((e) => e.id === event.id)).toBeGreaterThan(all.findLastIndex((e) => !e.closed));
      for (const save of [
        () => pit.setTick(event.id, ref, "back", true, dana.id),
        () => pit.saveLine(event.id, ref, "tools", tool, dana.id),
        () => pit.addLines(event.id, "tools", null, [{ name: "x", amount: null }], dana.id),
        () => pit.setPhoto(event.id, ref, null, dana.id),
        () => pit.deleteLine(event.id, line.id!, dana.id),
      ])
        await expect(save()).rejects.toThrow("closed");
      await pit.closeEvent(event.id, false);
      expect(await pit.setTick(event.id, ref, "back", true, dana.id)).toMatchObject({ by: "Dana" });
    });

    it("the team's tool list starts an event, and joins one only while it has no tools", async () => {
      const first = await start("Team", "team", null);
      const lines = await listPitLines(first);
      expect(lines.map((l) => [l.section, l.name, l.amount])).toEqual(TEAM_TOOLS.map((t) => [t.section, t.name, t.amount]));
      await pit.addTeamTools(first.id, dana.id);
      expect(await listPitLines(first)).toHaveLength(TEAM_TOOLS.length);
      const empty = await start("Empty", null, null);
      await Promise.all([pit.addTeamTools(empty.id, dana.id), pit.addTeamTools(empty.id, noam.id)]);
      expect(await listPitLines(empty)).toHaveLength(TEAM_TOOLS.length);
      await pit.closeEvent(empty.id, true);
      await expect(pit.addTeamTools(empty.id, dana.id)).rejects.toThrow("closed");
    });

    it("a deleted line and a deleted event come back with their ticks", async () => {
      const event = await start("Trash", null, null);
      await pit.saveLine(event.id, null, "tools", tool, dana.id);
      const [line] = await listPitLines(event);
      await pit.setTick(event.id, { id: line.id! }, "packed", true, dana.id);
      const bringBack = async (label: string) => {
        const [record] = await db.select({ id: schema.deletedRecords.id }).from(schema.deletedRecords).where(eq(schema.deletedRecords.label, label));
        await restoreFromTrash(record.id);
      };
      await pit.deleteLine(event.id, line.id!, dana.id);
      expect(await listPitLines(event)).toEqual([]);
      await bringBack(`Allen keys (Trash ${tag})`);
      await pit.deleteEvent(event.id, dana.id);
      expect((await listPitEvents()).some((e) => e.id === event.id)).toBe(false);
      await bringBack(`Trash ${tag}`);
      expect(await listPitLines(event)).toMatchObject([{ id: line.id, name: "Allen keys", ticks: { packed: { by: "Dana" } } }]);
    });
  });
