// npm run print -- <command>: a 3D Printing pack's build for a Claude Code session
// (.claude/skills/print-builds, plan/print-builds.md, Harel 2027-01-01). It never talks to a printer.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { z } from "zod";
import { getMachine, MARK_TWO_ID } from "../../src/config/machines";
import { BAMBU_PRINTERS, MARK_TWO, OVERHANG, PLATE_GAP } from "../../src/config/printPlates";
import { bambuProject } from "../../src/lib/print/bambu3mf";
import { buildTotal, hoursText, type BuildPart, type BuildPlate, type Shape } from "../../src/lib/print/build";
import { features, featureText } from "../../src/lib/print/features";
import { lay, makePlates, plateParts, type Plate, type PlatePart } from "../../src/lib/print/plates";
import { cook, firstPlan, planSchema, planWords, PlanError } from "../../src/lib/print/recipe";
import { sidesOf } from "../../src/lib/print/side";
import { readStl, writeStl } from "../../src/lib/print/stl";
import { zip } from "../../src/lib/zip";
import { call } from "../cad/client";
import { colourName, drawLayer, layerAt, readGcode, type Move } from "./gcode";
import { canSlice, PartsMeet, slice } from "./slicer";

const HELP = `npm run print -- <command>
  packs                                 the 3D Printing packs that still have parts to make, with ids
  take <pack id> [--printer a1]         a pack's parts and released shapes into cad-work/prints/, with a first plan.json
  files <a.stl> [b.stl x4] --printer h2d [--material PLA]
                                        the same from STL files on this PC ("x4": four of it)
  show <folder> [n]                     what each part has (teeth, bores, holes by number), and the sides it can lie on
  slice <folder>                        plan.json -> the project for Bambu Studio, sliced here: time, grams, cm³ a kind of line,
                                        and a picture of the middle of each plate. The Markforged: an STL per plate, and a
                                        picture of how each is laid out
  layer <folder> <plate> <height mm> [--part n]
                                        a picture of one printed layer, whole plate or one part close up
  send <folder> [--note "..."] [--apply]
                                        the sliced build onto its pack in OrbitParts, in place of the one there. Without
                                        --apply it only shows what would be saved
Printers: ${[...Object.keys(BAMBU_PRINTERS), MARK_TWO_ID].join(", ")} (the Markforged: a Markforged pack takes it by itself)`;

const WORK = join(__dirname, "..", "..", "cad-work", "prints");
const argv = process.argv.slice(2);
const options = new Map<string, string>();
const words: string[] = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--apply") options.set("apply", "");
  else if (!argv[i].startsWith("--")) words.push(argv[i]);
  else options.set(argv[i].slice(2), argv[++i] ?? "");
}
const [command, ...rest] = words;

type JobPart = { n: number; id: string; name: string; quantity: number; material: string | null; high: boolean; down: [number, number, number] | null; file: string; made?: number; shape?: Shape; about?: unknown };
type Job = { name: string; pack: string | null; printer: string; parts: JobPart[]; out?: (JobPart & { why: string })[] };
// What `send` saves, as `slice` left it, and the plan it was made from.
type Build = { from: string; project: string; plates: BuildPlate[]; parts: BuildPart[] };
const planWord = (dir: string) => createHash("sha1").update(readFileSync(join(dir, "job.json"))).update(readFileSync(join(dir, "plan.json"))).digest("hex");
// `eiger`: what a person sets there by hand, for the Markforged (an STL carries no settings).
const planFile = z.array(planSchema.extend({ part: z.number().int().positive(), name: z.string().optional(), eiger: z.string().trim().max(500).default("") }));
type PackAnswer = { name: string; machine: string; printer: string | null; parts: (Omit<JobPart, "n" | "file" | "down"> & { down: JobPart["down"] })[] };
type FilesAnswer = { files: { part_id: string; url?: string; why_not?: string }[] };

