import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { effectiveMode } from "@/components/shell/mode";
import { db, schema } from "@/db";
import { loadCadPair } from "@/lib/data/cadPair";
import { listComments, loadSystemReview } from "@/lib/data/cadReview";
import { partKey } from "@/lib/model/assembly";
import { cleanView } from "@/components/viewer/viewState";
import { addComment, addReply, canApprove, canTick, cleanPin, CommentError, deleteComment, deleteReply, editComment, editReply, MAX_BODY, setCommentStatus } from "@/lib/reviews/comments";
import { aiAuthor, MAX_AI_BODY } from "@/lib/reviews/claude";
import { partPoints } from "@/lib/reviews/partPoint";
import type { Member } from "@/lib/auth";
import { allowedStatuses, isActive, needsNote } from "@/lib/reviews/status";
import { anchorKindName } from "@/lib/reviews/anchor";
import { finishDesignReview, listDesignReviews, openDesignReview, reviewName, setCommentReview, startDesignReview } from "@/lib/reviews/designReviews";
import { read, uuid, write, ToolError, type Planned } from "../registry";
import { systemScope } from "@/lib/data/robotScope";

const { reviewComments, systems } = schema;

// CAD Review comments (plan/design-review.md): read them as text, add one, set their status.

const asTool = async <T,>(fn: () => Promise<T>) => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof CommentError) throw new ToolError(err.message);
    throw err;
  }
};

read(
  "list_review_comments",
  "member",
  "A system's CAD Review comments, or with robot_id every one of a robot (its own and its systems'; no version tree then). written_by_ai: Claude's or another AI's, and asked_by, the member whose session wrote it (snip: a picture cut from the 3D view with lines drawn on it): status (open; on_it = someone is working on it; to_check = waiting for a mentor to check; done = a mentor approved it), text, the part it's about, who wrote it and when, the version it is on, robot (Robot A or Robot B, once a season has both in 3D), its replies (a thread like Onshape's; a mentor sending it back writes why there), its pin (x, y, z in assembly mm: the point in the 3D view it was written about), linked_to (the face, edge or point of its part it's about, when one was picked), for (the member it was given to), fixed_in (the CAD version it was fixed in; V12 + is after V12, not a version yet), design_review (the Design Review it belongs to; design_review_id filters to one) and view (the 3D view it was written in: camera, hidden / isolated parts, section, edges on or off), and the version tree (Onshape versions, newest first, which ones the BOM was updated to, and the comment ids added and set To check or Done at each).",
  z.object({ system_id: uuid.optional(), robot_id: uuid.optional(), state: z.enum(["open", "on_it", "to_check", "done"]).optional(), design_review_id: uuid.optional() }),
  async ({ system_id, robot_id, state, design_review_id }) => {
    if (!system_id === !robot_id) throw new ToolError("Give system_id, or robot_id for a whole robot.");
    const review = system_id ? await loadSystemReview(system_id) : { comments: await listComments({ robotId: robot_id! }), tree: [] };
    if (!review) throw new ToolError("Unknown system.");
    // Which robot, once the season's Robot A was uploaded (Harel, 2026-12-29).
    const of = robot_id ?? (await db.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, system_id!)))[0]?.robotId;
    const robot = of ? (await loadCadPair(of, null))?.label : undefined;
    return {
      comments: review.comments
        .filter((c) => (!state || c.state === state) && (!design_review_id || c.designReview?.id === design_review_id))
        .map((c) => ({ id: c.id, ...(robot ? { robot } : {}), state: c.state, text: c.body, part: c.partName, ...(system_id ? {} : { system: c.systemName }), by: c.author, ...(c.ai ? { written_by_ai: true, asked_by: c.ai.askedBy } : {}), at: c.createdAt, on_it_by: c.onItBy, to_check_by: c.doneBy, done_by: c.approvedBy, version: c.version?.name ?? null, edited: c.editedAt, replies: c.replies.map((r) => ({ id: r.id, text: r.body, by: r.author, ...(r.ai ? { written_by_ai: true, asked_by: r.ai.askedBy } : {}), at: r.createdAt, edited: r.editedAt })), snip: c.snip ? { picture: c.snip.url, lines: c.snip.strokes.length, changed_by: (c.snip.changed ?? []).map((x) => x.name) } : null, pin: c.pin, for: c.assignedTo, fixed_in: c.fixedIn?.name ?? null, design_review: c.designReview ? { id: c.designReview.id, name: c.designReview.name, robot_version: c.designReview.version } : null, linked_to: c.anchor ? { what: anchorKindName(c.anchor).toLowerCase(), part: c.partName, at_mm: c.anchor.at } : null, view: c.view })),
      versions: review.tree.map((n) => ({ name: n.name, at: n.at, bom: n.bom.map((b) => b.label), bom_current: n.bom.some((b) => b.current), added: n.added, checked: n.done })),
    };
  },
);

