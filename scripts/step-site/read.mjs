// A STEP file (an Onshape export) read into what Onshape's API would answer about it: each part's
// name, colour, exact faces and edges, mesh and mass, and where every copy sits. Written to
// cad-work/step-site/<name>/ (git-ignored) once, for stand-in.mjs. Free reader, installed on demand
// and never saved to package.json:  npm i --no-save replicad-opencascadejs
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { gzipSync } from "node:zlib";

// ---------- The file's own text: names, colours, copies ----------

function readText(file) {
  const all = new Map();
  for (const m of readFileSync(file, "utf8").matchAll(/^#(\d+)=([\s\S]*?);\r?$/gm)) all.set(Number(m[1]), m[2]);
  const refs = (id) => [...(all.get(id) ?? "").replace(/'(?:[^']|'')*'/g, "").matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
  const ofType = (t) => [...all].filter(([, s]) => s.startsWith(`${t}(`)).map(([id]) => id);
  const nameOf = (id) => (/'((?:[^']|'')*)'/.exec(all.get(id))?.[1] ?? "").replace(/''/g, "'").replace(/\\X2\\([0-9A-F]+)\\X0\\/g, (_, h) => h.match(/.{4}/g).map((c) => String.fromCharCode(parseInt(c, 16))).join(""));
  return { all, refs, ofType, nameOf };
}

export function plan(file) {
  const { all, refs, ofType, nameOf } = readText(file);
  const type = (id) => /^\(?([A-Z_0-9]+)/.exec(all.get(id) ?? "")?.[1];
  const nums = (id) => /\(([-\d.,Ee+\s]+)\)\s*\)$/.exec(all.get(id))[1].split(",").map(Number);

  const colour = new Map(); // solid → rgb
  for (const id of ofType("STYLED_ITEM")) {
    const solid = refs(id).at(-1);
    const seen = [refs(id)[0]];
    for (let i = 0; i < seen.length && !colour.has(solid); i++) {
      if (type(seen[i]) === "COLOUR_RGB") colour.set(solid, all.get(seen[i]).match(/[\d.]+(?=[,)])/g).slice(-3).map(Number));
      else seen.push(...refs(seen[i]));
    }
  }
  const isSolid = (id) => ["MANIFOLD_SOLID_BREP", "BREP_WITH_VOIDS"].includes(type(id));
  // A product's shape: product definition → its shape definition → representation → the solids in it.
  const shapeOfProduct = new Map();
  const defOf = new Map(ofType("PRODUCT_DEFINITION_SHAPE").map((id) => [id, refs(id)[0]]));
  for (const id of ofType("SHAPE_DEFINITION_REPRESENTATION")) shapeOfProduct.set(defOf.get(refs(id)[0]), refs(id)[1]);
  const solidsOf = new Map(); // representation → solids
  for (const id of ofType("SHAPE_REPRESENTATION_RELATIONSHIP")) {
    const [a, b] = refs(id);
    solidsOf.set(a, [...(solidsOf.get(a) ?? []), ...refs(b).filter(isSolid)]);
  }
  const axis = (id) => {
    const [o, z, x] = refs(id).map(nums);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const m = o.map((v) => v / 1000);
    return [x[0], y[0], z[0], m[0], x[1], y[1], z[1], m[1], x[2], y[2], z[2], m[2], 0, 0, 0, 1];
  };
  const parts = new Map(); // solid → { solid, name, colour, copies }
  const add = (solid, name, t) => {
    const p = parts.get(solid) ?? parts.set(solid, { solid, name, colour: colour.get(solid) ?? null, copies: [] }).get(solid);
    p.copies.push(t);
  };
  const placed = new Set();
  // A placed copy: its product's origin goes to the frame its transformation names in the assembly.
  for (const id of ofType("CONTEXT_DEPENDENT_SHAPE_REPRESENTATION")) {
    const [rel, pds] = refs(id);
    const nauo = defOf.get(pds);
    const rep = shapeOfProduct.get(refs(nauo)[1]);
    const move = refs(refs(rel)[2]);
    for (const s of solidsOf.get(rep) ?? []) {
      placed.add(s);
      add(s, nameOf(s), axis(move[0]));
    }
  }
  // Parts used once are written straight into the top assembly, where they sit.
  for (const s of [...ofType("MANIFOLD_SOLID_BREP"), ...ofType("BREP_WITH_VOIDS")]) if (!placed.has(s)) add(s, nameOf(s), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  // Each solid as a small STEP file of its own, so names and shapes can't get mixed up.
  const context = [...all].find(([, s]) => s.includes("GEOMETRIC_REPRESENTATION_CONTEXT(3)"))[0];
  const text = (solid) => {
    const seen = new Set([solid, context]);
    for (const id of seen) for (const r of refs(id)) seen.add(r);
    const n = 9_000_000;
    return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF {1 0 10303 442 1 1 4}'));\nENDSEC;\nDATA;\n${[...seen].map((id) => `#${id}=${all.get(id)};`).join("\n")}
#${n}=APPLICATION_CONTEXT('');\n#${n + 1}=PRODUCT_CONTEXT('',#${n},'mechanical');\n#${n + 2}=PRODUCT('p','p','',(#${n + 1}));\n#${n + 3}=PRODUCT_DEFINITION_FORMATION('','',#${n + 2});\n#${n + 4}=PRODUCT_DEFINITION_CONTEXT('part definition',#${n},'design');\n#${n + 5}=PRODUCT_DEFINITION('design','',#${n + 3},#${n + 4});\n#${n + 6}=PRODUCT_DEFINITION_SHAPE('','',#${n + 5});\n#${n + 7}=ADVANCED_BREP_SHAPE_REPRESENTATION('',(#${solid}),#${context});\n#${n + 8}=SHAPE_DEFINITION_REPRESENTATION(#${n + 6},#${n + 7});\nENDSEC;\nEND-ISO-10303-21;\n`;
  };
  const top = ofType("PRODUCT").map(nameOf).find((n) => n && n !== "0") ?? "STEP file";
  return { top, parts: [...parts.values()], text };
}

