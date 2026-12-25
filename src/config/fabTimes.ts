// What makes a fab batch's time one to learn from (plan/fab-time-estimates.md, Harel 2026-12-24).
// Times are kept for every Shop Fab batch; these only decide which ones an estimate uses. The team
// has no page for them: Claude reads them (get_fab_work).

// Kickoff. Batches started before it are test data, unless someone gave their time on purpose.
export const COUNT_FROM = "2027-01-09T00:00:00+02:00";

// Machines the shop has one of: when the next batch starts there, the one before it is off the
// machine, even if its parts are ticked later. Assumed (not confirmed by Harel yet); a machine the
// team has two of comes out of this list.
export const ONE_OF: readonly string[] = ["cnc", "laser"];

// Their plates are measured by the length cut; everything else by the piece.
export const CUTS_PLATES: readonly string[] = ["cnc", "laser"];

export const DAY_TURNS_AT = 5; // o'clock in Israel: work past midnight belongs to the evening before
export const MIN_MINUTES = 2; // shorter: started and finished with two taps afterwards
export const FAR_OFF = 3; // times slower or faster than the machine's middle value: a forgotten tap
export const ENOUGH = 5; // timed batches before a range means anything (the next one falls in it about 2 in 3)
export const LAST = 20; // only the newest, so it follows the shop as it changes
