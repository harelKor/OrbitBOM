import { load } from "./zz-data";
import { makeBuild } from "@/lib/assembly/check";
import { contacts } from "@/lib/check/connections";
import { holdsOf, makePlanner } from "@/lib/assembly/apartPlan";
const T = (n: string, a: number) => console.log(n, (performance.now() - a).toFixed(0), "ms");
(async () => {
const list = load();
let a = performance.now(); const build = makeBuild(list); T("build", a);
a = performance.now(); const holds = holdsOf(list, build.boxes); T("holds", a);
a = performance.now(); const touch = await contacts(list, build.boxes); T("contacts", a); console.log(touch.length);
console.log("screws", holds.length, "none held", holds.filter(h => !h.parts.length).length, "with nuts/washers", holds.filter(h=>h.on.length).length);
const p = makePlanner(list, build, holds);
const there = new Set<number>(list.keys());
const times: number[] = []; const rows: any[] = []; let free = 0;
const seen = new Set<string>();
for (const i of list.keys()) {
  if (p.small.has(i) || seen.has(list[i].name)) continue; seen.add(list[i].name);
  const t = performance.now(); const plan = p.plan([i], there); const dt = performance.now() - t; times.push(dt);
  if (!plan.by.length) free++;
  rows.push([dt.toFixed(0), list[i].name, plan.screws, plan.moves.at(-1)!.out.join(" / "), plan.by.map(b => list[b].name).join(", ")]);
}
times.sort((x, y) => x - y);
console.log("plans", times.length, "free", free, "median", times[times.length >> 1].toFixed(0), "p90", times[Math.floor(times.length * .9)].toFixed(0), "max", times.at(-1)!.toFixed(0));
for (const r of rows) console.log(r.join(" | "));
})();
