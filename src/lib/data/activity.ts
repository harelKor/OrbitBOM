import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

// The owner's Activity page (Harel, 2026-12-31): everything members did, from the tables that
// already record it, as one list. Part edits and item edits come one line per page visit (as Recent
// actions groups them); the rest one line per thing done. Read only through requireOwner().
export const AREAS = ["bom", "fab", "qa", "stock", "assembly", "cad", "onshape", "claude", "issues", "pit", "deletes", "admin", "app"] as const;
export type Area = (typeof AREAS)[number];
export const AREA_LABEL: Record<Area, string> = {
  bom: "BOM and parts",
  fab: "Shop Fab",
  qa: "QA",
  stock: "Stock and orders",
  assembly: "Assembly",
  cad: "CAD comments",
  onshape: "Onshape",
  claude: "Claude",
  issues: "Robot issues",
  pit: "Pit",
  deletes: "Deletes",
  admin: "Settings and members",
  app: "Opened the app",
};

export type ActivityRow = {
  key: string;
  at: Date;
  startedAt: Date | null; // a visit's first change
  memberId: string | null;
  area: Area;
  what: string; // the kind of thing done, in words ("Status", "Comment", "used")
  subject: string | null; // what it was done to: a part's or item's name, a comment's words
  detail: string | null; // more: fields changed, a count, a reason
  count: number; // parts or items in a grouped line
  link: string | null; // where it happened
  ai: string | null; // done by a member's Claude
};

export type ActivityQuery = { from: Date; to: Date; memberId?: string | null; area?: Area | null; limit?: number };

