import "server-only";
import { getCategory } from "@/lib/inventory/categories";
import { imageUrl } from "@/lib/storage/r2";
import type { LendView } from "@/components/inventory/lending/LendingView";
import type { LendingSummary } from "@/components/inventory/lending/LendingBox";
import { listInventory, type InventoryItem } from "./inventory";
import { lendOpen, listLends, memberOptions, type Lend } from "./lends";

type Shelf = Awaited<ReturnType<typeof listInventory>>;
// An item's picture: its own, else its category's.
const pictureOf = (item: InventoryItem | undefined, shelf: Pick<Shelf, "categories">) =>
  item ? (item.thumbUrl ?? getCategory(shelf.categories, item.category)?.imageUrl ?? null) : null;

// Custom parts' photos, signed fresh (never cached), by lend row.
async function customPhotos(lends: Lend[]) {
  const rows = lends.flatMap((l) => l.items.filter((i) => !i.itemId && i.imagePath));
  return new Map(await Promise.all(rows.map(async (r) => [r.id, await imageUrl(r.imagePath!)] as const)));
}

// The Lending page: every lend with its items' names and pictures, and who can be its contact.
export async function lendingPage() {
  const [lends, members] = await Promise.all([listLends(), memberOptions()]);
  const itemIds = [...new Set(lends.flatMap((l) => l.items.flatMap((i) => (i.itemId ? [i.itemId] : []))))];
  const shelf = itemIds.length ? await listInventory({ itemIds }) : { items: [] as InventoryItem[], categories: [] };
  const byId = new Map(shelf.items.map((i) => [i.id, i]));
  const names = new Map(members.map((m) => [m.id, m.name]));
  const photos = await customPhotos(lends);
  const views: LendView[] = lends.map(({ items, ...l }) => ({
    ...l,
    contactName: (l.contactId && names.get(l.contactId)) || null,
    rows: items.map((r) => {
      const item = r.itemId ? byId.get(r.itemId) : undefined;
      const name = r.itemId ? (item?.name ?? "Deleted item") : (r.name ?? "Custom part");
      return { id: r.id, itemId: r.itemId, name, thumbUrl: r.itemId ? pictureOf(item, shelf) : (photos.get(r.id) ?? null), count: r.count, sheet: !!item?.sheet, returnedAt: r.returnedAt };
    }),
  }));
  return { lends: views, members };
}

// Home's Lent to teams box, from the shelf the page already read.
export async function lendingSummary(shelf: Shelf): Promise<LendingSummary> {
  const open: Lend[] = (await listLends()).filter(lendOpen);
  const lends = open.filter((l) => l.direction === "out");
  const borrows = open.filter((l) => l.direction === "in");
  const byId = new Map(shelf.items.map((i) => [i.id, i]));
  const today = new Date().toISOString().slice(0, 10);
  const late = (l: Lend) => !!l.returnBy && l.returnBy < today;
  const out = lends.flatMap((l) => l.items.filter((i) => !i.returnedAt));
  const photos = await customPhotos(lends);
  const thumbs = [...new Set(out.map((i) => (i.itemId ? pictureOf(byId.get(i.itemId), shelf) : (photos.get(i.id) ?? null))).filter((u): u is string => !!u))];
  return {
    open: lends.length,
    parts: out.reduce((n, i) => n + i.count, 0),
    overdue: lends.filter(late).length,
    thumbs: thumbs.slice(0, 4),
    borrowed: borrows.length,
    // Borrows whose give-back day has passed with items still here (Q8, audit 2026-12-20).
    giveBack: borrows.filter(late).length,
  };
}
