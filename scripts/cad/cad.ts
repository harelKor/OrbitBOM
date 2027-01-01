// npm run cad -- <command>: a system's CAD and setup for a Claude Code session
// (.claude/skills/setup-system, plan/claude-setup.md, Harel 2026-12-22). Reading costs no Onshape
// calls: it uses the 3D model OrbitParts keeps. Commands: run it with none for the list.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as THREE from "three";
import { screwChecks, touchArea, worldBoxes } from "../../src/lib/check/connections";
import { densityOf } from "../../src/lib/check/density";
import { along, axisOffset, cylinders, lengthOf, worldCyl } from "../../src/lib/check/features";
import { plateOf } from "../../src/lib/check/plates";
import { printFacts } from "../../src/lib/check/printed";
import { loadAxes, sections } from "../../src/lib/check/section";
import { MATERIAL_LIST, materialOf, solveStress } from "../../src/lib/check/stress";
import { meshVolume } from "../../src/lib/check/weight";
import { assignCodes, type Sectioned } from "../../src/lib/naming/assign";
import { systemDigit, guessSystemNumber, yearCode } from "../../src/lib/naming/code";
import { readNaming } from "../../src/lib/naming/read";
import { score } from "../../src/lib/naming/score";
import { mirrorTwins, suggestDraft } from "../../src/lib/naming/suggest";
import { call } from "./client";
import { colourOf, draw, hex, VIEW_NAMES } from "./draw";
import { liveNeeds } from "./needs";
import { showOrder } from "./order";
import { checkSteps, drawSteps, pullSteps, redrawSteps, sendSteps, showCopies, showToFix } from "./steps";
import { blind, openSystem, readStep, readSystem, type Bom, type System } from "./system";

const HELP = `npm run cad -- <command>
  systems                               robots and their systems, with ids
  read <system id> | --step <file>      get a system's CAD into cad-work/, and print its parts
  show <folder>                         print the parts again: size, weight, neighbours, screws, Suggest's draft
  blind <folder>                        a copy for testing: codes hidden and parts shuffled (their order tells too)
  score <blind folder>                  its groups.json ({"311": [3, 5], ...}) and Suggest's draft against the real codes
  picture <folder> [--parts 3,5] [--only] [--zoom] [--groups] [--views iso,front]
                                        PNGs in the folder. Views: ${VIEW_NAMES.join(", ")}
  part <folder> <n>                     one part up close: holes and what sits in them, walls, cuts
  stress <folder> <n> --held 1,2 --load 3:500:90 [--material PLA] [--thickness 6]
                                        a plate held at holes 1 and 2, hole 3 pushed with 500 N at 90 degrees
  call <tool> [json | @file] [--out sheet.png]
                                        any OrbitParts tool (list_materials, find_parts, get_part ...); a drawing
                                        tool's picture of the sheet is saved to --out (cad-work/sheet.png)
  send <folder> [--apply]               the folder's setup.json: check and preview, or send to To Review
  compare <folder>                      what was sent against what OrbitParts has now
  copies <folder> [--parts 3,5]         what each copy touches, and where each screw goes in from
  order <folder>                        the most practical order, from taking the 3D apart: a tree with reasons,
                                        and order.json to start steps.json from
  steps <folder> [--only id,id]         the folder's steps.json: draw every picture (sheets of six), or some steps big
  steps <folder> --check                forgotten and repeated parts, ways in, room for tools, words, the order
  steps <folder> --send [--apply]       preview, or send them as drafts only the CAD Team sees
  fix <folder>                          what builders pressed "?" on, and the steps whose parts CAD changed since
  pull <folder>                         steps.json written again from the steps on the page, with their cameras
  steps <folder> --redraw id,id [--apply]
                                        new pictures for approved steps; they wait for the CAD Team's "Use them"
  needs <folder>                        for the steps on the page now: what each waits for, from the 3D, with the
                                        jobs in the folder's jobs.json ([{"en", "he", "steps": "1-6,9"}])
  needs <folder> --send [--apply]       preview, or put both on those steps: everybody's build map goes by it`;

