import type { Tutorial } from "@/lib/tutorials/types";
import addItem from "./add-item";
import browseInventory from "./browse-inventory";
import changeStock from "./change-stock";
import conditionsVariants from "./conditions-variants";
import findOrderCount from "./find-order-count";
import itemWindow from "./item-window";
import moveDeleteItems from "./move-delete-items";
import pcStations from "./pc-stations";
import robotInventory from "./robot-inventory";
import scanItem from "./scan-item";
import shopMap from "./shop-map";
import shortForSeason from "./short-for-season";

// This category's tutorials, in reading order. One file per tutorial beside this one.
export const tutorials: Tutorial[] = [
  findOrderCount,
  browseInventory,
  changeStock,
  itemWindow,
  addItem,
  scanItem,
  shopMap,
  conditionsVariants,
  pcStations,
  shortForSeason,
  robotInventory,
  moveDeleteItems,
];
