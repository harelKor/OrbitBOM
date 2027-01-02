"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { keepPlay } from "@/lib/data/find";
import { ITEMS_A_DAY } from "@/lib/find/find";

const round = z.object({
  answers: z
    .array(z.object({ item: z.uuid(), place: z.uuid().nullable() }))
    .min(1)
    .max(ITEMS_A_DAY)
    .refine((a) => new Set(a.map((x) => x.item)).size === a.length),
  seconds: z.number().int().min(0).max(86_400),
});

// A member's round of Find it, once all its items were tapped.
export async function saveFind(input: z.input<typeof round>): Promise<{ error?: string }> {
  const member = await requireMember();
  const given = round.safeParse(input);
  if (!given.success) return { error: "That round couldn't be read." };
  const r = await keepPlay(member.id, given.data.answers, given.data.seconds);
  revalidatePath("/inventory/find");
  return r;
}
