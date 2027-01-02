import type { Tutorial } from "@/lib/tutorials/types";
import basepartFinal from "./basepart-final";
import geometrySketches from "./geometry-sketches";
import insertParts from "./insert-parts";
import onshapeCalls from "./onshape-calls";
import panelComments from "./panel-comments";
import syncSystem from "./sync-system";
import systemsAround from "./systems-around";
import updateCad from "./update-cad";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [syncSystem, updateCad, basepartFinal, geometrySketches, panelComments, systemsAround, insertParts, onshapeCalls];