// Claude comments like a member does (Harel, 2026-12-29): a design review's findings, a Slack talk
// summed up. What it writes shows as Claude's; `as_member` is for a member's own words.
const HOW = "It shows as written by Claude, with the member whose session it is as who asked. as_member: true only when the member dictated the words: then it's posted as theirs. **bold**, \"- \" bullets and web addresses show as such. Write short and plain, for students: one matter per comment, what's wrong, where, and what to do; a summary of a talk says what was decided and what is still open, with a link to it. Everyone on the team reads it: nothing from a private talk unless the member asked for that.";
const asMember = z.boolean().optional();
const commentText = z.string().trim().min(1).max(MAX_AI_BODY);
const pinPoint = z.tuple([z.number(), z.number(), z.number()]);
const oneComment = z.object({
  system_id: uuid.optional().describe("Left out: on the whole robot."),
  part_id: uuid.optional().describe("The part it's about, from find_parts."),
  text: commentText,
  pin: pinPoint.optional().describe("The point it's about, assembly mm. Left out with a part: the part's middle."),
  view: z.record(z.string(), z.unknown()).optional(),
  for_member: z.string().trim().min(1).max(100).optional().describe("The name of the member it's for, who is notified. Left out: nobody in particular."),
});

async function planComments(member: Member, robotId: string | undefined, list: z.infer<typeof oneComment>[], aiName: string | null): Promise<Planned> {
  const systemIds = [...new Set(list.flatMap((c) => c.system_id ?? []))];
  const partIds = [...new Set(list.flatMap((c) => c.part_id ?? []))];
  const [rows, partRows, people] = await Promise.all([
    systemIds.length ? db.select({ id: systems.id, name: systems.name, robotId: systems.robotId }).from(systems).where(inArray(systems.id, systemIds)) : [],
    partIds.length ? db.select().from(schema.parts).where(inArray(schema.parts.id, partIds)) : [],
    list.some((c) => c.for_member) ? db.select({ id: schema.members.id, name: schema.members.name }).from(schema.members) : [],
  ]);
  // A whole name, or a part of it that only one member has.
  const personOf = (said: string) => {
    const like = people.filter((m) => m.name.toLowerCase().includes(said.toLowerCase()));
    const hit = like.find((m) => m.name.toLowerCase() === said.toLowerCase()) ?? (like.length === 1 ? like[0] : null);
    if (!hit) throw new ToolError(like.length ? `"${said}" is more than one member: ${like.map((m) => m.name).join(", ")}.` : `No member is called "${said}".`);
    return hit;
  };
  const robot = robotId ?? rows[0]?.robotId;
  const [r] = robot ? await db.select({ name: schema.robots.name }).from(schema.robots).where(eq(schema.robots.id, robot)) : [];
  if (!robot || !r) throw new ToolError(systemIds.length ? "Unknown system." : "Give system_id, or robot_id for a comment on the whole robot.");
  if (rows.length < systemIds.length || rows.some((x) => x.robotId !== robot)) throw new ToolError("A system isn't on that robot.");
  // "Robot B · Intake" on Robot A / Robot B (Harel, 2026-12-16): they share the CAD as branches.
  const where = new Map(await Promise.all(rows.map(async (x) => [x.id, (await systemScope(x.id)) ?? x.name] as const)));
  const planned = list.map((c, i) => {
    const at = list.length > 1 ? `Comment ${i + 1}: ` : "";
    if (!aiName && c.text.length > MAX_BODY) throw new ToolError(`${at}a member's comment holds ${MAX_BODY} characters.`);
    let part: { key: string; name: string } | null = null;
    if (c.part_id) {
      const p = partRows.find((x) => x.id === c.part_id);
      if (!p || p.systemId !== c.system_id) throw new ToolError(`${at}that part isn't in this system.`);
      if (!p.sourceDid || !p.sourceEid || !p.onshapePartId) throw new ToolError(`${at}that part isn't placed in the 3D model; leave part_id out.`);
      part = { key: partKey(p.sourceDid, p.sourceEid, p.onshapePartId), name: p.displayName ?? p.onshapeName ?? "Unnamed part" };
    }
    if (c.pin && !cleanPin(c.pin)) throw new ToolError(`${at}pin: three numbers in mm, within 100 m.`);
    if (c.view && !cleanView(c.view)) throw new ToolError(`${at}view: not a 3D view (use one list_review_comments gave).`);
    return { ...c, part, who: c.for_member ? personOf(c.for_member) : null, place: c.system_id ? where.get(c.system_id)! : r.name };
  });
  const places = [...new Set(planned.map((c) => c.place))];
  return {
    count: planned.length,
    summary: planned.length === 1 ? `Commented on ${places[0]}` : `Wrote ${planned.length} comments on ${places.length === 1 ? places[0] : r.name}`,
    preview: { as: aiName ? aiAuthor(aiName).name : member.name, comments: planned.map((c) => ({ system: c.place, part: c.part?.name ?? null, text: c.text, pin: c.pin ?? null, view: c.view ? "saved" : null, ...(c.who && { for: c.who.name }) })) },
    inSteps: { batchId: null },
    apply: () =>
      asTool(async () => {
        const keys = planned.flatMap((c) => (c.part && !c.pin ? [c.part.key] : []));
        // A comment without its 3D tag is still a comment.
        const points = await partPoints(robot, keys).catch((err) => (console.error("No 3D points for comments", err), new Map<string, [number, number, number]>()));
        const ids: string[] = [];
        for (const c of planned)
          ids.push((await addComment(member, { robotId: robot, systemId: c.system_id ?? null, body: c.text, partKey: c.part?.key, partName: c.part?.name, pin: c.pin ?? (c.part && points.get(c.part.key)), view: c.view, aiName, assignedTo: c.who?.id })).id);
        return { ids };
      }),
  };
}

