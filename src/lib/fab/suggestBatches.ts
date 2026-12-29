// Shop Fab's Suggest batches (Harel, 2026-12-29): the loose parts waiting in Plan, put into the
// batches a lead would make by hand. Pure and in a fixed order, so the same parts always give the
// same suggestion; the window (components/fab/SuggestBatches.tsx) lets the lead change it, and the
// batches are made on the server by Fab's own path (groups/suggest-actions.ts).

import { areaOfMachine, getMachine } from "@/config/machines";
import { PRIORITIES, type Priority } from "@/config/priorities";
import { RELEASED_LATER } from "@/config/statuses";
import { batchNeed, batchOrder, fabCounts, fabStage, isSentBackStatus, stockOf, type BatchNeed } from "@/lib/fab";
import { computeStatus, statusMachine, statusQuantity, type StatusInput } from "@/lib/status";
import { fromOurStock, leftToCut } from "./rawStock";
import { adviseStock, type ShelfPiece, type StockKind } from "./stockPlan";

// A batch this big is as much as one person keeps track of on the table.
export const MOST_PARTS = 12;

export type SuggestPart = StatusInput & {
  id: string;
  material: string | null;
  inventoryItemId: string | null;
  systemName: string;
  priority?: Priority;
  displayName?: string | null;
  onshapeName?: string | null;
  spareOf?: string | null;
  hasDrawing?: boolean;
  files?: { type: string }[];
};

// What the shelf holds of an item: full pieces and offcuts, and their sizes to lay parts on.
// "other": counted, never laid out (blocks).
export type ShelfFact = { name: string; kind: StockKind | "other"; full: number; rest: number; pieces: ShelfPiece[] };
export type SuggestFacts = {
  // `size`: the part's flat box, or its length (h 0), mm; null when it isn't measured. `auto`: the
  // stock its shape says, for a part whose material isn't linked to an item. `taken`: in a batch or a
  // pack the page doesn't show.
  parts: Record<string, { size: { w: number; h: number } | null; auto?: { key: string; title: string } | null; taken?: boolean }>;
  shelf: Record<string, ShelfFact>; // by item
};
export const NO_FACTS: SuggestFacts = { parts: {}, shelf: {} };

// A batch the page shows, for the one a new row can join.
export type OpenBatch = { id: string; machine: string | null; priority: Priority; createdAt: string; need?: BatchNeed | null; gcode: unknown; onshapeLayoutUrl?: string | null; stock?: { lines: unknown[] } | null };

export type Suggestion = {
  key: string; // the same row keeps its key when the parts change under an open window
  machine: string;
  stock: string; // the material, as the parts have it: what the server checks a batch by
  stockKey: string; // the stock itself: parts move only between rows of one
  title: string;
  itemId: string | null;
  again: boolean; // parts QA sent back, on their own
  ids: string[];
  into: string | null; // an unstarted batch of the same stock with room for all of them
  priority: Priority;
};
export type Reason = "machine" | "material" | "drawing" | "shelf" | "size";
export type Blocked = { key: string; reason: Reason; stock: string | null; ids: string[] };

// Waiting under Released, or for its next machine with no QA in between: nothing has started there.
export const waitsForBatch = (p: StatusInput) => fabStage(p) === "ready" || (fabStage(p) === "inProcess" && computeStatus(p) === RELEASED_LATER);
// The pieces still to make at its machine.
export const piecesLeft = (p: StatusInput) => Math.max(1, statusQuantity(p) - fabCounts(p).made);
// Whether its machine cuts it from our stock now. Not a second machine, and not a part QA sent back to be changed.
const cutsStock = (p: StatusInput) => fromOurStock(p) && leftToCut({ ...p, quantity: statusQuantity(p) }) > 0;

const nameOf = (p: SuggestPart) => p.displayName ?? p.onshapeName ?? "";
const byName = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
const highest = (list: readonly SuggestPart[]) => PRIORITIES[Math.min(...list.map((p) => PRIORITIES.indexOf(p.priority ?? "normal")))] ?? "normal";
const area = (p: ShelfPiece) => p.x * (p.y || 1);
const biggest = (shelf: ShelfFact | null) => (shelf ? [...shelf.pieces].filter((p) => p.count > 0 && p.x > 0).sort((a, b) => area(b) - area(a))[0] : undefined);

