// The version the CAD page shows, as a part of its address (`#ver=…`, beside the view's `#v=`), so a
// copied link or a reload opens the same version or compare. Pure; the version tree finds the
// version again (targetOf in components/review/VersionTree.tsx).
import type { ModelKind } from "@/db/schema";

type Shown = { mode: "visit" | "compare"; a: Pick; b: Pick | null };
type Pick = { key: string; entries: { owner: string }[] };

// `owner`: whose tree it's in, a system's id or "robot": two systems of one Onshape document have the
// same version ids. `a`, `b`: the versions' keys there, or "current".
export type VersionLink = { model: ModelKind; mode: "visit" | "compare"; owner: string; a: string; b: string | null };

export function linkText(model: ModelKind, t: Shown): string {
  // A whole robot's version holds every system; the rest are one tree's own.
  const robot = [t.a, t.b].some((p) => p?.key.startsWith("rv:"));
  const owner = robot ? "robot" : (t.a.entries[0]?.owner ?? "robot");
  return [model, t.mode, owner, t.a.key, ...(t.mode === "compare" && t.b ? [t.b.key] : [])].join(".");
}

export function linkFromHash(hash: string): VersionLink | null {
  const m = /(?:^#|&)ver=(final|basepart)\.(visit|compare)\.([\w-]+)\.([\w:-]+)(?:\.([\w:-]+))?(?:&|$)/.exec(hash);
  if (!m || (m[2] === "compare") !== !!m[5]) return null;
  return { model: m[1] as ModelKind, mode: m[2] as VersionLink["mode"], owner: m[3], a: m[4], b: m[5] ?? null };
}

// The address's hash with this version in it, or with none (null); its other parts are kept.
export function hashWithLink(text: string | null, hash: string): string {
  const rest = hash.replace(/^#/, "").split("&").filter((p) => p && !p.startsWith("ver="));
  if (text) rest.push(`ver=${text}`);
  return rest.length ? `#${rest.join("&")}` : "";
}
