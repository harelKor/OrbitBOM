// The FRC season a new robot is for: kickoff is in early January and the season ends by summer, so
// until August a new robot is this year's; from September on it's for next year's game.
export function competitionYear(now: Date = new Date()): number {
  return now.getMonth() >= 8 ? now.getFullYear() + 1 : now.getFullYear();
}
