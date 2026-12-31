import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getMember: async () => null }));
const { isOwnerEmail } = await import("./owner");

describe("owner", () => {
  it("is the one email set on the server, in any case", () => {
    expect(isOwnerEmail("Someone@Example.com", " someone@example.com ")).toBe(true);
    expect(isOwnerEmail("other@example.com", "someone@example.com")).toBe(false);
  });
  it("is nobody when nothing is set", () => {
    expect(isOwnerEmail("someone@example.com", "")).toBe(false);
    expect(isOwnerEmail("someone@example.com", undefined)).toBe(false);
    expect(isOwnerEmail(null, "someone@example.com")).toBe(false);
  });
});
