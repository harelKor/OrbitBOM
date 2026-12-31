import { and, eq, isNull } from "drizzle-orm";
import { deflateRaw } from "node:zlib";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { getMachine } from "@/config/machines";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { DENIED, getMode, hasCapability } from "@/lib/mode";
import { loadDrawing } from "@/lib/drawing/make";
import { drawnSheet } from "@/lib/drawing/sheet";
import { sheetPdf } from "@/lib/drawing/sheetPng";
import { onshapeAccount } from "@/lib/onshape/account";
import { OnshapeError } from "@/lib/onshape/client";
import { isExportFormat, type ExportFormat } from "@/lib/onshape/export";
import { PartFileError, partFileBytes } from "@/lib/onshape/partFile";
import { isUuid } from "@/lib/uuid";
import { zip } from "@/lib/zip";
import { contentDisposition } from "@/lib/http/disposition";
import { amountsToMake } from "@/lib/qa/qa";
import { savePackZip } from "@/lib/factory/packStore";
import { packFiles, type PackPart } from "@/lib/fab/packFiles";

export const maxDuration = 60;

// A Factory Fab pack's parts in one compressed zip, each in its factory's format (Parasolid for
// Zivudim and Beth El, STL for ARAN and PCBway) and named with its quantity ("<name>_qty2.x_t").
// Exports are cached in R2 per part revision, so mostly this reads R2. Parts Onshape can't export
// are listed in skipped.txt. A Beth El pack has a folder per part with its drawing as PDF too, and
// says which have none; when time runs out, what's exported so far is stored and the browser
// is told to try again.
// What went into it is kept with the pack (lib/factory/packStore.ts), for "Sent to Zivudim?".
// A POST needing `work` (audit 2026-11-25, SEC-5): parts not exported yet cost Onshape calls from
// the team's day, so never from a plain link, a prefetch or a member who can't use To Fab. The
// zip is compressed with zlib's async deflate, off the one Node thread every request shares.
const deflate = promisify(deflateRaw);
export async function POST(_request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const deadline = Date.now() + 50_000;
  const member = await getMember();
  if (!member) return new NextResponse("Sign in first.", { status: 401 });
  if (!(await hasCapability("work"))) return new NextResponse(DENIED.work, { status: 403 });
  const { groupId } = await params;
  if (!isUuid(groupId)) return new NextResponse("Unknown pack.", { status: 400 });

  const [group] = await db.select({ name: schema.partGroups.name, machine: schema.partGroups.machine }).from(schema.partGroups).where(eq(schema.partGroups.id, groupId));
  if (!group) return new NextResponse("Unknown pack.", { status: 404 });
  const account = await onshapeAccount(member, await getMode());
  const all = await db
    .select({ part: schema.parts, assemblyUrl: schema.systems.assemblyUrl, robotId: schema.systems.robotId })
    .from(schema.groupMembers)
    .innerJoin(schema.parts, eq(schema.parts.id, schema.groupMembers.partId))
    .innerJoin(schema.systems, eq(schema.systems.id, schema.parts.systemId))
    .where(and(eq(schema.groupMembers.groupId, groupId), isNull(schema.parts.removedFromCadAt)));
  if (!all.length) return new NextResponse("This pack has no parts.", { status: 400 });
  // The amount it was released at, like its file and its To Fab card (Harel, 2026-12-16), or only
  // the pieces that failed QA while those are made again; a part the batch has nothing left to make
  // of isn't in it (fab/toMake.ts).
  const amounts = await amountsToMake(group.machine, all.map((r) => r.part));
  const rows = all.filter((r) => amounts.get(r.part.id)! > 0);
  if (!rows.length) return new NextResponse("Every part of this pack is made.", { status: 400 });

  // The factory's format; a sheet metal part goes as its flat pattern where the factory takes one.
  const machine = group.machine ? getMachine(group.machine) : undefined;
  const formatOf = (row: (typeof rows)[number]): ExportFormat => {
    if (machine?.sheetFormat && row.part.geometry?.sheetMetal) return machine.sheetFormat;
    const f = machine?.cadFormat;
    return f && f !== "DXF" && isExportFormat(f) ? f : "STEP";
  };

  const files: PackPart[] = [];
  const out: Parameters<typeof savePackZip>[1] = []; // what's in the zip, kept with the pack
  const undrawn: string[] = [];
  const skipped: string[] = [];
  let unfinished = 0;
  const queue = [...rows];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const label = row.part.displayName ?? row.part.onshapeName ?? "part";
      if (Date.now() > deadline) {
        unfinished++;
        continue;
      }
      try {
        const file = await partFileBytes(row, formatOf(row), true, account, deadline);
        const qty = amounts.get(row.part.id)!;
        let pdf: Uint8Array | null = null;
        if (machine?.packWithDrawings) {
          // A spare copy's drawing is its part's.
          const drawingOf = row.part.spareOf ?? row.part.id;
          const drawing = await loadDrawing(drawingOf);
          // One that can't be drawn doesn't hold back the pack: the note says it's missing.
          // Its sheet says the amount this pack ships, the same `qty` as the file's name.
          if (drawing) pdf = await drawnSheet(drawingOf, drawing, { quantity: qty }).then(sheetPdf).catch((err) => (console.error("pack: no drawing PDF", drawingOf, err), null));
          if (!pdf || drawing?.outdated) undrawn.push(`${label}: ${!drawing ? "no drawing yet" : pdf ? "its drawing is older than the part, check it before sending" : "its drawing couldn't be made into a PDF, download it from the part"}`);
        }
        files.push({ name: qty > 1 ? file.filename.replace(new RegExp(`\\.${file.ext}$`), `_qty${qty}.${file.ext}`) : file.filename, bytes: file.bytes, pdf });
        const lock = row.part.releasedSnapshot;
        out.push({ partId: row.part.id, name: label, quantity: qty, total: lock?.quantity ?? row.part.quantity, version: lock?.versionLabel ?? null, shapeSig: lock ? lock.shapeSig : row.part.shapeSig });
      } catch (err) {
        if (err instanceof PartFileError && err.status === 403) throw err;
        if (err instanceof PartFileError || err instanceof OnshapeError) skipped.push(`${label}: ${err.message}`);
        else throw err;
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
  } catch (err) {
    if (err instanceof PartFileError) return new NextResponse(err.message, { status: err.status });
    throw err;
  }
  if (unfinished) return new NextResponse(`Still exporting ${unfinished} of ${rows.length} parts. Download again in a moment.`, { status: 503 });
  if (!files.length) return new NextResponse(`No part in this pack could be exported.\n${skipped.join("\n")}`, { status: 400 });

  const named: [string, string | Uint8Array][] = packFiles(files, !!machine?.packWithDrawings);
  if (undrawn.length) named.push(["check drawings.txt", `Drawings to check:\r\n${undrawn.join("\r\n")}\r\n`]);
  if (skipped.length) named.push(["skipped.txt", `Not in this zip:\r\n${skipped.join("\r\n")}\r\n`]);
  // The pack is named after its factory and day ("Zivudim 04/11").
  const filename = `${group.name.replace(/[^\w.\- ]+/g, "_")}.zip`;
  // Each file compressed in the thread pool, one at a time so a big pack doesn't hold every copy.
  const packed = new Map<Uint8Array, Uint8Array>();
  for (const [, data] of named) if (data instanceof Uint8Array) packed.set(data, new Uint8Array(await deflate(data)));
  await savePackZip(groupId, out, all.map((r) => r.part.id));
  return new NextResponse(zip(named, (data) => packed.get(data)) as BodyInit, {
    headers: { "content-type": "application/zip", "content-disposition": contentDisposition(filename) },
  });
}
