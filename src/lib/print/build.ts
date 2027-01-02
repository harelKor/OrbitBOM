import { shapeChanged } from "@/lib/versions/shapeChanged";

// A pack's build made by Claude, as it's kept and shown (print_builds, plan/print-builds.md, Harel 2027-01-01),
// and whether the pack still asks for what the build prints. Pure.

type V3 = [number, number, number];
// What a part was like when the build was made, and is now: its shape's own file name (`file`, madeFrom) and fingerprint.
export type Shape = { file: string | null; sig: string | null };
// A pack's part now. `quantity`: still to print. `made`: printed and counted. `again`: QA sent it back.
export type PackPart = { id: string; name: string; quantity: number; made: number; again: boolean; shape: Shape; material: string | null; high: boolean; down: V3 | null };
export type BuildPart = Omit<PackPart, "again"> & {
  special: string; // what's set for it, in words: "teeth: 100% infill, no supports"
  why: string;
  out?: string; // it isn't on the plates, and why
};
export type BuildPlate = { material: string; seconds: number | null; grams: number | null; parts: { id: string; n: number }[] };

export type Reason = { part: string | null; text: string };

// Why a build is out of date; empty while it still fits. Printing its pieces never makes it old.
export function buildOld(build: { printer: string; parts: BuildPart[] }, pack: { printer: string | null; parts: PackPart[] }, printerName: (id: string) => string): Reason[] {
  const out: Reason[] = [];
  if (pack.printer && pack.printer !== build.printer) out.push({ part: null, text: `The pack is on the ${printerName(pack.printer)} now` });
  const now = new Map(pack.parts.map((p) => [p.id, p]));
  for (const was of build.parts) {
    const p = now.get(was.id);
    if (!p) {
      if (!was.out) out.push({ part: was.name, text: "isn't in the pack any more" });
      continue;
    }
    if (was.out || !p.quantity) continue; // never on the plates, or all printed
    const say = (text: string) => out.push({ part: p.name, text });
    if (p.shape.file !== was.shape.file && !(p.shape.sig && was.shape.sig && !shapeChanged(was.shape.sig, p.shape.sig))) say("changed shape");
    // Fewer is right while the missing ones were printed; what QA sent back is printed again by itself.
    if (p.quantity > was.quantity || (p.again ? p.quantity < was.quantity : p.quantity + p.made < was.quantity + was.made)) say(`${p.quantity} to print, the build has ${was.quantity}`);
    if ((p.material ?? "") !== (was.material ?? "")) say("has another material");
    if (p.high !== was.high) say(p.high ? "is High infill now" : "isn't High infill any more");
    if (String(p.down ?? "") !== String(was.down ?? "")) say("is laid on another side");
  }
  const had = new Set(build.parts.map((p) => p.id));
  for (const p of pack.parts) if (p.quantity && !had.has(p.id)) out.push({ part: p.name, text: "joined the pack" });
  return out;
}

// What's wrong with a build as it was sent: its plates must hold exactly the pieces it says.
export function buildProblem(plates: BuildPlate[], parts: BuildPart[]): string | null {
  if (new Set(parts.map((p) => p.id)).size !== parts.length) return "A part is listed twice.";
  const on = new Map<string, number>();
  for (const plate of plates) for (const c of plate.parts) on.set(c.id, (on.get(c.id) ?? 0) + c.n);
  for (const p of parts) {
    const want = p.out ? 0 : p.quantity;
    if ((on.get(p.id) ?? 0) !== want) return `${p.name}: its plates hold ${on.get(p.id) ?? 0}, not ${want}.`;
    on.delete(p.id);
  }
  return on.size ? "A plate holds a part that isn't in the build." : null;
}

// The whole build's time and filament; null when it wasn't sliced (no Bambu Studio where it was made).
export function buildTotal(plates: BuildPlate[]): { seconds: number; grams: number } | null {
  if (!plates.length || plates.some((p) => p.seconds === null || p.grams === null)) return null;
  return { seconds: plates.reduce((n, p) => n + p.seconds!, 0), grams: plates.reduce((n, p) => n + p.grams!, 0) };
}
export function hoursText(seconds: number): string {
  const min = Math.round(seconds / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export type BuildView = {
  id: string;
  at: string; // ISO
  by: string | null; // whose session made it
  ai: string;
  printer: string; // its name
  bytes: number;
  file: "3mf" | "zip"; // a Bambu Studio project, or the Markforged's plates for Eiger
  note: string | null;
  plates: BuildPlate[];
  parts: { id: string; name: string; quantity: number; special: string; why: string; out?: string }[];
  old: Reason[];
};
