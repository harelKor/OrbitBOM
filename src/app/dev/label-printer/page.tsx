import { notFound } from "next/navigation";
import { PrinterTest } from "./PrinterTest";

// Tries the team's label printers from the browser (plan/part-stickers.md §6): Harel runs it on the PC
// next to them. Development only, no sign-in, nothing saved.
export default function DevLabelPrinterPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <PrinterTest />;
}
