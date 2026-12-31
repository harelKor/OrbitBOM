import "server-only";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { members, partDrawings, partGroups, parts } = schema;

// A batch's maker and a part's designer and fabricators are kept by name, as on FRCBOM's cards. A member who changes
// their name takes them along in the same save, or their batches would leave "You're making" and what
// failed QA would tell nobody (Harel, 2026-12-31). When another member has the old name too, nothing says
// whose they are, so they stay. Not a part edit (nobody touched the part), so no history and no Undo.
export async function renameMember(memberId: string, name: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [member] = await tx.select({ name: members.name }).from(members).where(eq(members.id, memberId)).for("update");
    if (!member || member.name === name) return;
    await tx.update(members).set({ name }).where(eq(members.id, memberId));
    // "Unlocked by" on a drawing keeps the member's id beside the name.
    await tx.update(partDrawings).set({ lock: sql`${partDrawings.lock} || jsonb_build_object('unlockedByName', ${name}::text)` }).where(sql`${partDrawings.lock} ->> 'unlockedBy' = ${memberId}`);
    // As typed by Google, and as the forms save it (trimmed).
    const was = [...new Set([member.name, member.name.trim()])].filter((n) => n && n !== name);
    if (!was.length) return;
    const [other] = await tx.select({ id: members.id }).from(members).where(and(ne(members.id, memberId), inArray(sql`trim(${members.name})`, [member.name.trim()]))).limit(1);
    if (other) return;
    // The batches before the parts, as every fab save locks them.
    await tx.update(partGroups).set({ madeBy: name }).where(inArray(partGroups.madeBy, was));
    await tx.update(parts).set({ designerName: name }).where(inArray(parts.designerName, was));
    const old = sql.join(was.map((n) => sql`${n}`), sql`, `);
    await tx
      .update(parts)
      .set({ fabricators: sql`(select jsonb_object_agg(f.key, case when f.value in (${old}) then ${name}::text else f.value end) from jsonb_each_text(${parts.fabricators}) f)` })
      .where(sql`exists (select 1 from jsonb_each_text(${parts.fabricators}) f where f.value in (${old}))`);
  });
}