// ---------- One solid's geometry (OpenCascade) ----------

export function geometry(oc, stepText) {
  let t0 = Date.now();
  const laps = {};
  const lap = (k) => {
    laps[k] = Date.now() - t0;
    t0 = Date.now();
  };
  oc.FS.writeFile("/one.step", stepText);
  const reader = new oc.STEPControl_Reader();
  reader.ReadFile("/one.step");
  reader.TransferRoots();
  const read = reader.OneShape();
  lap("read");
  // The exporter cuts every round face and circle in halves; Onshape keeps them whole.
  const unify = new oc.ShapeUpgrade_UnifySameDomain(read, true, true, false);
  unify.Build();
  const shape = unify.Shape();
  lap("unify");
  const T = oc.TopAbs_ShapeEnum;
  const xyz = (p) => {
    const at = [p.X(), p.Y(), p.Z()];
    p.delete();
    return at;
  };
  const each = (s, kind, cast) => {
    const out = [];
    for (const e = new oc.TopExp_Explorer(s, kind, T.TopAbs_SHAPE); e.More(); e.Next()) out.push(cast(e.Current()));
    return out;
  };
  const code = (v) => (typeof v === "object" ? v.value : v);
  const names = (e) => {
    const of = new Map(Object.entries(e).map(([k, v]) => [code(v), k.replace("GeomAbs_", "")]));
    return (v) => of.get(code(v)) ?? String(v).replace("GeomAbs_", "");
  };
  const enumName = names(oc.GeomAbs_SurfaceType);
  const curveName = names(oc.GeomAbs_CurveType);
  const reversed = (s) => code(s.Orientation()) === code(T.TopAbs_REVERSED ?? oc.TopAbs_Orientation.TopAbs_REVERSED);

  // One mesh of the whole solid (0.5 mm, 0.35 rad, as the app asks Onshape), in one call: a call per
  // point is what makes this slow. Its groups are the faces, in the explorer's order.
  const data = oc.ReplicadMeshExtractor.extract(shape, 0.5, 0.35, true);
  const read32 = (Kind, at, n) => Array.from(new Kind(oc.memory.buffer, at, n));
  const positions = read32(Float32Array, data.getVerticesPtr(), data.getVerticesSize());
  const indices = read32(Uint32Array, data.getTrianglesPtr(), data.getTrianglesSize());
  const groups = read32(Uint32Array, data.getFaceGroupsPtr(), data.getFaceGroupsSize());
  data.delete();
  lap("mesh");
  const faces = [];
  const edges = [];
  const drawn = new Map(); // each edge once (two faces share it): its hash → the edges with it, with their ends
  for (const f of each(shape, T.TopAbs_FACE, oc.TopoDS.Face)) {
    const flip = reversed(f);
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const [from, count] = groups.slice(faces.length * 3, faces.length * 3 + 2);
    for (let i = from; i < from + count; i++) for (let k = 0; k < 3; k++) [box[k], box[k + 3]] = [Math.min(box[k], positions[indices[i] * 3 + k]), Math.max(box[k + 3], positions[indices[i] * 3 + k])];
    const s = new oc.BRepAdaptor_Surface(f, true);
    const kind = enumName(s.GetType());
    const surface = { type: { Plane: "PLANE", Cylinder: "CYLINDER", Cone: "CONE", Sphere: "SPHERE", Torus: "TORUS", SurfaceOfRevolution: "REVOLVED", SurfaceOfExtrusion: "EXTRUDED" }[kind] ?? "OTHER" };
    let inward = false;
    const v = (d) => ({ x: d.X(), y: d.Y(), z: d.Z() });
    if (kind === "Plane") {
      const p = s.Plane().Position();
      const n = v(p.Direction());
      const k = (p.Direct() ? 1 : -1) * (flip ? -1 : 1);
      surface.normal = { x: n.x * k, y: n.y * k, z: n.z * k }; // outward
    } else if (kind === "Cylinder") {
      const c = s.Cylinder();
      surface.axis = v(c.Axis().Direction());
      surface.radius = c.Radius() / 1000;
      inward = flip === c.Position().Direct(); // the material is outside it: a hole or an inner corner
    } else if (kind === "Sphere" || kind === "Torus") inward = flip;
    const props = new oc.GProp_GProps();
    oc.BRepGProp.SurfaceProperties(f, props, false, false);
    const area = props.Mass() / 1e6;
    props.delete();
    s.delete();
    // Borders: a full round face is one loop with a seam here and two rims (or one) in Onshape.
    let loops = 0;
    for (const w of each(f, T.TopAbs_WIRE, oc.TopoDS.Wire)) {
      const own = [];
      for (const e of each(w, T.TopAbs_EDGE, oc.TopoDS.Edge)) {
        if (oc.BRep_Tool.Degenerated(e) || oc.BRep_Tool.IsClosed(e, f)) continue;
        const hash = oc.ReplicadShapeHasher.HashCode(e, 2147483647);
        const known = drawn.get(hash)?.find((d) => d.e.IsSame(e));
        if (known) {
          own.push(known);
          continue;
        }
        const c = new oc.BRepAdaptor_Curve(e);
        const [t0, t1] = [c.FirstParameter(), c.LastParameter()];
        const at = (t) => xyz(c.Value(t));
        let pts = [at(t0), at(t1)];
        const type = curveName(c.GetType());
        if (type === "Circle" || type === "Ellipse") {
          // Even steps of at most 0.1 rad and 0.05 mm off the arc, as the app asks Onshape.
          const mid = at((t0 + t1) / 2);
          const r = Math.hypot(...mid.map((x, i) => x - pts[0][i])) / 2 / Math.max(1e-6, Math.abs(Math.sin((t1 - t0) / 4)));
          const n = Math.max(2, Math.ceil((t1 - t0) / Math.min(0.1, 2 * Math.acos(Math.max(0, 1 - 0.05 / Math.max(r, 0.05))))));
          pts = [pts[0], ...Array.from({ length: n - 1 }, (_, i) => at(t0 + ((t1 - t0) * (i + 1)) / n)), pts[1]];
        } else if (type !== "Line") {
          // Any other curve: halved until the middle of each piece lies on its chord.
          const split = (u, p, w, q, depth) => {
            const k = (u + w) / 2;
            const m = at(k);
            const flat = Math.hypot(...m.map((x, i) => x - (p[i] + q[i]) / 2));
            return depth >= 7 || (depth >= 2 && flat < Math.max(0.01, Math.min(0.05, 0.025 * Math.hypot(...q.map((x, i) => x - p[i]))))) ? [q] : [...split(u, p, k, m, depth + 1), ...split(k, m, w, q, depth + 1)];
          };
          pts = [pts[0], ...split(t0, pts[0], t1, pts[1], 0)];
        }
        if (pts.length > 2 && Math.hypot(...pts[0].map((x, i) => x - pts.at(-1)[i])) < 1e-4) pts[pts.length - 1] = [...pts[0]];
        c.delete();
        const edge = { e, a: pts[0], b: pts.at(-1) };
        drawn.set(hash, [...(drawn.get(hash) ?? []), edge]);
        own.push(edge);
        edges.push(pts);
      }
      // Chains of edges that touch end to end.
      const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-3;
      const left = [...own];
      while (left.length) {
        const chain = [left.pop()];
        for (let i = 0; i < chain.length; i++) for (let j = left.length - 1; j >= 0; j--) if ([left[j].a, left[j].b].some((p) => near(p, chain[i].a) || near(p, chain[i].b))) chain.push(...left.splice(j, 1));
        loops++;
      }
    }
    faces.push({ id: `J${(faces.length + 1).toString(36).toUpperCase()}`, area, orientation: !inward, box, tris: [from, count], surface, loops });
  }
  lap("faces");
  const volume = new oc.GProp_GProps();
  oc.BRepGProp.VolumeProperties(shape, volume, false, false, false);
  lap("volume");
  if (process.env.STEP_TIMES) console.log(stepText.length, faces.length, JSON.stringify(laps));
  return { faces, edges, positions, indices, volume: Math.abs(volume.Mass()) / 1e9, area: faces.reduce((t, f) => t + f.area, 0), inertia: inertia(positions, indices) };
}

