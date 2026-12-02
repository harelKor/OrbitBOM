import { createHash } from "node:crypto";
import { clips, DEMO_IDS } from "../api";
import { allowClipboard, devEmail, hideTestMembers, localSql } from "../team";

// A member's row on the list (rows carry their name, email, team and roles in data-search).
const row = (name: string) => `main li[data-search^="${name.toLowerCase()} "]`;
const REQUESTS = 'main section:has(h2:text-is("Join requests"))';
const INVITES = 'main section:has(h2:text-is("Invite links"))';
// The seed's older invite link (seed.ts seedTeam).
const OLD_INVITE = createHash("sha256").update("demo-invite:old").digest().subarray(0, 18).toString("base64url");

export default clips([
  {
    id: "manage-members/1",
    viewport: "pc",
    shot: "PC. Signed in as an admin, open Members with one pending join request; point at the name and email, click Approve; the request moves into the member list.",
    start: "/members",
    prepare: async ({ page }) => hideTestMembers(page),
    run: async (t) => {
      await t.caption("Someone new asked to join");
      await t.zoom(`${REQUESTS} li`, { scale: 1.5 });
      await t.hover(`${REQUESTS} li div:text-is("Tom Avraham")`, "Their name…");
      await t.wait(900);
      await t.hover(`${REQUESTS} li div:text-is("tom@demo.orbitparts.test")`, "…and the Google account they signed in with");
      await t.wait(1200);
      await t.click(`${REQUESTS} button:text-is("Approve")`, "Approve");
      await t.unzoom();
      await t.waitFor(row("Tom Avraham"));
      // Right after a row is added the team boxes below it show the next row's team until the
      // page loads again (MemberSearch re-keys its rows by position): shown after a reload.
      await t.goto("/members");
      await t.offCamera(async () => {
        await hideTestMembers(t.page);
        await t.wait(300);
      });
      await t.scrollTo(row("Tom Avraham"));
      await t.caption("They're on the list: read-only until they get a team");
      await t.zoom(row("Tom Avraham"), { scale: 1.4 });
      await t.wait(2800);
    },
  },
  {
    id: "manage-members/2",
    viewport: "pc",
    shot: "PC. Members as admin: scroll to Invite links, click New invite link; the new /invite/… row appears with its expiry date; click Copy link (it reads Copied); then click Revoke on an older link.",
    start: "/members",
    prepare: async ({ page }) => {
      await hideTestMembers(page);
      await allowClipboard(page);
    },
    run: async (t) => {
      const before = (await localSql<{ token: string }>("SELECT token FROM invites")).map((r) => r.token);
      try {
        await t.scrollTo(INVITES);
        await t.click(`${INVITES} button:text-is("New invite link")`, "New invite link");
        await t.waitFor(`${INVITES} li >> nth=1`);
        await t.caption("A new link: works once, for 7 days");
        await t.zoom(`${INVITES} li >> nth=0`, { scale: 1.5 });
        await t.hover(`${INVITES} li >> nth=0 >> span:has-text("expires")`);
        await t.wait(1200);
        await t.click(`${INVITES} li >> nth=0 >> button:text-is("Copy link")`, "Copy link, then send it to them");
        await t.waitFor(`${INVITES} li >> nth=0 >> button:text-is("Copied")`);
        await t.wait(1200);
        await t.unzoom();
        const old = `${INVITES} li:has(code:text-is("/invite/${OLD_INVITE}"))`;
        await t.click(`${old} button:text-is("Revoke")`, "Revoke cancels one nobody used");
        await t.page.locator(old).waitFor({ state: "detached" });
        await t.wait(1800);
      } finally {
        // The link made here goes again (the seed's own one comes back with the next seed).
        await localSql("DELETE FROM invites WHERE NOT (token = ANY($1)) AND created_by = (SELECT id FROM members WHERE lower(email) = lower($2))", [before, devEmail()]);
      }
    },
  },
  {
    id: "manage-members/3",
    viewport: "pc",
    shot: "PC. Members: type “cad” in the member search; the list narrows to CAD Team members; clear it.",
    start: "/members",
    prepare: async ({ page }) => hideTestMembers(page),
    run: async (t) => {
      await t.type('main input[aria-label="Search members"]', "cad", "Search the members");
      await t.wait(600);
      await t.caption("Only the CAD Team is left");
      await t.zoom("main section:has(input[aria-label='Search members'])", { scale: 1.3 });
      await t.wait(2400);
      await t.unzoom();
      await t.press("Escape", "Esc clears it");
      await t.wait(1600);
    },
  },
  {
    id: "manage-members/4",
    viewport: "pc",
    shot: "PC. Members: on a member with No team, pick CAD Team; the subsystem box appears; pick Intake. Then set another member to Build Team.",
    start: "/members",
    prepare: async ({ page }) => hideTestMembers(page),
    run: async (t) => {
      const ariel = row("Ariel Katz");
      await t.zoom(ariel, { scale: 1.5 });
      await t.select(`${ariel} select[aria-label="Team"]`, "cad", "No team yet: pick CAD Team");
      await t.waitFor(`${ariel} select[aria-label="Subsystem"]`);
      await t.caption("The subsystem box appears");
      await t.wait(900);
      await t.select(`${ariel} select[aria-label="Subsystem"]`, DEMO_IDS.system("intake"), "Pick the system they design");
      await t.wait(1400);
      await t.unzoom();
      const noa = row("Noa Levi");
      await t.scrollTo(noa);
      await t.zoom(noa, { scale: 1.5 });
      await t.select(`${noa} select[aria-label="Team"]`, "build", "Another one: Build Team");
      await t.caption("It saves as soon as you pick");
      await t.wait(2200);
    },
  },
  {
    id: "manage-members/5",
    viewport: "pc",
    shot: "PC. Members: click Make mentor on a member (a blue Mentor tag appears beside the name), then Not a mentor to undo it. Point at Make admin without clicking.",
    start: "/members",
    prepare: async ({ page }) => hideTestMembers(page),
    run: async (t) => {
      const omer = row("Omer Shapiro");
      await t.scrollTo(omer);
      await t.zoom(omer, { scale: 1.5 });
      await t.click(`${omer} button:text-is("Make mentor")`, "Make mentor");
      await t.waitFor(`${row("Omer Shapiro")} span:text-is("Mentor")`);
      await t.caption("The blue Mentor tag: approves CAD comments");
      await t.wait(2000);
      await t.click(`${row("Omer Shapiro")} button:text-is("Not a mentor")`, "Not a mentor takes it back");
      await t.page.locator(`${row("Omer Shapiro")} span:text-is("Mentor")`).waitFor({ state: "detached" });
      await t.wait(1000);
      await t.hover(`${row("Omer Shapiro")} button:text-is("Make admin")`, "Make admin: Edit mode, Settings and this page");
      await t.wait(2600);
    },
  },
  {
    id: "manage-members/6",
    viewport: "pc",
    shot: "PC. Members: click Remove on a test member; the Remove …? window shows its warning; click Cancel.",
    start: "/members",
    prepare: async ({ page }) => hideTestMembers(page),
    run: async (t) => {
      const ariel = row("Ariel Katz");
      await t.click(`${ariel} button:text-is("Remove")`, "Remove");
      const ask = 'dialog[open]:has(h2:text-is("Remove Ariel Katz?"))';
      await t.waitFor(ask);
      await t.caption("It asks first: this can't be undone");
      await t.zoom(ask, { scale: 1.5 });
      await t.wait(3000);
      await t.click(`${ask} button:text-is("Cancel")`, "Cancel keeps them");
      await t.unzoom();
      await t.wait(1400);
    },
  },
]);
