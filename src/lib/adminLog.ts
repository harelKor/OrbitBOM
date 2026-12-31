import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

// Admins' changes to the team and its settings, which nothing else records, for the owner's Activity
// page (Harel, 2026-12-31). Never stops the change itself: a failed write is only reported.
export async function logAdmin(memberId: string, action: string, target?: string | null, detail?: string | null) {
  try {
    await db.insert(schema.adminLog).values({ memberId, action, target: target?.slice(0, 200) ?? null, detail: detail?.slice(0, 500) ?? null });
  } catch (err) {
    const { reportError } = await import("@/lib/health/appErrors");
    await reportError("Admin log write failed", err);
  }
}

// A member's name for the log line, by id.
export async function nameOf(memberId: string): Promise<string | null> {
  const [m] = await db.select({ name: schema.members.name }).from(schema.members).where(eq(schema.members.id, memberId));
  return m?.name ?? null;
}

export async function namesOf(ids: string[]): Promise<string> {
  if (!ids.length) return "";
  const rows = await db.select({ name: schema.members.name }).from(schema.members).where(inArray(schema.members.id, ids));
  return rows.map((r) => r.name).join(", ");
}