write(
  "add_review_comment",
  { cap: "member", destructive: false },
  `Add a comment on the CAD page: on a system, optionally about one of its parts, or with robot_id alone on the whole robot. While a Design Review is open there, it joins it. ${HOW} Anyone on the team may.`,
  oneComment.extend({ robot_id: uuid.optional(), as_member: asMember }),
  async ({ robot_id, as_member, ...c }, { member, aiName }) => planComments(member, robot_id, [c], as_member ? null : (aiName ?? "Claude")),
);

write(
  "add_review_comments",
  { cap: "member", destructive: false },
  `Add several comments on one robot at once, with one preview: a design review's findings, or a talk's decisions by system. Read list_review_comments (robot_id) first and leave out what is already there. ${HOW} Anyone on the team may.`,
  z.object({ robot_id: uuid, comments: z.array(oneComment).min(1).max(40) }),
  async ({ robot_id, comments }, { member, aiName }) => planComments(member, robot_id, comments, aiName ?? "Claude"),
);

write(
  "edit_review_comment",
  { cap: "member", destructive: true },
  "Change the text of a comment or a reply an AI wrote in this member's sessions (written_by_ai in list_review_comments), or delete it (delete: true; a comment only while it's open, and its replies go with it). People's own comments are changed in the app.",
  z.object({ comment_id: uuid.optional(), reply_id: uuid.optional(), text: commentText.optional(), delete: z.literal(true).optional() }),
  async ({ comment_id, reply_id, text, delete: remove }, { member }) => {
    if (!comment_id === !reply_id) throw new ToolError("Give comment_id or reply_id.");
    if (!text === !remove) throw new ToolError("Give the new text, or delete: true.");
    const table = comment_id ? reviewComments : schema.reviewCommentReplies;
    const id = (comment_id ?? reply_id)!;
    const [c] = await db.select({ body: table.body, authorId: table.authorId, aiName: table.aiName }).from(table).where(eq(table.id, id));
    if (!c) throw new ToolError("Unknown comment.");
    if (!c.aiName || c.authorId !== member.id) throw new ToolError("Only a comment an AI wrote in this member's own sessions.");
    const what = comment_id ? "comment" : "reply";
    return {
      count: 1,
      summary: `${remove ? "Deleted" : "Changed"} Claude's ${what}`,
      state: c.body,
      preview: { was: c.body, ...(remove ? { deleted: true } : { now: text }) },
      apply: () =>
        asTool(async () => {
          if (remove) await (comment_id ? deleteComment : deleteReply)(member, id);
          else await (comment_id ? editComment : editReply)(member, id, text!);
          return { id };
        }),
    };
  },
);

