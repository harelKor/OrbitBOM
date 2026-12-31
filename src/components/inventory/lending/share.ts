// A lend as a short message for WhatsApp (Harel, 2026-12-31): the team in bold, the days, then each
// item still out, one a line. Plain text: WhatsApp makes *…* bold. `t` turns each fixed sentence
// Hebrew in Hebrew mode (he() in components/shell/Hebrew.tsx); names and counts stay as they are.

import { formatStock } from "@/lib/inventory/stock";
import type { LendView } from "./LendingView";

export function lendMessage(lend: Pick<LendView, "team" | "direction" | "kind" | "lentOn" | "returnBy" | "rows">, day: (d: string) => string, t: (s: string) => string = (s) => s) {
  const inward = lend.direction === "in";
  const out = lend.rows.filter((r) => !r.returnedAt);
  const rows = out.length ? out : lend.rows;
  const head = inward ? t(`Borrowed from ${lend.team}`) : lend.kind === "use" ? t(`Taken for ${lend.team}`) : lend.kind === "project" ? t(`Lent to the project ${lend.team}`) : t(`Lent to ${lend.team}`);
  const when = [t(`${inward ? "Came" : lend.kind === "use" ? "Taken" : "Lent"} ${day(lend.lentOn)}`), lend.returnBy && t(`${inward ? "Give back by" : "Back by"} ${day(lend.returnBy)}`)].filter(Boolean).join(" · ");
  const items = rows.map((r) => `• ${formatStock(r.count, r.sheet)} × ${r.name}`);
  return [`*${head}*`, when, "", ...items, ...(out.length ? [] : ["", inward ? t("All given back") : t("All returned")])].join("\n");
}