const argv = process.argv.slice(2);
const [command, ...rest] = argv;
const TAKES = new Set(["step", "parts", "views", "held", "load", "material", "thickness", "out", "only", "from", "redraw"]);
const options = new Map<string, string>();
const words: string[] = [];
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith("--")) words.push(rest[i]);
  else {
    const name = rest[i].slice(2);
    if (TAKES.has(name) && rest[i + 1] === undefined) throw new Error(`--${name} needs a value.`);
    options.set(name, TAKES.has(name) ? rest[++i] : "yes");
  }
}
const numbers = (s: string | undefined) => (s ? s.split(",").map(Number) : []);
const f = (n: number, d = 0) => n.toFixed(d);

// A part's size along its own axes, mm, and its solid volume, cm³.
function shapeOf(sys: System, n: number) {
  const it = sys.insts.find((c) => c.n === n);
  if (!it) return null;
  const g = it.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const size = g.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(1000);
  return { it, size, cm3: meshVolume(g.attributes.position.array, g.index!.array) * 1e6 };
}

function materialText(p: Bom) {
  return [p.material, p.onshape_material && p.onshape_material !== p.material ? `Onshape: ${p.onshape_material}` : null].filter(Boolean).join(", ") || "no material";
}

async function show(sys: System) {
  const t0 = Date.now();
  const input = await readNaming(sys.insts.map((c) => ({ ...c, part: String(c.n), made: sys.made(c.n), body: c.b === undefined || c.b < 0 ? null : String(c.b) })));
  const near = new Map<number, Map<number, { cm2: number; screws: number }>>();
  const link = (i: number, j: number, cm2: number, screws: number) => {
    const [a, b] = [Number(input.copies[i].part), Number(input.copies[j].part)];
    for (const [p, q] of [[a, b], [b, a]]) {
      const row = near.get(p) ?? near.set(p, new Map()).get(p)!;
      const e = row.get(q) ?? row.set(q, { cm2: 0, screws: 0 }).get(q)!;
      e.cm2 += cm2;
      e.screws += screws;
    }
  };
  for (const [i, j, m2] of input.touches) link(i, j, m2 * 1e4, 0);
  for (const [i, j, n] of input.screws) link(i, j, 0, n);
  const twins = mirrorTwins(input);
  const draft = suggestDraft(input);
  const section = new Map<string, string>();
  draft.groups.forEach((g, gi) => {
    for (const p of g.parts) section.set(p, `${gi + 1}0`);
    g.subs.forEach((s, si) => s.parts.forEach((p) => section.set(p, `${gi + 1}${si + 1}`)));
  });

  const lines = [`${sys.system.robot} / ${sys.system.name}, ${sys.parts.length} parts, ${sys.insts.length} copies in the 3D model. Folder: ${sys.dir}`];
  sys.parts.forEach((p, i) => {
    const n = i + 1;
    const s = shapeOf(sys, n);
    const made = sys.made(n);
    const d = densityOf(p.material, p.onshape_material);
    const facts = [
      `x${p.quantity}`,
      p.type === "undefined" ? `type not set (looks ${made ? "made" : "bought"})` : p.type,
      s ? `${f(s.size.x, 1)} x ${f(s.size.y, 1)} x ${f(s.size.z, 1)} mm, ${f(s.cm3, 1)} cm3${d ? `, ${f(s.cm3 * d)} g solid` : ""}` : "not in the 3D model",
      materialText(p),
      [p.process_1, ...(p.added_processes ?? []).map((a) => a.machine)].filter(Boolean).join(" + ") || "no process",
      ...(p.status ? [`status ${p.status}`] : []),
      ...(p.waiting_in_review ? ["WAITING IN TO REVIEW"] : []),
    ];
    lines.push(`\n#${n} ${sys.name(n)}: ${facts.join("; ")}`);
    if (!made) return;
    const row = [...(near.get(n) ?? [])].sort((a, b) => b[1].cm2 + b[1].screws * 2 - (a[1].cm2 + a[1].screws * 2));
    const say = (list: typeof row) => list.slice(0, 12).map(([m, e]) => `#${m}${sys.made(m) ? "" : ` ${sys.name(m).slice(0, 40)}`} (${[e.cm2 >= 0.05 ? `${f(e.cm2, 1)} cm2` : "edge", e.screws ? `${e.screws} screws` : ""].filter(Boolean).join(", ")})`).join("; ") + (list.length > 12 ? `; and ${list.length - 12} more` : "");
    const own = row.filter(([m]) => m !== n);
    const mades = own.filter(([m]) => sys.made(m));
    const bought = own.filter(([m]) => !sys.made(m));
    if (mades.length) lines.push(`   made parts it touches: ${say(mades)}`);
    if (bought.length) lines.push(`   bought parts it touches: ${say(bought)}`);
    const extra = [twins.has(String(n)) ? `mirror of #${twins.get(String(n))}` : "", section.has(String(n)) ? `Suggest puts it in ${section.get(String(n))}` : ""].filter(Boolean);
    if (extra.length) lines.push(`   ${extra.join("; ")}`);
  });
  if (sys.joints.length) {
    lines.push("\nMoving joints (Onshape mates):");
    const on = (b: number) => [...new Set(sys.insts.filter((c) => c.b === b).map((c) => c.n))].filter((n) => sys.made(n)).slice(0, 10).map((n) => `#${n}`).join(" ") || "bought parts only";
    for (const j of sys.joints) {
      const lim = [j.lim?.turn ? `${j.lim.turn.map((r) => f((r * 180) / Math.PI)).join(" to ")} deg` : "", j.lim?.slide ? `${j.lim.slide.map((m) => f(m * 1000)).join(" to ")} mm` : ""].filter(Boolean).join(", ");
      lines.push(`   ${j.name} (${j.type}${lim ? `, ${lim}` : ""}): [${on(j.a)}] against [${on(j.b)}]`);
    }
  }
  const text = lines.join("\n");
  writeFileSync(join(sys.dir, "parts.txt"), text);
  console.log(text);
  console.error(`(${f((Date.now() - t0) / 1000, 1)} s; also in parts.txt)`);
}

