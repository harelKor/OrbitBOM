// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage/r2", async (original) => ({ ...(await original<object>()), deleteObject: async () => {}, imageUrl: async (key: string) => `https://r2.test/${key}` }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Assembly drafts (database): set TEST_DATABASE_URL", () => {});
else
  describe("Assembly drafts (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { callTool } = await import("./registry");
    await import("./tools");
    const { loadAssembly } = await import("@/lib/data/assembly");
    const { approveSteps, fillStills, saveStep, tickStep } = await import("@/lib/assembly/steps");

    const make = async (team: "cad" | "build") => {
      const userId = randomUUID();
      return (await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: team, team }).returning())[0];
    };
    const cad = await make("cad");
    const builder = await make("build");
    const [robot] = await db.insert(schema.robots).values({ name: `Draft bot ${cad.id}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const src = { systemId: system.id, sourceDid: "d", sourceEid: "e", classification: "inhouse" as const, process1: "cnc", designState: "In Stock" };
    const [plate, , bolt] = await db
      .insert(schema.parts)
      .values([{ ...src, onshapePartId: "P", onshapeName: "Plate" }, { ...src, onshapePartId: "T", onshapeName: "Tube" }, { ...src, onshapePartId: "B", onshapeName: "Bolt", quantity: 4 }])
      .returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      for (const m of [cad, builder]) {
        await db.delete(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, m.id));
        await db.delete(schema.members).where(eq(schema.members.id, m.id));
      }
    });

    type Done = { steps: Record<string, string> };
    const send = async (changes: object[], member = cad): Promise<Done> => {
      const args = { robot_id: robot.id, system_id: system.id, ai_name: "Test", changes };
      const { confirm_token } = (await callTool("draft_assembly_steps", args, { member } as never)) as { confirm_token: string };
      return (await callTool("draft_assembly_steps", { ...args, confirm_token }, { member } as never)) as Done;
    };
    const en = (s: string) => ({ en: s, he: "שלב" });
    const shot = { text: en("Slide it in."), camera: { target: [0, 0, 0], dir: [1, 1, 1], half: 0.2, projection: "ortho" }, moves: [{ items: ["*"], path: [[0, 0, 80]], start: 0, end: 1, at: [] }] };
    const titles = async (drafts: boolean) => (await loadAssembly(robot.id, { drafts })).steps.map((s) => `${s.subCode ? "  " : ""}${s.title || "sub"}`).sort();
    const live = await saveStep(robot.id, cad.id, { systemId: system.id, subCode: null, kind: "step", subRef: null, title: "Live", body: "", critical: false, partKeys: ["d:e:T"], camera: null, imageKey: null });
    let sent: Done;

    it("adds steps, a sub-assembly and its steps that only CAD sees", async () => {
      sent = await send([
        { action: "add_step", ref: "a", title: "First", title_he: "ראשון", parts: [plate.id], shots: [shot], before: live.id },
        { action: "add_sub_assembly", ref: "g", name: "Gearbox", parts: ["d:e:B#n1", "d:e:B#n2"] },
        { action: "add_step", ref: "g1", in: "Gearbox", title: "Bolts", parts: [`${bolt.id}#n1`], brings_in_steps: [] },
      ]);
      expect(await titles(false)).toEqual(["Live"]);
      expect(await titles(true)).toEqual(["  Bolts", "First", "Live", "sub"]);
      const all = await loadAssembly(robot.id, { drafts: true });
      const first = all.steps.find((s) => s.id === sent.steps.a)!;
      expect(first).toMatchObject({ draft: true, partKeys: ["d:e:P"], position: 0, guide: { titleHe: "ראשון", shots: [{ moves: [{ items: ["*"] }] }] } });
      expect(all.steps.find((s) => s.id === sent.steps.g1)!.partKeys).toEqual(["d:e:B#n1"]);
      // Its parts are still the system's for everyone else.
      expect(all.subItems).toHaveLength(2);
      const seen = await loadAssembly(robot.id);
      expect([seen.subs, seen.subItems]).toEqual([[], []]);
    });

    it("shows drafts to CAD's Claude only, and lets only CAD write them", async () => {
      type Listed = { steps: { title: string; draft?: boolean; changed_at?: string }[] }[];
      const list = async (member: typeof cad) => ((await callTool("list_assembly_steps", { robot_id: robot.id, system_id: system.id, details: true }, { member } as never)) as Listed)[0].steps;
      expect((await list(builder)).map((s) => s.title)).toEqual(["Live"]);
      expect((await list(cad)).map((s) => [s.title, !!s.draft])).toEqual([["First", true], ["Live", false], ["Gearbox", true]]);
      expect((await list(cad))[0].changed_at).toMatch(/^2/);
      await expect(send([{ action: "add_step", title: "x" }], builder)).rejects.toThrow();
    });

    it("can't be ticked before it's approved", async () => {
      await expect(tickStep(robot.id, builder.id, sent.steps.a, true)).rejects.toThrow("draft");
    });

    it("changes drafts, never an approved step", async () => {
      await send([{ action: "edit", step: sent.steps.a, title: "First, changed" }]);
      const s = (await loadAssembly(robot.id, { drafts: true })).steps.find((x) => x.id === sent.steps.a)!;
      expect([s.title, s.partKeys, s.guide?.shots.length]).toEqual(["First, changed", ["d:e:P"], 1]);
      await expect(send([{ action: "edit", step: live.id, title: "x" }])).rejects.toThrow("approved already");
      await expect(send([{ action: "delete", step: live.id }])).rejects.toThrow("approved already");
      await expect(send([{ action: "add_sub_assembly", name: "Other", parts: [bolt.id] }])).rejects.toThrow("already in another");
      await expect(send([{ action: "add_step", title: "x", parts: [randomUUID()] }])).rejects.toThrow("isn't in Arm");
    });

    it("moves drafts round approved steps, which keep their order", async () => {
      await send([{ action: "reorder", steps: [live.id, sent.steps.g, sent.steps.a] }]);
      const order = (await loadAssembly(robot.id, { drafts: true })).steps.filter((s) => !s.subCode).map((s) => s.id);
      expect(order).toEqual([live.id, sent.steps.g, sent.steps.a]);
    });

    it("says what steps wait for and their jobs, approved ones too", async () => {
      await send([{ action: "plan", steps: [{ step: live.id, needs: [], job: { en: "Base", he: "בסיס" } }, { step: sent.steps.a, needs: [live.id] }] }]);
      const steps = (await loadAssembly(robot.id, { drafts: true })).steps;
      const of = (id: string) => steps.find((s) => s.id === id)!;
      expect([of(live.id).needs, of(live.id).job, of(live.id).title, of(sent.steps.a).needs]).toEqual([[], { en: "Base", he: "בסיס" }, "Live", [live.id]]);
      await expect(send([{ action: "plan", steps: [{ step: randomUUID(), needs: [] }] }])).rejects.toThrow("No step");
    });

    it("keeps the stills CAD's browser drew, and never replaces one", async () => {
      const still = () => `assembly-stills/${randomUUID()}.jpg`;
      const get = async () => (await loadAssembly(robot.id, { drafts: true })).steps.find((s) => s.id === sent.steps.a)!;
      const [one, two] = [still(), still()];
      const id = (await get()).guide!.shots[0].id;
      await fillStills(robot.id, sent.steps.a, { shots: { [id]: "https://elsewhere/x.jpg" } });
      expect((await get()).guide!.shots[0].imageKey).toBeNull();
      await fillStills(robot.id, sent.steps.a, { shots: { [id]: one } });
      await fillStills(robot.id, sent.steps.a, { shots: { [id]: two } });
      expect([(await get()).guide!.shots[0].imageKey, (await get()).imageKey]).toEqual([one, one]);
    });

    it("approving shows it to everyone, with the sub-assembly it's in", async () => {
      expect(await approveSteps(robot.id, [sent.steps.g1])).toBe(2);
      expect(await titles(false)).toEqual(["  Bolts", "Live", "sub"]);
      expect((await loadAssembly(robot.id)).subItems).toHaveLength(2);
      expect(await approveSteps(robot.id, [sent.steps.a])).toBe(1);
      await tickStep(robot.id, builder.id, sent.steps.a, true);
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === sent.steps.a)!.tick?.by).toBe("build");
    });

    it("lists what builders asked about, and draws an approved step again for CAD to take", async () => {
      const { askAbout } = await import("@/lib/assembly/steps");
      const step = async () => (await loadAssembly(robot.id, { drafts: true })).steps.find((s) => s.id === sent.steps.a)!;
      await askAbout(robot.id, builder.id, sent.steps.a, (await step()).guide!.shots[0].id, "see");
      const toFix = async () => ((await callTool("get_assembly_to_fix", { robot_id: robot.id }, { member: cad } as never)) as { steps: object[] }).steps;
      expect(await toFix()).toEqual([expect.objectContaining({ id: sent.steps.a, title: "First, changed", system: "Arm", asked: [{ picture: 1, sentence: shot.text, what: "Can't see it", how_many: 1 }], changed_in_cad: undefined, new_pictures_wait: undefined })]);
      await expect(callTool("get_assembly_to_fix", { robot_id: robot.id }, { member: builder } as never)).rejects.toThrow();
      await send([{ action: "redraw", step: sent.steps.a, shots: [{ ...shot, text: en("From below.") }, shot] }]);
      const s = await step();
      expect([s.guide!.shots.length, s.next!.shots.map((x) => x.text.en), s.next!.titleHe, s.title]).toEqual([1, ["From below.", "Slide it in."], "ראשון", "First, changed"]);
      expect(await toFix()).toEqual([expect.objectContaining({ id: sent.steps.a, new_pictures_wait: true })]);
      await send([{ action: "add_step", ref: "z", title: "Draft" }]).then((d) => expect(send([{ action: "redraw", step: d.steps.z, shots: [shot] }])).rejects.toThrow("is a draft"));
    });
  });
