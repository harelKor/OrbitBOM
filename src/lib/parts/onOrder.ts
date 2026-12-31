import "server-only";
import { and, eq, gt, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { COTS_IN_STOCK, ORDER_STATUSES } from "@/config/cots";
import { COTS_PROCESS } from "@/config/machines";
import { schema } from "@/db";
import { isBought, orderStatus } from "@/lib/status";

// A bought part CAD removes or swaps while its order is on its way (Harel, 2026-12-31): the robot
// doesn't need it any more, but the units still come. Its line stays on the order pages, tagged
// "Removed from CAD", until it's received to the shelf or cancelled, and its units count as on order.

type Part = typeof schema.parts.$inferSelect;
const { parts } = schema;
const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK);

// COTS parts and parts bought as their Process 1 (Harel, 2026-11-20).
export const boughtParts = () => or(eq(parts.classification, "cots"), and(eq(parts.process1, COTS_PROCESS), ne(parts.classification, "external")))!;

// Left CAD with units still ordered. They are always a set amount (keptAmounts.ts sets it as the part
// leaves), so one that left before anything was ordered never shows.
export const leftOnOrder = () => and(isNotNull(parts.removedFromCadAt), isNull(parts.dismissedAt), boughtParts(), inArray(parts.designState, ORDERING), gt(parts.orderQty, 0))!;
// What the order pages hold: the parts in CAD, and those.
export const inOrders = () => or(isNull(parts.removedFromCadAt), leftOnOrder())!;

// The same of one row.
export const isLeftOnOrder = (p: Part) => !!p.removedFromCadAt && !p.dismissedAt && isBought(p) && (ORDERING as string[]).includes(orderStatus(p)) && (p.orderQty ?? 0) > 0;
