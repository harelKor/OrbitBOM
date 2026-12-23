"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { requestAccess } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// A Build Team member asks for a project that isn't the team's; admins answer on Members.
export async function requestProjectAccess(robotId: string): Promise<{ error?: string }> {
  const member = await requireMember();
  if (!isUuid(robotId)) return { error: "That project is gone." };
  if (member.isAdmin || member.team !== "build") return { error: "Every project is already open to you." };
  const result = await requestAccess(member.id, robotId);
  revalidatePath("/", "layout");
  return result;
}
