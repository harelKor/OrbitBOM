// What each notification says and where a tap goes (plan/web-push.md). Pure; every sentence is in
// config/hebrew.ts too, so a device in Hebrew mode gets it in Hebrew (lib/push/send.ts).
import { MACHINES, machineName } from "@/config/machines";
import type { MachineWork } from "@/lib/fab/machineWork";
import type { PushMessage } from "./send";

const several = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("{n}", String(n)));

// Parts that became Ready for QA on one robot: its dashboard's QA box. `systemId` when they are all
// one system's, told to its own members.
export function qaMessage(robotId: string, names: string[], systemId: string | null = null): PushMessage {
  return {
    title: "QA waiting",
    body: names.length === 1 ? `${names[0]} is ready for QA` : `${names.length} parts are ready for QA`,
    url: `/robots/${robotId}`,
    tag: `qa:${robotId}${systemId ? `:${systemId}` : ""}`,
  };
}

// A member's own part didn't pass: how many pieces and why. A tap opens the part.
export function failedMessage(part: { id: string; name: string; robotId: string; systemId: string | null }, failed: number, of: number, why: string): PushMessage {
  return {
    title: "Your part failed QA",
    body: `${part.name}: ${failed} of ${of} failed${why ? `: ${why}` : ""}`,
    url: part.systemId ? `/robots/${part.robotId}/systems/${part.systemId}#part-${part.id}` : `/robots/${part.robotId}`,
    tag: `failed:${part.id}`,
  };
}

// Parts in a batch the member is making changed in CAD after they were released (the red Changed
// tag): their own work on Shop Fab, where Update in Shop Fab is.
export function fabChangedMessage(robotId: string, names: string[]): PushMessage {
  return {
    title: "A part you're making changed",
    body: names.length === 1 ? `${names[0]} changed in CAD. Check it before you go on` : `${names.length} parts you're making changed in CAD`,
    url: `/robots/${robotId}/fab?mine=1`,
    tag: `changed:${robotId}`,
  };
}

// A Shop Fab machine inside a sentence: "6 parts for the laser".
const FOR_MACHINE: Record<string, string> = { laser: "the laser", "manual-mill": "the manual mill", bending: "bending", countersunk: "countersinking", lathe: "the lathe", cnc: "the CNC" };
const partsFor = (n: number, machine: string) => `${several(n, "1 part", "{n} parts")} for ${FOR_MACHINE[machine] ?? machineName(machine)}`;

// Batches someone else gave a member, on one robot (Harel, 2026-12-31): Shop Fab's Work, the batch open
// when it is one. `parts`: still to make there.
export function batchMessage(robotId: string, batches: { id: string; machine: string; parts: number }[]): PushMessage {
  const one = batches.length === 1 ? batches[0] : null;
  return {
    title: one ? "You got a batch" : `You got ${batches.length} batches`,
    body: batches.map((b) => partsFor(b.parts, b.machine)).join("\n"),
    url: `/robots/${robotId}/fab?${one ? `batch=${one.id}` : "mine=1"}`,
    tag: `batch:${batches.map((b) => b.id).sort()[0]}`,
  };
}

// The evening's parts waiting at a member's machines (Harel, 2026-12-31), a line per machine: Shop Fab's
// Work on the robot with the most. The robots are named only when there are several.
export function machinesMessage(work: (MachineWork & { robot: string })[]): PushMessage {
  const total = new Map<string, number>();
  for (const w of work) total.set(w.robotId, (total.get(w.robotId) ?? 0) + w.parts);
  const place = (w: MachineWork) => MACHINES.findIndex((m) => m.id === w.machine);
  const lines = [...work].sort((a, b) => total.get(b.robotId)! - total.get(a.robotId)! || a.robotId.localeCompare(b.robotId) || place(a) - place(b));
  return {
    title: "Parts for your machines",
    body: lines.map((w) => `${total.size > 1 ? `${w.robot}: ` : ""}${partsFor(w.parts, w.machine)}`).join("\n"),
    url: `/robots/${lines[0].robotId}/fab?mine=1`,
    tag: "machines",
  };
}

// Bought parts just released: the Orders page's Released list. One tag, so a day of releases is
// one notification on the device, the newest.
export function orderMessage(names: string[]): PushMessage {
  return {
    title: "Parts to order",
    body: names.length === 1 ? `${names[0]} was released to order` : `${names.length} parts were released to order`,
    url: "/cots/released",
    tag: "order",
  };
}

