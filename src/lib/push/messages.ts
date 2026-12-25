// What each notification says and where a tap goes (plan/web-push.md). Pure; every sentence is in
// config/hebrew.ts too, so a device in Hebrew mode gets it in Hebrew (lib/push/send.ts).
import type { PushMessage } from "./send";

const several = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("{n}", String(n)));

// A Shop Fab batch someone put the member's name on: Shop Fab on that machine.
export function jobMessage(robotId: string, machine: string | null, groupId: string, batch: string): PushMessage {
  return {
    title: "Work for you",
    body: `${batch} is yours to make`,
    url: `/robots/${robotId}/fab${machine ? `?machine=${machine}` : ""}`,
    tag: `job:${groupId}`,
  };
}

// Parts a member made that failed QA: Shop Fab, where they wait again.
export function backMessage(robotId: string, names: string[]): PushMessage {
  return {
    title: "Back from QA",
    body: names.length === 1 ? `${names[0]} didn't pass QA` : `${names.length} parts didn't pass QA`,
    url: `/robots/${robotId}/fab`,
    tag: `back:${robotId}`,
  };
}

// Parts that became Ready for QA on one robot: its dashboard's QA box.
export function qaMessage(robotId: string, names: string[]): PushMessage {
  return {
    title: "QA waiting",
    body: names.length === 1 ? `${names[0]} is ready for QA` : `${names.length} parts are ready for QA`,
    url: `/robots/${robotId}`,
    tag: `qa:${robotId}`,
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

// A lend past its return date with items not back: Lent to teams.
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

// The team's Onshape year passed a warning line: Profile shows the count and the forecast.
export function onshapeMessage(percent: number, left: number): PushMessage {
  return {
    title: "Onshape year running low",
    body: `The team has used ${percent}% of the year's Onshape calls (${left} left)`,
    url: "/profile",
    tag: "onshape",
  };
}
