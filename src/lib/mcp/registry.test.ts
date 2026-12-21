import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/review/review", () => ({ logAiAction: vi.fn(async () => {}) }));
process.env.MCP_SECRET = "test-secret";
process.env.DATABASE_URL ??= "postgres://test@localhost:5432/test";
const { write, callTool } = await import("./registry");
const { z } = await import("zod");

// A write tool's confirm_token applies once (audit 2026-12-20 Q1): a retry or a double send with
// the same token is refused instead of applying the change twice.
it("refuses a second apply with the same confirm_token", async () => {
  const apply = vi.fn(async () => ({ ok: true }));
  let fail = true;
  write("test_once", { cap: "member", destructive: false }, "Test.", z.object({ n: z.number() }), async () => ({
    count: 1,
    preview: {},
    apply: async () => {
      if (fail) throw new Error("database down");
      return apply();
    },
  }));
  const member = { id: "00000000-0000-0000-0000-000000000001", isAdmin: false, team: null } as never;
  const preview = (await callTool("test_once", { n: 1, ai_name: "Test" }, { member })) as { confirm_token: string };
  const args = { n: 1, ai_name: "Test", confirm_token: preview.confirm_token };
  // A failed apply leaves the token usable.
  await expect(callTool("test_once", args, { member })).rejects.toThrow("database down");
  fail = false;
  await expect(callTool("test_once", args, { member })).resolves.toEqual({ ok: true });
  await expect(callTool("test_once", args, { member })).rejects.toThrow("already applied");
  expect(apply).toHaveBeenCalledTimes(1);
});
