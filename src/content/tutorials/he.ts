import type { HebrewTutorials } from "@/lib/tutorials/hebrew";
import { hebrew as assembly } from "./assembly/he";
import { hebrew as bom } from "./bom/he";
import { hebrew as cad } from "./cad/he";
import { hebrew as fab } from "./fab/he";
import { hebrew as inventory } from "./inventory/he";
import { hebrew as onshape } from "./onshape/he";
import { hebrew as orders } from "./orders/he";
import { hebrew as start } from "./start/he";
import { hebrew as team } from "./team/he";

// Every tutorial's Hebrew copy, by slug (Hebrew mode). The browser fetches this module only in
// Hebrew mode (`loadHebrewTutorials`); the server's tutorial pages import it and draw both copies.
export const TUTORIALS_HE: HebrewTutorials = Object.fromEntries([...start, ...bom, ...onshape, ...cad, ...fab, ...orders, ...inventory, ...assembly, ...team].map((h) => [h.slug, h]));
