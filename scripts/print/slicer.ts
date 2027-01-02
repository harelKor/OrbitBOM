// Slices a project with this PC's Bambu Studio, without opening it. Its command line needs every setting
// written out, so the profiles it has are read here each time and never copied into the repo.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { STRONG, type BambuPrinter } from "../../src/config/printPlates";
import { block } from "../../src/lib/print/samples";
import { writeStl } from "../../src/lib/print/stl";
import { zip } from "../../src/lib/zip";
import { readGcode, type Sliced } from "./gcode";

const EXE = process.env.BAMBU_STUDIO ?? "C:\\Program Files\\Bambu Studio\\bambu-studio.exe";
const PROFILES = join(process.env.APPDATA ?? "", "BambuStudio", "system", "BBL");
export const canSlice = () => existsSync(EXE) && existsSync(PROFILES);

const SETTINGS = "Metadata/project_settings.config";
type Json = Record<string, unknown>;
const where = new Map<string, string>();
function file(kind: string, name: string): string {
  if (![...where.keys()].some((k) => k.startsWith(`${kind}|`)))
    for (const f of readdirSync(join(PROFILES, kind), { recursive: true, encoding: "utf8" })) if (f.endsWith(".json")) where.set(`${kind}|${f.split(/[\\/]/).at(-1)!.slice(0, -5)}`, join(PROFILES, kind, f));
  const at = where.get(`${kind}|${name}`);
  if (!at) throw new Error(`Bambu Studio on this PC has no ${kind} profile "${name}". Open it once and let it update its profiles.`);
  return at;
}
// A profile with everything it takes from the ones it is based on.
function whole(kind: string, name: string): Json {
  const own = JSON.parse(readFileSync(file(kind, name), "utf8")) as Json;
  const from = [own.inherits, ...((own.include as string[] | undefined) ?? [])].filter((x): x is string => typeof x === "string" && !!x);
  const all = Object.assign({}, ...from.map((n) => whole(kind, n)), own) as Json;
  delete all.inherits;
  delete all.include;
  return all;
}

// Two parts on a plate print in the same place: their supports spread further than the gap between them.
export class PartsMeet extends Error {}
function run(dir: string, args: string[], minutes: number): Promise<void> {
  return new Promise((done, failed) =>
    execFile(EXE, [...args, "--debug", "2", "--outputdir", dir], { cwd: dir, maxBuffer: 1e9, timeout: minutes * 60_000, windowsHide: true }, (err, out, err2) => {
      writeFileSync(join(dir, "log.txt"), `${out}\n${err2}`);
      if (!err) return done();
      const meet = /gcode path conflicts found between (.+)/.exec(`${out}\n${err2}`)?.[1].trim();
      if (meet) return failed(new PartsMeet(meet));
      failed(new Error(`Bambu Studio's command line failed: ${err.message.split("\n")[0].slice(0, 200)} (its log: ${join(dir, "log.txt")})`));
    }),
  );
}

// One file out of a zip.
function unzip(zipped: Buffer, name: string): string {
  let at = zipped.readUInt32LE(zipped.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])) + 16);
  while (zipped.readUInt32LE(at) === 0x02014b50) {
    const [size, n, extra, note, from] = [zipped.readUInt32LE(at + 20), zipped.readUInt16LE(at + 28), zipped.readUInt16LE(at + 30), zipped.readUInt16LE(at + 32), zipped.readUInt32LE(at + 42)];
    if (zipped.toString("utf8", at + 46, at + 46 + n) === name) {
      const start = from + 30 + zipped.readUInt16LE(from + 26) + zipped.readUInt16LE(from + 28);
      const raw = zipped.subarray(start, start + size);
      return (zipped.readUInt16LE(at + 10) ? inflateRawSync(raw) : raw).toString("utf8");
    }
    at += 46 + n + extra + note;
  }
  throw new Error(`No ${name} in it.`);
}

// Every setting of a printer with its materials, as Bambu Studio itself writes them: it is given a small cube
// and its profiles, and asked to save a project. (Our own merge of the profiles lacked 119 of them, and a
// project with settings missing crashes its command line.)
// Kept beside the packs until Bambu Studio's profiles or ours change: it takes half a minute.
async function everySetting(work: string, printer: BambuPrinter, materials: string[]): Promise<Json> {
  const ours = { enable_support: "1", support_type: "tree(auto)", ...(printer.strong && STRONG) };
  const version = (JSON.parse(readFileSync(`${PROFILES}.json`, "utf8")) as { version?: string }).version;
  const key = createHash("sha1").update(JSON.stringify([version, printer.preset, printer.process, materials.map((m) => printer.filaments[m]), ours])).digest("hex").slice(0, 12);
  const dir = join(work, ".profiles", key);
  const kept = join(dir, "every.json");
  if (existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8")) as Json;
  mkdirSync(dir, { recursive: true });
  const write = (kind: string, name: string, as: string, over: Json = {}) => {
    const at = join(dir, `${as}.json`);
    writeFileSync(at, JSON.stringify({ ...whole(kind, name), ...over, from: "system", type: kind }));
    return at;
  };
  const machine = write("machine", printer.preset, "machine");
  const process_ = write("process", printer.process, "process", ours);
  const filaments = materials.map((m, i) => write("filament", printer.filaments[m], `filament${i + 1}`));
  // A cube a material, or the ones nothing is printed in are dropped.
  const cubes = materials.map((_, i) => {
    writeFileSync(join(dir, `cube${i + 1}.stl`), writeStl([{ mesh: block(10, 10, 10), m: [1, 0, 0, 20 * i, 0, 1, 0, 0, 0, 0, 1, 0] }]));
    return join(dir, `cube${i + 1}.stl`);
  });
  await run(dir, ["--load-settings", `${machine};${process_}`, "--load-filaments", filaments.join(";"), "--load-filament-ids", materials.map((_, i) => i + 1).join(","), "--export-3mf", "every.3mf", ...cubes], 2);
  const all = unzip(readFileSync(join(dir, "every.3mf")), SETTINGS);
  const got = (JSON.parse(all) as { filament_settings_id?: string[] }).filament_settings_id;
  if (got?.length !== materials.length) throw new Error(`Bambu Studio kept ${got?.length ?? 0} of ${materials.length} filaments.`);
  writeFileSync(kept, all);
  return JSON.parse(all) as Json;
}

// `files`: the project as `bambuProject` makes it, its few settings swapped for all of them.
export async function slice(files: [string, string][], dir: string, printer: BambuPrinter, materials: string[]): Promise<Sliced[]> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const all = await everySetting(join(dir, "..", ".."), printer, materials);
  const project = join(dir, "to-slice.3mf");
  writeFileSync(project, zip(files.map(([name, text]) => [name, name === SETTINGS ? JSON.stringify({ ...all, curr_bed_type: "Textured PEI Plate" }) : text]), (raw) => deflateRawSync(raw)));
  await run(dir, ["--slice", "0", project], 15);
  const plates = readdirSync(dir).filter((f) => /^plate_\d+\.gcode$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)));
  if (!plates.length) throw new Error(`Bambu Studio sliced nothing (its log: ${join(dir, "log.txt")})`);
  return plates.map((f) => readGcode(join(dir, f)));
}
