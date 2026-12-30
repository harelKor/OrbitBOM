// Web Push notifications (plan/web-push.md, Harel 2026-12-21): what a member can be told, who can
// pick each kind and what is on until they change it in Profile → Notifications.

export const PUSH_KINDS = ["qa", "failed", "changed", "comments", "arrived", "order", "late", "lends", "issues", "onshape", "join"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const PUSH_KIND_INFO: Record<PushKind, { label: string; detail: string }> = {
  qa: { label: "QA waiting", detail: "A part of your system is ready for QA, or of a system nobody is on." },
  failed: { label: "Your part failed QA", detail: "A part you made didn't pass, and why." },
  changed: { label: "Your part changed in CAD", detail: "A part in a batch you're making changed after it was released." },
  comments: { label: "Comments to approve", detail: "A CAD comment is set To check." },
  arrived: { label: "Your system's parts arrived", detail: "An order for your system arrived." },
  order: { label: "Parts to order", detail: "Bought parts were released and wait to be ordered." },
  late: { label: "Orders past their delivery date", detail: "Once a day: orders not here yet after their delivery date." },
  lends: { label: "Lends overdue", detail: "Parts lent out or borrowed are past their return date." },
  issues: { label: "Robot issues", detail: "A repair job is given to you, or something broke on your system." },
  onshape: { label: "Onshape year running low", detail: "The team has used 75% or 90% of the year's Onshape calls." },
  join: { label: "Join requests", detail: "Someone new asked to join the team." },
};

// What decides the kinds a member can pick (a row of `members`).
export type PushWho = { isAdmin: boolean; team: "cad" | "build" | null; isMentor: boolean; systemId: string | null; pushKinds?: string[] | null };

export function canPick(kind: PushKind, who: PushWho): boolean {
  switch (kind) {
    case "qa":
      // QA approval is the review capability: CAD and admins (Edit).
      return who.isAdmin || who.team === "cad";
    case "comments":
      return who.isMentor;
    case "arrived":
      return !!who.systemId;
    case "order":
    case "late":
      // Ordering: admins, and the CAD Team, who moves orders too.
      return who.isAdmin || who.team === "cad";
    case "failed":
    case "changed":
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
export function defaultKinds(who: PushWho): PushKind[] {
  return PUSH_KINDS.filter((k) => canPick(k, who) && (!ADMINS_FIRST.includes(k) || who.isAdmin));
}

// The kinds the member gets now: their choice (or the defaults), limited to what they can pick, so
// a member who leaves CAD stops getting QA without touching Profile.
export function kindsOf(who: PushWho): PushKind[] {
  const chosen = who.pushKinds ? who.pushKinds.filter(isPushKind) : defaultKinds(who);
  return PUSH_KINDS.filter((k) => chosen.includes(k) && canPick(k, who));
}

// How long a sent event's key blocks the same key again (lib/push/events.ts). A part that
// reaches QA again after it was sent back is news after this long; an undo / redo within it isn't.
// null: never again (the key itself says what changed: a comment's To check time, a lend's
// return date, the allowance year and threshold).
export const SENT_WINDOW_MS: Record<PushKind, number | null> = {
  qa: 12 * 60 * 60 * 1000,
  arrived: 12 * 60 * 60 * 1000,
  failed: null, // each QA is its own key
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
