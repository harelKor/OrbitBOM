import { NextResponse } from "next/server";
import { reportError } from "@/lib/health/appErrors";
import { memberForToken, underCallLimit } from "@/lib/mcp/tokens";
import { ToolError, WithPicture, callTool, listTools } from "@/lib/mcp/tools";

// link_inventory_products reads up to 40 store pages and pictures.
export const maxDuration = 300;

// OrbitParts's MCP server (plan §6), over Streamable HTTP without sessions: every POST is a
// JSON-RPC message (or batch) answered with JSON. The member's personal token comes either as
// a Bearer header or as the last path segment (/api/mcp/<token>), because claude.ai's custom
// connectors take only a URL.

const PROTOCOL = "2025-06-18";
const INSTRUCTIONS =
  "OrbitParts is FRC team 1690's BOM and inventory. whoami says who you act for and what they may change; the tool list holds only what they may use. Use list_statuses, list_machines and list_materials for exact names. " +
  "Write tools always preview first: show the member the preview and apply with the confirm_token only after they agree. " +
  "Every write tool needs ai_name: your own name (for example \"Claude Opus 5.5\"), which the team sees on To Review and AI logs. " +
  "When an answer has a batch_id, an admin can revert that change with undo_batch or on the AI logs page. When a tool's answer has none, it can't be undone in one step: say so before you apply something like it. " +
  "To set up parts' material and processes yourself, read parts_to_set_up and apply with set_up_parts: those parts wait in To Review for their designer, as do parts changed with update_parts or set_cots_info. " +
  "Configuring a system's parts always includes linking every part to its inventory item (set_up_parts inventory_item_id): a COTS part to the item it is, an in-house part to the Raw Stock item it's made from. Match by the part's name, sizes and specs, material and picture, starting from parts_to_set_up's link_guess and the items in search_inventory; parts you leave without an item get the site's auto-link suggestion. " +
  "To fill in COTS parts' official names, product links and prices, read cots_parts_to_look_up, search FRCDesign.org and the vendors' sites, and apply with set_cots_info. " +
  "Inventory: every active robot shares one shelf. Link COTS parts to items with inventory_to_link and link_inventory, see what to buy with inventory_shortages, add items in bulk with add_inventory_items, and fill in specs with inventory_to_look_up and set_inventory_info (categories and their fields come from list_inventory_categories). To link items to their exact product pages and pictures, find them with search_inventory (has_image) and search_online_products, and apply with link_inventory_products (applies at once, no To Review). " +
  "New items are added at once and show in AI logs. set_inventory_info also renames items and moves them to another category or location, so you can clean up a messy inventory; those edits to existing items wait in To Review's Inventory section until a member approves (Reject puts the old values back). " +
  "When items fit no category, add one with add_inventory_category (it waits in To Review too). " +
  "The site suggests links from BOM parts to items (auto-link); like yours, they wait in To Review until a member approves. " +
  // The team's drawing rules in short, for a member's own Claude, which can't read
  // .claude/skills/setup-system/knowledge/drawings.md (Harel, 2026-12-23).
  "Drawings: create_drawings makes a first draft; you finish it with edit_drawing, looking at the picture each time. Minimum information: every bearing bore, tube hole, tap and countersink has its note naming what goes there (never guess it: ask), a plate its thickness and overall X and Y, every turned step a diameter and a length, a cut bought part only what was changed. Several holes alike share one note with an arrow to each. Bearings are light press; a tube with 0.1 mm more is a precise slip, 0.2 a slip; a recess that only gives a real part room is clearance_for it. No hole positions, no plain clearance holes, no tolerances beyond the draft's unless a member says so. " +
  "The AI logs page shows every run; an admin can revert the ones with a batch_id there.";

const MAX_BATCH = 10;

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

export async function POST(request: Request, { params }: { params: Promise<{ token?: string[] }> }) {
  const { token: path } = await params;
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = bearer ?? path?.at(-1) ?? "";
  const member = await memberForToken(token);
  if (!member) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Invalid or revoked OrbitParts token. Make a new one on your profile page." } },
      { status: 401 },
    );
  }

  let body: Rpc | Rpc[];
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }

  const handle = async (msg: Rpc) => {
    if (!msg || typeof msg !== "object") return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
    const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
    switch (msg.method) {
      case "initialize":
        return reply({
          protocolVersion: (msg.params?.protocolVersion as string) ?? PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "orbitbom", title: "OrbitParts (Team 1690)", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        });
      case "ping":
        return reply({});
      case "tools/list":
        return reply({ tools: listTools(member) });
      case "tools/call": {
        const name = String(msg.params?.name ?? "");
        if (!underCallLimit(token)) return reply({ content: [{ type: "text", text: "Too many calls from this link in the last minute. Wait a minute, then go on." }], isError: true });
        try {
          const result = await callTool(name, msg.params?.arguments, { member });
          const [words, png] = result instanceof WithPicture ? [result.result, result.png] : [result, null];
          return reply({ content: [{ type: "text", text: JSON.stringify(words, null, 1) }, ...(png ? [{ type: "image", data: png.toString("base64"), mimeType: "image/png" }] : [])] });
        } catch (err) {
          if (err instanceof ToolError) return reply({ content: [{ type: "text", text: err.message }], isError: true });
          await reportError(`MCP tool ${name} failed`, err);
          return reply({ content: [{ type: "text", text: "The tool failed on the server. A change may have been saved in part: check what is there before trying again, or tell an admin." }], isError: true });
        }
      }
      default:
        return msg.method?.startsWith("notifications/") ? null : fail(-32601, `Method not found: ${msg.method}`);
    }
  };

  const messages = Array.isArray(body) ? body : [body];
  if (messages.length > MAX_BATCH) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `At most ${MAX_BATCH} messages in one batch.` } }, { status: 400 });
  }
  // One at a time, in order: a batch's writes may depend on each other, and parallel tool calls
  // would each take a database connection from the small pool.
  const replies: NonNullable<Awaited<ReturnType<typeof handle>>>[] = [];
  for (const msg of messages) {
    const r = await handle(msg);
    if (r !== null) replies.push(r);
  }
  if (!replies.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? replies : replies[0], {
    headers: { "mcp-protocol-version": PROTOCOL },
  });
}

// No server-sent stream: this server never sends requests to the client.
export function GET() {
  return new NextResponse("Method Not Allowed", { status: 405, headers: { allow: "POST" } });
}
