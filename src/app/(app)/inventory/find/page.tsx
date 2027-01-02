import { FindGame } from "@/components/find/FindGame";
import { requireMember } from "@/lib/auth";
import { findDay } from "@/lib/data/find";

export const metadata = { title: "Find it · OrbitParts" };

// Find it (Harel, 2027-01-02): five items a day, tap the drawer each is in on the shop map.
export default async function FindPage() {
  const member = await requireMember();
  const day = await findDay(member.id);
  return <FindGame key={day.day} {...day} />;
}
