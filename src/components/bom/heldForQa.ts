import { computeStatus } from "@/lib/status";
import type { CardPart } from "./types";

const QA = "Ready for QA";

// Kept at its process after a "No" to "Move to QA?": the card's Move to QA puts it in Ready for QA.
export const heldForQa = (part: CardPart) => part.classification !== "cots" && part.qaHeld && computeStatus(part) !== QA && computeStatus({ ...part, qaHeld: false }) === QA;