type SetupPart = { n: number; section?: string; words?: string; name?: string; type?: string; material_item_id?: string; material?: string; inventory_item_id?: string | null; process_1?: string | null; process_2?: string | null; reason: string };
type Setup = { ai_name: string; parts: SetupPart[] };
const readSetup = (sys: System) => JSON.parse(readFileSync(join(sys.dir, "setup.json"), "utf8")) as Setup;
const digitOf = (sys: System) => systemDigit(sys.system.name) ?? guessSystemNumber(sys.parts.map((p) => p.title));

function pictures(sys: System) {
  const picked = numbers(options.get("parts"));
  const colour = new Map<number, number>();
  const legend: string[] = [];
  if (options.has("groups")) {
    // By section, from setup.json: the check that a grouping makes sense in space.
    const names = [...new Set(readSetup(sys).parts.flatMap((p) => p.section ?? []))].sort();
    for (const p of readSetup(sys).parts) if (p.section) colour.set(p.n, colourOf(names.indexOf(p.section)));
    names.forEach((s, i) => legend.push(`${s} ${hex(colourOf(i))}`));
  } else (picked.length ? picked : sys.parts.map((_, i) => i + 1).filter((n) => sys.made(n))).forEach((n, i) => {
    colour.set(n, colourOf(i));
    if (picked.length) legend.push(`#${n} ${sys.name(n)} ${hex(colourOf(i))}`);
  });
  const dir = join(sys.dir, "pictures");
  mkdirSync(dir, { recursive: true });
  const tag = options.has("groups") ? "groups" : picked.length ? picked.slice(0, 8).join("-") : "all";
  for (const view of (options.get("views") ?? "iso,front,left,top").split(",")) {
    const file = join(dir, `${tag}-${view}.png`);
    draw(sys.insts, file, { view, colour, only: options.has("only"), frame: options.has("zoom") ? new Set(colour.keys()) : undefined });
    console.log(file);
  }
  if (legend.length) console.log(legend.join("\n"));
}

