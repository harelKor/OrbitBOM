// The Robots panel's folders (Harel, 2026-11-24), edited in the panel in Edit mode since
// 2026-12-17 (`robot_folders`: add, rename, reorder, delete). A robot in none sits at the top.
// Two keep a meaning and can be renamed but not deleted: "old" robots are left out of every picker
// and background job (as archived robots used to be), and Practice robots go into "practice".
export const OLD_FOLDER = "old";
export const PRACTICE_FOLDER = "practice";
export const KEPT_FOLDERS: readonly string[] = [OLD_FOLDER, PRACTICE_FOLDER];

export type RobotFolder = string;
export type FolderRow = { key: string; label: string };

export const FOLDER_NAME_MAX = 40;
