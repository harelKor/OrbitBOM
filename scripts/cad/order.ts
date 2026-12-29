// `npm run cad -- order <folder>`: the order a system is most practically built in, found by taking its 3D
// apart (src/lib/assembly/order.ts), printed as a tree with why each step comes where it does, and written to
// order.json in the steps.json form (ids, parts, sub / in), for Claude to start the steps from
// (.claude/skills/assembly-steps/). `orderNotes`: what `steps --check` says about a written order against it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { wayName } from "../../src/lib/assembly/check";
import { findOrder, isSmall, type Order, type OrderStep } from "../../src/lib/assembly/order";
import type { V3 } from "../../src/lib/assembly/guide";
import type { System } from "./system";

const LATE = /motor|kraken|falcon|\bneo\b|vortex|minion|radio|battery|roborio|\bpd[hp]\b|sensor|encoder|camera|limelight|cable|wire|\bled\b|switch|breaker|canivore|pigeon/i;

// "3" for every copy of part 3 when all of them are here, else "3#1,2".
function select(sys: System, copies: number[]): string[] {
  const by = new Map<number, number[]>();
  for (const c of copies) by.set(sys.insts[c].n, [...(by.get(sys.insts[c].n) ?? []), sys.insts[c].k]);
  return [...by].map(([n, ks]) => (ks.length === sys.insts.filter((c) => c.n === n).length ? String(n) : `${n}#${ks.sort((a, b) => a - b).join(",")}`));
}
function said(sys: System, copies: number[]): string {
  const by = new Map<number, number>();
  for (const c of copies) by.set(sys.insts[c].n, (by.get(sys.insts[c].n) ?? 0) + 1);
  return [...by].map(([n, k]) => `#${n} ${sys.name(n).slice(0, 36)}${k > 1 ? ` ×${k}` : ""}`).join(", ");
}
const FRAME = 8; // a copy touching this many others is part of the frame
const fromWay = (w: V3 | null) => (w ? `from ${wayName(w)}` : "");

let kept: { sys: System; order: Order } | null = null;
export async function orderOf(sys: System): Promise<Order> {
  if (kept?.sys === sys) return kept.order;
  const t = Date.now();
  const order = await findOrder(sys.insts, { log: (s) => console.error(`  ${s}`) });
  console.error(`(took apart ${sys.insts.length} copies in ${((Date.now() - t) / 1000).toFixed(1)} s)`);
  kept = { sys, order };
  return order;
}

export async function showOrder(sys: System) {
  const o = await orderOf(sys);
  const lines: string[] = [];
  const subName = (id: number) => `S${id + 1}`;
  const line = (s: OrderStep, i: number, pad: string) => {
    const what = s.sub !== null ? `sub-assembly ${subName(s.sub)} goes in whole` : said(sys, s.parts);
    lines.push(`${pad}${i + 1}. ${what} ${fromWay(s.way)}${s.tight ? "  [TIGHT: no straight way in; tilted, pressed, or earlier?]" : ""}`);
    if (s.fasteners.length) lines.push(`${pad}     with ${said(sys, s.fasteners)}`);
    for (const w of s.why) lines.push(`${pad}     why: ${w}`);
  };
  for (const sub of o.subs) {
    lines.push(`${subName(sub.id)}: built on the bench first, on #${sys.insts[sub.base].n} ${sys.name(sys.insts[sub.base].n)}`);
    sub.steps.forEach((s, i) => line(s, i, "  "));
    lines.push("");
  }
  lines.push(`${sys.system.name}: on #${sys.insts[o.base].n} ${sys.name(sys.insts[o.base].n)}`);
  o.steps.forEach((s, i) => line(s, i, "  "));
  lines.push("", `${o.steps.length} steps, ${o.subs.length} sub-assemblies, ${o.turns} times turned over. Order is a start: read it as a builder (knowledge/rules.md → "The order").`);
  console.log(lines.join("\n"));
  // The steps.json form: ids, parts and sub / in, nothing to say yet.
  const step = (s: OrderStep, id: string, inSub: string | undefined) =>
    s.sub !== null ? { id, sub: subName(s.sub), parts: select(sys, [...o.subs[s.sub].parts, ...o.subs[s.sub].steps.flatMap((x) => x.fasteners)]), why: s.why } : { id, ...(inSub ? { in: inSub } : {}), parts: select(sys, [...s.parts, ...s.fasteners]), from: s.way ? wayName(s.way) : undefined, why: s.why, ...(s.tight ? { tight: true } : {}) };
  const out = [...o.subs.flatMap((sub) => sub.steps.map((s, i) => step(s, `${subName(sub.id).toLowerCase()}-${i + 1}`, subName(sub.id)))), ...o.steps.map((s, i) => step(s, `o${i + 1}`, undefined))];
  writeFileSync(join(sys.dir, "order.json"), JSON.stringify({ steps: out }, null, 1));
  console.log(`\nWrote ${join(sys.dir, "order.json")}.`);
}

