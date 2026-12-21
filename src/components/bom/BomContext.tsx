"use client";

import { createContext, useContext } from "react";
import type { VersionTags } from "@/lib/versions/tags";

export type InventoryName = { id: string; name: string };

// What every field in a BOM view may need, provided once by BomView: the inventory items for
// the Material menu's INVENTORY group, whether the viewer is an admin (deleting files), and
// the robot, for Locate in the robot dashboard, and on a system page the parts' version tags.
// `spares`: the robot is Robot A, whose parts can need spares (Harel, 2026-12-13).
// `spareCopies`: each part's spare copies, so "Fabricate N more" offers only what's missing.
export type SpareCopy = { quantity: number; inRobot: number | null };
type Bom = { inventory: InventoryName[]; isAdmin: boolean; robotId?: string; versions?: VersionTags; spares?: boolean; spareCopies?: Map<string, SpareCopy[]> };

const BomContext = createContext<Bom>({ inventory: [], isAdmin: false });

export const BomProvider = BomContext.Provider;
export const useBom = () => useContext(BomContext);