write(
  "set_review_comment_status",
  { cap: "member", destructive: true },
  "Set the status of CAD Review comments of a system: open, on_it (someone is working on it), to_check (ready for a mentor) or done (approved). The CAD Team, mentors and each comment's author move it between open, on_it and to_check; only mentors (or an admin in Edit mode) set done or take a done one back. A mentor sending a to_check one back to open or on_it gives a note (why it isn't done). fixed_in: the CAD version it was fixed in, by its name, with to_check or done; left out, it's the newest version known (\"V12 +\": after V12).",
  z.object({ system_id: uuid, comment_ids: z.array(uuid).min(1).max(100), status: z.enum(["open", "on_it", "to_check", "done"]), note: z.string().trim().max(2000).optional(), fixed_in: z.string().trim().min(1).max(200).optional() }),
  async ({ system_id, comment_ids, status, note, fixed_in }, { member }) => {
    const mode = effectiveMode(member);
    const rows = await db
      .select({ id: reviewComments.id, body: reviewComments.body, state: reviewComments.state, authorId: reviewComments.authorId })
      .from(reviewComments)
      .where(and(eq(reviewComments.systemId, system_id), inArray(reviewComments.id, comment_ids)));
    const who = (r: (typeof rows)[number]) => ({ team: canTick(mode, member), approver: canApprove(mode, member), author: r.authorId === member.id });
    const ok = rows.filter((r) => r.state !== status && allowedStatuses(r.state, who(r)).includes(status));
    if (!ok.length) throw new ToolError(rows.length ? "None of those comments can be set to that status by you." : "None of those comments are in this system.");
    if (!note && ok.some((r) => needsNote(r.state, status, { mentor: member.isMentor }))) throw new ToolError("Sending a to_check comment back needs a note: why it isn't done yet.");
    return {
      count: ok.length,
      summary: `Set ${ok.length} CAD Review ${ok.length === 1 ? "comment" : "comments"} to ${status}`,
      preview: ok.map((r) => ({ id: r.id, text: r.body, from: r.state, to: status })),
      apply: () =>
        asTool(async () => {
          for (const r of ok) await setCommentStatus(member, mode, r.id, status, note ?? "", fixed_in ? { id: null, name: fixed_in } : null);
          return { set: ok.length, still_to_act_on: (await listComments(system_id)).filter((c) => isActive(c.state)).length };
        }),
    };
  },
);

write(
  "reply_to_review_comment",
  { cap: "member", destructive: false },
  `Reply in a CAD Review comment's thread (comment_id from list_review_comments). ${HOW} Anyone on the team may. part_key / part_name link a part (keys as list_review_comments gives them).`,
  z.object({ comment_id: uuid, text: commentText, as_member: asMember, part_key: z.string().max(300).optional(), part_name: z.string().max(200).optional() }),
  async ({ comment_id, text, part_key, part_name, as_member }, { member, aiName }) => {
    const [c] = await db.select({ body: reviewComments.body }).from(reviewComments).where(eq(reviewComments.id, comment_id));
    if (!c) throw new ToolError("Unknown comment.");
    return {
      count: 1,
      summary: "Replied to a CAD Review comment",
      preview: { comment: c.body, as: as_member ? member.name : aiAuthor(aiName ?? "Claude").name, reply: text, ...(part_key ? { part: part_name ?? part_key } : {}) },
      apply: () => asTool(async () => ({ id: (await addReply(member, comment_id, text, { partKey: part_key ?? null, partName: part_name ?? null, aiName: as_member ? null : (aiName ?? "Claude") })).id })),
    };
  },
);