function part(sys: System, n: number) {
  const s = shapeOf(sys, n);
  if (!s) throw new Error(`#${n} isn't in the 3D model.`);
  const { it, size, cm3 } = s;
  const p = sys.parts[n - 1];
  console.log(`#${n} ${sys.name(n)}: ${materialText(p)}; x${p.quantity}`);
  console.log(`Along its own x, y, z: ${f(size.x, 1)} x ${f(size.y, 1)} x ${f(size.z, 1)} mm; ${f(cm3, 2)} cm3 solid (${f(cm3 * 2.7)} g in aluminium, ${f(cm3 * 1.24)} g in solid PLA)`);
  const plate = plateOf(it.geometry);
  if (plate) {
    console.log(`Plate, ${f(plate.t, 2)} mm thick. Round holes for \`stress\` (x, y in the plate's own flat frame, mm):`);
    plate.inner.forEach((l, i) => l.circle && console.log(`   ${i}: dia ${f(l.circle.r * 2, 2)} at ${f(l.circle.cx, 1)}, ${f(l.circle.cy, 1)}`));
    const cut = plate.inner.filter((l) => !l.circle).length;
    if (cut) console.log(`   and ${cut} other cut-outs`);
  }
  const pf = printFacts(it.geometry);
  console.log(`Printed flat on its biggest face: thinnest wall ${pf.minWallMm === null ? "?" : f(pf.minWallMm, 1)} mm, ${f(pf.overhang * 100)}% overhang, ${pf.sideways} sideways holes, ${pf.bigBores} bores for bearings or shafts`);

  // Round features, and what stands in or round each on the first copy.
  const boxes = worldBoxes(sys.insts);
  const me = sys.insts.indexOf(it);
  const mine = boxes[me].clone().expandByScalar(0.002);
  const around = sys.insts.filter((_, i) => i !== me && mine.intersectsBox(boxes[i]));
  const seen = new Map<string, number>();
  for (const c of cylinders(it.geometry)) {
    const w = worldCyl(c, it.matrix);
    const inside = around.flatMap((o) =>
      cylinders(o.geometry).flatMap((d) => {
        if (d.hole === c.hole) return [];
        const e = worldCyl(d, o.matrix);
        const [lo, hi] = along(w, e);
        if (axisOffset(w, e) > 0.0005 || Math.min(hi, lengthOf(w)) - Math.max(lo, 0) < 0.0005) return [];
        const gap = c.hole ? c.r - d.r : d.r - c.r;
        return gap > -0.0006 && gap < 0.002 ? [`#${o.n} ${sys.name(o.n).slice(0, 50)} (dia ${f(d.r * 2000, 2)})`] : [];
      }),
    );
    const line = `${c.hole ? "hole" : "round outside"} dia ${f(c.r * 2000, 2)} x ${f(lengthOf(c) * 1000, 1)} long${inside.length ? `: ${[...new Set(inside)].join(", ")}` : ""}`;
    seen.set(line, (seen.get(line) ?? 0) + 1);
  }
  console.log("Round features:");
  for (const [line, count] of seen) console.log(`   ${count > 1 ? `${count}x ` : ""}${line}`);

  const touching = around.flatMap((o) => {
    const cm2 = touchArea(sys.insts, me, sys.insts.indexOf(o)) * 1e4;
    return cm2 >= 0.05 ? [`#${o.n} ${sys.name(o.n).slice(0, 50)} ${f(cm2, 1)} cm2`] : [];
  });
  console.log(`Flat against: ${touching.join("; ") || "nothing"}`);
  const held = screwChecks(sys.insts, boxes).held.filter((h) => h.a === me || h.b === me);
  if (held.length) console.log(`Screwed to: ${held.map((h) => `#${sys.insts[h.a === me ? h.b : h.a].n} (${h.screws} screws)`).join("; ")}`);

  console.log("Weakest cuts across it (area; bending moduli Z for a load along each direction):");
  for (const axis of ["x", "y", "z"] as const) {
    const cuts = sections(it.geometry.attributes.position.array, it.geometry.index!.array, axis, 60);
    if (!cuts.length) continue;
    // Not the first and last bits: a rounded end is always thin and carries nothing.
    const length = size[axis];
    const inner = cuts.filter((c) => c.at > length * 0.05 && c.at < length * 0.95);
    const min = (key: "area" | "zu" | "zv") => inner.reduce((a, b) => (b[key] < a[key] ? b : a));
    const [u, v] = loadAxes[axis];
    const [a, zu, zv] = [min("area"), min("zu"), min("zv")];
    console.log(`   along ${axis} (${f(length)} mm): ${f(a.area)} mm2 at ${f(a.at)}; load along ${u}: Z ${f(zu.zu)} mm3 at ${f(zu.at)}; load along ${v}: Z ${f(zv.zv)} mm3 at ${f(zv.at)}`);
  }
}

async function stress(sys: System, n: number) {
  const s = shapeOf(sys, n);
  const plate = s && plateOf(s.it.geometry);
  if (!plate) throw new Error(`#${n} isn't a flat plate up to 13 mm thick. Use \`part\`'s cuts and the hand sums in the skill's strength.md.`);
  const held = numbers(options.get("held"));
  const [hole, N, deg] = (options.get("load") ?? "").split(":").map(Number);
  for (const h of [...held, hole]) if (!plate.inner[h]?.circle) throw new Error(`"${h}" isn't a round hole of #${n}. \`part\` lists them. Use --held 1,2 --load hole:newtons:degrees.`);
  if (!held.length || !(N > 0) || !Number.isFinite(deg)) throw new Error("Use --held 1,2 --load hole:newtons:degrees.");
  const p = sys.parts[n - 1];
  const asked = options.get("material");
  const material = asked ? materialOf(asked) : materialOf(p.material, p.onshape_material);
  if (!material) throw new Error(`Say what it's made of: --material "${MATERIAL_LIST.map((m) => m.name).join('" | "')}"`);
  const t = Number(options.get("thickness") ?? plate.t);
  const r = await solveStress({ plate: { ...plate, t }, held, load: { hole, N, deg }, material });
  console.log(`${material.name}, ${f(t, 2)} mm: at most ${f(r.max)} MPa of ${material.yield} at ${f(r.at[0])}, ${f(r.at[1])}; ${r.doubt ? `NO safety figure (${r.doubt}: do the hand sums instead)` : `safety ${f(r.safety, 1)}`}; moves ${f(r.dispMax, 2)} mm${r.converged ? "" : " (did NOT settle: don't use it)"}`);
  console.log("Load in the plate's own plane only, solid material. A printed part is weaker: see strength.md.");
}

const FIELDS = ["name", "type", "material", "process_1"] as const;
async function send(sys: System) {
  if (!sys.system.id) throw new Error("This came from a STEP file. Only a system read from OrbitParts can be sent.");
  const setup = readSetup(sys);
  const seen = new Set<number>();
  for (const e of setup.parts) {
    if (!sys.parts[e.n - 1]) throw new Error(`setup.json: there's no part #${e.n}.`);
    if (seen.has(e.n)) throw new Error(`setup.json: #${e.n} is there twice.`);
    seen.add(e.n);
  }
  const sectioned = setup.parts.flatMap((e): Sectioned[] => (e.section ? [{ id: sys.parts[e.n - 1].id, section: e.section, words: e.words }] : []));
  let codes = new Map<string, string>();
  if (sectioned.length) {
    if (!["robot_a", "robot_b"].includes(sys.system.kind)) throw new Error(`Sections are for a season robot's systems. This is a ${sys.system.kind}: give each part its whole "name" instead.`);
    const digit = digitOf(sys);
    if (!digit) throw new Error(`"${sys.system.name}" doesn't say its number (300, 400...).`);
    codes = assignCodes(sectioned, sys.parts.map((p) => ({ id: p.id, name: p.title })), { year: yearCode(sys.system.year), system: digit });
  }
  const parts = setup.parts.map((e) => {
    const { n, section, words: text, name, ...fields } = e;
    void section;
    void text;
    const id = sys.parts[n - 1].id;
    const named = codes.get(id) ?? name;
    return { part_id: id, ...fields, ...(named ? { name: named } : {}) };
  });
  const args = { parts, ai_name: setup.ai_name };
  type Preview = { count: number; confirm_token: string | null; preview: { id: string; part: string; changes: { field: string; from: unknown; to: unknown }[]; reason: string }[] };
  const plan = await call<Preview>("set_up_parts", args);
  const number = new Map(sys.parts.map((p, i) => [p.id, i + 1]));
  for (const d of plan.preview) console.log(`#${number.get(d.id)} ${d.part}: ${d.changes.map((c) => `${c.field} ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`).join("; ")}\n   ${d.reason}`);
  console.log(`${plan.count} parts would change.`);
  if (!options.has("apply") || !plan.confirm_token) return;
  const done = await call<Record<string, unknown>>("set_up_parts", { ...args, confirm_token: plan.confirm_token, confirm_large: true });
  writeFileSync(join(sys.dir, "sent.json"), JSON.stringify({ at: new Date().toISOString(), batch: done.batch_id, parts }, null, 1));
  console.log(JSON.stringify(done));
}

// What the team kept of what was sent: the lesson for next time.
async function compare(sys: System) {
  const sent = JSON.parse(readFileSync(join(sys.dir, "sent.json"), "utf8")) as { at: string; parts: ({ part_id: string; reason: string } & Partial<Record<string, string | null>>)[] };
  const now = new Map((await call<{ parts: Bom[] }>("get_system_model", { system_id: sys.system.id })).parts.map((p) => [p.id, p]));
  const items = new Map((await call<{ items: { id: string; name: string }[] }[]>("list_materials")).flatMap((g) => g.items).map((i) => [i.id, i.name]));
  const machines = new Map((await call<{ id: string; name: string }[]>("list_machines")).flatMap((m) => [[m.id, m.name], [m.name.toLowerCase(), m.name]] as const));
  let same = 0;
  let waiting = 0;
  for (const s of sent.parts) {
    const p = now.get(s.part_id);
    if (!p) {
      console.log(`${s.name ?? s.part_id}: not in the BOM any more`);
      continue;
    }
    if (p.waiting_in_review) {
      waiting++;
      continue;
    }
    const was: Record<(typeof FIELDS)[number], string | null | undefined> = {
      name: s.name,
      type: s.type,
      material: s.material ?? (s.material_item_id ? items.get(s.material_item_id) : undefined),
      process_1: s.process_1 ? (machines.get(s.process_1) ?? machines.get(s.process_1.toLowerCase()) ?? s.process_1) : s.process_1,
    };
    const is = { name: p.title, type: p.type, material: p.material, process_1: p.process_1 };
    const diff = FIELDS.filter((k) => was[k] !== undefined && (was[k] ?? null) !== (is[k] ?? null));
    if (!diff.length) same++;
    else console.log(`${s.name ?? p.title}: ${diff.map((k) => `${k}: sent ${JSON.stringify(was[k])}, now ${JSON.stringify(is[k])}`).join("; ")}\n   sent because: ${s.reason}`);
  }
  console.log(`Sent ${sent.at.slice(0, 10)}: ${same} of ${sent.parts.length} kept as sent, ${waiting} still waiting in To Review.`);
}

// Suggest's draft and a grouping made on a blind copy, against the codes the team gave.
async function scoreGroups(sys: System) {
  const truth = JSON.parse(readFileSync(join(sys.dir.replace(/-blind$/, ""), "answers.json"), "utf8")) as Record<string, string>;
  const groups = JSON.parse(readFileSync(join(sys.dir, "groups.json"), "utf8")) as Record<string, number[]>;
  const found = new Map(Object.entries(groups).flatMap(([s, list]) => list.map((n) => [String(n), s] as const)));
  const text = readFileSync(join(sys.dir, "parts.txt"), "utf8");
  const suggest = new Map([...text.matchAll(/\n#(\d+) [^\n]*(?:\n {3}[^\n]*)*?Suggest puts it in (\d+)/g)].map((m) => [m[1], m[2]] as const));
  for (const [who, map] of [["groups.json", found], ["Suggest", suggest]] as const) {
    const group = score(new Map([...map].map(([n, s]) => [n, s.length === 3 ? s[1] : s[0]])), (n) => truth[n]?.[1]);
    const sub = score(map, (n) => truth[n]);
    const placed = Object.keys(truth).filter((n) => map.has(n)).length;
    console.log(`${who}: by group ${f(group.placed * 100)}% right (ARI ${f(group.ari, 2)}), by sub-group ${f(sub.placed * 100)}% (ARI ${f(sub.ari, 2)}); placed ${placed} of ${Object.keys(truth).length} coded parts`);
  }
}

async function main() {
  const system = () => openSystem(words[0] ?? "");
  switch (command) {
    case "systems":
      for (const r of await call<{ id: string; name: string; year: number; kind: string }[]>("list_robots")) {
        console.log(`${r.year} ${r.name} (${r.kind}) ${r.id}`);
        for (const s of await call<{ id: string; name: string; total: number }[]>("list_systems", { robot_id: r.id })) console.log(`   ${s.name}: ${s.total} parts, ${s.id}`);
      }
      return;
    case "read":
      return show(openSystem(options.has("step") ? await readStep(options.get("step")!) : await readSystem(words[0] ?? "")));
    case "show":
      return show(system());
    case "blind":
      return show(openSystem(blind(system())));
    case "score":
      return scoreGroups(system());
    case "picture":
      return pictures(system());
    case "part":
      return part(system(), Number(words[1]));
    case "stress":
      return stress(system(), Number(words[1]));
    case "call": {
      const json = words[1]?.startsWith("@") ? readFileSync(words[1].slice(1), "utf8") : (words[1] ?? "{}");
      const out = options.get("out") ?? join("cad-work", "sheet.png");
      let saved = false;
      const answer = await call(words[0], JSON.parse(json), (png) => {
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, png);
        saved = true;
      });
      console.log(JSON.stringify(answer, null, 1));
      if (saved) console.log(`Picture of the sheet: ${out}`);
      return;
    }
    case "send":
      return send(system());
    case "copies":
      return showCopies(system(), numbers(options.get("parts")));
    case "order":
      return showOrder(system());
    case "steps":
      if (options.has("check")) return checkSteps(system());
      if (options.has("redraw")) return redrawSteps(system(), options.get("redraw")!.split(","), options.has("apply"));
      if (options.has("send")) return sendSteps(system(), options.has("apply"));
      return drawSteps(system(), options.get("only")?.split(",") ?? []);
    case "fix":
      return showToFix(system());
    case "pull":
      return pullSteps(system());
    case "needs":
      return liveNeeds(system(), { from: options.get("from"), out: options.get("out"), send: options.has("send"), apply: options.has("apply") });
    case "compare":
      return compare(system());
    default:
      console.log(HELP);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
