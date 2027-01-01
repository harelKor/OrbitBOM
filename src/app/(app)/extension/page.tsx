import { requireMember } from "@/lib/auth";

export const metadata = { title: "Onshape extension · OrbitParts" };

// Where a PC gets the extension (extension/, plan/onshape-extension.md): loaded by hand, as it isn't in Chrome's store.
export default async function ExtensionPage() {
  await requireMember();
  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold">OrbitParts in Onshape</h1>
        <p className="text-fg-2">A small Chrome extension for everyone who CADs: a part&apos;s status, comments, links, updates and names, on Onshape&apos;s own model.</p>
      </header>
      <a href="/extension/download" download className="btn-primary min-h-11">
        Download the extension
      </a>
      <section className="space-y-2">
        <h2 className="font-semibold">On a PC that doesn&apos;t have it</h2>
        <ol className="list-decimal space-y-1.5 ps-5 text-fg-2">
          <li>Unzip it into a folder that stays there, like Documents.</li>
          <li>
            Open <code className="rounded bg-raised px-1.5 py-0.5">chrome://extensions</code> and turn on <b>Developer mode</b>. Leave it on.
          </li>
          <li>
            Press <b>Load unpacked</b> and choose the folder <b>OrbitParts-extension</b>.
          </li>
          <li>Reload Onshape. OrbitParts shows in the corner of the 3D view; Alt+O opens its window.</li>
        </ol>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">On a PC with an older copy</h2>
        <ol className="list-decimal space-y-1.5 ps-5 text-fg-2">
          <li>Unzip over the old folder and replace its files.</li>
          <li>
            On <code className="rounded bg-raised px-1.5 py-0.5">chrome://extensions</code> press the round arrow on <b>OrbitParts for Onshape</b>.
          </li>
          <li>Reload Onshape.</li>
        </ol>
      </section>
    </div>
  );
}