export function suggestBatches<P extends SuggestPart>({ parts, open, membersOf, facts, needs, machine }: {
  parts: readonly P[]; // the loose ones the page's filters show
  open: readonly OpenBatch[];
  membersOf: (batchId: string) => readonly P[];
  facts: SuggestFacts;
  needs: Readonly<Record<string, BatchNeed>>;
  machine?: string; // the page's machine box: only parts at it now
}): { rows: Suggestion[]; blocked: Blocked[] } {
  const needOf = new Map(Object.entries(needs));
  const rankOf = (list: readonly P[]) => ({ id: "", createdAt: "2000-01-01", priority: highest(list), need: batchNeed(list.map((p) => p.id), needOf) });
  const first = (a: readonly P[], b: readonly P[]) => batchOrder(rankOf(a), rankOf(b));
  const wanted = parts
    .filter((p) => waitsForBatch(p) && !facts.parts[p.id]?.taken)
    .filter((p) => !machine || statusMachine(p) === machine)
    .sort((a, b) => first([a], [b]) || byName(a.systemName, b.systemName) || byName(nameOf(a), nameOf(b)) || a.id.localeCompare(b.id));

  // A material that names an item says its thickness or profile. One typed by hand ("6061-T6") may
  // stand for several, so there the parts' own shape tells them apart.
  const linked = new Map<string, string>();
  for (const p of [...wanted, ...open.flatMap((b) => membersOf(b.id))]) {
    const text = stockOf(p);
    if (text && p.inventoryItemId && !linked.has(text)) linked.set(text, p.inventoryItemId);
  }
  const stockFor = (p: P) => {
    const text = stockOf(p)!;
    const auto = linked.has(text) ? null : facts.parts[p.id]?.auto;
    return { key: auto ? `${text}|${auto.key}` : text, title: auto?.title ?? text };
  };
  const shelfFor = (p: P) => {
    const id = linked.get(stockOf(p) ?? "");
    return (id && facts.shelf[id]) || null;
  };

  const reasonOf = (p: P): Reason | null => {
    const at = statusMachine(p);
    if (!at || !getMachine(at)) return "machine";
    if (!stockOf(p)) return "material";
    if (at === "lathe" && !p.hasDrawing && !p.files?.some((f) => f.type === "drawing")) return "drawing";
    const shelf = cutsStock(p) ? shelfFor(p) : null;
    if (!shelf) return null;
    if (shelf.full + shelf.rest === 0) return "shelf";
    const size = facts.parts[p.id]?.size;
    const fits = (s: ShelfPiece) => (shelf.kind === "length" ? size!.w <= s.x : Math.max(size!.w, size!.h) <= Math.max(s.x, s.y) && Math.min(size!.w, size!.h) <= Math.min(s.x, s.y));
    const sized = shelf.pieces.filter((s) => s.x > 0);
    return size && shelf.kind !== "other" && sized.length === shelf.pieces.length && !sized.some(fits) ? "size" : null;
  };

  const blocked = new Map<string, Blocked>();
  const groups = new Map<string, P[]>();
  for (const p of wanted) {
    const at = statusMachine(p);
    if (at && (areaOfMachine(at))) continue; // Factory Fab and 3D Printing make their own packs
    const reason = reasonOf(p);
    if (reason) {
      const stock = reason === "shelf" || reason === "size" ? stockOf(p) : null;
      const key = `${reason}|${stock ?? ""}`;
      blocked.set(key, { key, reason, stock, ids: [...(blocked.get(key)?.ids ?? []), p.id] });
      continue;
    }
    const key = [at, stockFor(p).key, isSentBackStatus(p) ? "again" : ""].join("|");
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  // Whether these go together: not too many, and all on one sheet when their sizes and the shelf's
  // are known (a batch is laid out on one). Bars are cut one after another: only the number counts.
  const together = (list: readonly P[]) => {
    if (list.length > MOST_PARTS) return false;
    const cut = list.filter(cutsStock);
    const shelf = cut.length ? shelfFor(cut[0]) : null;
    const sheet = biggest(shelf);
    const sizes = cut.map((p) => facts.parts[p.id]?.size);
    if (shelf?.kind !== "plate" || !sheet || sizes.some((s) => !s)) return true;
    return !adviseStock({ kind: "plate", parts: cut.map((p, i) => ({ partId: p.id, ...sizes[i]!, quantity: piecesLeft(p) })) }, [{ ...sheet, count: 1 }]).over;
  };
  // One system in several batches, about even.
  const cutUp = (list: readonly P[]): P[][] => {
    const most = Math.ceil(list.length / Math.ceil(list.length / MOST_PARTS));
    const out: P[][] = [];
    for (const p of list) {
      const last = out.at(-1);
      if (last && last.length < most && together([...last, p])) last.push(p);
      else out.push([p]);
    }
    return out;
  };
  // A stock with too many parts for one batch: each system's stay together where they can.
  const split = (list: readonly P[]): P[][] => {
    if (together(list)) return [[...list]];
    const systems = new Map<string, P[]>();
    for (const p of list) systems.set(p.systemName, [...(systems.get(p.systemName) ?? []), p]);
    const out: P[][] = [];
    for (const system of systems.values())
      for (const piece of together(system) ? [system] : cutUp(system)) {
        const home = out.find((b) => together([...b, ...piece]));
        if (home) home.push(...piece);
        else out.push([...piece]);
      }
    return out;
  };

  // The batch made earlier that nobody started: the parts join it instead of taking a sheet of their
  // own. Only when it's simply more of the same: nothing cut, filed, laid out or sent back in it, and
  // room for all of them.
  const joins = (list: readonly P[], at: string) => {
    const key = stockFor(list[0]).key;
    return [...open].sort(batchOrder).find((b) => {
      const members = membersOf(b.id);
      return (
        b.machine === at &&
        members.length > 0 &&
        !b.gcode &&
        !b.onshapeLayoutUrl &&
        !b.stock?.lines.length &&
        members.every((p) => waitsForBatch(p) && !isSentBackStatus(p) && statusMachine(p) === at && stockOf(p) && stockFor(p).key === key) &&
        together([...members, ...list])
      );
    });
  };

  const rows: { row: Suggestion; alone: boolean; list: P[] }[] = [];
  for (const [key, list] of groups) {
    const at = statusMachine(list[0])!;
    const { key: stockKey, title } = stockFor(list[0]);
    const again = isSentBackStatus(list[0]);
    const into = again ? undefined : joins(list, at);
    const batches = into ? [list] : split(list);
    batches.forEach((b, i) =>
      rows.push({
        row: { key: `${key}|${i + 1}`, machine: at, stock: stockOf(b[0])!, stockKey, title, itemId: linked.get(stockOf(b[0])!) ?? null, again, ids: b.map((p) => p.id), into: into?.id ?? null, priority: highest(b) },
        alone: list.length === 1 && !again && !into,
        list: b,
      }),
    );
  }
  // What QA sent back first, a part alone on its stock last; between them the shop's own order.
  rows.sort(
    (a, b) =>
      Number(a.alone) - Number(b.alone) ||
      Number(b.row.again) - Number(a.row.again) ||
      first(a.list, b.list) ||
      b.list.length - a.list.length ||
      byName(a.row.key, b.row.key),
  );
  const order: Reason[] = ["material", "drawing", "machine", "shelf", "size"];
  return {
    rows: rows.map((r) => r.row),
    blocked: [...blocked.values()].sort((a, b) => order.indexOf(a.reason) - order.indexOf(b.reason) || byName(a.stock ?? "", b.stock ?? "")),
  };
}

// ---------- the lead's changes ----------

// Kept beside the suggestion, not in it: a part fixed in its window while this one is open can come
// into the suggestion without undoing what the lead changed.
export type Edits = { out: ReadonlySet<string>; moved: Readonly<Record<string, string>>; off: ReadonlySet<string> };
export type EditedRow = Suggestion & { taking: string[]; on: boolean }; // `ids`: every part shown under it; `taking`: the ticked ones

export function applyEdits(rows: readonly Suggestion[], { out, moved, off }: Edits): EditedRow[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const home = (id: string, from: Suggestion) => {
    const to = byKey.get(moved[id] ?? "");
    return to && canMove(from, to) ? to.key : from.key;
  };
  const at = new Map<string, string[]>();
  for (const r of rows) for (const id of r.ids) at.set(home(id, r), [...(at.get(home(id, r)) ?? []), id]);
  return rows.flatMap((r) => {
    const ids = at.get(r.key);
    if (!ids) return [];
    const taking = ids.filter((id) => !out.has(id));
    return [{ ...r, ids, taking, on: !off.has(r.key) && taking.length > 0 }];
  });
}
export const canMove = (from: Suggestion, to: Suggestion) => from.key !== to.key && from.machine === to.machine && from.stockKey === to.stockKey;

// The rows whose parts don't all fit on what the shelf holds, once the rows above took theirs. A row
// with a part that isn't measured is left out: nobody can tell.
export function shortRows(rows: readonly EditedRow[], partOf: (id: string) => SuggestPart | undefined, facts: SuggestFacts): Set<string> {
  const left = new Map<string, ShelfPiece[]>();
  const short = new Set<string>();
  for (const r of rows) {
    const shelf = r.itemId ? facts.shelf[r.itemId] : undefined;
    if (!r.on || !r.itemId || !shelf || shelf.kind === "other") continue;
    const cut = r.taking.flatMap((id) => {
      const p = partOf(id);
      return p && cutsStock(p) ? [p] : [];
    });
    const sizes = cut.map((p) => facts.parts[p.id]?.size);
    const pieces = left.get(r.itemId) ?? shelf.pieces;
    if (!cut.length || sizes.some((s) => !s) || shelf.pieces.some((p) => !p.x)) continue;
    const { take, over } = adviseStock({ kind: shelf.kind, parts: cut.map((p, i) => ({ partId: p.id, ...sizes[i]!, quantity: piecesLeft(p) })) }, pieces);
    if (over) short.add(r.key);
    left.set(r.itemId, pieces.map((p) => ({ ...p, count: p.count - (take.find((t) => t.size === p.size)?.count ?? 0) })));
  }
  return short;
}

// Whether the row cuts from the shelf at all, so its count is worth showing.
export const takesStock = (list: readonly SuggestPart[]) => list.some(cutsStock);
