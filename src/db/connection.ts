import { SUPABASE_ROOT_CA } from "./supabaseCa";

// Supabase's transaction pooler (port 6543) does not support prepared statements. Supabase's
// "Connect" panel adds ?pgbouncer=true (a Prisma flag), which is dropped here. An sslmode in the
// URL (production's is ?sslmode=require, which pg_dump in the backup also reads) turns on TLS.
// For Supabase's hosts the certificate is checked against Supabase's own root (supabaseCa.ts),
// which Node's built-in roots don't hold, so nobody between the server and Supabase can read or
// change the traffic. Any other host with an sslmode keeps TLS without the check, as before;
// local dev and the test database have no sslmode and no TLS.
export type Ssl = { rejectUnauthorized: boolean; ca?: string };
export function connectionConfig(raw: string): { connectionString: string; ssl?: Ssl } {
  try {
    const url = new URL(raw);
    url.searchParams.delete("pgbouncer");
    url.searchParams.delete("uselibpqcompat");
    const mode = url.searchParams.get("sslmode");
    url.searchParams.delete("sslmode");
    if (!mode || mode === "disable") return { connectionString: url.toString() };
    const supabase = /(^|\.)supabase\.(com|co)$/i.test(url.hostname);
    return { connectionString: url.toString(), ssl: supabase ? { rejectUnauthorized: true, ca: SUPABASE_ROOT_CA } : { rejectUnauthorized: false } };
  } catch {
    return { connectionString: raw };
  }
}
