import type { Tutorial } from "@/lib/tutorials/types";
import aiLogs from "./ai-logs";
import backupsRestore from "./backups-restore";
import manageMembers from "./manage-members";
import recentlyDeleted from "./recently-deleted";
import settingsCategories from "./settings-categories";
import settingsLists from "./settings-lists";
import settingsMap from "./settings-map";
import useFromClaude from "./use-from-claude";
import yourProfile from "./your-profile";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [yourProfile, manageMembers, useFromClaude, aiLogs, settingsLists, settingsCategories, settingsMap, backupsRestore, recentlyDeleted];
