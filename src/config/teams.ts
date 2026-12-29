export const TEAMS = [
  { id: "build", label: "Build Team", text: "Makes, prints and assembles the parts" },
  { id: "cad", label: "CAD Team", text: "Designs, reviews and releases the parts" },
] as const;
export type Team = (typeof TEAMS)[number]["id"];

export function isTeam(value: unknown): value is Team {
  return TEAMS.some((t) => t.id === value);
}
