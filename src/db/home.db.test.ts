// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage/r2", () => ({ storageConfigured: () => false, listObjects: async () => [] }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("where the data lives (database): set TEST_DATABASE_URL", () => {});
else
  describe("where the data lives (database)", async () => {
    process.env.DATABASE_URL = url;
    const { databaseLimit, ownDatabase, wakeSupabase } = await import("./home");
    const { statusChecks } = await import("@/lib/health/status");
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it("asks nothing of Supabase while the data is still there", async () => {
      vi.stubEnv("SUPABASE_DIRECT_URL", "");
      expect(ownDatabase()).toBe(false);
      expect(databaseLimit()).toBe(500 * 1024 ** 2);
      expect(await wakeSupabase()).toEqual({ needed: false });
      expect(Object.keys((await statusChecks()).checks)).not.toContain("signIn");
    });

    it("watches the disk and the sign-in once the data is on our server", async () => {
      vi.stubEnv("SUPABASE_DIRECT_URL", url);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ref.supabase.co");
      const fetched = vi.fn<(url: string) => Promise<Response>>(async () => new Response("{}", { status: 540 }));
      vi.stubGlobal("fetch", fetched);
      expect(databaseLimit()).toBe(5 * 1024 ** 3);
      const { checks } = await statusChecks();
      expect(fetched.mock.calls[0][0]).toBe("https://ref.supabase.co/auth/v1/health");
      expect(checks.signIn).toEqual({ ok: false, detail: "Supabase sign-in answered 540" });
      expect(checks.disk.detail).toMatch(/^\d+% used$/);
      expect(checks.database.ok).toBe(true);
    });

    it("fails the daily job when Supabase doesn't answer", async () => {
      // The test database has no auth schema, as a broken or paused project has none to read.
      vi.stubEnv("SUPABASE_DIRECT_URL", url);
      await expect(wakeSupabase()).rejects.toThrow(/auth/);
    });
  });
