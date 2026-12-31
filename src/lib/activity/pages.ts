// A page's name from its path, for the owner's Activity page (Harel, 2026-12-31). Pure, for the
// server and the browser. `systems` names system pages; robots are left out (the link says).
const TOP: [RegExp, string][] = [
  [/^\/robots\/[^/]+\/fab/, "Shop Fab"],
  [/^\/robots\/[^/]+\/printing/, "3D Printing"],
  [/^\/robots\/[^/]+\/factory/, "Factory Fab"],
  [/^\/robots\/[^/]+\/review/, "AI review"],
  [/^\/robots\/[^/]+\/cad-review/, "CAD"],
  [/^\/robots\/[^/]+\/assembly/, "Assembly"],
  [/^\/robots\/[^/]+\/issues/, "Robot issues"],
  [/^\/robots\/[^/]+\/inventory/, "Robot inventory"],
  [/^\/robots\/[^/]+\/parts/, "All parts"],
  [/^\/robots\/[^/]+\/?$/, "Dashboard"],
  [/^\/cots\/order-list/, "Order List"],
  [/^\/cots\/released/, "To order"],
  [/^\/cots\/order-history/, "Order history"],
  [/^\/cots/, "Orders"],
  [/^\/inventory\/lending/, "Lent items"],
  [/^\/inventory\/scan/, "Scan"],
  [/^\/inventory/, "Inventory"],
  [/^\/pit/, "Pit"],
  [/^\/members/, "Members"],
  [/^\/settings/, "Settings"],
  [/^\/profile/, "Profile"],
  [/^\/tutorials/, "Tutorials"],
  [/^\/ai-logs/, "AI logs"],
  [/^\/activity/, "Activity"],
  [/^\/s\//, "Sticker"],
  [/^\/onshape\/panel/, "Onshape panel"],
  [/^\/dev\//, "Sandbox"],
  [/^\/$/, "Home"],
];

export function pageLabel(path: string, systems: Record<string, string> = {}): string {
  const p = path.split(/[?#]/)[0] || "/";
  const system = /^\/robots\/[^/]+\/systems\/([^/]+)(\/[^/]+)?/.exec(p);
  if (system) return `${systems[system[1]] ?? "A system"}${system[2] === "/cad-review" ? " · CAD" : ""}`;
  return TOP.find(([re]) => re.test(p))?.[1] ?? p;
}

// What a page's query adds, in words ("mat=3mm alu" → "3mm alu"), short.
export function queryLabel(path: string): string | null {
  const q = path.split("?")[1]?.split("#")[0];
  if (!q) return null;
  const words = [...new URLSearchParams(q).entries()]
    .filter(([k]) => !["v", "ref"].includes(k))
    .map(([k, v]) => (["mat", "q", "show", "mode", "status", "model", "system", "robots"].includes(k) ? v : `${k} ${v}`))
    .filter(Boolean);
  return words.length ? words.join(" · ").slice(0, 80) : null;
}

// A day's start in a time zone: "2026-12-31" at midnight in Israel, as a Date.
export function dayStart(day: string, zone: string): Date {
  const guess = new Date(`${day}T00:00:00Z`);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: zone })
      .formatToParts(guess)
      .map((x) => [x.type, x.value]),
  );
  const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return new Date(guess.getTime() - (wall - guess.getTime()));
}

// Today's date in a zone, "2026-12-31".
export const todayIn = (zone: string, now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
