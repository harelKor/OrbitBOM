import "server-only";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { imageUrl } from "@/lib/storage/r2";
import { DEFAULT_CATEGORIES, groupOf } from "@/config/inventory";
import { withBoreList, type InvCategory } from "@/lib/inventory/categories";
import { MATERIALS } from "@/config/materials";
import { listBaseMaterials } from "./baseMaterials";
import { listBores } from "./bores";
import { cached } from "./cache";

const { inventoryCategories } = schema;

type Exec = Pick<typeof db, "select" | "insert">;

// The inventory's categories in their order, material fields carrying their choices: the
// field's own `options` (a few base materials), else the team's whole base material list (an old
// field still naming config/materials.ts groups keeps those). The first read seeds them from
// config/inventory.ts. Fields on the global Bore list offer it before their own extras. Kept in memory between changes (cache.ts); a transaction reads its own.
export async function listCategories(exec: Exec = db): Promise<InvCategory[]> {
  return exec === db ? cached("categories", ["inventory_categories", "base_materials", "bores"], () => loadCategories(db)) : loadCategories(exec);
}

async function loadCategories(exec: Exec): Promise<InvCategory[]> {
  let rows = await exec.select().from(inventoryCategories).orderBy(asc(inventoryCategories.position), asc(inventoryCategories.label));
  if (!rows.length) {
    await exec
      .insert(inventoryCategories)
      .values(DEFAULT_CATEGORIES.map((c, i) => ({ id: c.id, label: c.label, noun: c.noun, group: c.group, sheet: !!c.sheet, devices: !!c.devices, position: i, fields: c.fields, image: c.image ?? null })))
      .onConflictDoNothing();
    rows = await exec.select().from(inventoryCategories).orderBy(asc(inventoryCategories.position), asc(inventoryCategories.label));
  }
  const base = rows.some((r) => r.fields.some((f) => f.kind === "material")) ? (await listBaseMaterials(exec)).map((m) => m.name) : [];
  const boreList = rows.some((r) => r.fields.some((f) => f.list === "bores")) ? (await listBores(exec)).map((b) => b.name) : [];
  const choices = (f: InvCategory["fields"][number]) =>
    f.options?.length ? f.options : f.materials?.length ? f.materials.flatMap((g) => MATERIALS[g] ?? []) : base;
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    noun: r.noun,
    group: groupOf(r.group),
    sheet: r.sheet,
    devices: r.devices,
    image: r.image,
    defaultLocationId: r.defaultLocationId,
    fields: r.fields.map((f) => (f.kind === "material" ? { ...f, materialChoices: choices(f) } : withBoreList(f, boreList))),
  }));
}

// A category picture's link. One in public/categories/ ("/categories/gears.png") is used as is, so
// the browser caches it and nothing is signed; anything else is an R2 key. Each of those PNGs has a
// small WebP copy beside it (same name; the Inventory page loaded 2.6 MB of pictures without them),
// which is what pages show; a new PNG there needs its WebP too (categories.test.ts checks).
export async function categoryImageUrl(image: string | null): Promise<string | null> {
  if (!image) return null;
  return image.startsWith("/") ? image.replace(/^(\/categories\/[^/]+)\.png$/, "$1.webp") : imageUrl(image);
}