// A written order against the found one: what a builder would do otherwise. `steps`: each column's steps in
// order, as copies. Advice, not errors: the check's BLOCKED / SHUT-IN say what can't be built.
export async function orderNotes(sys: System, steps: { name: string; column: string; copies: number[]; from: (V3 | null)[] }[]): Promise<string[]> {
  const o = await orderOf(sys);
  const out: string[] = [];
  const near = new Map<number, Set<number>>();
  for (const [a, b] of o.touching) {
    near.set(a, (near.get(a) ?? new Set()).add(b));
    near.set(b, (near.get(b) ?? new Set()).add(a));
  }
  const main = steps.filter((s) => s.column === sys.system.name);
  // The base may be in a sub-assembly that is built first: then it is where it should be.
  const baseIn = steps.find((s) => s.copies.includes(o.base))?.column;
  if (main.length && baseIn === sys.system.name && !main[0].copies.includes(o.base)) {
    const at = main.findIndex((s) => s.copies.includes(o.base));
    out.push(`ORDER the base: everything hangs on #${sys.insts[o.base].n} ${sys.name(sys.insts[o.base].n)}${at > 0 ? `, which goes in only at ${main[at].name}` : ""}. Start on it, laid flat.`);
  }
  for (const col of new Set(steps.map((s) => s.column))) {
    const list = steps.filter((s) => s.column === col);
    // The same job in steps that aren't back to back: the same part on the same kind of part (the rollers'
    // spacers on their shafts), not merely the same bearing in two places. Frame plates, which touch
    // everything, don't make two jobs the same.
    const frame = (j: number) => (near.get(j)?.size ?? 0) >= FRAME;
    const jobs = new Map<string, number[]>();
    list.forEach((s, i) => {
      for (const c of s.copies) {
        if (isSmall(sys.insts[c].name)) continue;
        for (const j of near.get(c) ?? []) {
          if (isSmall(sys.insts[j].name) || frame(j)) continue;
          const k = `${sys.insts[c].n}|${sys.insts[j].n}`;
          if (!jobs.get(k)?.includes(i)) jobs.set(k, [...(jobs.get(k) ?? []), i]);
        }
      }
    });
    const told = new Set<string>();
    for (const [k, at] of jobs) {
      const n = Number(k.split("|")[0]);
      const apart = at.length > 1 && at.at(-1)! - at[0] >= at.length + 1;
      if (apart && !told.has(at.join())) {
        told.add(at.join());
        out.push(`ORDER #${n} ${sys.name(n)} goes in the same way at ${at.map((i) => list[i].name).join(", ")}, with other work between: the same job is easiest done back to back.`);
      }
    }
    // Motors and electronics early in the system's own column (on a plate built on the bench they are fine).
    const big = col === sys.system.name ? list.filter((s) => s.copies.some((c) => !isSmall(sys.insts[c].name))) : [];
    big.forEach((s, i) => {
      const late = s.copies.filter((c) => LATE.test(sys.insts[c].name) && !isSmall(sys.insts[c].name));
      if (late.length && i < big.length * 0.5 && big.length > 4) out.push(`ORDER ${s.name}: ${said(sys, late)} this early gets in the way of what follows and can be knocked. Can it go later?`);
    });
    // Turn-overs: from above after from below and back.
    const ups = list.flatMap((s) => s.from.filter((w): w is V3 => !!w).slice(0, 1)).map((w) => Math.sign(Math.round(w[2])));
    const turns = ups.filter((u, i) => u && i && ups.slice(0, i).reverse().find((x) => x) === -u).length;
    if (turns > 2) out.push(`ORDER ${col}: turned over ${turns} times. Can the parts from below go in together?`);
  }
  // Groups that come off whole and are built in place.
  for (const sub of o.subs) {
    const cols = new Set(sub.parts.map((p) => steps.find((s) => s.copies.includes(p))?.column));
    const spread = new Set(sub.parts.map((p) => steps.findIndex((s) => s.copies.includes(p))));
    if (cols.size === 1 && cols.has(sys.system.name) && spread.size > 1) out.push(`ORDER ${said(sys, sub.parts.slice(0, 4))}${sub.parts.length > 4 ? " and more" : ""} come off whole and hang on the rest by little: built on the bench as a sub-assembly, and put in as one?`);
  }
  return [...new Set(out)];
}
