"use server";

import { RELEASE_LINE_IDS } from "@/config/checklists";
import { requireCapability } from "@/lib/mode";
import { setReleaseTick } from "@/lib/releaseChecks";
import { isUuid } from "@/lib/uuid";

// Ticks a line of a system's release checklist (src/config/checklists.ts), for whoever may release.
export async function tickReleaseLine(systemId: string, line: string, on: boolean): Promise<{ error?: string }> {
  const member = await requireCapability("work");
  if (!isUuid(systemId) || !RELEASE_LINE_IDS.includes(line)) return { error: "Unknown line." };
  return setReleaseTick(systemId, line, !!on, member.id);
}