// Orders still not here after their delivery date, once a day: the Order List.
export function lateMessage(names: string[]): PushMessage {
  return {
    title: "Orders late",
    body: names.length === 1 ? `${names[0]} is past its delivery date` : `${names.length} parts are past their delivery date`,
    url: "/cots/order-list",
    tag: "late",
  };
}

// A system's ordered parts arrived: the system's page.
export function arrivedMessage(robotId: string, systemId: string, systemName: string, names: string[]): PushMessage {
  return {
    title: "Parts arrived",
    body: names.length === 1 ? `${names[0]} arrived for ${systemName}` : `${names.length} parts arrived for ${systemName}`,
    url: `/robots/${robotId}/systems/${systemId}`,
    tag: `arrived:${systemId}`,
  };
}

// CAD comments set To check, for mentors: the robot's CAD page, isolated to the system when they
// are all on one.
export function commentsMessage(robotId: string, systemId: string | null, place: string, n: number): PushMessage {
  return {
    title: "Comments to approve",
    body: several(n, `A comment on ${place} is waiting for approval`, `{n} comments on ${place} are waiting for approval`),
    url: `/robots/${robotId}/cad-review${systemId ? `?system=${systemId}` : ""}`,
    tag: `comments:${robotId}`,
  };
}

// A CAD comment given to this member: its own words, as they say what to do.
export function commentGivenMessage(c: { id: string; robotId: string; systemId: string | null; body: string }, place: string): PushMessage {
  const words = c.body.trim().replace(/\s+/g, " ");
  return {
    title: "A comment for you",
    body: `${place}: ${words.length > 120 ? `${words.slice(0, 119)}…` : words}`,
    url: `/robots/${c.robotId}/cad-review${c.systemId ? `?system=${c.systemId}` : ""}`,
    tag: `comment:${c.id}`,
  };
}

// A lend past its return date with items not back: Lent items.
export function lendMessage(lend: { id: string; team: string; direction: string }, daysLate: number): PushMessage {
  const team = lend.team.trim() || "?";
  return {
    title: "Lend overdue",
    body:
      lend.direction === "in"
        ? several(daysLate, `Parts borrowed from ${team} were due back yesterday`, `Parts borrowed from ${team} were due back {n} days ago`)
        : several(daysLate, `${team} was due to return our parts yesterday`, `${team} was due to return our parts {n} days ago`),
    url: "/inventory/lending",
    tag: `lend:${lend.id}`,
  };
}

// A robot issue (plan/robot-issues.md): a job given to its new owner, or something new on a member's
// system. A tap opens the issue.
export function issueMessage(issue: { id: string; robotId: string; kind: "broke" | "change" }, why: "new" | "given" | "spare", place: string): PushMessage {
  if (why === "spare") return { title: "The new part is ready", body: `${place} can go in the robot`, url: `/robots/${issue.robotId}/issues?open=${issue.id}`, tag: `issue:${issue.id}` };
  return {
    title: why === "given" ? "A job for you" : issue.kind === "broke" ? "Something broke" : "Something to change",
    body: why === "given" ? `${place} is your job now` : issue.kind === "broke" ? `${place} broke` : `${place} needs a change`,
    url: `/robots/${issue.robotId}/issues?open=${issue.id}`,
    tag: `issue:${issue.id}`,
  };
}

// The team's Onshape year passed a warning line: Profile shows the count and the forecast.
export function onshapeMessage(percent: number, left: number): PushMessage {
  return {
    title: "Onshape year running low",
    body: `The team has used ${percent}% of the year's Onshape calls (${left} left)`,
    url: "/profile",
    tag: "onshape",
  };
}

// Someone new signed in and waits for an admin: the Members page. One tag, so a whole team joining
// at once is one notification with the count, not forty. `name` is null when Google sent none.
export function joinMessage(name: string | null, waiting: number): PushMessage {
  return {
    title: "Join requests",
    body:
      waiting > 1
        ? `${waiting} people are waiting to join${name ? `. Newest: ${name}` : ""}`
        : `${name ?? "Someone"} asked to join`,
    url: "/members",
    tag: "join",
  };
}
