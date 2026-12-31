// The update popup's free estimate (Harel, 2026-12-19: "after pressing the update it opens a
// confirm pop up with an accurate API calls cost"): what Update BOM / Update CAD / Update Basepart
// will spend, worked out from what's stored, with no Onshape call. The one thing only Onshape knows
// is which Part Studios changed since the last check, so it's a range: everything that's always
// read, then a step per changed Part Studio up to all of them. "Exact count" asks Onshape
// (updateCost.ts). Pure, so it's tested without a database. Counts follow detect.ts and cad.ts;
// each flow logs its real count (`onshape calls flow=check-…`): adjust here against that.

export type CostRange = { low: number; high: number };

export type UpdateCost = CostRange & {
  exact: boolean;
  why: string[]; // what the calls are, a short line each
  then: string; // what committing what it finds adds
  // Exact count only: Part Studios that changed (of the ones it reads), and nothing at all moved.
  changed?: number;
  nothing?: boolean;
  spent?: number; // the calls the exact count itself used
  // Free estimate only: what "Exact count" will spend.
  exactCost?: CostRange;
  left: number; // the team's calls left today for an Update (it may use the day's reserve)
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Update BOM's check (detect.ts checkSystem). `studios`: the system's Part Studios (from its
// committed parts); `workspaceContexts`: the workspaces they're read in (a Part Studio list each,
// every time); `linkedDocs`: documents they're inserted from by version (a newer version there =
// its Part Studio list and its name, once).
// `studio`: a prototype synced from a Part Studio, whose BOM is its parts' properties and its parts
// list (2 calls, studioBom.ts).
export function bomCheckCost(s: { follows: boolean; fixed: boolean; branched: boolean; studios: number; workspaceContexts: number; linkedDocs: number; studio?: boolean }): Pick<UpdateCost, "low" | "high" | "why" | "then" | "exactCost"> {
  const state = s.follows || !s.fixed ? 1 : 0;
  const bom = s.studio ? 2 : 1;
  const low = state + bom + s.workspaceContexts;
  const what = [s.follows ? "the newest Onshape version" : state ? "the document's current state" : null, s.studio ? "the Part Studio's parts and their properties" : "the BOM", s.workspaceContexts ? "the Part Studio list" : null].filter(Boolean).join(", ");
  const why = [`${low} always: ${what}`];
  let high = low;
  if (s.fixed && !s.follows) why.push("Linked to a fixed Onshape version: nothing else can change");
  else {
    if (s.studios) {
      high += s.studios;
      why.push(`+1 for each Part Studio that changed since the last check (this system has ${s.studios})`);
    } else {
      high += 10;
      why.push("No parts committed yet: +1 for each Part Studio in its BOM");
    }
    if (s.linkedDocs) {
      high += 2 * s.linkedDocs;
      why.push(`+2 if the BOM now uses a newer version of ${s.linkedDocs === 1 ? "its linked document" : `one of its ${s.linkedDocs} linked documents`} (each)`);
    }
    if (s.branched) high += 1;
  }
  return {
    low,
    high,
    why,
    then: "Committing what it finds adds the BOM release version (1–3) and about 1 per changed Part Studio; the Commit window shows it.",
    exactCost: { low: state + bom + s.workspaceContexts, high: state + bom + s.workspaceContexts + s.linkedDocs + (s.branched ? 1 : 0) },
  };
}

// Update CAD / Update Basepart's check (cad.ts checkModelUpdate). `studios`: the Part Studios in
// the model's last plan for it (null: never built); `joints`: its moving mates (their limits are
// read, up to 6 calls); `linkedDocs`: documents it inserts by version.
export function modelCheckCost(s: { assembly: boolean; studios: number | null; joints: number; linkedDocs: number; what: string }): Pick<UpdateCost, "low" | "high" | "why" | "then" | "exactCost"> {
  const limits = !s.assembly ? { low: 0, high: 0 } : s.joints ? { low: 1, high: Math.min(6, s.joints) } : { low: 0, high: 1 };
  const low = 1 + (s.assembly ? 1 : 0) + limits.low;
  const what = ["the document's current state", s.assembly ? "the assembly" : null, limits.low ? "its mate limits" : null].filter(Boolean).join(", ");
  const why = [`${low} always: ${what}`];
  let high = low + (limits.high - limits.low) + 1;
  if (limits.high > limits.low) why.push(`up to +${limits.high - limits.low} for mate limits`);
  why.push("+1 for the Part Studio list when anything changed in Onshape");
  const studios = s.studios ?? 10;
  high += 3 * studios;
  why.push(
    s.studios === null
      ? `Its 3D was never built: +2–3 for each Part Studio (its shape check, its 3D file, sometimes its colours)`
      : `+2–3 for each Part Studio that changed (its shape check, its 3D file, sometimes its colours): this ${s.what} has ${s.studios}`,
  );
  if (s.linkedDocs) {
    high += s.linkedDocs;
    why.push(`+1 if it now uses a newer version of ${s.linkedDocs === 1 ? "its linked document" : `one of its ${s.linkedDocs} linked documents`} (each)`);
  }
  return {
    low,
    high,
    why,
    then: "Committing adds 0–2 (+1 with Create version); the 3D rebuild after reuses what the check read.",
    exactCost: { low, high: low + (limits.high - limits.low) + 1 + s.linkedDocs },
  };
}

// The exact count's lines: how many Part Studios changed and what the update will still read.
export function exactWhy(changed: number, of: number | null, nothing: boolean, moved = 0): string[] {
  if (nothing) return ["Nothing changed in Onshape since the last check."];
  if (!changed && moved) return [`${plural(moved, "part")} only moved.`];
  return [`${plural(changed, "Part Studio")} changed${of ? ` of ${of}` : ""}.`, "The update reuses what the count just read: it reads the document's current state again, then only what changed."];
}

// "4 Onshape calls", "4–19 Onshape calls".
export const callsText = (r: CostRange) => `${r.low === r.high ? r.low : `${r.low}–${r.high}`} Onshape ${r.high === 1 ? "call" : "calls"}`;
