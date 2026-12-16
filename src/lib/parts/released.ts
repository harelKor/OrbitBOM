import { sql } from "drizzle-orm";
import { parts } from "@/db/schema";

// The quantity a part was released to fab at (its fab lock), for queries that read only the
// status columns: computeStatus counts against it while it is set (statusQuantity in
// lib/status.ts). A few bytes, rather than the whole released_snapshot.
export const releasedQuantity = sql<number | null>`(${parts.releasedSnapshot}->>'quantity')::int`;
