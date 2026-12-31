import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { monthUsage } from "@/lib/onshape/usageBy";

// Where this month's Onshape calls went, for Profile (Harel, 2026-12-31). Asked when the member opens
// it, not read with the page, so Profile stays light. Every member sees the team's numbers (as
// Profile shows them today); each member's calls by name only admins, the rest their own line.
export async function GET() {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json(await monthUsage({ id: member.id, isAdmin: member.isAdmin }));
}
