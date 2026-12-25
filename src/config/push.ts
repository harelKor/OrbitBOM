// Web Push notifications (plan/web-push.md, Harel 2026-12-21): what a member can be told, who can
// pick each kind and what is on until they change it in Profile → Notifications.

export const PUSH_KINDS = ["job", "back", "qa", "comments", "arrived", "lends", "issues", "onshape", "join"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export const PUSH_KIND_INFO: Record<PushKind, { label: string; detail: string }> = {
  job: { label: "Work given to you", detail: "Someone put your name on a Shop Fab batch." },
  back: { label: "Your parts failed QA", detail: "A part you made has to be made or fixed again." },
  qa: { label: "QA waiting", detail: "A part is ready for QA." },
  comments: { label: "Comments to approve", detail: "A CAD comment is set To check." },
  arrived: { label: "Your system's parts arrived", detail: "An order for your system arrived." },
  lends: { label: "Lends overdue", detail: "Parts lent out or borrowed are past their return date." },
  issues: { label: "Robot issues", detail: "A repair job is given to you, or something broke on your system." },
  onshape: { label: "Onshape year running low", detail: "The team has used 75% or 90% of the year's Onshape calls." },
  join: { label: "Join requests", detail: "Someone new asked to join the team." },
};

// What decides the kinds a member can pick (a row of `members`).
export type PushWho = { isAdmin: boolean; team: "cad" | "build" | null; isMentor: boolean; systemId: string | null; pushKinds?: string[] | null };

export function canPick(kind: PushKind, who: PushWho): boolean {
  switch (kind) {
    // Anyone can make parts, whatever their team.
    case "job":
    case "back":
      return true;
    case "qa":
      // QA approval is the review capability: CAD and admins (Edit).
      return who.isAdmin || who.team === "cad";
    case "comments":
      return who.isMentor;
    case "arrived":
      return !!who.systemId;
    case "lends":
    case "issues":
      return true;
    case "onshape":
    case "join":
      return who.isAdmin;
  }
}

export const isPushKind = (k: unknown): k is PushKind => PUSH_KINDS.includes(k as PushKind);

// On until the member changes them: every kind they can pick, except overdue lends, which only
// admins get unless a member asks for them.
export function defaultKinds(who: PushWho): PushKind[] {
  return PUSH_KINDS.filter((k) => canPick(k, who) && (k !== "lends" || who.isAdmin));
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
  job: 60 * 60 * 1000,
  back: 60 * 60 * 1000,
  qa: 12 * 60 * 60 * 1000,
  arrived: 12 * 60 * 60 * 1000,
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