read(
  "get_design_check",
  "member",
  "A robot's newest Design check (plan/design-check.md: run by the CAD Team on the CAD page, from the 3D model): when and by whom, the limits set, weight (total with its wiring, by system, the wiring alone, the heaviest parts, ones whose weight is a guess), frame perimeter / size / height and parts past the frame perimeter, overlapping parts (depth in mm, the usual kinds such as screws in tapped holes marked), and every other finding (not attached, holes that don't line up, hole sizes, screw length and thread, hard to reach, held by one screw, plates, printed parts) with its parts, plain-words text, level (warn / info), a point in assembly mm, and the AI write-up if one was made. Findings and overlaps marked fine are left out. robot_id from list_robots.",
  z.object({ robot_id: uuid, model: z.enum(["final", "basepart"]).optional() }),
  async ({ robot_id, model }) => {
    const { loadCheckData } = await import("@/lib/check/store");
    const { pairKey } = await import("@/lib/check/types");
    const data = await loadCheckData(robot_id, model ?? "final");
    if (!data) throw new ToolError("Unknown robot.");
    if (!data.latest) return { ran: false, note: "Nobody has run the design check on this robot's model yet (CAD page → Design check → Run the check)." };
    const r = data.latest.results;
    const fine = new Set(data.ignored);
    const names = new Map((await db.select({ id: systems.id, name: systems.name }).from(systems).where(eq(systems.robotId, robot_id))).map((s) => [s.id, s.name]));
    return {
      ran_at: data.latest.ranAt,
      ran_by: data.latest.ranBy,
      limits: data.limits,
      weight: {
        total_kg: (r.weight.totalG + (data.wiring?.totalG ?? 0)) / 1000, // the wires too
        wiring_kg: data.wiring ? data.wiring.totalG / 1000 : null,
        by_system: r.weight.bySystem.map((s) => ({ system: s.systemId ? (names.get(s.systemId) ?? s.systemId) : null, kg: s.g / 1000, budget_kg: s.systemId ? (data.limits.budgets?.[s.systemId] ?? null) : null })),
        heaviest: r.weight.parts.slice(0, 15).map((p) => ({ part: p.name, each_g: p.eachG, count: p.count, source: p.source })),
        guessed: r.weight.parts.filter((p) => p.source === "guess").map((p) => p.name),
      },
      size: r.envelope && { perimeter_mm: r.envelope.perimeterMm, length_mm: r.envelope.lengthMm, width_mm: r.envelope.widthMm, height_mm: r.envelope.heightMm, past_frame: r.envelope.out },
      overlaps: r.clashes.filter((c) => !fine.has(pairKey(c.a, c.b))).map((c) => ({ a: c.aName, b: c.bName, depth_mm: c.depthMm >= 0.1 ? c.depthMm : null /* not known */, places: c.copies, usual_kind: c.expected, side_by_side: !!c.flush, placed_twice: !!c.same, at_mm: c.at })),
      findings: (r.findings ?? []).filter((f) => !fine.has(f.id)).map((f) => ({ kind: f.kind, level: f.level, text: f.text, parts: f.names, places: f.copies, at_mm: f.at, likely_fix: r.ai?.fixes[f.id] ?? null })),
      ai_summary: r.ai?.summary ?? null,
    };
  },
);

