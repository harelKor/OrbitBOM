import { describe, expect, it } from "vitest";
import { connectionConfig } from "./connection";
import { SUPABASE_ROOT_CA } from "./supabaseCa";

describe("connectionConfig", () => {
  it("verifies Supabase's certificate when the URL asks for TLS", () => {
    const c = connectionConfig("postgresql://u.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true");
    expect(c.connectionString).toBe("postgresql://u.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres");
    expect(c.ssl).toEqual({ rejectUnauthorized: true, ca: SUPABASE_ROOT_CA });
    expect(connectionConfig("postgresql://u:pw@db.ref.supabase.co:5432/postgres?sslmode=require&uselibpqcompat=true").ssl?.rejectUnauthorized).toBe(true);
  });

  it("leaves local and test databases without TLS", () => {
    expect(connectionConfig("postgres://postgres:postgres@localhost:54329/postgres")).toEqual({ connectionString: "postgres://postgres:postgres@localhost:54329/postgres" });
    expect(connectionConfig("postgres://p:p@127.0.0.1:54322/postgres?sslmode=disable").ssl).toBeUndefined();
  });

  it("keeps unchecked TLS for a host that isn't Supabase's", () => {
    expect(connectionConfig("postgres://p:p@db.example.com/postgres?sslmode=require").ssl).toEqual({ rejectUnauthorized: false });
    expect(connectionConfig("postgres://p:p@supabase.com.evil.example/postgres?sslmode=require").ssl).toEqual({ rejectUnauthorized: false });
  });

  it("holds Supabase's root certificate", () => {
    expect(SUPABASE_ROOT_CA).toContain("-----BEGIN CERTIFICATE-----");
    expect(SUPABASE_ROOT_CA.trim().endsWith("-----END CERTIFICATE-----")).toBe(true);
  });
});