// One source per table; each gives the same columns. `who` narrows to a member.
function sources(q: ActivityQuery): SQL[] {
  const t = (col: SQL) => sql`${col} >= ${q.from} and ${col} < ${q.to}`;
  const who = (col: SQL) => (q.memberId ? sql` and ${col} = ${q.memberId}` : sql``);
  const fabPage = sql`(h.page ~ '/(fab|groups|factory|printing)')`;
  return [
    // Part edits, one line per page visit.
    sql`select 'p:' || coalesce(h.visit_id::text, h.batch_id::text, h.id::text) as key, max(h.at) as at, min(h.at) as started_at,
          (array_agg(h.member_id order by h.at desc))[1] as member_id,
          case when bool_or(${fabPage}) then 'fab' when bool_or(h.page ~ '/assembly') then 'assembly' else 'bom' end as area,
          coalesce((array_remove(array_agg(case when h.field = 'designState' then 'Status → ' || (h.new_value #>> '{}') end order by h.at desc), null))[1], 'Edited') as what,
          (array_agg(coalesce(p.display_name, p.onshape_name, 'Part') order by h.at desc))[1] as subject,
          array_to_string(array_agg(distinct h.field), ', ') as detail,
          count(distinct h.part_id)::int as count, max(h.page) as link,
          max(case when h.via = 'mcp' then 'Claude' end) as ai
        from part_history h join parts p on p.id = h.part_id
        where ${t(sql`h.at`)}${who(sql`h.member_id`)}
        group by coalesce(h.visit_id::text, h.batch_id::text, h.id::text)`,
    // Item edits, one line per page visit.
    sql`select 'i:' || coalesce(h.visit_id::text, h.batch_id::text, h.id::text), max(h.at), min(h.at), (array_agg(h.member_id order by h.at desc))[1], 'stock',
          'Edited item', (array_agg(i.name order by h.at desc))[1], array_to_string(array_agg(distinct h.field), ', '), count(distinct h.item_id)::int, max(h.page), max(h.ai_name)
        from inventory_item_history h join inventory_items i on i.id = h.item_id
        where ${t(sql`h.at`)}${who(sql`h.member_id`)}
        group by coalesce(h.visit_id::text, h.batch_id::text, h.id::text)`,
    // Stock moves: one line per visit and reason.
    sql`select 'm:' || coalesce(m.visit_id::text, m.batch_id::text, m.id::text) || m.reason::text, max(m.at), min(m.at), (array_agg(m.member_id order by m.at desc))[1], 'stock',
          m.reason::text, (array_agg(i.name order by m.at desc))[1], sum(m.delta)::text, count(distinct m.item_id)::int, max(m.page), max(m.ai_name)
        from inventory_moves m join inventory_items i on i.id = m.item_id
        where ${t(sql`m.at`)}${who(sql`m.member_id`)}
        group by coalesce(m.visit_id::text, m.batch_id::text, m.id::text), m.reason`,
    sql`select 'q:' || q.id, q.created_at, null::timestamptz, q.member_id, 'qa', case when q.outcome = 'approved' then 'QA approved' else 'QA failed → ' || q.outcome end,
          coalesce(p.display_name, p.onshape_name, 'Part'), case when q.failed_count is not null then q.failed_count || ' of ' || q.checked_count || ' failed' end, 1,
          '/robots/' || s.robot_id || '/systems/' || s.id, null
        from qa_checks q join parts p on p.id = q.part_id join systems s on s.id = p.system_id
        where ${t(sql`q.created_at`)}${who(sql`q.member_id`)}`,
    sql`select 'c:' || c.id, c.created_at, null::timestamptz, c.author_id, 'cad', case when c.ai_name is not null then 'Claude comment' else 'Comment' end,
          left(c.body, 160), c.part_name, 1, '/robots/' || c.robot_id || '/cad-review', c.ai_name
        from review_comments c where ${t(sql`c.created_at`)}${who(sql`c.author_id`)}`,
    sql`select 'r:' || r.id, r.created_at, null::timestamptz, r.author_id, 'cad', 'Reply', left(r.body, 160), null, 1, '/robots/' || c.robot_id || '/cad-review', r.ai_name
        from review_comment_replies r join review_comments c on c.id = r.comment_id where ${t(sql`r.created_at`)}${who(sql`r.author_id`)}`,
    sql`select 'd:' || d.id || ':s', d.started_at, null::timestamptz, d.started_by, 'cad', 'Started Design Review', 'DR ' || d.seq, null, 1, '/robots/' || d.robot_id || '/cad-review', null
        from design_reviews d where ${t(sql`d.started_at`)}${who(sql`d.started_by`)}`,
    sql`select 'd:' || d.id || ':f', d.finished_at, null::timestamptz, d.finished_by, 'cad', 'Finished Design Review', 'DR ' || d.seq, null, 1, '/robots/' || d.robot_id || '/cad-review', null
        from design_reviews d where d.finished_at is not null and ${t(sql`d.finished_at`)}${who(sql`d.finished_by`)}`,
    sql`select 'v:' || v.id, v.created_at, null::timestamptz, v.member_id, 'cad', 'Robot version', v.name, v.note, 1, '/robots/' || v.robot_id || '/cad-review', null
        from robot_versions v where ${t(sql`v.created_at`)}${who(sql`v.member_id`)}`,
    sql`select 'a:' || k.step_id || ':' || k.member_id || ':' || k.done_at, k.done_at, null::timestamptz, k.member_id, 'assembly', 'Ticked step', st.title, null, 1,
          '/robots/' || coalesce(st.robot_id, s.robot_id) || '/assembly', null
        from assembly_ticks k join assembly_steps st on st.id = k.step_id left join systems s on s.id = st.system_id
        where ${t(sql`k.done_at`)}${who(sql`k.member_id`)}`,
    sql`select 'u:' || u.id, u.created_at, null::timestamptz, u.member_id, 'onshape', 'Update CAD', coalesce(s.name, 'Whole robot'), u.label, 1,
          '/robots/' || coalesce(s.robot_id, u.robot_id) || coalesce('/systems/' || s.id, '/cad-review'), null
        from cad_updates u left join systems s on s.id = u.system_id where ${t(sql`u.created_at`)}${who(sql`u.member_id`)}`,
    sql`select 'b:' || v.id, v.committed_at, null::timestamptz, v.committed_by, 'onshape', 'Update BOM', s.name, coalesce(v.name, 'V' || v.seq), 1, '/robots/' || s.robot_id || '/systems/' || s.id, null
        from system_versions v join systems s on s.id = v.system_id where v.committed_at is not null and ${t(sql`v.committed_at`)}${who(sql`v.committed_by`)}`,
    sql`select 'x:' || x.id, x.created_at, null::timestamptz, x.reported_by, 'issues', 'Reported broken', x.part_name, x.what, 1, '/robots/' || x.robot_id || '/issues', null
        from robot_issues x where ${t(sql`x.created_at`)}${who(sql`x.reported_by`)}`,
    sql`select 'x:' || x.id || ':f', x.fixed_at, null::timestamptz, x.fixed_by, 'issues', 'Fixed', x.part_name, x.fix, 1, '/robots/' || x.robot_id || '/issues', null
        from robot_issues x where x.fixed_at is not null and ${t(sql`x.fixed_at`)}${who(sql`x.fixed_by`)}`,
    sql`select 'x:' || x.id || ':c', x.closed_at, null::timestamptz, x.closed_by, 'issues', 'Closed issue', x.part_name, x.cause, 1, '/robots/' || x.robot_id || '/issues', null
        from robot_issues x where x.closed_at is not null and ${t(sql`x.closed_at`)}${who(sql`x.closed_by`)}`,
    sql`select 'l:' || l.id, l.created_at, null::timestamptz, l.created_by, 'stock', case when l.direction = 'in' then 'Borrowed from' else 'Lent to' end, l.team, l.note,
          (select count(*)::int from lend_items li where li.lend_id = l.id), '/inventory/lending', null
        from lends l where ${t(sql`l.created_at`)}${who(sql`l.created_by`)}`,
    sql`select 't:' || k.line_id || ':' || k.what, k.at, null::timestamptz, k.member_id, 'pit', 'Pit: ' || k.what, pl.name, null, 1, '/pit/' || pl.event_id, null
        from pit_ticks k join pit_lines pl on pl.id = k.line_id where ${t(sql`k.at`)}${who(sql`k.member_id`)}`,
    sql`select 's:' || st.code, st.printed_at, null::timestamptz, st.printed_by, 'fab', 'Printed sticker', st.name, case when st.copies > 1 then st.copies || ' copies' end, 1, '/s/' || st.code, null
        from stickers st where st.printed_at is not null and ${t(sql`st.printed_at`)}${who(sql`st.printed_by`)}`,
    sql`select 'z:' || z.id, z.deleted_at, null::timestamptz, z.deleted_by, 'deletes', 'Deleted ' || z.kind, z.label, null, 1, '/settings', null
        from deleted_records z where ${t(sql`z.deleted_at`)}${who(sql`z.deleted_by`)}`,
    sql`select 'g:' || g.id, g.created_at, null::timestamptz, g.member_id, 'claude', coalesce(g.ai_name, 'Claude') || ': ' || g.tool, g.summary, g.source::text, 1, '/ai-logs', g.ai_name
        from ai_logs g where ${t(sql`g.created_at`)}${who(sql`g.member_id`)}`,
    sql`select 'n:' || n.id, n.at, null::timestamptz, n.member_id, 'admin', n.action, n.target, n.detail, 1, null, null
        from admin_log n where ${t(sql`n.at`)}${who(sql`n.member_id`)}`,
    sql`select 'o:' || o.id, o.started_at, null::timestamptz, o.member_id, 'app', 'Opened the app', o.path, o.device, 1, o.path, null
        from member_visits o where o.opened and ${t(sql`o.started_at`)}${who(sql`o.member_id`)}`,
  ];
}

