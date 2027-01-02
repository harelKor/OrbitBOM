import type { Metadata } from "next";
import { getMember } from "@/lib/auth";
import { listMaterialColors } from "@/lib/data/materialColors";
import { getMode } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";
import { PartOverOnshape } from "./PartOverOnshape";

export const metadata: Metadata = { title: "Part in Onshape · OrbitParts" };

// A part's own window over Onshape (Harel, 2027-01-02): the strip lays this page over the model when its part is
// pressed, so nobody leaves the page they CAD on.
export default async function PartPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { id = "", dark } = await searchParams;
  const member = await getMember();
  const [mode, colors] = member ? await Promise.all([getMode(), listMaterialColors()]) : [null, {}];
  return <PartOverOnshape id={member && isUuid(id) ? id : null} signedIn={!!member} isAdmin={!!member?.isAdmin} mode={mode} colors={colors} dark={dark === "1"} />;
}
