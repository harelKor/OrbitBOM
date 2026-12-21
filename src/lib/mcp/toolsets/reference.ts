import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { can, effectiveMode, type Capability } from "@/components/shell/mode";
import { MACHINES, isPrinter } from "@/config/machines";
import { COTS_STATUSES } from "@/config/cots";
import { FACTORY_STATUSES, PRINT_STATUSES, STATUSES } from "@/config/statuses";
import { db, schema } from "@/db";
import { listMaterialGroups } from "@/lib/data/materials";
import { read } from "../registry";

// The fixed lists Claude reads names from.

read("list_statuses", "member", "The part statuses, in board order, with which count as done. COTS parts use cots_statuses instead; parts made at a factory_fab machine (list_machines) use only factory_statuses, and parts on a team_printer only print_statuses (Gcoded and In Process 1 are shown there as Sliced and Printing).", z.object({}), async () => ({
  statuses: STATUSES.map((s) => ({ name: s.name, done: "done" in s && !!s.done })),
  cots_statuses: COTS_STATUSES.map((s) => s.name),
  factory_statuses: FACTORY_STATUSES,
  print_statuses: PRINT_STATUSES,
}));
read("list_machines", "member", "The team's machines with their stage and the CAD file each needs.", z.object({}), async () =>
  MACHINES.map((m) => ({ id: m.id, name: m.name, stage: m.stage, cad_format: m.cadFormat, factory_fab: "factoryFab" in m && m.factoryFab, team_printer: isPrinter(m.id) })),
);
read(
  "list_materials",
  "member",
  "A part's material is an inventory item. These are the Raw Stock items (plates, tubes, shaft stock, filament) by inventory category, with their stock. Pass an item's id to set_up_parts as material_item_id. Other inventory items can be materials too: find them with search_inventory.",
  z.object({}),
  async () =>
    (await listMaterialGroups())
      .filter((g) => g.raw)
      .map((g) => ({ category: g.id, label: g.label, items: g.items.map((i) => ({ id: i.id, name: i.name, label: i.label, in_stock: i.stock })) })),
);

// What each capability lets a member change (mode.ts), for whoami. A Record, so a new capability
// can't be left out.
const CAPABILITIES: Record<Capability, string> = {
  work: "status, machines, material, quantities, stock, notes, fab batches, inventory items",
  discard: "delete inventory items (to Recently deleted)",
  draw: "make and edit drawings, name parts",
  review: "To Review and QA",
  sync: "Update BOM from Onshape, system versions",
  classify: "a part's type (COTS, In-House, Undefined)",
  shape: "Bulk edit, merge parts, add manual parts",
  instruct: "write Assembly steps",
  check: "run the Design check, set a part's weight",
  manage: "everything else: other deletes, robot and system settings, Settings",
};

read("whoami", "member", "Who you act for: the member who owns this token, their mode (an admin counts as Edit; everyone else as their team, or none = read only), what they may change (capabilities), and the system they design. Write tools they can't use are refused, so check here before offering a change.", z.object({}), async (_, { member }) => {
  const mode = effectiveMode(member);
  const [system] = member.systemId
    ? await db
        .select({ id: schema.systems.id, name: schema.systems.name, robot: schema.robots.name })
        .from(schema.systems)
        .innerJoin(schema.robots, eq(schema.robots.id, schema.systems.robotId))
        .where(eq(schema.systems.id, member.systemId))
    : [];
  return {
    name: member.name,
    admin: member.isAdmin,
    mentor: member.isMentor,
    team: member.team,
    mode,
    capabilities: Object.entries(CAPABILITIES)
      .filter(([cap]) => can(mode, cap as Capability))
      .map(([cap, what]) => ({ capability: cap, what })),
    system: system ?? null,
    onshape_connected: member.onshapeConnected,
  };
});
