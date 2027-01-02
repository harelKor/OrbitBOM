// What a part edit may hold, checked where it reaches the server (server actions, MCP). Kept apart
// from changes.ts, which pages load too, so zod stays out of every page's download.
import { z } from "zod";
import { COTS_PROCESS, MACHINES } from "@/config/machines";
import { PRIORITIES } from "@/config/priorities";
import { isCotsStatusName } from "@/config/cots";
import { isPickableStatus } from "@/config/statuses";
import { MAX_ADDED_PROCESSES } from "./changes";
import { NOTE_PHOTO } from "@/lib/storage/uploads";
import { KEPT_IN } from "./keptIn";

const machineIds = MACHINES.map((m) => m.id) as [string, ...string[]];

const text = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => v || null)
  .nullable();
const count = z.coerce.number().int().min(0).max(100000);
const minutes = z.coerce.number().int().min(0).max(100000).nullable();
const delta = z.number().int().min(-1000).max(1000);

export const partChangesSchema = z
  .object({
    displayName: text,
    partNumber: text,
    classification: z.enum(["inhouse", "cots", "external", "undefined"]),
    description: text,
    material: text,
    quantity: count,
    // Process 1: a machine, or COTS (bought, then QA, then the added processes).
    process1: z.enum([...machineIds, COTS_PROCESS] as [string, ...string[]]).nullable(),
    // The first added process's machine, as Onshape's Process 2 property sets it on Update BOM
    // (null takes that process away). Later added processes and the QA ticks stay.
    process2: z.enum(machineIds).nullable(),
    // The processes after Process 1, in order. Each keeps its count while its machine stays.
    // `from`: the saved entry it continues (its index), so taking one out doesn't hand the next
    // one's count to another (BOM-6); without it, entries match by position.
    addedProcesses: z.array(z.object({ machine: z.enum(machineIds), qa: z.boolean(), from: z.number().int().min(0).max(MAX_ADDED_PROCESSES - 1).optional() })).max(MAX_ADDED_PROCESSES),
    // Bulk edit's "+ Add process": one more process after the part's last one.
    appendProcess: z.object({ machine: z.enum(machineIds), qa: z.boolean() }),
    status: z.string().refine((s) => isPickableStatus(s) || isCotsStatusName(s), "Unknown status"),
    doneProcess1: count,
    // Done counts of the added processes, by position (0 = Process 2).
    addedDone: z.array(count).max(MAX_ADDED_PROCESSES),
    postDone: count,
    priority: z.enum(PRIORITIES),
    deadline: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    designerName: text,
    // Who made the part at each process: process1, process2, process3...
    fabricators: z.record(z.string().regex(/^process\d{1,2}$/), z.string().trim().max(200)),
    note: text,
    // Why it goes to Reproduction or Secondary Production: joins the note it has when saved, so several parts
    // can be sent back at once (lib/parts/sentBackNote.ts). Not a part field.
    reason: z.string().trim().min(1).max(1000),
    notePhoto: z.string().regex(NOTE_PHOTO, "That photo doesn't look right.").nullable(),
    estMinutes: minutes,
    actualMinutes: minutes,
    drawingUrl: z.url({ protocol: /^https?$/ }).nullable(),
    inventoryItemId: z.uuid().nullable(),
    cotsLinks: z
      .array(
        z.object({
          url: z.url({ protocol: /^https?$/ }),
          site: z.string().trim().max(100).optional(),
          priceUsd: z.number().min(0).max(1_000_000).optional(),
        }),
      )
      .max(20),
    unitPrice: z.number().min(0).max(1_000_000).nullable(),
    cotsCategory: z.string().trim().min(1).max(60).nullable(), // an inventory category id
    stockCount: count,
    cotsSentBack: text,
    cotsDeliveryDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    // The name on the Released and Order List pages; null shows the item's (or the part's) name.
    orderName: text,
    // Merged into one order line with the other parts that share it (mergeOrderRows checks them).
    orderMerge: z.uuid().nullable(),
    // The amount to order, typed on the order pages; null goes back to the worked-out amount.
    orderQty: count.nullable(),
    // Units taken off the shelf for a card that still waits for the rest; 0 puts them back.
    takenQty: count,
    // Counts one more (or takes one back) from the saved count rather than the page's copy, so
    // two people counting the same part at once never lose a piece (resolveCounterAdds).
    add: z.partialRecord(z.enum(["doneProcess1", "postDone", "stockCount", "inRobot", "takenQty"]), delta),
    // The same for an added process: its number (2 = the first added one).
    addAt: z.object({ process: z.number().int().min(2).max(MAX_ADDED_PROCESSES + 1), delta }),
    // "Move to QA?" answered No on a "+" that finished a step leading to QA: the part stays at its
    // process (true); the card's Move to QA sends false (Harel, 2026-11-20).
    qaHeld: z.boolean(),
    // CAD approves the QA the part waits for: a mid-way one releases it to its next process, the
    // final one (and a bought part's) puts it In Stock.
    // "reopen" takes the approval back (the QA box's undo).
    qa: z.enum(["approve", "reopen"]),
    // Marked In Stock from the "In Stock?" tag: the shelf already had these units, so nothing
    // arrived (no Order History row, no stock added, no QA). Not a part field.
    fromShelfPrompt: z.literal(true),
    // Set In Stock by the card's stock count: the shelf had them, so no QA. Not a part field.
    fromStock: z.literal(true),
    // With In Stock on an order on its way: how many came (Harel's list, 2026-12-24). Fewer than
    // ordered go on the shelf and the rest stays In Route. Not a part field.
    arrivedQty: count,
    // What the window said was on its way when that was answered: refused when it isn't any more, so
    // two people answering for one box don't both add it. Not a part field.
    arrivedOf: count,
    // The status is for the process the part is at (To Fab's batch menu, drops and Fab): Released
    // and In Process 1 become Released P{n} / In Process {n} past Process 1 (statusAtProcess).
    // Not a part field.
    atProcess: z.literal(true),
    // Back to Released from a mis-tap in Shop Fab ("−" to 0, "Put back"): the part keeps the state it
    // was released at (Harel, 2026-12-25: only Release and Update move it). Not a part field.
    keepLock: z.literal(true),
    // Release's bar: only a part not released yet takes the status; the rest stay as they are
    // (audit 2026-11-25, BOM-4). Not a part field.
    ifUnreleased: z.literal(true),
    // Assembly (Harel, 2026-12-13): sent to the robot's assembly table (true) or taken off it,
    // and how many copies are in the robot. Only a done part goes to assembly; a part that stops
    // being done leaves it.
    sendToAssembly: z.boolean(),
    inRobot: count,
    // Every copy in the robot at once (the In Robot bar): each part's own quantity.
    allInRobot: z.literal(true),
    // Where the made part is kept (Shop Fab's To organise).
    keptIn: z.enum(KEPT_IN).nullable(),
    // Robot A's spares: how many spares the part needs on top of its quantity.
    spareQty: count,
  })
  .partial();

export type PartChanges = z.infer<typeof partChangesSchema>;
