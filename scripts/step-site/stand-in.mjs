// Answers, on this computer only, what the app asks of Onshape's API and of R2 file storage, from a
// STEP file read by read.mjs. The app's own code then runs unchanged: BOM, versions, 3D, drawings.
// What "changed in Onshape" is a list of edits kept in onshape.json, one microversion per edit.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { WORK } from "./read.mjs";
import { STAND_IN, STAND_IN_PORT } from "./settings.mjs";

const hex = (text) => createHash("sha1").update(text).digest("hex").slice(0, 24);

// ---------- The document ----------

const library = (name) => !/^1\d{3}-\d\d-|^Part \d|(Low|High|Mid)\d/.test(name);
const partIdOf = (solid) => {
  let s = "";
  for (let n = solid; n; n = Math.floor(n / 52)) s += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"[n % 52];
  return `J${s}D`;
};

function openDocument(dir) {
  const system = JSON.parse(readFileSync(join(dir, "system.json"), "utf8"));
  const id = (what) => hex(`${system.id}|${what}`);
  const [did, wid, asm, lib, libV] = ["document", "workspace", "assembly", "library", "library version"].map(id);
  const file = join(dir, "onshape.json");
  const START = "2026-12-01T08:00:00.000Z";
  const fresh = () => ({ edits: [], mvs: [{ id: id("mv0"), at: START, edits: 0 }], versions: [{ id: id("v0"), name: "Start", createdAt: START, mv: id("mv0"), parent: null }] });
  let doc = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fresh();
  const save = () => writeFileSync(file, JSON.stringify(doc, null, 1));
  const head = () => doc.mvs.at(-1);

  // The parts at one microversion: the file's, with the edits made up to then.
  const kept = new Map();
  function partsAt(n) {
    if (kept.has(n)) return kept.get(n);
    const parts = new Map(system.parts.map((p) => [partIdOf(p.solid), { ...p, id: partIdOf(p.solid), lib: library(p.name), studio: library(p.name) ? "Library" : (/^\d{4}-\d\d-(\d{3})-/.exec(p.name)?.[1] ?? "Other") }]));
    for (const e of doc.edits.slice(0, n)) {
      const p = parts.get(e.id);
      if (e.op === "add") parts.set(e.id, { ...parts.get(e.from), id: e.id, name: e.name, copies: parts.get(e.from).copies.slice(0, 1).map((t) => t.map((x, i) => x + (e.move?.[{ 3: 0, 7: 1, 11: 2 }[i]] ?? 0))) });
      else if (!p) continue;
      else if (e.op === "remove") parts.delete(e.id);
      else if (e.op === "rename") parts.set(e.id, { ...p, name: e.name });
      else if (e.op === "copies") parts.set(e.id, { ...p, copies: [...p.copies, ...Array.from({ length: e.more }, (_, i) => p.copies[0].map((x, k) => (k === 11 ? x + 0.05 * (i + 1) : x)))] });
      else if (e.op === "thicker") parts.set(e.id, { ...p, by: (p.by ?? 1) * e.by, volume: p.volume * e.by, area: p.area * (1 + (e.by - 1) / 4), inertia: p.inertia.map((x) => x * e.by) });
    }
    kept.set(n, [...parts.values()]);
    return kept.get(n);
  }
  function change(edits) {
    doc.edits.push(...edits);
    doc.mvs.push({ id: id(`mv${doc.mvs.length}`), at: new Date().toISOString(), edits: doc.edits.length });
    save();
    return head().id;
  }

  // A workspace, version or microversion → its microversion.
  const mvOf = (d, wvm, wvmid) => {
    if (d === lib) return doc.mvs[0]; // the library never changes
    if (wvm === "w") return head();
    const mv = wvm === "v" ? doc.versions.find((v) => v.id === wvmid)?.mv : wvmid;
    return doc.mvs.find((m) => m.id === mv);
  };
  const studioId = (name) => id(`studio ${name}`);
  const studioNames = (d, parts) => [...new Set(parts.filter((p) => p.lib === (d === lib)).map((p) => p.studio))].sort();
  const revOf = (name, parts) => hex(parts.filter((p) => p.studio === name).map((p) => `${p.id}|${p.name}|${p.by ?? 1}`).join("\n"));

  const solids = new Map();
  function geometry(p) {
    const key = `${p.solid}|${p.by ?? 1}`;
    if (solids.has(key)) return solids.get(key);
    const g = JSON.parse(gunzipSync(readFileSync(join(dir, "solids", `${p.solid}.json.gz`))));
    if (p.by) {
      // Thicker along its thinnest side: flat faces stay flat and holes through it stay round.
      const lo = [0, 1, 2].map((k) => Math.min(...g.faces.map((f) => f.box[k])));
      const size = [0, 1, 2].map((k) => Math.max(...g.faces.map((f) => f.box[k + 3])) - lo[k]);
      const k = size.indexOf(Math.min(...size));
      const at = (v) => lo[k] + (v - lo[k]) * p.by;
      for (let i = k; i < g.positions.length; i += 3) g.positions[i] = at(g.positions[i]);
      for (const e of g.edges) for (const v of e) v[k] = at(v[k]);
      for (const f of g.faces) {
        f.box[k] = at(f.box[k]);
        f.box[k + 3] = at(f.box[k + 3]);
        if (Math.abs(f.surface.normal?.["xyz"[k]] ?? 0) < 0.9) f.area *= p.by;
      }
    }
    if (solids.size > 60) solids.delete(solids.keys().next().value);
    solids.set(key, g);
    return g;
  }

  const m = (v) => ({ x: v[0] / 1000, y: v[1] / 1000, z: v[2] / 1000 });
  const versionOut = (v) => ({ id: v.id, name: v.name, createdAt: v.createdAt, description: v.description ?? "", creator: { name: "Step site" }, microversion: v.mv, ...(v.parent ? { parent: { id: v.parent } } : {}) });
  const NAME = "57f3fb8efa3416c06701d60d";
  const props = (p) => ({ partId: p.id, properties: [{ name: "Name", propertyId: NAME, value: p.name }, { name: "Part number", propertyId: "57f3fb8efa3416c06701d60f", value: null }] });

  // One API answer, or null for anything Onshape would refuse here.
  function api(method, path, query, body) {
    if (path === `documents/${did}`) return { id: did, name: system.top, defaultWorkspace: { id: wid } };
    if (path === `documents/${lib}`) return { id: lib, name: "Library parts", defaultWorkspace: { id: id("library workspace") } };
    let r = /^documents\/d\/(\w+)\/(versions|workspaces)(?:\/(\w+))?$/.exec(path);
    if (r) {
      if (r[1] === lib) return r[3] === libV ? { id: libV, name: "V1", microversion: id("library mv") } : r[2] === "versions" && !r[3] ? [{ id: libV, name: "V1", createdAt: START, creator: { name: "Step site" } }] : null;
      if (r[1] !== did) return null;
      if (r[2] === "workspaces") return [{ id: wid, name: "Main", parent: { id: doc.versions.at(-1).id } }];
      if (r[3]) return doc.versions.filter((v) => v.id === r[3]).map(versionOut)[0] ?? null;
      if (method === "GET") return doc.versions.map(versionOut);
      const v = { id: id(`v${doc.versions.length}`), name: body.name, description: body.description, createdAt: new Date().toISOString(), mv: body.microversionId ?? head().id, parent: doc.versions.at(-1).id };
      doc.versions.push(v);
      save();
      return versionOut(v);
    }
    r = /^(documents|assemblies|parts|partstudios|metadata)\/d\/(\w+)\/([wvm])\/(\w+)(?:\/e\/(\w+))?(?:\/(.+))?$/.exec(path);
    if (!r || ![did, lib].includes(r[2])) return null;
    const [, kind, d, wvm, wvmid, eid, rest = ""] = r;
    const mv = mvOf(d, wvm, wvmid);
    if (!mv) return null;
    const all = partsAt(mv.edits);
    if (kind === "documents") {
      if (rest === "currentmicroversion") return { microversion: d === lib ? id("library mv") : mv.id };
      if (rest !== "elements") return null;
      const studios = studioNames(d, all).map((name) => ({ id: studioId(name), name: /^\d/.test(name) ? `${name} Part Studio` : name, elementType: "PARTSTUDIO", type: "Part Studio", microversionId: revOf(name, all) }));
      const only = query.get("elementType");
      const list = [...studios, ...(d === did ? [{ id: asm, name: system.top, elementType: "ASSEMBLY", type: "Assembly", microversionId: mv.id }] : [])];
      return list.filter((e) => (!only || e.elementType === only) && (!query.get("elementId") || e.id === query.get("elementId")));
    }
    if (kind === "assemblies") {
      if (d !== did || eid !== asm) return null;
      if (rest === "bom") {
        const col = ["Name", "Part number", "Description", "Quantity", "Material"].map((name, i) => ({ id: `c${i}`, name }));
        return {
          headers: col,
          rows: all.map((p) => ({
            headerIdToValue: { c0: p.name, c1: null, c2: null, c3: p.copies.length, c4: null },
            itemSource: { documentId: p.lib ? lib : did, elementId: studioId(p.studio), partId: p.id, wvmType: p.lib ? "v" : wvm, wvmId: p.lib ? libV : wvmid },
          })),
        };
      }
      if (rest) return rest === "features" ? { features: [] } : null;
      const instances = all.flatMap((p) => p.copies.map((t, i) => ({ t, id: `M${hex(`${p.id}|${i}`).slice(0, 15)}`, name: `${p.name} <${i + 1}>`, type: "Part", suppressed: false, documentId: p.lib ? lib : did, elementId: studioId(p.studio), partId: p.id, configuration: "default", ...(p.lib ? { documentVersion: libV } : { documentMicroversion: mv.id }) })));
      return {
        rootAssembly: { documentId: did, elementId: asm, documentMicroversion: mv.id, configuration: "default", features: [], instances: instances.map(({ t: _, ...i }) => i), occurrences: instances.map((i) => ({ path: [i.id], transform: i.t, hidden: false, fixed: false })) },
        subAssemblies: [],
      };
    }
    // The rest is about one Part Studio.
    const here = all.filter((p) => studioId(p.studio) === eid);
    if (!here.length) return null;
    const asked = query.getAll("partId").flatMap((x) => x.split(","));
    const some = asked.length ? here.filter((p) => asked.includes(p.id)) : here;
    if (kind === "metadata") {
      if (rest === "p") return { items: here.map(props) };
      const p = here.find((x) => rest === `p/${x.id}`);
      if (!p) return null;
      const name = method === "POST" && body.properties?.find((x) => x.propertyId === NAME)?.value;
      if (name && d === did && wvm === "w") change([{ op: "rename", id: p.id, name }]);
      return props(p);
    }
    if (kind === "parts") return rest ? null : here.map((p) => ({ partId: p.id, name: p.name, bodyType: "solid", isFlattenedBody: false, appearance: look(p) }));
    if (rest === "massproperties") return { bodies: Object.fromEntries(some.map((p) => [p.id, { hasMass: false, volume: [p.volume, p.volume, p.volume], periphery: [p.area, p.area, p.area], principalInertia: p.inertia }])) };
    if (rest === "bodydetails")
      return { bodies: some.map((p) => ({ id: p.id, type: "solid", properties: { name: p.name, material: null }, faces: geometry(p).faces.map(({ tris: _, ...f }) => ({ ...f, box: { minCorner: m(f.box.slice(0, 3)), maxCorner: m(f.box.slice(3)) }, loops: Array.from({ length: f.loops }, (_, i) => ({ isOuter: !i, coedges: [] })) })) })) };
    if (rest === "tessellatededges") return { bodies: some.map((p) => ({ id: p.id, edges: geometry(p).edges.map((e, i) => ({ id: `E${i}`, vertices: e.map(m) })) })) };
    if (rest === "tessellatedfaces")
      return some.map((p) => {
        const g = geometry(p);
        const points = [];
        for (let i = 0; i < g.positions.length; i += 3) points.push(m(g.positions.slice(i, i + 3)));
        return { id: p.id, appearance: look(p), facetPoints: points, faces: g.faces.map(({ id, tris: [from, count] }) => ({ id, facets: Array.from({ length: count / 3 }, (_, i) => ({ indices: g.indices.slice(from + 3 * i, from + 3 * i + 3) })) })) };
      });
    return null;
  }
  const look = (p) => ({ color: Object.fromEntries((p.colour ?? [0.6, 0.6, 0.6]).map((c, i) => [["red", "green", "blue"][i], Math.round(c * 255)])), opacity: 255 });

  return {
    api,
    change,
    name: system.top,
    url: `https://step-site.onshape.com/documents/${did}/w/${wid}/e/${asm}`,
    dids: [did, lib],
    parts: () => partsAt(head().edits),
    reset: () => {
      doc = fresh();
      kept.clear();
      save();
    },
  };
}