const slug = (s: string) => s.replace(/[^\p{L}\p{N}.-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "pack";
const folder = (given: string | undefined) => {
  const at = [given ?? "", join(WORK, given ?? "")].find((p) => p && existsSync(join(p, "job.json")));
  if (!at) throw new PlanError(`No folder "${given ?? ""}" with a pack in it. Use take or files first.`);
  return at;
};
const jobOf = (dir: string) => JSON.parse(readFileSync(join(dir, "job.json"), "utf8")) as Job;
const meshOf = (dir: string, p: JobPart) => {
  const b = readFileSync(join(dir, p.file));
  return readStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
};
// null: the Markforged.
const printerOf = (id: string | null | undefined) => {
  if (id === MARK_TWO_ID) return null;
  if (!id || !BAMBU_PRINTERS[id]) throw new PlanError(`Which printer? --printer ${[...Object.keys(BAMBU_PRINTERS), MARK_TWO_ID].join(" | ")}`);
  return BAMBU_PRINTERS[id];
};
const nameOf = (id: string) => printerOf(id)?.name ?? "Mark Two";
const platePart = (dir: string, p: JobPart): PlatePart => ({ id: p.id, name: p.name, quantity: p.quantity, material: p.material, high: p.high, down: p.down, mesh: meshOf(dir, p) });

const jsonAt = <T>(file: string) => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null);

// Taken again, a pack keeps the plan already worked on: each part's own, by its id.
function save(job: Job, shapes: Map<string, Uint8Array>): string {
  const first = join(WORK, slug(job.name));
  const there = jsonAt<Job>(join(first, "job.json"));
  const dir = there && there.pack !== job.pack ? `${first}-${job.pack?.slice(0, 8) ?? "files"}` : first;
  const old = jsonAt<Job>(join(dir, "job.json"));
  const plans = jsonAt<{ part: number; name?: string }[]>(join(dir, "plan.json"));
  const before = new Map((old?.parts ?? []).flatMap((p) => (existsSync(join(dir, p.file)) ? [[p.id, { n: p.n, stl: readFileSync(join(dir, p.file)) }] as const] : [])));
  mkdirSync(join(dir, "stl"), { recursive: true });
  for (const p of job.parts) writeFileSync(join(dir, p.file), shapes.get(p.id)!);
  writeFileSync(join(dir, "job.json"), JSON.stringify(job, null, 1));
  // A Bambu plan says nothing to the Markforged, nor the other way.
  const moved = !!old && (old.printer === MARK_TWO_ID) !== (job.printer === MARK_TWO_ID);
  const plan = job.parts.map((p) => {
    const was = before.get(p.id);
    const kept = was && plans?.find((x) => x.part === was.n);
    const same = was && !moved && Buffer.compare(was.stl, shapes.get(p.id)!) === 0;
    if (kept && same) return { ...kept, part: p.n, name: p.name };
    if (kept) console.log(`${moved ? "OTHER PRINTER" : "NEW SHAPE"}: ${p.name} changed since its plan was made, so it has a first plan again. The old one: ${JSON.stringify(kept)}`);
    if (job.printer === MARK_TWO_ID) return { part: p.n, name: p.name, eiger: "", why: "" };
    const part = platePart(dir, p);
    const down = lay(part, false)?.flat.down ?? [0, 0, -1];
    return { part: p.n, name: p.name, ...firstPlan(features(part.mesh), down as [number, number, number]), why: "" };
  });
  writeFileSync(join(dir, "plan.json"), JSON.stringify(plan, null, 2));
  return dir;
}

function show(dir: string, only?: number) {
  const job = jobOf(dir);
  const mark = job.printer === MARK_TWO_ID;
  console.log(`${job.name}, ${nameOf(job.printer)}: ${dir}`);
  for (const p of job.parts) {
    if (only && p.n !== only) continue;
    const part = platePart(dir, p);
    console.log(`\n${p.n}. ${p.name}: ${p.quantity} x, ${p.material ?? `no material (taken as ${mark ? "Onyx" : "PLA"})`}${p.high ? ", High infill" : ""}`);
    const box = [0, 1, 2].map((k) => part.mesh.positions.reduce(([a, b], v, i) => (i % 3 === k ? [Math.min(a, v), Math.max(b, v)] : [a, b]), [Infinity, -Infinity]));
    console.log(`   box: ${box.map(([a, b], k) => `${"xyz"[k]} ${a.toFixed(1)} to ${b.toFixed(1)}`).join(", ")}`);
    const used = lay(part, mark)?.flat.down.map((x) => Math.round(x * 1000) / 1000);
    sidesOf(part.mesh, mark ? OVERHANG.markforged : OVERHANG.bambu)
      .slice(0, 4)
      .forEach((s, i) => console.log(`   side ${i + 1}: down [${s.down.map((x) => Math.round(x * 1000) / 1000 || 0).join(", ")}], ${s.height.toFixed(1)} high, ${s.support > 1 ? `supports (${Math.round(s.support / 1000)})` : "no supports"}${used && s.down.every((x, k) => Math.abs(x - used[k]) < 0.01) ? "  <- used unless the plan says another" : ""}`));
    const list = features(part.mesh);
    for (const f of list) console.log(`   ${featureText(f)}, along [${[0, 1, 2].map((k) => Math.round((f.b[k] - f.a[k]) / Math.hypot(...[0, 1, 2].map((j) => f.b[j] - f.a[j])) * 1000) / 1000 || 0).join(", ")}] from [${f.a.map((x) => x.toFixed(1)).join(", ")}]`);
    if (!list.length) console.log("   nothing round found: give areas as a box or a tube");
    if (p.about) console.log(`   ${JSON.stringify(p.about)}`);
  }
}

// The Markforged's plates: every copy where it lies, as one STL a plate, and a picture of each.
function eigerPlates(dir: string, parts: PlatePart[], plates: Plate[]): [string, Uint8Array][] {
  const at = join(dir, "eiger");
  rmSync(at, { recursive: true, force: true });
  mkdirSync(at, { recursive: true });
  const meshes = new Map(parts.map((p) => [p.id, p.mesh]));
  return plates.map((plate, i) => {
    const line = (a: number[], b: number[], kind = "Outer wall"): Move => ({ kind, x0: a[0], y0: a[1], x1: b[0], y1: b[1], e: 0, w: 0.8 });
    const moves = plate.copies.flatMap((c) => c.outline.map((p, k) => line(p, c.outline[(k + 1) % c.outline.length])));
    const bed = [[0, 0], [MARK_TWO.w, 0], [MARK_TWO.w, MARK_TWO.d], [0, MARK_TWO.d]];
    drawLayer({ z: 0, h: 0, moves: [...bed.map((p, k) => line(p, bed[(k + 1) % 4], "Bed")), ...moves] }, join(dir, `plate-${i + 1}.png`));
    const stl = writeStl(plate.copies.map((c) => ({ mesh: meshes.get(c.partId)!, m: c.m })));
    const name = `plate-${i + 1}${plate.pulleys ? "-pulleys" : ""}.stl`;
    writeFileSync(join(at, name), stl);
    return [name, stl];
  });
}

async function make(dir: string) {
  const job = jobOf(dir);
  const from = planWord(dir);
  rmSync(join(dir, "build.json"), { force: true });
  const printer = printerOf(job.printer);
  const mark = !printer;
  const read = planFile.safeParse(JSON.parse(readFileSync(join(dir, "plan.json"), "utf8")));
  if (!read.success) throw new PlanError(read.error.issues.map((i) => `plan.json ${i.path.join(".")}: ${i.message}`).join("\n"));
  const special = new Map<string, string>();
  const parts = job.parts.map((p): PlatePart => {
    const plan = read.data.find((x) => x.part === p.n);
    const part = platePart(dir, p);
    if (!plan) return part;
    const turned = { ...part, down: plan.down ?? p.down ?? null };
    if (mark) {
      if (Object.keys(plan.settings).length || plan.areas.length || plan.layers.length) throw new PlanError(`Part ${p.n} (${p.name}): an STL carries no settings. Write in "eiger" what to set there by hand.`);
      special.set(p.id, plan.eiger);
      return turned;
    }
    if (plan.eiger) throw new PlanError(`Part ${p.n} (${p.name}): "eiger" is for the Markforged only.`);
    const down = lay(turned, false)?.flat.down as [number, number, number] | undefined;
    if (!down) return part;
    try {
      const found = features(part.mesh);
      special.set(p.id, planWords(plan, found));
      return { ...turned, recipe: cook(part.mesh, found, down, plan) };
    } catch (err) {
      throw err instanceof PlanError ? new PlanError(`Part ${p.n} (${p.name}): ${err.message}`) : err;
    }
  });
  const laid = parts.map((p) => lay(p, mark)).filter((l) => l !== null);
  const project = join(dir, `${slug(job.name)}-${job.printer}.${printer ? "3mf" : "zip"}`);
  const layOut = (gap: number) => {
    const { plates, left } = makePlates(laid, printer, gap);
    if (!plates.length) throw new PlanError(`Nothing to print. ${left.map((l) => l.why).join("; ")}`);
    const entries = printer ? bambuProject(parts, plates, printer) : [];
    writeFileSync(project, zip(printer ? entries : eigerPlates(dir, parts, plates), (raw) => deflateRawSync(raw)));
    writeFileSync(join(dir, "plates.json"), JSON.stringify(plates.map((p) => p.copies.map((c) => ({ part: job.parts.find((j) => j.id === c.partId)!.n, outline: c.outline })))));
    return { plates, left, entries };
  };
  let { plates, left, entries } = layOut(PLATE_GAP);
  const sayLeft = () => left.forEach((l) => console.log(`LEFT OUT: ${parts.find((p) => p.id === l.partId)?.name}: ${l.why}`));
  console.log(`Project: ${project}`);
  const keep = (sliced: { seconds: number; grams: number }[]) => {
    const build: Build = {
      from,
      project,
      plates: plates.map((p, i) => ({ material: p.material, seconds: sliced[i]?.seconds ?? null, grams: sliced[i]?.grams ?? null, parts: plateParts(p).map((c) => ({ id: c.partId, n: c.count })) })),
      parts: [...job.parts, ...(job.out ?? [])].map((p) => {
        const on = plates.reduce((n, x) => n + x.copies.filter((c) => c.partId === p.id).length, 0);
        const out = "why" in p ? String(p.why) : on < p.quantity ? (left.find((l) => l.partId === p.id)?.why ?? "Its shape couldn't be laid flat") : undefined;
        return { id: p.id, name: p.name, quantity: p.quantity, made: p.made ?? 0, shape: p.shape ?? { file: null, sig: null }, material: p.material, high: p.high, down: p.down, special: special.get(p.id) ?? "", why: read.data.find((x) => x.part === p.n)?.why ?? "", ...(out && { out }) };
      }),
    };
    writeFileSync(join(dir, "build.json"), JSON.stringify(build, null, 1));
  };
  if (!printer) {
    sayLeft();
    keep([]);
    plates.forEach((p, i) => console.log(`\nPlate ${i + 1}${p.pulleys ? ", pulleys" : ""}: ${plateParts(p).map((c) => `${c.count} x ${parts.find((x) => x.id === c.partId)?.name}`).join(", ")}`));
    return console.log("\nOne STL a plate is in eiger/, all of them in the zip. Pictures: plate-1.png… (each part's outline). Eiger slices: no time or grams here.");
  }
  if (!canSlice()) {
    sayLeft();
    keep([]);
    return console.log("This PC has no Bambu Studio: not sliced, so no time or grams.");
  }

  let sliced: Awaited<ReturnType<typeof slice>> | null = null;
  for (const wider of [12, 20, 30, null])
    try {
      sliced = await slice(entries, join(dir, "sliced"), printer, [...new Set(plates.map((p) => p.material))]);
      break;
    } catch (err) {
      if (!(err instanceof PartsMeet)) throw err;
      if (!wider) throw new PlanError(`The supports of ${err.message} still run into each other 30 mm apart. Lay one of them on another side.`);
      console.log(`The supports of ${err.message} run into each other: laid out again, ${wider} mm between parts.`);
      ({ plates, left, entries } = layOut(wider));
    }
  if (!sliced) return;
  sayLeft();
  keep(sliced);
  const was = jsonAt<{ seconds: number; grams: number }>(join(dir, "last.json"));
  sliced.forEach((s, i) => {
    const kinds = Object.entries(s.cm3).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.toLowerCase()} ${v.toFixed(1)}`);
    console.log(`\nPlate ${i + 1}, ${plates[i]?.material}: ${s.time}, ${s.grams.toFixed(0)} g, ${s.layers.length} layers`);
    console.log(`   ${plateParts(plates[i]).map((c) => `${c.count} x ${parts.find((p) => p.id === c.partId)?.name}`).join(", ")}`);
    console.log(`   cm³: ${kinds.join(", ")}`);
    drawLayer(layerAt(s, s.layers[s.layers.length - 1].z / 2), join(dir, `plate-${i + 1}.png`));
  });
  const sum = { seconds: sliced.reduce((t, s) => t + s.seconds, 0), grams: sliced.reduce((t, s) => t + s.grams, 0) };
  const hours = (x: number) => `${Math.floor(x / 3600)} h ${Math.round((x % 3600) / 60)} min`;
  console.log(`\nAll: ${hours(sum.seconds)}, ${sum.grams.toFixed(0)} g${was ? ` (last time ${hours(was.seconds)}, ${was.grams.toFixed(0)} g)` : ""}. Pictures: plate-1.png… (${colourName})`);
  writeFileSync(join(dir, "last.json"), JSON.stringify(sum));
}

async function send(dir: string, apply: boolean) {
  const job = jobOf(dir);
  if (!job.pack) throw new PlanError("This was made from files, not from a pack: there is nowhere to save it. Hand over the project file.");
  const build = jsonAt<Build>(join(dir, "build.json"));
  if (!build || build.from !== planWord(dir)) throw new PlanError("The plan changed since it was sliced, or it wasn't yet. Run slice first.");
  const silent = build.parts.filter((p) => !p.out && !p.why).map((p) => p.name);
  if (silent.length) throw new PlanError(`Say why in plan.json first, for: ${silent.join(", ")}.`);
  if (job.parts.some((p) => !p.shape)) throw new PlanError("This pack was taken by an older version of this tool. Take it again: its plan stays.");
  const total = buildTotal(build.plates);
  console.log(`${job.name}, ${nameOf(job.printer)}: ${build.plates.length} plate${build.plates.length === 1 ? "" : "s"}${total ? `, ${hoursText(total.seconds)}, ${total.grams.toFixed(0)} g` : ", not sliced here"}`);
  for (const p of build.parts) console.log(p.out ? `   NOT IN IT: ${p.name}: ${p.out}` : `   ${p.quantity} x ${p.name}: ${p.special || "nothing special"}. ${p.why}`);
  if (!apply) return console.log("Nothing sent. Add --apply to save it on the pack.");
  const file = readFileSync(build.project);
  const { file_key, put_url } = await call<{ file_key: string; put_url: string }>("print_build_upload_link", { pack_id: job.pack, bytes: file.length });
  const put = await fetch(put_url, { method: "PUT", body: new Uint8Array(file) });
  if (!put.ok) throw new Error(`The build didn't upload (${put.status}). Try again.`);
  const args = { pack_id: job.pack, file_key, printer: job.printer, plates: build.plates, parts: build.parts, ...(options.get("note") && { note: options.get("note") }), ai_name: "Claude" };
  const plan = await call<{ confirm_token: string; preview: Record<string, unknown> }>("save_print_build", args);
  if (plan.preview.replaces) console.log(`In place of ${String(plan.preview.replaces)}.`);
  await call("save_print_build", { ...args, confirm_token: plan.confirm_token });
  console.log("Saved on the pack's card.");
}

async function main() {
  if (command === "packs") {
    const { packs } = await call<{ packs: { id: string; name: string; machine: string; printer: string | null; robot: string; parts: number; pieces: number }[] }>("get_print_work");
    for (const p of packs) console.log(`${p.id}  ${p.name} (${p.robot}): ${p.pieces} pieces of ${p.parts} parts, ${p.printer ? BAMBU_PRINTERS[p.printer]?.name : p.machine}`);
    if (!packs.length) console.log("No 3D Printing pack has anything left to make.");
  } else if (command === "take") {
    const pack = await call<PackAnswer>("get_print_work", { pack_id: rest[0] });
    const printer = pack.machine === getMachine("3d-markforged")!.name ? MARK_TWO_ID : (options.get("printer") ?? pack.printer);
    printerOf(printer);
    const { files } = await call<FilesAnswer>("get_print_files", { pack_id: rest[0] });
    const shapes = new Map<string, Uint8Array>();
    for (const f of files) {
      if (!f.url) console.log(`LEFT OUT: ${pack.parts.find((p) => p.id === f.part_id)?.name}: ${f.why_not}`);
      else {
        const res = await fetch(f.url);
        if (!res.ok) throw new Error(`A shape didn't download (${res.status}). Try again.`);
        shapes.set(f.part_id, new Uint8Array(await res.arrayBuffer()));
      }
    }
    const parts = pack.parts.filter((p) => shapes.has(p.id)).map(({ id, name, quantity, material, high, down, made, shape, ...about }, i) => ({ n: i + 1, id, name, quantity, material, high, down, made, shape, file: `stl/${i + 1}.stl`, about }));
    const out = pack.parts.filter((p) => !shapes.has(p.id)).map(({ id, name, quantity, material, high, down, made, shape }) => ({ n: 0, id, name, quantity, material, high, down, made, shape, file: "", why: files.find((f) => f.part_id === id)?.why_not ?? "It has no file" }));
    if (!parts.length) throw new PlanError("None of its parts have a shape to print.");
    show(save({ name: pack.name, pack: rest[0], printer: printer!, parts, out }, shapes));
  } else if (command === "files") {
    printerOf(options.get("printer"));
    const shapes = new Map<string, Uint8Array>();
    const parts: JobPart[] = [];
    for (const w of rest) {
      const times = /^x(\d+)$/.exec(w);
      if (times && parts.length) parts[parts.length - 1].quantity = Number(times[1]);
      else {
        const n = parts.length + 1;
        parts.push({ n, id: `file-${n}`, name: basename(w).replace(/\.stl$/i, ""), quantity: 1, material: options.get("material") ?? (options.get("printer") === MARK_TWO_ID ? "Onyx" : "PLA"), high: false, down: null, file: `stl/${n}.stl` });
        shapes.set(`file-${n}`, new Uint8Array(readFileSync(w)));
      }
    }
    if (!parts.length) throw new PlanError("Which STL files?");
    show(save({ name: parts.length > 1 ? `${parts[0].name} and ${parts.length - 1} more` : parts[0].name, pack: null, printer: options.get("printer")!, parts }, shapes));
  } else if (command === "show") show(folder(rest[0]), Number(rest[1]) || undefined);
  else if (command === "slice") await make(folder(rest[0]));
  else if (command === "send") await send(folder(rest[0]), options.has("apply"));
  else if (command === "layer") {
    const dir = folder(rest[0]);
    if (jobOf(dir).printer === MARK_TWO_ID) throw new PlanError("The Markforged's layers are Eiger's to show.");
    const s = readGcode(join(dir, "sliced", `plate_${rest[1]}.gcode`));
    const layer = layerAt(s, Number(rest[2]));
    let frame: number[] | undefined;
    if (options.has("part")) {
      const plates = JSON.parse(readFileSync(join(dir, "plates.json"), "utf8")) as { part: number; outline: [number, number][] }[][];
      const copy = plates[Number(rest[1]) - 1]?.find((c) => c.part === Number(options.get("part")));
      if (!copy) throw new PlanError("That part isn't on that plate.");
      const [xs, ys] = [0, 1].map((k) => copy.outline.map((p) => p[k]));
      frame = [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3];
    }
    const file = join(dir, `plate-${rest[1]}-at-${rest[2]}${options.has("part") ? `-part-${options.get("part")}` : ""}.png`);
    drawLayer(layer, file, frame);
    console.log(`${file}\nAt ${layer.z} mm, a ${layer.h} mm layer. ${colourName}`);
  } else console.log(HELP);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
