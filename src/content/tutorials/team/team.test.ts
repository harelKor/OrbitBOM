import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

// Questions members and admins would really type, pinned to the Team and admin tutorial that answers them.
const first = (q: string) => searchTutorials(q)[0]?.item.slug;

describe("Team and admin: search answers", () => {
  it.each([
    ["change my name", "your-profile"],
    ["which team am i on", "your-profile"],
    ["approve a new member", "manage-members"],
    ["invite link", "manage-members"],
    ["make someone a mentor", "manage-members"],
    ["use claude with orbitparts", "use-from-claude"],
    ["mcp token", "use-from-claude"],
    ["what did claude change", "ai-logs"],
    ["revert ai changes", "ai-logs"],
    ["add a field to an inventory category", "settings-categories"],
    ["add a condition", "settings-lists"],
    ["rename a material", "settings-lists"],
    ["pin drawers on the zone picture", "settings-map"],
    ["restore a backup", "backups-restore"],
    ["bring back a deleted robot", "recently-deleted"],
  ])("%s → %s", (q, slug) => {
    expect(first(q)).toBe(slug);
  });
});

describe("Team and admin: ? topics", () => {
  it("covers Members, Profile, AI logs and every Settings tab", () => {
    expect(topics.forPage("/members")?.slug).toBe("manage-members");
    expect(topics.forPage("/profile", "?onshape=connected")?.slug).toBe("your-profile");
    expect(topics.forPage("/ai-logs")?.slug).toBe("ai-logs");
    expect(topics.forPage("/settings")?.slug).toBe("settings-categories");
    expect(topics.forPage("/settings", "?tab=materials")?.slug).toBe("settings-lists");
    expect(topics.forPage("/settings", "?tab=conditions")?.slug).toBe("settings-lists");
    expect(topics.forPage("/settings", "?tab=layouts")?.slug).toBe("settings-lists");
    expect(topics.forPage("/settings", "?tab=map")?.slug).toBe("settings-map");
    expect(topics.forPage("/settings", "?tab=backups")?.slug).toBe("backups-restore");
    expect(topics.forPage("/settings", "?tab=deleted")?.slug).toBe("recently-deleted");
  });
});
