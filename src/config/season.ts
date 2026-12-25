// The season the shelf is counted for. A new season: move both on by one here, and the column's
// default in db/schema.ts (inventory_items.season_tag) with a migration. Items tagged before it
// then read as last season's.
export const SEASON = "2027";
export const LAST_SEASON = "2026";
export type SeasonYear = typeof SEASON | typeof LAST_SEASON;
