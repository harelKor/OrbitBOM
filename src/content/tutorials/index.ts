import type { Tutorial } from "@/lib/tutorials/types";
import { tutorials as assembly } from "./assembly";
import { tutorials as bom } from "./bom";
import { tutorials as cad } from "./cad";
import { tutorials as fab } from "./fab";
import { tutorials as inventory } from "./inventory";
import { tutorials as onshape } from "./onshape";
import { tutorials as orders } from "./orders";
import { tutorials as start } from "./start";
import { tutorials as team } from "./team";

// Every tutorial, category by category in the Tutorials page's order. Each category keeps its own
// list (its index.ts), so writers of different categories never edit the same file.
export const TUTORIALS: Tutorial[] = [...start, ...bom, ...onshape, ...cad, ...fab, ...orders, ...inventory, ...assembly, ...team];
