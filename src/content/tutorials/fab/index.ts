import type { Tutorial } from "@/lib/tutorials/types";
import autoLayout from "./auto-layout";
import countPartsMade from "./count-parts-made";
import factoryFab from "./factory-fab";
import multiProcessParts from "./multi-process-parts";
import printParts from "./print-parts";
import printStickers from "./print-stickers";
import shopFabBatches from "./shop-fab-batches";
import workAtAMachine from "./work-at-a-machine";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [workAtAMachine, shopFabBatches, countPartsMade, printStickers, autoLayout, multiProcessParts, printParts, factoryFab];
