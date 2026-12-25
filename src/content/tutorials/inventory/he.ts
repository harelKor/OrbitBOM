import type { TutorialHe } from "@/lib/tutorials/types";
import findOrderCount from "./find-order-count.he";
import browseInventory from "./browse-inventory.he";
import changeStock from "./change-stock.he";
import itemWindow from "./item-window.he";
import addItem from "./add-item.he";
import scanItem from "./scan-item.he";
import shopMap from "./shop-map.he";
import conditionsVariants from "./conditions-variants.he";
import pcStations from "./pc-stations.he";
import shortForSeason from "./short-for-season.he";
import robotInventory from "./robot-inventory.he";
import moveDeleteItems from "./move-delete-items.he";

// This category's Hebrew copies (Hebrew mode), one beside each tutorial.
export const hebrew: TutorialHe[] = [findOrderCount, browseInventory, changeStock, itemWindow, addItem, scanItem, shopMap, conditionsVariants, pcStations, shortForSeason, robotInventory, moveDeleteItems];
