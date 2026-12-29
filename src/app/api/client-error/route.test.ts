import { beforeEach, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => ({ member: null as { id: string } | null, rows: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getMember: async () => kept.member }));
vi.mock("@/lib/health/appErrors", () => ({ recordBrowserError: async (...a: unknown[]) => void kept.rows.push(a) }));

const { POST } = await import("./route");
const post = (body: string) => POST(new Request("http://t/api/client-error", { method: "POST", body, headers: { "content-length": String(body.length) } }));

beforeEach(() => {
  kept.member = { id: "m1" };
  kept.rows = [];
});

it("keeps a member's crash report", async () => {
  expect((await post(JSON.stringify({ message: "TypeError: x", path: "/fab" }))).status).toBe(204);
  expect(kept.rows).toEqual([["m1", { message: "TypeError: x", path: "/fab" }]]);
});

it("takes nothing from outside, too big or of another shape", async () => {
  expect((await post("x".repeat(9000))).status).toBe(413);
  expect((await post("not json")).status).toBe(400);
  expect((await post(JSON.stringify({ message: "" }))).status).toBe(400);
  kept.member = null;
  expect((await post(JSON.stringify({ message: "x", path: "/" }))).status).toBe(401);
  expect(kept.rows).toEqual([]);
});
