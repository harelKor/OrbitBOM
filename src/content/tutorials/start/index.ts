import type { Tutorial } from "@/lib/tutorials/types";
import appTour from "./app-tour";
import getHelp from "./get-help";
import installAndOffline from "./install-and-offline";
import modesAndTeams from "./modes-and-teams";
import searchAndShortcuts from "./search-and-shortcuts";
import statusesExplained from "./statuses-explained";
import undoAndRecentActions from "./undo-and-recent-actions";

// This category's tutorials, in reading order. One file per tutorial beside this one. The first
// four are the Tutorials page's "New here? Start with these".
export const tutorials: Tutorial[] = [appTour, modesAndTeams, getHelp, statusesExplained, searchAndShortcuts, undoAndRecentActions, installAndOffline];
