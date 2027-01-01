// The plates as a Bambu Studio project (.3mf): each part once with its copies, which plate each is on, and the
// printer, process and filaments by their profiles' names. Settings we leave out come from those profiles on
// the computer that opens it; the ones we change are listed in `different_settings_to_system`, or Bambu Studio
// would put its own back. Laid out as Bambu Studio 2.5 writes its projects. Pure.
import { HIGH_INFILL, STRONG, type BambuPrinter } from "@/config/printPlates";
import type { Mat4 } from "@/lib/fab/layout";
import type { PlatePart, Plate } from "./plates";

const VERSION = "02.05.00.66"; // the one these files were tried with
const COLORS: Record<string, string> = { PLA: "#F2754E", PA612: "#3F3F46", PETG: "#38BDF8", TPU: "#A3E635", ABS: "#FBBF24", ASA: "#C084FC" };
const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n: number) => String(Math.round(n * 1e5) / 1e5 || 0);

// Where plate `i` of `n` stands on Bambu Studio's own desk: a grid of beds a fifth apart (PartPlate.cpp).
export function plateOrigin(i: number, n: number, bed: { w: number; d: number }): [number, number] {
  const root = Math.sqrt(n);
  const cols = root > Math.round(root) ? Math.round(root) + 1 : Math.round(root);
  return [(i % cols) * bed.w * 1.2, -Math.floor(i / cols) * bed.d * 1.2];
}

export function bambuProject(parts: PlatePart[], plates: Plate[], printer: BambuPrinter): [string, string][] {
  const materials = [...new Set(plates.map((p) => p.material))];
  const used = parts.filter((p) => plates.some((pl) => pl.copies.some((c) => c.partId === p.id)));
  const meshes: string[] = [];
  const objects: string[] = [];
  const items: string[] = [];
  const settings: string[] = [];
  const onPlate = plates.map(() => [] as string[]);
  let seen = 0;
  used.forEach((part, k) => {
    const [meshId, id] = [k * 2 + 1, k * 2 + 2];
    const { positions: P, indices: I } = part.mesh;
    // The mesh is written as it lies in its first copy, its middle at 0: Bambu Studio's own way.
    const first = plates.flatMap((p) => p.copies).find((c) => c.partId === part.id)!;
    const turn = (m: Mat4, x: number, y: number, z: number) => [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z];
    const at: number[][] = [];
    for (let i = 0; i < P.length; i += 3) at.push(turn(first.m, P[i], P[i + 1], P[i + 2]));
    const lo = [0, 1, 2].map((a) => at.reduce((s, p) => Math.min(s, p[a]), Infinity));
    const mid = [0, 1, 2].map((a) => (lo[a] + at.reduce((s, p) => Math.max(s, p[a]), -Infinity)) / 2);
    const v = at.map((p) => `<vertex x="${num(p[0] - mid[0])}" y="${num(p[1] - mid[1])}" z="${num(p[2] - mid[2])}"/>`);
    const t: string[] = [];
    for (let i = 0; i < I.length; i += 3) t.push(`<triangle v1="${I[i]}" v2="${I[i + 1]}" v3="${I[i + 2]}"/>`);
    meshes.push(`<object id="${meshId}" type="model"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`);
    objects.push(`<object id="${id}" type="model"><components><component p:path="/3D/Objects/parts.model" objectid="${meshId}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/></components></object>`);
    let instance = 0;
    plates.forEach((plate, i) => {
      const [ox, oy] = plateOrigin(i, plates.length, printer.bed);
      for (const c of plate.copies) {
        if (c.partId !== part.id) continue;
        // R · first = this copy, both turned the same side down: R is a turn about Z.
        const R = [0, 1, 2].map((r) => [0, 1, 2].map((s) => [0, 1, 2].reduce((n, a) => n + c.m[r * 4 + a] * first.m[s * 4 + a], 0)));
        const pos = [0, 1, 2].map((r) => R[r][0] * mid[0] + R[r][1] * mid[1] + R[r][2] * mid[2] + c.m[r * 4 + 3]);
        const move = [pos[0] + ox, pos[1] + oy, pos[2]];
        items.push(`<item objectid="${id}" transform="${[0, 1, 2].flatMap((s) => [0, 1, 2].map((r) => num(R[r][s]))).join(" ")} ${move.map(num).join(" ")}" printable="1"/>`);
        onPlate[i].push(`<model_instance><metadata key="object_id" value="${id}"/><metadata key="instance_id" value="${instance++}"/><metadata key="identify_id" value="${++seen}"/></model_instance>`);
      }
    });
    const material = plates.find((p) => p.copies.some((c) => c.partId === part.id))!.material;
    const infill = part.high ? `<metadata key="sparse_infill_density" value="${HIGH_INFILL}"/>` : "";
    const name = xml(part.name);
    settings.push(`<object id="${id}"><metadata key="name" value="${name}"/><metadata key="extruder" value="${materials.indexOf(material) + 1}"/>${infill}<part id="${meshId}" subtype="normal_part"><metadata key="name" value="${name}"/><metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/></part></object>`);
  });

  const ours: Record<string, string> = { enable_support: "1", support_type: "tree(auto)", ...(printer.strong && STRONG) };
  const project = {
    from: "project",
    name: "project_settings",
    version: VERSION,
    printer_settings_id: printer.preset,
    print_settings_id: printer.process,
    filament_settings_id: materials.map((m) => printer.filaments[m]),
    // Bambu Studio cuts every filament list to this one's length: without it the second filament is lost, and
    // PA612 would be printed as plain PLA at 200 degrees (tried 2027-01-01).
    filament_diameter: materials.map(() => "1.75"),
    filament_colour: materials.map((m) => COLORS[m] ?? "#9CA3AF"),
    inherits_group: ["", ...materials.map(() => ""), ""],
    different_settings_to_system: [Object.keys(ours).join(";"), ...materials.map(() => ""), ""],
    curr_bed_type: "Textured PEI Plate",
    ...ours,
  };
  const head = `<?xml version="1.0" encoding="UTF-8"?>\n`;
  const model = (body: string) =>
    `${head}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"><metadata name="Application">BambuStudio-${VERSION}</metadata><metadata name="BambuStudio:3mfVersion">1</metadata>${body}</model>`;
  const rel = (target: string) => `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="${target}" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  const names = new Map<string, number>();
  return [
    ["[Content_Types].xml", `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`],
    ["_rels/.rels", rel("/3D/3dmodel.model")],
    ["3D/3dmodel.model", model(`<resources>${objects.join("")}</resources><build>${items.join("")}</build>`)],
    ["3D/_rels/3dmodel.model.rels", rel("/3D/Objects/parts.model")],
    ["3D/Objects/parts.model", model(`<resources>${meshes.join("")}</resources><build/>`)],
    ["Metadata/project_settings.config", JSON.stringify(project, null, 1)],
    [
      "Metadata/model_settings.config",
      `${head}<config>${settings.join("")}${plates
        .map((p, i) => {
          const n = (names.get(p.material) ?? 0) + 1;
          names.set(p.material, n);
          return `<plate><metadata key="plater_id" value="${i + 1}"/><metadata key="plater_name" value="${xml(`${p.material} ${n}`)}"/><metadata key="locked" value="false"/>${onPlate[i].join("")}</plate>`;
        })
        .join("")}</config>`,
    ],
  ];
}
