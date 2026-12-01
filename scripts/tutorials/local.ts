// Shared by the tutorial scripts: the local-only guard and the demo rows' ids.
import { createHash } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

// The demo seed and the recorder only ever touch the local database (README "Local development").
// Anything else (Supabase's pooler, the server's direct URL) stops the script before it connects.
export function localDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL;
  if (!raw) fail("DATABASE_URL is not set (.env.local). Start the local Supabase and point it at 127.0.0.1:54322.");
  let host = "";
  try {
    host = new URL(raw).hostname;
  } catch {
    fail("DATABASE_URL isn't a URL.");
  }
  if (!LOCAL_HOSTS.has(host)) fail(`DATABASE_URL points at ${host}, not this machine. The tutorial scripts only run against the local database.`);
  if (process.env.NODE_ENV === "production") fail("NODE_ENV is production.");
  return raw;
}

export function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

// Every row the demo seed makes has an id starting with this, made from a name ("robot",
// "part:1690-26-321-01"), so a re-run makes the same ids and the wipe deletes exactly these rows
// (`id::text LIKE 'de30de30-%'`) and nothing the team or other sessions made locally.
export const DEMO_PREFIX = "de30de30";

export function demoId(name: string): string {
  const h = createHash("sha1").update(name).digest("hex");
  return `${DEMO_PREFIX}-${h.slice(0, 4)}-4${h.slice(4, 7)}-8${h.slice(7, 10)}-${h.slice(10, 22)}`;
}

export const DEMO_ROBOT_ID = demoId("robot");
export const DEMO_ROBOT_NAME = "Demo Bot";
