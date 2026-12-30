import { can, type Mode } from "@/components/shell/mode";

// Whose Onshape account a request runs on (account.ts does the lookup), kept pure to test it:
// - "own": the member's, when they connected one;
// - "shared": the admin's who shares theirs (Profile → Onshape), only for a member whose mode can
//   work, the teams that use To Fab (Harel, 2026-12-29);
// - "stored": none, so only what's already kept in R2 is served, and anything else says
//   "connect Onshape".
// A GET serves only stored files to a member who can't work, so opening a link never spends the
// team's Onshape calls for someone who can't press the buttons that do.
export type AccountChoice = "own" | "shared" | "stored";

export function chooseAccount(member: { onshapeConnected: boolean }, mode: Mode, opts: { get?: boolean; shareable: boolean }): AccountChoice {
  const works = can(mode, "work");
  if (opts.get && !works) return "stored";
  if (member.onshapeConnected) return "own";
  return works && opts.shareable ? "shared" : "stored";
}