// Principal moments (m⁵, density 1) from the mesh: the same shape gives the same numbers wherever it sits.
function inertia(p, idx) {
  let vol = 0;
  const c = [0, 0, 0];
  const s = [0, 0, 0, 0, 0, 0]; // xx yy zz xy yz zx
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, d] = [idx[i], idx[i + 1], idx[i + 2]].map((k) => [p[3 * k] / 1000, p[3 * k + 1] / 1000, p[3 * k + 2] / 1000]);
    const det = a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0]);
    vol += det / 6;
    for (let k = 0; k < 3; k++) c[k] += (det / 24) * (a[k] + b[k] + d[k]);
    [[0, 0], [1, 1], [2, 2], [0, 1], [1, 2], [2, 0]].forEach(([u, v], k) => {
      s[k] += (det / 120) * ((a[u] + b[u] + d[u]) * (a[v] + b[v] + d[v]) + a[u] * a[v] + b[u] * b[v] + d[u] * d[v]);
    });
  }
  if (!vol) return [0, 0, 0];
  const g = c.map((x) => x / vol);
  const [xx, yy, zz, xy, yz, zx] = [s[0] - vol * g[0] ** 2, s[1] - vol * g[1] ** 2, s[2] - vol * g[2] ** 2, s[3] - vol * g[0] * g[1], s[4] - vol * g[1] * g[2], s[5] - vol * g[2] * g[0]];
  // Eigenvalues of the symmetric matrix [[A,-xy,-zx],[-xy,B,-yz],[-zx,-yz,C]].
  const [A, B, C] = [yy + zz, xx + zz, xx + yy];
  const q = (A + B + C) / 3;
  const off = xy ** 2 + yz ** 2 + zx ** 2;
  const r = Math.sqrt(((A - q) ** 2 + (B - q) ** 2 + (C - q) ** 2 + 2 * off) / 6);
  if (r < 1e-20) return [A, B, C];
  const m = [[(A - q) / r, -xy / r, -zx / r], [-xy / r, (B - q) / r, -yz / r], [-zx / r, -yz / r, (C - q) / r]];
  const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const phi = Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3;
  const e1 = q + 2 * r * Math.cos(phi);
  const e3 = q + 2 * r * Math.cos(phi + (2 * Math.PI) / 3);
  return [e3, 3 * q - e1 - e3, e1];
}

