import { getMember } from "@/lib/auth";
import { PanelAccount } from "./PanelAccount";
import { PanelFetch } from "./PanelFetch";

// Every page of the Onshape panel: who it's signed in as, and its fetch patch (plan/panel-signin.md).
export default async function PanelLayout({ children }: LayoutProps<"/onshape/panel">) {
  const member = await getMember();
  return (
    <>
      <PanelFetch />
      {member && <PanelAccount name={member.name} />}
      {children}
    </>
  );
}
