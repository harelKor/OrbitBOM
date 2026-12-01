import { TutorialsNav } from "@/components/tutorials/TutorialsNav";

// Every Tutorials page: the categories beside the page on a PC (a strip of chips on top on a
// phone), so any other topic is one tap away.
export default function TutorialsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-6xl gap-8 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)]">
      <TutorialsNav />
      <div className="min-w-0 pb-16">{children}</div>
    </div>
  );
}
