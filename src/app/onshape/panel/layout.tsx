import { getMember } from "@/lib/auth";
import { PanelAccount } from "./PanelAccount";
import { PanelFetch } from "./PanelFetch";
import { PanelKey } from "./PanelKey";

// Every page of the Onshape panel: who it's signed in as, its fetch patch (plan/panel-signin.md), and
// the extension's key.
export default async function PanelLayout({ children }: LayoutProps<"/onshape/panel">) {
  const member = await getMember();
  return (
    <>
      <PanelFetch />
      <PanelKey />
      {member && <PanelAccount name={member.name} />}
      {children}
    </>
  );
}
