// Robot issues (plan/robot-issues.md, Harel 2026-12-24): what broke on the robot, or should change on
// it, as a job with an owner. Open → On it → Fixed (the robot works) → Closed (we know why). Pure
// rules and lists, for the server and the browser; the writes are in issues.ts.

import { shownPhase } from "@/config/robotKinds";
import type { Mode } from "@/components/shell/mode";

// Only a robot that's playing has issues (Harel, 2026-12-24): before that nothing broke on it in a
// match or practice, and its parts' own statuses say what's left to make.
export const hasIssues = (robot: { kind: string | null | undefined; phase: string | null | undefined }) => shownPhase(robot) === "playing";
export const NOT_PLAYING = "Issues are for a robot in the Playing phase.";

export const ISSUE_STATES = ["open", "on_it", "fixed", "closed"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];
export const STATE_LABEL: Record<IssueState, string> = { open: "Broken", on_it: "On it", fixed: "Fixed, cause missing", closed: "Closed" };

export const ABOUTS = ["part", "system", "wiring", "robot"] as const;
export type IssueAbout = (typeof ABOUTS)[number];
export const KINDS = ["broke", "change"] as const;
export type IssueKind = (typeof KINDS)[number];
// Something to change isn't broken: it reads "To change" until someone takes it.
export const stateLabel = (i: { state: IssueState; kind: IssueKind }) => (i.kind === "change" && i.state === "open" ? "To change" : i.kind === "change" && i.state === "fixed" ? "Changed" : STATE_LABEL[i.state]);

export const DURING = [
  { key: "match", label: "Match" },
  { key: "practice", label: "Practice" },
  { key: "pit", label: "In the pit" },
] as const;
export type During = (typeof DURING)[number]["key"];

export const FIXES = ["spare", "shelf", "make", "repair"] as const;
export type FixKind = (typeof FIXES)[number];

// Copies counted into the robot in a broken one's place: of which spare (or new copy), and how many.
export type Taken = { partId: string; count: number };

export const CAUSES = [
  { key: "weak", label: "Too weak" },
  { key: "material", label: "Material or print" },
  { key: "assembly", label: "Assembly, screw or glue" },
  { key: "wear", label: "Wear" },
  { key: "hit", label: "Hit" },
  { key: "unknown", label: "Not known" },
] as const;
export type CauseKind = (typeof CAUSES)[number]["key"];
export const causeLabel = (k: CauseKind | null) => CAUSES.find((c) => c.key === k)?.label ?? null;

export const CHANGES = [
  { key: "stronger", label: "Make it stronger" },
  { key: "other", label: "Something else" },
  { key: "nothing", label: "Nothing" },
] as const;
export type ChangeKind = (typeof CHANGES)[number]["key"];
export const changeLabel = (k: ChangeKind | null) => CHANGES.find((c) => c.key === k)?.label ?? null;

export const MAX_PHOTOS = 4;
export const MAX_TEXT = 1000;
export const ISSUE_PHOTO = /^issues\/photos\/[0-9a-f-]{36}\.jpg$/;

// ---------- Who ----------

export type IssueWho = { mode: Mode; memberId: string; isMentor: boolean };

// Any member with a team opens an issue, takes or gives it, and marks it Fixed.
export const canWorkIssue = (who: Pick<IssueWho, "mode">) => who.mode !== "none";
// The CAD Team, mentors and admins say why it broke (closing) and reopen a closed one.
export const canCloseIssue = (who: Pick<IssueWho, "mode" | "isMentor">) => who.mode === "edit" || who.mode === "cad" || who.isMentor;
// Its reporter while nobody has it yet, or an admin.
export const canDeleteIssue = (who: IssueWho, issue: { state: IssueState; reportedBy: string | null }) =>
  who.mode === "edit" || (canWorkIssue(who) && issue.state === "open" && issue.reportedBy === who.memberId);

// ---------- What goes in its place ----------

// What there is to put in a broken part's place. `wrongSpares`: finished ones of another version, which
// don't fit the robot's part. `shelf`: null = not a bought part on the shelf.
// `makeDenied`: why a new one can't be released now.
export type InPlace = { bought: boolean; spares: number; wrongSpares?: number; shelf: number | null; makeDenied: string | null };
export type FixOption = { key: FixKind; ok: boolean };

// The choices for `n` broken copies, in the order they're offered: one that hasn't enough stays
// listed (its count says why) but can't be picked.
export function fixOptions(p: InPlace, n: number): FixOption[] {
  return [
    { key: "spare", ok: p.spares >= n },
    ...(p.shelf === null ? [] : [{ key: "shelf" as const, ok: p.shelf >= n }]),
    { key: "make", ok: !p.makeDenied },
    { key: "repair", ok: true },
  ];
}

// The one picked before the member touches it: what's ready first, then a new one.
export function bestFix(p: InPlace, n: number): FixKind | null {
  const best = fixOptions(p, n).find((o) => o.ok && o.key !== "repair");
  return best?.key ?? null;
}

