import type { Tutorial } from "@/lib/tutorials/types";
import assemblyGuide from "./assembly-guide";
import assemblyTick from "./assembly-tick";
import assemblyWrite from "./assembly-write";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [assemblyGuide, assemblyTick, assemblyWrite];
