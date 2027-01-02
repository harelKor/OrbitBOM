import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

const R = "11111111-2222-3333-4444-555555555555";
const ID = "99999999-8888-7777-6666-555555555555";
const first = (q: string) => searchTutorials(q)[0]?.item.slug;

// Plain questions members would type in the shop (plan/tutorials.md), each to the tutorial that answers it.
describe("inventory tutorials: search", () => {
  it.each([
    ["do we have 608 bearings", "browse-inventory"],
    ["filter bearings by bore size", "browse-inventory"],
    ["i took two screws how do i lower the stock", "change-stock"],
    ["fix the wrong count", "change-stock"],
    ["cut a piece off a tube", "change-stock"],
    ["what does the item window show", "item-window"],
    ["take a photo of an item", "item-window"],
    ["how do i add a new item", "add-item"],
    ["paste a product link", "add-item"],
    ["scan a barcode", "scan-item"],
    ["count gear teeth with the camera", "scan-item"],
    ["what is this part", "scan-item"],
    ["where is the m5 screw", "shop-map"],
    ["which drawer is it in", "shop-map"],
    ["mark a bearing as defective", "conditions-variants"],
    ["some are new and some are worn", "conditions-variants"],
    ["what are we short for the season", "short-for-season"],
    ["items running low", "short-for-season"],
    ["raw stock planner", "robot-inventory"],
    ["how many aluminum sheets does the robot need", "robot-inventory"],
    ["delete an inventory item", "move-delete-items"],
    ["move items to another category", "move-delete-items"],
    ["which pc has the rtx 3060", "pc-stations"],
    ["add a computer to the cad pc station", "pc-stations"],
    ["where is the scouting laptop", "pc-stations"],
    ["lend a motor to another team", "lend-items"],
    ["give back what we borrowed", "lend-items"],
  ])("“%s” → %s", (q, slug) => {
    expect(first(q)).toBe(slug);
  });
});

describe("inventory tutorials: the ? button", () => {
  it.each([
    ["/inventory", "", "browse-inventory"],
    ["/inventory", "?group=cots", "browse-inventory"],
    ["/inventory/c/bearings", "", "browse-inventory"],
    ["/inventory", "?view=season", "short-for-season"],
    ["/inventory", "?view=robots&group=hardware", "short-for-season"],
    ["/inventory/short", "", "short-for-season"],
    ["/inventory", `?loc=${ID}`, "shop-map"],
    [`/inventory/location/${ID}`, "", "shop-map"],
    [`/inventory/condition/${ID}`, "", "conditions-variants"],
    [`/inventory/item/${ID}`, "", "item-window"],
    ["/inventory/scan-test", "", "scan-item"],
    ["/inventory/lending", "", "lend-items"],
    ["/inventory/lending/pick", "?to=us", "lend-items"],
    [`/robots/${R}/inventory`, "", "robot-inventory"],
  ])("%s%s → %s", (path, search, slug) => {
    expect(topics.forPage(path, search)?.slug).toBe(slug);
  });

  it("lets the inventory windows win", () => {
    expect(topics.topic("/inventory", "", "item")?.slug).toBe("item-window");
    expect(topics.topic(`/robots/${R}/inventory`, "", "item")?.slug).toBe("item-window");
    expect(topics.topic("/inventory", "", "add-item")?.slug).toBe("add-item");
    expect(topics.topic("/inventory", "", "scan")?.slug).toBe("scan-item");
    expect(topics.topic("/inventory/c/computers-devices", "", "pc-station")?.slug).toBe("pc-stations");
  });
});
