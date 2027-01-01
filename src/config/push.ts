// Web Push notifications (plan/web-push.md, Harel 2026-12-21): what a member can be told, who can
// pick each kind and what is on until they change it in Profile → Notifications.

export const PUSH_KINDS = ["qa", "failed", "batch", "machines", "changed", "comments", "arrived", "order", "late", "lends", "issues", "onshape", "join"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const PUSH_KIND_INFO: Record<PushKind, { label: string; detail: string }> = {
  qa: { label: "QA waiting", detail: "A part of your system is ready for QA, or of a system nobody is on." },
  failed: { label: "Your part failed QA", detail: "A part you made didn't pass, and why." },
  batch: { label: "A batch for you", detail: "Someone gave you a batch on Shop Fab." },
  machines: { label: "Parts for your machines", detail: "Every evening: how many parts wait for the machines you work." },
  changed: { label: "Your part changed in CAD", detail: "A part in a batch you're making changed after it was released." },
  comments: { label: "CAD comments", detail: "A comment is given to you. Mentors: also when one waits for approval." },
  arrived: { label: "Your system's parts arrived", detail: "An order for your system arrived." },
  order: { label: "Parts to order", detail: "Bought parts were released and wait to be ordered." },
  late: { label: "Orders past their delivery date", detail: "Once a day: orders not here yet after their delivery date." },
  lends: { label: "Lends overdue", detail: "Parts lent out or borrowed are past their return date." },
  issues: { label: "Robot issues", detail: "A repair job is given to you, its new part is ready, or something broke on your system." },
  onshape: { label: "Onshape year running low", detail: "The team has used 75% or 90% of the year's Onshape calls." },
  join: { label: "Join requests", detail: "Someone new asked to join the team." },
};

// What decides the kinds a member can pick (a row of `members`).
export type PushWho = { isAdmin: boolean; team: "cad" | "build" | null; isMentor: boolean; systemId: string | null; machines?: string[]; pushChoices?: PushChoices | null; pushKinds?: string[] | null };
// What a member switched on or off themselves (`members.push_choices`).
export type PushChoices = Partial<Record<string, boolean>>;

export function canPick(kind: PushKind, who: PushWho): boolean {
  switch (kind) {
    case "qa":
      // QA approval is the review capability: CAD and admins (Edit).
      return who.isAdmin || who.team === "cad";
    case "arrived":
      return !!who.systemId;
    case "order":
    case "late":
      // Ordering: admins, and the CAD Team, who moves orders too.
      return who.isAdmin || who.team === "cad";
    case "machines":
      // The machines an admin gave a Build Team member on Members.
      return who.team === "build" && !!who.machines?.length;
    case "failed":
    case "batch":
    case "changed":
    case "comments":
    case "lends":
    case "issues":
      return true;
    case "onshape":
    case "join":
      return who.isAdmin;
  }
}

export const isPushKind = (k: unknown): k is PushKind => PUSH_KINDS.includes(k as PushKind);

// Only admins get these unless a member asks for them.
const ADMINS_FIRST: PushKind[] = ["lends", "order", "late"];

// On until the member changes them: every kind they can pick, except overdue lends and orders,
// which only admins get unless a member asks for them. "changed" goes to the batch's maker only,
// so it is on for everyone (the Build Team makes most batches).
const onAtFirst = (kind: PushKind, who: PushWho) => !ADMINS_FIRST.includes(kind) || who.isAdmin;
export function defaultKinds(who: PushWho): PushKind[] {
  return PUSH_KINDS.filter((k) => canPick(k, who) && onAtFirst(k, who));
}

// Until 2026-12-31 the whole list of ticked kinds was saved (`members.push_kinds`), so a kind added
// later stayed off for anyone who had ever ticked a box. The kinds there were then:
const LISTED: PushKind[] = ["qa", "failed", "changed", "comments", "arrived", "order", "late", "lends", "issues", "onshape", "join"];
// These came a day before, so a list with none of them was most likely saved without them on the page.
const LISTED_LAST: PushKind[] = ["changed", "order", "late"];
// What such a list says: what is in it is on, what the member could have ticked and didn't is off. An
// empty list is someone who wanted none of them.
function choicesInList(list: string[], who: PushWho): PushChoices {
  const sawLast = !list.length || LISTED_LAST.some((k) => list.includes(k));
  // Only mentors could tick "comments" then.
  const known = (k: PushKind) => list.includes(k) || (canPick(k, who) && (k !== "comments" || who.isMentor) && (sawLast || !LISTED_LAST.includes(k)));
  return Object.fromEntries(LISTED.filter(known).map((k) => [k, list.includes(k)]));
}

// Only what the member switched themselves (Harel, 2026-12-31): everything else follows the defaults,
// so a new kind, or one a new role brings, reaches them.
export const choicesOf = (who: PushWho): PushChoices => who.pushChoices ?? (who.pushKinds ? choicesInList(who.pushKinds, who) : {});

// The kinds the member gets now: the defaults with their own choices on top, limited to what they can
// pick, so a member who leaves CAD stops getting QA without touching Profile.
export function kindsOf(who: PushWho): PushKind[] {
  const choices = choicesOf(who);
  return PUSH_KINDS.filter((k) => canPick(k, who) && (choices[k] ?? onAtFirst(k, who)));
}

// How long a sent event's key blocks the same key again (lib/push/events.ts). A part that
// reaches QA again after it was sent back is news after this long; an undo / redo within it isn't.
// null: never again (the key itself says what changed: a comment's To check time, a lend's
// return date, the allowance year and threshold).
export const SENT_WINDOW_MS: Record<PushKind, number | null> = {
  qa: 12 * 60 * 60 * 1000,
  arrived: 12 * 60 * 60 * 1000,
  failed: null, // each QA is its own key
  batch: null, // one key per batch and person
  machines: null, // one key a day and person
  changed: null, // the key holds the part's new shape and amount
  // A part released, sent back and released again within a day is told once.
  order: 12 * 60 * 60 * 1000,
  late: null, // one key a day
  comments: null,
  lends: null,
  issues: null,
  onshape: null,
  // Someone removed who asks again later is news; signing in twice in a row isn't.
  join: 12 * 60 * 60 * 1000,
};

// The year's share of Onshape calls at which admins are told (YEARLY_CALLS, config/onshapeBudget.ts).
export const ONSHAPE_WARN_AT = [0.75, 0.9] as const;

// Days a sent key is kept (keep-alive prunes older ones).
export const SENT_KEEP_DAYS = 60;