type Raw = { key: string; at: string | Date; started_at: string | Date | null; member_id: string | null; area: Area; what: string; subject: string | null; detail: string | null; count: number; link: string | null; ai: string | null };

export async function loadActivity(q: ActivityQuery): Promise<ActivityRow[]> {
  const limit = Math.min(q.limit ?? 300, 1000);
  const all = sql.join(sources(q), sql` union all `);
  const { rows } = await db.execute<Raw>(sql`select * from (${all}) a ${q.area ? sql`where a.area = ${q.area}` : sql``} order by a.at desc limit ${limit}`);
  return rows.map((r) => ({
    key: r.key,
    at: new Date(r.at),
    startedAt: r.started_at ? new Date(r.started_at) : null,
    memberId: r.member_id,
    area: r.area,
    what: r.what,
    subject: r.subject,
    detail: r.detail,
    count: Number(r.count) || 1,
    link: r.link,
    ai: r.ai,
  }));
}

// One member's pages on a day, oldest first: what they went through.
export type Visit = { id: string; path: string; device: string; opened: boolean; startedAt: Date; lastAt: Date };
export async function loadVisits(memberId: string, from: Date, to: Date): Promise<Visit[]> {
  const { rows } = await db.execute<{ id: string; path: string; device: string; opened: boolean; started_at: string | Date; last_at: string | Date }>(
    sql`select id, path, device, opened, started_at, last_at from member_visits where member_id = ${memberId} and started_at >= ${from} and started_at < ${to} order by started_at limit 2000`,
  );
  return rows.map((r) => ({ id: r.id, path: r.path, device: r.device, opened: r.opened, startedAt: new Date(r.started_at), lastAt: new Date(r.last_at) }));
}

