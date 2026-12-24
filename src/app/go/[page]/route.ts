import { asc, desc } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getMachine } from "@/config/machines";
import { ROBOT_COOKIE } from "@/components/shell/mode";
import { pickRobot } from "@/components/shell/pickRobot";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { publicOrigin } from "@/lib/origin";
import { myAccess } from "@/lib/projectAccess";

// A robot's page by name, for the installed app's long-press shortcuts (src/app/manifest.ts): the
// manifest can't know a robot, so /go/fab opens Shop Fab of the robot last used, else the newest
// active one, as the home page picks it. A plain redirect, so it works before any page loads.
// /go/fab?machine=cnc opens it at that machine: the address for a QR sticker on the machine, good
// for every robot and season.
const PAGES = { fab: "fab", printing: "printing", factory: "factory", review: "review", "cad-review": "cad-review" } as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  const sub = PAGES[page as keyof typeof PAGES];
  const to = (path: string) => NextResponse.redirect(new URL(path, publicOrigin(request)));
  if (!sub) return to("/");
  const asked = request.nextUrl.searchParams.get("machine");
  const query = page === "fab" && asked && getMachine(asked) ? `?machine=${asked}` : "";
  if (!(await getMember())) return to(`/login?next=${encodeURIComponent(`/go/${page}${query}`)}`);
  const [robots, jar, mine] = await Promise.all([
    db.select({ id: schema.robots.id, folder: schema.robots.folder }).from(schema.robots).orderBy(desc(schema.robots.year), asc(schema.robots.name)),
    cookies(),
    myAccess(),
  ]);
  const robot = pickRobot(mine ? robots.map((r) => ({ ...r, locked: !mine.open.has(r.id), auto: r.id === mine.auto })) : robots, jar.get(ROBOT_COOKIE)?.value);
  return to(robot ? `/robots/${robot.id}/${sub}${query}` : "/robots/new");
}
