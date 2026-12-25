import { turned, type Bitmap } from "@/lib/stickers/bitmap";
import type { LabelPrinter, LabelSize } from "./types";

// The Marklife P15 over Web Bluetooth (plan/part-stickers.md §4). Its commands ("L11") and its
// Bluetooth flow control come from thermal-label/marklife (https://github.com/thermal-label/marklife),
// MIT License, Copyright (c) 2026 Mannes Brak, which tried them on a real P15; the code here is our own.
// Permission is hereby granted, free of charge, to any person obtaining a copy of that software to
// deal in it without restriction, provided this notice stays with it; it comes without warranty.

// The little of Web Bluetooth used here (TypeScript has no types for it).
type Char = EventTarget & {
  value?: DataView;
  startNotifications: () => Promise<unknown>;
  writeValueWithoutResponse: (data: BufferSource) => Promise<void>;
};
type Server = { connected: boolean; connect: () => Promise<Server>; disconnect: () => void; getPrimaryService: (id: string) => Promise<{ getCharacteristic: (id: string) => Promise<Char> }> };
type Device = EventTarget & { name?: string; gatt?: Server };
type Bluetooth = { requestDevice: (options: { filters: { namePrefix: string }[]; optionalServices: string[] }) => Promise<Device> };

const uuid = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`;
// The services a Marklife may offer, the best first; the P15 doesn't advertise the one it prints
// through, so all are asked for and tried after connecting. `credits`: how much it can take now.
const PROFILES: { service: string; write: string; notify: string; credits?: string }[] = [
  { service: uuid("ff00"), write: uuid("ff02"), notify: uuid("ff01"), credits: uuid("ff03") },
  { service: "49535343-fe7d-4ae5-8fa9-9fafd205e455", write: "49535343-8841-43f4-a8d4-ecbe34729bb3", notify: "49535343-1e4d-4bd9-ba61-23c647249616" },
  { service: uuid("fd00"), write: uuid("fd01"), notify: uuid("fd02") },
  { service: uuid("18f0"), write: uuid("2af1"), notify: uuid("2af0") },
];

const MAX_PACKET = 95; // more than this in one write is taken and never printed
const PACKET_PAUSE_MS = 30;
const CREDIT_STALL_MS = 1000; // a lost grant: send anyway after this
const DONE_ACK = 0xaa;
const TAPE_FEED = 100; // dots, on an endless tape

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// One sticker's bytes. `sticker` is as it's read (long side across); it leaves the printer turned.
export function p15Job(sticker: Bitmap, opts: { gap: boolean; density?: number }): Uint8Array {
  const b = turned(sticker);
  const head: number[] = [];
  if (opts.density) head.push(0x1f, 0x70, 0x02, opts.density); // only when asked: else the printer's own
  head.push(...new Array<number>(15).fill(0)); // wake it up
  head.push(0x10, 0xff, 0xf1, 0x02); // start
  head.push(0x1d, 0x76, 0x30, 0, b.stride & 255, b.stride >> 8, b.h & 255, b.h >> 8); // the picture: bytes a row, rows
  const tail = [...(opts.gap ? [0x1d, 0x0c] : [0x1b, 0x4a, TAPE_FEED]), 0x10, 0xff, 0xf1, 0x45]; // on to the next label, end
  const out = new Uint8Array(head.length + b.data.length + tail.length);
  out.set(head, 0);
  out.set(b.data, head.length);
  out.set(tail, head.length + b.data.length);
  return out;
}

// What the printer says on its flow channel: `01 n` = n more packets (the first grant, 4, sets the
// count), `02 lo hi` = the link's packet size.
export class Credits {
  left = 0;
  packet = MAX_PACKET;
  private waiting: (() => void)[] = [];
  constructor(readonly metered: boolean) {}
  heard(bytes: Uint8Array) {
    if (bytes.length === 3 && bytes[0] === 0x02) {
      const size = bytes[1] + (bytes[2] << 8) - 3;
      if (size > 0) this.packet = Math.min(size, MAX_PACKET);
    } else if (bytes.length === 2 && bytes[0] === 0x01) {
      this.left = bytes[1] === 4 ? 4 : this.left + bytes[1];
      this.wake();
    }
  }
  wake() {
    this.waiting.splice(0).forEach((run) => run());
  }
  async take(stallMs = CREDIT_STALL_MS) {
    if (!this.metered) return;
    if (this.left <= 0) await Promise.race([new Promise<void>((r) => this.waiting.push(r)), sleep(stallMs)]);
    this.left = Math.max(0, this.left - 1);
  }
}

const bytesOf = (e: Event) => {
  const v = (e.target as Char).value;
  return v ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array();
};

export async function connect(): Promise<LabelPrinter> {
  const bluetooth = (navigator as unknown as { bluetooth: Bluetooth }).bluetooth;
  const device = await bluetooth.requestDevice({
    filters: [{ namePrefix: "P15" }, { namePrefix: "Marklife" }],
    optionalServices: [...PROFILES.map((p) => p.service), "e7810a71-73ae-499d-8c15-faa9aef0c3f2"],
  });
  if (!device.gatt) throw new Error("That device has no Bluetooth printing service.");
  const server = await device.gatt.connect();

  let found: { write: Char; notify: Char; credits?: Char; service: string } | null = null;
  for (const p of PROFILES) {
    try {
      const service = await server.getPrimaryService(p.service);
      const [write, notify] = [await service.getCharacteristic(p.write), await service.getCharacteristic(p.notify)];
      found = { write, notify, credits: p.credits ? await service.getCharacteristic(p.credits).catch(() => undefined) : undefined, service: p.service };
      break;
    } catch {
      // Not on this printer: the next one.
    }
  }
  if (!found) {
    server.disconnect();
    throw new Error("Connected, but this printer doesn't answer like a Marklife P15.");
  }
  const { write, notify, credits: flow, service } = found;

  const credits = new Credits(!!flow);
  let open = true;
  let acked: (() => void) | null = null;
  const gone: (() => void)[] = [];
  device.addEventListener("gattserverdisconnected", () => {
    open = false;
    credits.wake();
    acked?.();
    gone.forEach((run) => run());
  });
  notify.addEventListener("characteristicvaluechanged", (e) => {
    if (bytesOf(e).includes(DONE_ACK)) acked?.();
  });
  flow?.addEventListener("characteristicvaluechanged", (e) => credits.heard(bytesOf(e)));
  // Listening before the first write: the opening grant comes by itself and isn't repeated.
  await notify.startNotifications();
  await flow?.startNotifications();

  const send = async (bytes: Uint8Array) => {
    for (let at = 0; at < bytes.length; ) {
      await credits.take();
      if (!open) throw new Error("The printer disconnected.");
      const packet = bytes.slice(at, at + credits.packet);
      await write.writeValueWithoutResponse(packet);
      at += packet.length;
      await sleep(PACKET_PAUSE_MS);
    }
  };

  return {
    kind: "p15",
    info: { model: device.name ?? "Marklife", battery: null, details: [`service ${service.slice(4, 8)}`, flow ? "flow control on" : "no flow control"] },
    connected: () => open,
    async print(sticker, { copies, size, density }: { copies: number; size: LabelSize; density?: number }) {
      const job = p15Job(sticker, { gap: size.gap, density });
      for (let i = 0; i < copies; i++) {
        const done = new Promise<void>((r) => (acked = r));
        await send(job);
        // It answers when the sticker is out. No answer in time isn't a failure: some don't.
        await Promise.race([done, sleep(4000)]);
        acked = null;
        if (!open) throw new Error("The printer disconnected.");
      }
    },
    disconnect: async () => server.disconnect(),
    onDisconnect: (run) => gone.push(run),
  };
}
