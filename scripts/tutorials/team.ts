// Shared by the Team and admin recording scripts (record/your-profile … recently-deleted).
import type { Page } from "playwright-core";
import { Pool } from "pg";
import { localDatabaseUrl } from "./local";

// One query on the local database (set-up and clean-up a clip can't do through the page, like the
// dev account's own Onshape flag). Never reaches anything but this machine (localDatabaseUrl).
export async function localSql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const pool = new Pool({ connectionString: localDatabaseUrl(), max: 1 });
  try {
    return (await pool.query(text, params)).rows as T[];
  } finally {
    await pool.end();
  }
}

// The signed-in dev account's member row (the recorder plays every role with it).
export const DEV = "lower(email) = lower($1)";
export const devEmail = () => process.env.DEV_LOGIN_EMAIL ?? "";

// Members lists every member of the local database, the dev database's own test admins ("Dev
// Admin", made by other test scripts) too: hidden from the video, the demo team stays.
// A page load drops it: call it again after one.
export async function hideTestMembers(page: Page) {
  await page.addStyleTag({ content: 'main li[data-search^="dev admin "] { display: none !important; }' });
}

// Copy buttons write to the clipboard, which headless Chromium allows once granted.
export async function allowClipboard(page: Page) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
}