// A few changes a team would make, to see Update BOM and the Commit window: `npm run step-site change`.
function exampleChanges(parts) {
  const by = (name) => parts.find((p) => p.name === name)?.id;
  const first = (test) => parts.find((p) => !p.lib && test(p));
  const plate = by("1691-26-441-12A") ?? first((p) => p.faces > 30)?.id;
  const gone = by("1691-26-441-15A") ?? first((p) => p.id !== plate)?.id;
  const from = by("1691-26-441-13A") ?? plate;
  const screw = by("Hex socket head cap screw M5x0.80 x 12") ?? parts.find((p) => p.lib)?.id;
  return [
    { op: "thicker", id: plate, by: 1.5 },
    { op: "remove", id: gone },
    { op: "copies", id: screw, more: 4 },
    { op: "add", id: "JNewPartD", from, name: "1691-26-441-16A", move: [0, 0, 0.12] },
  ].filter((e) => e.id);
}

// ---------- Files (R2) ----------

const FILES = join(WORK, "r2");
const onDisk = (key) => join(FILES, ...decodeURIComponent(key).split("/").map((s) => s.replace(/[<>:"|?*\\]/g, "_").replace(/^\.+$/, "_")));
const allFiles = (dir = FILES) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : e.name.endsWith("#type") ? [] : [join(dir, e.name)])) : []);
const xml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function files(req, res, url, body) {
  const [, , bucket, ...rest] = url.pathname.split("/");
  const key = rest.join("/");
  const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,HEAD", "access-control-allow-headers": "*", "access-control-expose-headers": "ETag,Content-Length" };
  const send = (status, headers = {}, out) => res.writeHead(status, { ...cors, ...headers }).end(out);
  if (req.method === "OPTIONS") return send(204);
  if (!key) {
    const prefix = url.searchParams.get("prefix") ?? "";
    const list = allFiles(join(FILES, bucket)).map((f) => ({ key: relative(join(FILES, bucket), f).split(sep).join("/"), at: statSync(f) })).filter((f) => f.key.startsWith(prefix));
    return send(200, { "content-type": "application/xml" }, `<ListBucketResult><IsTruncated>false</IsTruncated>${list.map((f) => `<Contents><Key>${xml(f.key)}</Key><LastModified>${f.at.mtime.toISOString()}</LastModified><Size>${f.at.size}</Size></Contents>`).join("")}</ListBucketResult>`);
  }
  const file = onDisk(`${bucket}/${key}`);
  if (req.method === "PUT") {
    const source = req.headers["x-amz-copy-source"];
    const from = source && onDisk(String(source).replace(/^\//, ""));
    if (from && !existsSync(from)) return send(404);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, from ? readFileSync(from) : body);
    writeFileSync(`${file}#type`, from ? readFileSync(`${from}#type`) : (req.headers["content-type"] ?? "application/octet-stream"));
    return send(200, { ETag: '"step"' }, from ? "<CopyObjectResult/>" : undefined);
  }
  if (!existsSync(file)) return send(404);
  if (req.method === "DELETE") {
    rmSync(file);
    rmSync(`${file}#type`, { force: true });
    return send(204);
  }
  const data = readFileSync(file);
  const q = url.searchParams;
  send(
    200,
    { "content-type": q.get("response-content-type") ?? readFileSync(`${file}#type`, "utf8"), "content-length": data.length, "cache-control": "private, max-age=3600", ...(q.get("response-content-disposition") ? { "content-disposition": q.get("response-content-disposition") } : {}) },
    req.method === "HEAD" ? undefined : data,
  );
}

// ---------- The server ----------

const alive = () => fetch(`${STAND_IN}/`).then((r) => r.ok, () => false);
export const ask = async (path, init) => (await fetch(`${STAND_IN}${path}`, init)).json();

// Starts it, unless one from this folder already answers. Returns a function that stops it.
export async function startStandIn() {
  if (await alive()) {
    const { work } = await ask("/");
    if (work !== WORK) throw new Error(`Port ${STAND_IN_PORT} is used by the step site of another folder (${work}). Set STEP_STAND_IN_PORT to another port.`);
    return () => {};
  }
  const docs = new Map();
  const open = () => {
    for (const name of existsSync(WORK) ? readdirSync(WORK) : []) if (!docs.has(name) && existsSync(join(WORK, name, "system.json"))) docs.set(name, openDocument(join(WORK, name)));
    return docs;
  };
  const calls = {};
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, STAND_IN);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const json = (status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    try {
      if (url.pathname.startsWith("/r2/")) return files(req, res, url, body);
      const [, area, name, act] = url.pathname.split("/").map(decodeURIComponent);
      if (!area) return json(200, { work: WORK, calls });
      if (area === "system") {
        const doc = open().get(name);
        if (!doc) return json(404, { error: `No STEP file read as ${name}.` });
        if (req.method === "POST" && act === "change") {
          const edits = body.length ? JSON.parse(body.toString()) : exampleChanges(doc.parts());
          return json(200, { edits, microversion: doc.change(edits) });
        }
        if (req.method === "POST" && act === "reset") doc.reset();
        return json(200, { name: doc.name, url: doc.url, dids: doc.dids, parts: doc.parts().map((p) => ({ id: p.id, name: p.name, quantity: p.copies.length, library: p.lib })) });
      }
      const path = url.pathname.replace(/^\/onshape\/api\/v\d+\//, "");
      const kind = `${req.method} ${path.replace(/\b[0-9a-f]{24}\b/g, "…").replace(/\/p\/.*/, "/p/…")}`;
      calls[kind] = (calls[kind] ?? 0) + 1;
      if (area === "onshape") for (const doc of open().values()) {
        const answer = doc.api(req.method, path, url.searchParams, req.method === "POST" && body.length ? JSON.parse(body.toString()) : {});
        if (answer) return json(200, answer);
      }
      console.warn(`step site: no answer for ${req.method} ${path}`);
      json(404, { message: "The step site has no answer for this." });
    } catch (err) {
      console.error("step site", req.method, url.pathname, err);
      json(500, { message: String(err) });
    }
  });
  server.keepAliveTimeout = 10 * 60_000; // the app reuses connections; a short one is cut under its next request
  await new Promise((ok, no) => server.once("error", no).listen(STAND_IN_PORT, "127.0.0.1", ok));
  return () => new Promise((ok) => (server.closeAllConnections(), server.close(ok)));
}
