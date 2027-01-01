import type { Bridge } from "../live/useBridge";
import type { Call } from "@/lib/panel/linksRun";
import type { Run } from "./LinksPage";
import type { Links } from "./useLinks";

// What each part of the Links page gets. `busy`: a change is being made.
export type Part = { b: Bridge; call: Call; links: Links; run: Run; busy: boolean };
