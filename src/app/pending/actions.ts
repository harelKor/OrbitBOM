"use server";

import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth";
import { resolveMembership } from "@/lib/membership";

// Someone signed in with no request open (a removed member still signed in): asking again used to
// take signing out and in, which the page didn't say. A denied request stays denied.
export async function askToJoin() {
  const user = await getUser();
  if (user) await resolveMembership(user);
  revalidatePath("/pending");
}