// Design Reviews (plan/cad-design-review.md, Harel 2026-11-18).
read(
  "list_design_reviews",
  "member",
  "A robot's Design Reviews (DRs), newest first: name (DR 3), whether it's still open, the whole robot or which systems, its State text (what was being reviewed and where it was at), the robot version it started on and the one made when it finished (if any), who started / finished it and when, and its comments (id, system, status, text). Comments written while a DR is open on its systems (or the whole robot) join it. robot_id from list_robots.",
  z.object({ robot_id: uuid }),
  async ({ robot_id }) => {
    const [reviews, comments] = await Promise.all([listDesignReviews(robot_id), listComments({ robotId: robot_id })]);
    return reviews.map((d) => ({
      id: d.id,
      name: d.name,
      open: d.open,
      systems: d.wholeRobot ? "whole robot" : d.systems.map((x) => x.name),
      state: d.state,
      robot_version: d.version,
      finish_version: d.finishVersion,
      started_by: d.startedBy,
      started_at: d.startedAt,
      finished_by: d.finishedBy,
      finished_at: d.finishedAt,
      comments: comments.filter((c) => c.designReview?.id === d.id).map((c) => ({ id: c.id, system: c.systemName ?? "whole robot", status: c.state, text: c.body, part: c.partName })),
    }));
  },
);

const adminOnly = (member: { isAdmin: boolean }) => {
  if (!member.isAdmin) throw new ToolError("Only an admin starts or finishes a Design Review.");
};

write(
  "start_design_review",
  { cap: "manage", destructive: false },
  "Start a Design Review (DR) on a robot (admins only; one open per robot): the whole robot, or system_ids. state: what's being reviewed and where it's at. It's tagged with the robot's newest robot version (none is made). Comments written while it's open on its systems (or the whole robot) join it.",
  z.object({ robot_id: uuid, state: z.string().trim().min(1).max(2000), system_ids: z.array(uuid).min(1).max(50).optional() }),
  async ({ robot_id, state, system_ids }, { member }) => {
    adminOnly(member);
    const open = await openDesignReview(robot_id);
    if (open) throw new ToolError(`${reviewName(open.seq)} is already open on this robot: finish it first.`);
    return {
      count: 1,
      summary: "Started a Design Review",
      preview: { systems: system_ids?.length ? system_ids : "whole robot", state },
      apply: () => asTool(async () => ({ id: (await startDesignReview(member, robot_id, { wholeRobot: !system_ids?.length, systemIds: system_ids, state })).id })),
    };
  },
);

write(
  "finish_design_review",
  { cap: "manage", destructive: false },
  "Finish the robot's open Design Review (admins only). create_version: also make a robot version for it (named version_name, default R<next>), which keeps every system's 3D model as it is now (no Onshape calls).",
  z.object({ robot_id: uuid, create_version: z.boolean().optional(), version_name: z.string().trim().max(120).optional() }),
  async ({ robot_id, create_version, version_name }, { member }) => {
    adminOnly(member);
    const open = await openDesignReview(robot_id);
    if (!open) throw new ToolError("No Design Review is open on this robot.");
    return {
      count: 1,
      summary: `Finished ${reviewName(open.seq)}`,
      preview: { design_review: reviewName(open.seq), state: open.state, new_robot_version: create_version ? version_name || "R<next>" : null },
      apply: () => asTool(async () => ({ id: (await finishDesignReview(member, robot_id, { version: create_version ? (version_name ?? "") : null })).id })),
    };
  },
);

write(
  "set_comment_design_review",
  { cap: "member", destructive: false },
  "Put a CAD comment into one of its robot's Design Reviews (design_review_id from list_design_reviews), or take it out (null). Its author or an admin may.",
  z.object({ comment_id: uuid, design_review_id: uuid.nullable() }),
  async ({ comment_id, design_review_id }, { member }) => {
    const [c] = await db.select({ body: reviewComments.body, authorId: reviewComments.authorId }).from(reviewComments).where(eq(reviewComments.id, comment_id));
    if (!c) throw new ToolError("Unknown comment.");
    if (!member.isAdmin && c.authorId !== member.id) throw new ToolError("Only its author or an admin moves a comment into a Design Review.");
    return {
      count: 1,
      summary: design_review_id ? "Added a comment to a Design Review" : "Took a comment out of its Design Review",
      preview: { comment: c.body, design_review_id },
      apply: () => asTool(async () => ({ id: (await setCommentReview(member, comment_id, design_review_id)).robotId })),
    };
  },
);
