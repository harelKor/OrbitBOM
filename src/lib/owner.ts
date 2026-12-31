import "server-only";
import { notFound } from "next/navigation";
import { getMember, type Member } from "@/lib/auth";

// The app's owner: the one member who sees the Activity page and can follow members (Harel,
// 2026-12-31: "only available to me"). Named by OWNER_EMAIL in the server's .env, never in the code
// (the repo is public) and never changeable from inside the app. Not set: nobody is the owner.
export const isOwnerEmail = (email: string | null | undefined, owner = process.env.OWNER_EMAIL) =>
  !!email && !!owner?.trim() && email.trim().toLowerCase() === owner.trim().toLowerCase();

export const isOwner = (member: Pick<Member, "email"> | null | undefined) => !!member && isOwnerEmail(member.email);

// For the owner's pages and routes: anyone else gets a plain 404, as if nothing were there.
export async function requireOwner(): Promise<Member> {
  const member = await getMember();
  if (!member || !isOwner(member)) notFound();
  return member;
}

// For routes: the owner, or null (answer 404).
export async function ownerOrNull(): Promise<Member | null> {
  const member = await getMember();
  return member && isOwner(member) ? member : null;
}
