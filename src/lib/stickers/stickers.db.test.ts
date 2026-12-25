// Runs against a real Postgres when TEST_DATABASE_URL is set (npm run test:db).
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("stickers (database): set TEST_DATABASE_URL", () => {});
else
  describe("stickers (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const s = await import("./stickers");
    const { updateFab } = await import("@/lib/versions/fabUpdate");
    const { parts, robots, systems, stickers, members, inventoryItems, inventoryCategories } = schema;

    const [member] = await db.insert(members).values({ userId: crypto.randomUUID(), email: `sticker-${Date.now()}@test.local`, name: "Sticker Tester" }).returning();
    const [robot] = await db.insert(robots).values({ name: "Sticker Robot", year: 2027 }).returning();
    const [system] = await db.insert(systems).values({ robotId: robot.id, name: "300 Intake" }).returning();
    const snapshot = (over = {}) => ({ name: "1690-27-311-01A Left plate", quantity: 4, material: "6061", thumbnailRev: null, shapeSig: "1,2,3", studio: null, onshapePartId: null, flatPartId: null, versionLabel: "V70", versionName: null, status: "Released", at: "2027-01-25T10:00:00.000Z", ...over });
    const base = { systemId: system.id, displayName: "1690-27-311-01A Left plate", quantity: 4, material: "6061", shapeSig: "1,2,3", designState: "Released", classification: "inhouse" as const };
    const [made, waitingRelease, bought] = await db
      .insert(parts)
      .values([
        { ...base, releasedSnapshot: snapshot() },
        { ...base, displayName: "Not released", designState: null },
        { ...base, displayName: "Bearing", classification: "cots", releasedSnapshot: snapshot() },
      ])
      .returning();
    const [category] = await db.insert(inventoryCategories).values({ id: "sticker-gears", label: "Sticker gears", noun: "", group: "power", position: 999, fields: [] }).returning();
    const [item] = await db.insert(inventoryItems).values({ name: "WCP Spur Gear 36T", category: category.id }).returning();

    afterAll(async () => {
      await db.delete(stickers).where(inArray(stickers.partId, [made.id]));
      await db.delete(stickers).where(eq(stickers.itemId, item.id));
      await db.delete(inventoryItems).where(eq(inventoryItems.id, item.id));
      await db.delete(inventoryCategories).where(eq(inventoryCategories.id, category.id));
      await db.delete(robots).where(eq(robots.id, robot.id));
      await db.delete(members).where(eq(members.id, member.id));
    });
    const codeOf = async () => (await s.partStickers([made.id]))[0].content.code;
    const tone = async (code: string) => {
      const r = await s.scanSticker(code);
      return r?.kind === "part" ? r.verdict.tone : r;
    };

    it("only released made parts get one, with what they were released as", async () => {
      const drafts = await s.draftPartStickers([bought.id, waitingRelease.id, made.id]);
      expect(drafts).toHaveLength(1);
      expect(drafts[0]).toMatchObject({ key: made.id, changed: false, content: { name: "1690-27-311-01A Left plate", version: "V70", quantity: 4, place: "300 Intake, Sticker Robot" } });
      // Looking makes no code.
      expect(await db.select().from(stickers).where(eq(stickers.partId, made.id))).toHaveLength(0);
    });

    it("the same release keeps one code, also when two print at once", async () => {
      const codes = await Promise.all([codeOf(), codeOf(), codeOf()]);
      expect(new Set(codes).size).toBe(1);
      expect(await tone(codes[0])).toBe("right");
    });

    it("a changed shape makes the old sticker old, and an update in Shop Fab gives a new code", async () => {
      const old = await codeOf();
      await db.update(parts).set({ shapeSig: "1,2,4", quantity: 6 }).where(eq(parts.id, made.id));
      expect(await tone(old)).toBe("old");
      expect((await s.draftPartStickers([made.id]))[0]).toMatchObject({ changed: true, content: { quantity: 4 } });
      await updateFab(made.id, member.id);
      const now = await codeOf();
      expect(now).not.toBe(old);
      expect(await tone(now)).toBe("right");
      expect(await tone(old)).toBe("old");
    });

    it("counts the copies printed, and by whom", async () => {
      const code = await codeOf();
      await s.markPrinted([{ code, copies: 2 }], member.id);
      await s.markPrinted([{ code, copies: 1 }], member.id);
      const [row] = await db.select().from(stickers).where(eq(stickers.code, code));
      expect(row).toMatchObject({ copies: 3, printedBy: member.id });
    });

    it("an item keeps its code, and says so once it's deleted", async () => {
      const [first] = await s.itemSticker(item.id);
      await db.update(inventoryItems).set({ name: "Renamed gear" }).where(eq(inventoryItems.id, item.id));
      const [again] = await s.itemSticker(item.id);
      expect(again.content).toMatchObject({ code: first.content.code, name: "Renamed gear", category: "Sticker gears" });
      expect(await s.scanSticker(first.content.code)).toMatchObject({ kind: "item", itemId: item.id, gone: false });
      await db.delete(inventoryItems).where(eq(inventoryItems.id, item.id));
      expect(await s.scanSticker(first.content.code)).toMatchObject({ gone: true });
    });

    it("a part removed from CAD or deleted: not used any more; an unknown code: nothing", async () => {
      const code = await codeOf();
      await db.update(parts).set({ removedFromCadAt: new Date() }).where(eq(parts.id, made.id));
      expect(await tone(code)).toBe("gone");
      await db.delete(parts).where(eq(parts.id, made.id));
      expect(await tone(code)).toBe("gone");
      expect(await s.scanSticker("ZZZZZZZZ")).toBeNull();
    });
  });
