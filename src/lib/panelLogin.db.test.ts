// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The request getMember sees: the panel cookie and the proxy's scope mark, set per test.
const req = vi.hoisted(() => ({ cookie: undefined as string | undefined, scope: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "orbit_panel_session" && req.cookie ? { value: req.cookie } : undefined) }),
  headers: async () => new Headers(req.scope ? { "x-orbit-panel-scope": req.scope } : {}),
}));
// Inside Onshape's iframe there's no Google session.
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: null }) } }) }));
// getMember is cached per request with React's cache(); each call here is its own request.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(fn: T) => fn }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("panel sign-in (database): set TEST_DATABASE_URL", () => {});
else
  describe("panel sign-in (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = "p".repeat(40);
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { approvePanelCode, claimPanelLogin, signOutPanels } = await import("./panelLogin");
    const { hashPanelCode, newPanelToken, newUserCode, panelScopeToken, panelSessionValue, showUserCode } = await import("./panelSession");
    const { getMember } = await import("./auth");

    const made: string[] = [];
    async function member(name: string) {
      const userId = randomUUID();
      const [m] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name }).returning();
      made.push(m.id);
      return m;
    }
    // What POST /api/panel/login does.
    async function ask() {
      const token = newPanelToken();
      const userCode = newUserCode();
      await db.insert(schema.panelLogins).values({ codeHash: hashPanelCode(token), userCode });
      return { token, userCode };
    }
    const asPanel = async (value: string, scoped = true) => {
      req.cookie = value;
      req.scope = scoped ? panelScopeToken() : null;
      return getMember();
    };

    afterAll(async () => {
      await db.delete(schema.members).where(inArray(schema.members.id, made));
    });

    it("signs the panel in only once the member types its code", async () => {
      const m = await member("Panel Coder");
      const { token, userCode } = await ask();
      expect(await claimPanelLogin(token)).toEqual({ state: "waiting" });
      // The token is the panel's secret: typing it, or a code nobody is showing, approves nothing.
      expect(await approvePanelCode(m.id, token)).toBe("wrong");
      expect(await approvePanelCode(m.id, "XXXX-XXXX")).toBe("wrong");
      expect(await claimPanelLogin(token)).toEqual({ state: "waiting" });

      expect(await approvePanelCode(m.id, showUserCode(userCode).toLowerCase())).toBe("approved");
      expect(await claimPanelLogin(token)).toEqual({ state: "signed-in", memberId: m.id, epoch: 0 });
      // Used up: a second poll, or typing the code again, gets nothing.
      expect(await claimPanelLogin(token)).toEqual({ state: "expired" });
      expect(await approvePanelCode(m.id, userCode)).toBe("wrong");
      expect(await claimPanelLogin("")).toEqual({ state: "expired" });
    });

    it("a code someone else approved can't be approved again by another member", async () => {
      const [a, b] = [await member("First"), await member("Second")];
      const { token, userCode } = await ask();
      expect(await approvePanelCode(a.id, userCode)).toBe("approved");
      expect(await approvePanelCode(b.id, userCode)).toBe("wrong");
      expect(await claimPanelLogin(token)).toMatchObject({ memberId: a.id });
    });

    it("stops a member guessing codes", async () => {
      const m = await member("Guesser");
      for (let i = 0; i < 10; i++) expect(await approvePanelCode(m.id, "ABCD-EFGH")).toBe("wrong");
      const { userCode } = await ask();
      expect(await approvePanelCode(m.id, userCode)).toBe("too-many");
    });

    it("accepts the cookie only on panel paths and only at the member's epoch", async () => {
      const m = await member("Epoch Member");
      const other = await member("Other Member");
      const cookie = panelSessionValue(m.id, 0);
      expect((await asPanel(cookie))?.id).toBe(m.id);
      // Anywhere else on the site (no scope mark from the proxy), or a made-up mark: not signed in.
      expect(await asPanel(cookie, false)).toBeNull();
      req.scope = "1";
      expect(await getMember()).toBeNull();

      // Signing one member's panels out leaves the others signed in.
      await signOutPanels(m.id);
      expect(await asPanel(cookie)).toBeNull();
      expect((await asPanel(panelSessionValue(m.id, 1)))?.id).toBe(m.id);
      const others = panelSessionValue(other.id, 0);
      expect((await asPanel(others))?.id).toBe(other.id);

      // An admin's "Sign out all Onshape panels".
      await signOutPanels("all");
      expect(await asPanel(panelSessionValue(m.id, 1))).toBeNull();
      expect(await asPanel(others)).toBeNull();
      const [row] = await db.select({ epoch: schema.members.panelEpoch }).from(schema.members).where(eq(schema.members.id, other.id));
      expect(row.epoch).toBe(1);
    });

    it("a removed member's panel is signed out", async () => {
      const m = await member("Removed Member");
      const cookie = panelSessionValue(m.id, 0);
      expect((await asPanel(cookie))?.id).toBe(m.id);
      await db.delete(schema.members).where(eq(schema.members.id, m.id));
      expect(await asPanel(cookie)).toBeNull();
    });
  });