// ---------- Broke before ----------

export type PartIdent = { partId: string | null; partKey: string | null; partCode: string | null };

// The same part, on either robot: the same row, the same CAD part (a branch keeps its ids), or the
// same code without its letter (the part was made again in Onshape).
export const samePart = (a: PartIdent, b: PartIdent) =>
  (!!a.partId && a.partId === b.partId) || (!!a.partKey && a.partKey === b.partKey) || (!!a.partCode && a.partCode === b.partCode);

export type BrokeRow = PartIdent & { id: string; kind: IssueKind };
export const brokeBefore = <T extends BrokeRow>(part: PartIdent, rows: readonly T[], exceptId?: string): T[] =>
  rows.filter((r) => r.kind === "broke" && r.id !== exceptId && samePart(part, r));

// Issues put together by the part they're about (each row joins the first group holding a same part).
export function groupByPart<T extends BrokeRow>(rows: readonly T[]): T[][] {
  const groups: T[][] = [];
  for (const r of rows) {
    const g = groups.find((g) => g.some((x) => samePart(x, r)));
    if (g) g.push(r);
    else groups.push([r]);
  }
  return groups;
}

// ---------- Closing ----------

export type Closing = { causeKind: CauseKind | null; cause: string; change: ChangeKind; lesson: string };

// Why an issue can't be closed with these answers, or null. A breakage names its cause (Not known
// is an answer); anything but Make it stronger says it in words.
export function closeProblem(kind: IssueKind, c: Closing): string | null {
  if (kind === "broke" && !c.causeKind) return "Pick why it broke. Not known is fine too.";
  if (c.change === "other" && !c.lesson.trim()) return "Write what we change.";
  if (c.change === "nothing" && !c.lesson.trim()) return "Write why nothing changes.";
  return null;
}

// ---------- Lessons ----------

export type LessonRow = BrokeRow & {
  systemName: string | null;
  partName: string | null;
  about: IssueAbout;
  state: IssueState;
  what: string;
  causeKind: CauseKind | null;
  cause: string | null;
  change: ChangeKind | null;
  lesson: string | null;
};
export type Lesson<T extends LessonRow> = { name: string | null; about: IssueAbout; systemName: string | null; times: number; issues: T[] };
export type LessonSystem<T extends LessonRow> = { system: string | null; lessons: Lesson<T>[] };

// The season's closed issues, by system, the parts that broke most first. `times` counts every
// breakage of the part, closed or not. Issues not about one part each stand alone.
export function lessonsOf<T extends LessonRow>(rows: readonly T[]): LessonSystem<T>[] {
  const lessons: Lesson<T>[] = [];
  const about = (r: T) => r.about === "part";
  for (const g of groupByPart(rows.filter(about))) {
    const closed = g.filter((r) => r.state === "closed");
    if (closed.length) lessons.push({ name: closed[0].partName, about: "part", systemName: closed[0].systemName, times: g.filter((r) => r.kind === "broke").length, issues: closed });
  }
  for (const r of rows) if (!about(r) && r.state === "closed") lessons.push({ name: null, about: r.about, systemName: r.systemName, times: r.kind === "broke" ? 1 : 0, issues: [r] });
  const systems = new Map<string | null, Lesson<T>[]>();
  for (const l of lessons) systems.set(l.systemName, [...(systems.get(l.systemName) ?? []), l]);
  return [...systems]
    .map(([system, list]) => ({ system, lessons: list.sort((a, b) => b.times - a.times || (a.name ?? "").localeCompare(b.name ?? "")) }))
    .sort((a, b) => (a.system === null ? 1 : 0) - (b.system === null ? 1 : 0) || (a.system ?? "").localeCompare(b.system ?? "", undefined, { numeric: true }));
}

export const ABOUT_LABEL: Record<IssueAbout, string> = { part: "Part", system: "Whole system", wiring: "Wiring", robot: "Whole robot" };

// The Lessons list as text for a debrief: English, like the notes it goes with.
export function lessonsText(systems: LessonSystem<LessonRow>[]): string {
  return systems
    .map(({ system, lessons }) =>
      [
        system ?? "Robot",
        ...lessons.flatMap((l) => [
          `- ${l.name ?? ABOUT_LABEL[l.about]}${l.times > 1 ? ` (broke ${l.times} times)` : ""}`,
          ...l.issues.map((i) => {
            const why = [causeLabel(i.causeKind), i.cause?.trim()].filter(Boolean).join(": ");
            const now = [i.change === "stronger" ? changeLabel(i.change) : null, i.lesson?.trim()].filter(Boolean).join(": ");
            return `  ${[i.what.trim(), why && `Why: ${why}`, now && `Now: ${now}`].filter(Boolean).join(". ")}`;
          }),
        ]),
      ].join("\n"),
    )
    .join("\n\n");
}
