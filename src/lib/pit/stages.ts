// The three ticks of every line, as on the team's Drive sheet (check 1, check 2, came back).
export const STAGES = [
  { key: "packed", label: "Packed" },
  { key: "checked", label: "Second check" },
  { key: "back", label: "Came back" },
] as const;

export type Stage = (typeof STAGES)[number]["key"];
export type PitList = "spares" | "tools";
export type PitTick = { by: string | null; at: string };
