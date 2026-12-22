"use server";

import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { approvePanelCode } from "@/lib/panelLogin";

// The member, signed in here with Google (the panel's own cookie never counts on this page), types
// the code their Onshape panel shows (plan/panel-signin.md).
export async function approveCode(_prev: string | null, form: FormData): Promise<string | null> {
  const member = await requireMember();
  const result = await approvePanelCode(member.id, String(form.get("code") ?? ""));
  if (result === "approved") redirect("/onshape/connect?done=1");
  return result === "too-many"
    ? "Too many wrong codes. Wait a few minutes, then press Sign in in the panel again."
    : "That code isn't waiting. Check it against the panel, or press Sign in there again for a new one.";
}
