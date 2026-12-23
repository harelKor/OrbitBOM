import "server-only";
import { Client } from "pg";
import { DATABASE_LIMIT, OWN_DATABASE_LIMIT } from "@/config/storage";
import { connectionConfig } from "./connection";

// Where the data lives (Harel, 2026-12-23: moving off Supabase's 5 GB of traffic a month). Once
// deploy/move-db.sh has moved it to Postgres on our own server, SUPABASE_DIRECT_URL holds the old
// connection: Supabase then only signs people in (its auth.users), and DATABASE_URL is local.
export const ownDatabase = () => !!process.env.SUPABASE_DIRECT_URL;

export const databaseLimit = () => (ownDatabase() ? OWN_DATABASE_LIMIT : DATABASE_LIMIT);

// Supabase pauses a free project after 7 days without activity, which would stop sign-in. The
// app's own queries kept it awake while the data was there; now one small query a day does.
export async function wakeSupabase() {
  if (!ownDatabase()) return { needed: false };
  const client = new Client({ ...connectionConfig(process.env.SUPABASE_DIRECT_URL!), connectionTimeoutMillis: 15_000 });
  // A connection that drops after the query must not stop the server.
  client.on("error", () => {});
  try {
    await client.connect();
    const { rows } = await client.query<{ users: number }>("select count(*)::int as users from auth.users");
    return { needed: true, users: rows[0]?.users ?? 0 };
  } finally {
    await client.end().catch(() => {});
  }
}
