import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

// Questions a new member would really type, pinned to the Getting started tutorial that answers them.
const first = (q: string) => searchTutorials(q)[0]?.item.slug;

describe("Getting started: search answers", () => {
  it.each([
    ["how does the app work", "app-tour"],
    ["how do i make the cards bigger", "app-tour"],
    ["dark mode", "app-tour"],
    ["switch robot", "app-tour"],
    ["why can't i change anything", "modes-and-teams"],
    ["what can the build team do", "modes-and-teams"],
    ["waiting for approval", "modes-and-teams"],
    ["what does ready for qa mean", "statuses-explained"],
    ["status colors", "statuses-explained"],
    ["what is in route", "statuses-explained"],
    ["where are the tutorials", "get-help"],
    ["help button", "get-help"],
    ["keyboard shortcuts", "search-and-shortcuts"],
    ["ctrl k", "search-and-shortcuts"],
    ["how do i undo a mistake", "undo-and-recent-actions"],
    ["who changed this part", "undo-and-recent-actions"],
    ["install on my phone", "install-and-offline"],
    ["does it work without wifi", "install-and-offline"],
  ])("%s → %s", (q, slug) => {
    expect(first(q)).toBe(slug);
  });
});

describe("Getting started: ? topics", () => {
  it("covers Home, the Tutorials pages and the waiting page", () => {
    expect(topics.forPage("/")?.slug).toBe("app-tour");
    expect(topics.forPage("/tutorials")?.slug).toBe("get-help");
    expect(topics.forPage("/tutorials/fab/shop-fab-batches")?.slug).toBe("get-help");
    expect(topics.forPage("/pending")?.slug).toBe("modes-and-teams");
  });
});
