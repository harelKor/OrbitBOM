"use client";

import { useStoredChoice } from "./useStoredChoice";

// Inventory's Show prices (Harel, 2026-12-27), remembered by this browser. The order pages' totals
// follow it too (Harel, 2026-12-31): off hides them.
export const useShowPrices = () => useStoredChoice("orbit-inventory-prices", ["on", "off"] as const, "on");
