import { sql, type AnyColumn, type SQL } from "drizzle-orm";

// `column = any(ids)` for a long list of ids: one array instead of `inArray`'s one placeholder per
// id, which for a whole robot's parts (about 1,800) took Node some 20 ms of CPU a query to write out.
// An empty list matches nothing. The ids must be uuids.
export const inIds = (column: AnyColumn, ids: string[]): SQL => sql`${column} = any(${sql.param(ids)}::uuid[])`;
