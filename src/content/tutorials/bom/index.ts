import type { Tutorial } from "@/lib/tutorials/types";
import aiReview from "./ai-review";
import bomVersions from "./bom-versions";
import bulkEdit from "./bulk-edit";
import manualParts from "./manual-parts";
import materials from "./materials";
import newRobot from "./new-robot";
import partStatus from "./part-status";
import partWindow from "./part-window";
import robotDashboard from "./robot-dashboard";
import systemBom from "./system-bom";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [robotDashboard, systemBom, partWindow, partStatus, materials, bulkEdit, manualParts, aiReview, bomVersions, newRobot];