export async function openCascade() {
  let load;
  try {
    load = (await import("replicad-opencascadejs")).default;
  } catch {
    throw new Error("Reading STEP needs one more package: npm i --no-save replicad-opencascadejs");
  }
  const wasm = readFileSync(fileURLToPath(import.meta.resolve("replicad-opencascadejs/wasm")));
  // The module keeps its memory to itself; it's taken here, where it's made, to read meshes in one go.
  let memory;
  const instantiateWasm = (imports, done) => {
    WebAssembly.instantiate(wasm, imports).then(({ instance, module }) => {
      memory = Object.values(instance.exports).find((x) => x instanceof WebAssembly.Memory);
      done(instance, module);
    });
    return {};
  };
  const oc = await load({ instantiateWasm, print: () => {}, printErr: () => {} });
  oc.memory = memory;
  return oc;
}

export const slug = (file) => file.split(/[\\/]/).at(-1).replace(/\.(step|stp)$/i, "").replace(/[^\w.-]+/g, "_");
export const WORK = fileURLToPath(new URL("../../cad-work/step-site/", import.meta.url));

// Reads the file with a few workers side by side; returns the folder it wrote.
export async function readStepFile(file, { only } = {}) {
  const started = Date.now();
  const { top, parts, text } = plan(file);
  const dir = join(WORK, slug(file));
  mkdirSync(join(dir, "solids"), { recursive: true });
  // The biggest first, so no worker is left alone with one at the end.
  const todo = parts.filter((p) => !only || only.test(p.name)).map((p) => ({ ...p, text: text(p.solid) })).sort((a, b) => b.text.length - a.text.length);
  if (process.env.STEP_TIMES) console.log("plan", Date.now() - started, "ms");
  const failed = [];
  const results = new Map();
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(6, availableParallelism() - 4)) }, async () => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { stepWorker: true } });
      const ask = (msg) => new Promise((ok, no) => {
        worker.once("message", ok);
        worker.once("error", no);
        worker.postMessage(msg);
      });
      for (let p = queue.shift(); p; p = queue.shift()) {
        const r = await ask({ text: p.text });
        worker.removeAllListeners("error");
        if (r.error || !r.faces.length) failed.push(`${p.name}: ${r.error ?? "no faces"}`);
        else results.set(p.solid, r);
      }
      await worker.terminate();
    }),
  );
  const out = [];
  for (const p of parts) {
    const g = results.get(p.solid);
    if (!g) continue;
    writeFileSync(join(dir, "solids", `${p.solid}.json.gz`), gzipSync(JSON.stringify({ faces: g.faces, edges: g.edges, positions: g.positions, indices: g.indices }), { level: 4 }));
    out.push({ ...p, volume: g.volume, area: g.area, inertia: g.inertia, faces: g.faces.length });
  }
  const id = createHash("sha1").update(readFileSync(file)).digest("hex").slice(0, 12);
  writeFileSync(join(dir, "system.json"), JSON.stringify({ id, file: file.split(/[\\/]/).at(-1), top, parts: out }));
  console.log(`Read ${out.length} parts, ${out.reduce((t, p) => t + p.copies.length, 0)} copies, ${out.reduce((t, p) => t + p.faces, 0)} faces in ${Math.round((Date.now() - started) / 1000)} s → ${dir}`);
  if (failed.length) console.log(`Not read: ${failed.join("; ")}`);
  return dir;
}

if (!isMainThread && workerData?.stepWorker) {
  const oc = await openCascade();
  parentPort.on("message", ({ text }) => {
    try {
      parentPort.postMessage(geometry(oc, text));
    } catch (err) {
      parentPort.postMessage({ error: String(err?.message ?? err) });
    }
  });
}
if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await readStepFile(process.argv[2], { only: process.argv[3] ? new RegExp(process.argv[3]) : undefined });
