import { getMember } from "@/lib/auth";
import { Said } from "../Head";
import { PanelSignIn } from "../PanelSignIn";
import { panelPlace } from "../place";
import { LinksPage } from "./LinksPage";

export const metadata = { title: "Derives · OrbitParts" };

// Derives, "Links" at first (Harel, 2027-01-01, plan/onshape-extension.md): what the open document takes from the Basepart and other
// systems, on which version, and the one button that moves it all. Everything is read and changed through the member's
// own Onshape page, so this page itself has nothing to load.
export default async function PanelLinksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { query } = panelPlace(await searchParams);
  if (!(await getMember()))
    return (
      <Said title="Derives" query={query}>
        <PanelSignIn />
      </Said>
    );
  return <LinksPage query={query} />;
}
