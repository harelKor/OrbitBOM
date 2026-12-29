import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

// One short word that changes when any comment, reply or Design Review of the robot is written, changed
// or deleted. Present asks for it every few seconds (Harel, 2026-12-29), so it reads only the rows' ids
// and versions (Postgres gives a changed row a new `xmin`), through the robot and comment indexes; the
// texts, 3D views and snips stay unread.
export async function commentsWord(robotId: string): Promise<string> {
  const one = (t: string) => sql.raw(`count(*) || '.' || coalesce(sum(hashtextextended(${t}.id::text || ${t}.xmin::text, 0)), 0)`);
  const { rows } = await db.execute<{ word: string }>(sql`
    select (select ${one("c")} from review_comments c where c.robot_id = ${robotId})
      || '|' || (select ${one("r")} from review_comments c join review_comment_replies r on r.comment_id = c.id where c.robot_id = ${robotId})
      || '|' || (select ${one("d")} from design_reviews d where d.robot_id = ${robotId}) as word`);
  return rows[0].word;
}
