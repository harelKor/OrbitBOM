import type { Live } from "@/lib/panel/live";
import type { Bridge } from "./useBridge";

// What every part of the strip gets. `live`: what OrbitParts knows about the open tab (null while it's read, signed out,
// or with no answer). `big`: the strip takes nearly the whole screen, for a picture. `query`: the open tab, for a panel page's address. `reload`: read `live` again now.
export type StripProps = { b: Bridge; live: Live | null; query: string; reload: () => void; big: (on: boolean) => void };