// The side column: what the app itself saw in the window.
export type Side = {
  errors: { at: Date; message: string; path: string | null }[];
  onshape: { memberId: string; flow: string; calls: number }[];
  services: { service: string; calls: number }[];
  pushes: number;
  activeMembers: { memberId: string; first: Date; last: Date; pages: number }[];
};
export async function loadSide(from: Date, to: Date, memberId?: string | null): Promise<Side> {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const who = memberId ? sql` and member_id = ${memberId}` : sql``;
  const [errors, onshape, services, pushes, active] = await Promise.all([
    db.execute<{ at: string | Date; message: string; path: string | null }>(sql`select at, message, path from app_errors where at >= ${from} and at < ${to} order by at desc limit 30`),
    db.execute<{ member_id: string; flow: string; calls: number }>(
      sql`select member_id, flow, sum(calls)::int as calls from onshape_usage_by where day >= ${day(from)} and day <= ${day(new Date(to.getTime() - 1))}${who} group by member_id, flow order by calls desc limit 60`,
    ),
    db.execute<{ service: string; calls: number }>(sql`select service, sum(calls)::int as calls from api_usage where day >= ${day(from)} and day <= ${day(new Date(to.getTime() - 1))} group by service order by calls desc`),
    db.execute<{ n: number }>(sql`select count(*)::int as n from push_sent where sent_at >= ${from} and sent_at < ${to}`),
    db.execute<{ member_id: string; first: string | Date; last: string | Date; pages: number }>(
      sql`select member_id, min(started_at) as first, max(last_at) as last, count(*)::int as pages from member_visits where started_at >= ${from} and started_at < ${to}${who} group by member_id order by max(last_at) desc`,
    ),
  ]);
  return {
    errors: errors.rows.map((e) => ({ at: new Date(e.at), message: e.message, path: e.path })),
    onshape: onshape.rows.map((o) => ({ memberId: o.member_id, flow: o.flow, calls: Number(o.calls) })),
    services: services.rows.map((s) => ({ service: s.service, calls: Number(s.calls) })),
    pushes: Number(pushes.rows[0]?.n ?? 0),
    activeMembers: active.rows.map((a) => ({ memberId: a.member_id, first: new Date(a.first), last: new Date(a.last), pages: Number(a.pages) })),
  };
}

// Visits older than 30 days go (Harel, 2026-12-31); keep-alive runs it daily.
export async function pruneVisits(): Promise<number> {
  const { rowCount } = await db.execute(sql`delete from member_visits where started_at < now() - interval '30 days'`);
  return rowCount ?? 0;
}
