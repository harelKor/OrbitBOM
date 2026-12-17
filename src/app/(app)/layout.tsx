import { cookies } from "next/headers";
import { ROBOT_COOKIE } from "@/components/shell/mode";
import { Shell } from "@/components/shell/Shell";
import { requireMember } from "@/lib/auth";
import { listCategories } from "@/lib/data/categories";
import { listMaterialColors } from "@/lib/data/materialColors";
import { listNewest, listSeen } from "@/lib/data/seen";
import { listRobotFolders, listShellRobots } from "@/lib/data/shell";
import { getMode } from "@/lib/mode";

// When this render happened: a new value on every server render of the layout.
const renderStamp = () => Date.now();

function noGlow(err: unknown): Record<string, string> {
  console.error("arrivals read failed", err);
  return {};
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Everything starts together: only the arrivals wait for the member row, the rest is read while
  // the sign-in is checked (a signed-out visitor is still sent away before anything renders).
  const signedIn = requireMember();
  const [member, robots, folders, mode, jar, materialColors, categories, newest, seen] = await Promise.all([
    signedIn,
    listShellRobots(),
    listRobotFolders(),
    getMode(),
    cookies(),
    listMaterialColors(),
    listCategories(),
    // The new parts glow: the newest arrival per page and when this member last opened each. Only
    // a glow: if these reads fail the app still opens, without it (the sign-in above still counts).
    signedIn.then((m) => listNewest(m.id).catch(noGlow)),
    signedIn.then((m) => listSeen(m.id).catch(noGlow)),
  ]);

  return (
    <Shell
      robots={robots}
      folders={folders}
      lastRobotId={jar.get(ROBOT_COOKIE)?.value ?? null}
      categories={categories.map((c) => ({ id: c.id, label: c.label, group: c.group }))}
      mode={mode}
      materialColors={materialColors}
      // A new render (a save, a refresh) has the material pickers fetch their list again.
      materialsStamp={renderStamp()}
      member={{ name: member.name, email: member.email, isAdmin: member.isAdmin }}
      arrivals={{ newest, seen }}
    >
      {children}
    </Shell>
  );
}
