// Talks to the live OrbitParts as the member whose token is on this PC, through the same MCP tools
// their Claude uses (roles, preview → confirm, To Review and undo all apply). The token is made on
// the Profile page and kept outside the repo in ~/.orbitparts/token; it's never printed.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const SITE = process.env.ORBITPARTS_URL ?? "https://orbitparts.duckdns.org";
const TOKEN_FILE = join(homedir(), ".orbitparts", "token");

function token(): string {
  const raw = process.env.ORBITPARTS_TOKEN ?? (existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, "utf8") : "");
  // The whole connector link works too: the token is its last part.
  const t = raw.replace(/^\uFEFF/, "").trim().split("/").at(-1);
  if (!t) throw new Error(`No OrbitParts token on this PC. Make one on the Profile page and save it in ${TOKEN_FILE} (see .claude/skills/setup-system/SKILL.md).`);
  return t;
}

// `onPicture`: gets the picture a drawing tool sends beside its words.
export async function call<T>(tool: string, args: Record<string, unknown> = {}, onPicture?: (png: Buffer) => void): Promise<T> {
  const res = await fetch(`${SITE}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token()}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  const body = (await res.json().catch(() => null)) as { error?: { message: string }; result?: { isError?: boolean; content: { text: string; type?: string; data?: string }[] } } | null;
  if (!body?.result) throw new Error(body?.error?.message ?? `OrbitParts answered ${res.status}.`);
  const text = body.result.content[0]?.text ?? "";
  if (body.result.isError) throw new Error(text);
  const picture = body.result.content.find((c) => c.type === "image")?.data;
  if (picture) onPicture?.(Buffer.from(picture, "base64"));
  return JSON.parse(text) as T;
}
