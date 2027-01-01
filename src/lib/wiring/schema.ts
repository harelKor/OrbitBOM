import { z } from "zod";
import { BOX_GROUPS } from "./types";

// The shape of a wiring as it's sent (MCP publish_wiring). Server only: never imported by a client file.
const num = z.number().refine(Number.isFinite);
const p3 = z.tuple([num, num, num]);
const text = (max: number) => z.string().trim().min(1).max(max);
const id = z.string().regex(/^[a-z0-9-]{1,120}$/);
const kind = z.enum(["power", "main", "can", "small", "net", "usb"]);
const pole = z.enum(["+", "-"]).optional();

export const wiringData = z.object({
  name: text(80),
  size: z.number().int().positive(),
  joints: z.array(z.object({ name: text(60), say: text(60).optional(), unit: z.string().max(6), kind: z.enum(["turn", "slide"]), at: p3.nullish().transform((v) => v ?? null), axis: p3, from: num, to: num, step: num.positive() })).max(12),
  notes: z.array(z.tuple([text(120), z.array(text(600)).max(40)])).max(12),
  views: z.array(z.tuple([text(60), p3, p3, num.positive()])).max(40),
  labels: z.array(z.object({ t: text(80), at: p3, c: id.optional() })).max(300),
  ports: z.array(z.object({ ch: z.number().int(), at: p3 })).max(60),
  cables: z
    .array(
      z.object({
        id,
        name: text(120),
        kind,
        step: z.number().int().min(0),
        pieces: z.array(z.object({ from: text(80), to: text(80), mm: num, cut: num, pole, lead: num.optional(), n: num.optional() })).max(20),
        ch: z.number().int().optional(),
        awg: z.number().int().positive().optional(),
        breaker: z.number().int().positive().optional(),
        motor: z.boolean().optional(),
        bus: text(40).optional(),
        volts: num.optional(),
        from: text(80).optional(),
        to: text(80).optional(),
      }),
    )
    .min(1)
    .max(400),
  steps: z.array(z.object({ t: text(120), v: z.tuple([p3, p3, num.positive()]), c: z.array(id).max(400), boxes: z.array(text(80)).max(80).optional(), say: text(800), do: z.array(text(400)).max(20), swing: text(60).optional(), all: z.number().optional() })).min(1).max(60),
  parts: z.array(z.tuple([text(120), z.array(z.tuple([text(160), z.union([z.string().max(120), num])])).max(60)])).max(20),
  boxes: z.array(z.object({ name: text(80), group: z.enum(BOX_GROUPS), at: p3.nullable(), assumed: text(300).optional(), inCad: z.boolean().optional() })).max(80),
  weight: z.array(z.object({ name: text(80), group: z.enum(["wire", "connector", "holding", "box"]), amount: num.min(0), unit: z.enum(["m", "pcs"]), eachG: num.min(0), from: z.enum(["listed", "worked out", "estimate"]), inCad: z.boolean().optional(), battery: z.boolean().optional() })).max(120),
});
export const wiringLines = z.object({
  wires: z.array(z.object({ c: id, k: kind, d: num.positive(), p: pole, pts: z.array(p3).max(2000).optional(), poses: z.array(z.array(p3).max(2000)).max(80).optional(), j: z.number().int().optional(), r: z.number().int().optional() })).max(2000),
  plugs: z.array(z.object({ at: p3, dir: p3, k: z.string().max(20), p: pole, c: id })).max(1000),
  ties: z.array(z.object({ at: p3, dir: p3, w: z.array(z.tuple([num, num, num, num])).max(60), c: z.array(id).max(60), on: p3.optional(), up: p3.optional(), r: z.number().int().optional() })).max(3000),
});
