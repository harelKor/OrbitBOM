import "server-only";
import { takeApiCall } from "@/lib/apiUsage";
import { processState } from "@/lib/processState";
import type { InvCategory } from "@/lib/inventory/categories";
import { prompt, type ModelAnswer } from "./answer";
import { cleanQuick, QUICK_SCHEMA, quickPrompt, type QuickAnswer, type QuickItem, type QuickLook } from "./quick";

// Google's Gemini API on its free tier (Harel, 2026-11-11, plan/item-recognition.md). The key is
// from Google AI Studio with no billing account attached, so it can't be charged: past the free
// limit Google answers 429 and the scan falls back to typing. On the free tier Google may use the
// photos to improve its products; the scan screen says so. The key stays on the server.
// GEMINI_MODEL picks the model; the default follows Google's newest Flash.

const API = "https://generativelanguage.googleapis.com/v1beta/models";

export const geminiConfigured = () => !!process.env.GEMINI_API_KEY;

export const SCHEMA = {
  type: "OBJECT",
  properties: {
    categoryId: { type: "STRING" },
    specs: { type: "ARRAY", items: { type: "OBJECT", properties: { field: { type: "STRING" }, value: { type: "STRING" } }, required: ["field", "value"] } },
    brand: { type: "STRING" },
    product: { type: "STRING" },
    partNumber: { type: "STRING" },
    searchQuery: { type: "STRING" },
    textSeen: { type: "STRING" },
    confidence: { type: "NUMBER" },
    alternatives: { type: "ARRAY", items: { type: "OBJECT", properties: { categoryId: { type: "STRING" }, product: { type: "STRING" } }, required: ["categoryId", "product"] } },
  },
  required: ["categoryId", "specs", "brand", "product", "partNumber", "searchQuery", "textSeen", "confidence", "alternatives"],
};

export class RecognizeError extends Error {}

// Google's free models are often "experiencing high demand" (503, Harel 2026-11-12), and a busy
// one may take 10 s to say so or not answer at all. So each model gets one short try, a model that
// failed sits out for a few minutes, and the one that answered last goes first. A model with its
// free quota used up (429) or gone (404) is skipped too, since each has its own quota.
// Measured from the server 2026-11-12 with a photo: Gemini 3 Flash preview 3-5 s and right,
// Flash-Lite 2 s, plain Flash busy (503 after 10 s, or no answer in 60 s); the 2.5 models are
// closed to new keys. Thinking "low" saves ~2 s and is enough to name a part.
// GEMINI_MODEL (comma-separated) replaces the list.
const MODELS = ["gemini-3-flash-preview", "gemini-flash-lite-latest", "gemini-flash-latest"];
const QUICKEST = "gemini-flash-lite-latest";
const TRY_MS = 15_000;
const DEADLINE_MS = 45_000;
const SIT_OUT_MS = 5 * 60_000;
// One for the process (processState): Scan's API route and the Design check's server action run
// different copies of this file, and a model resting in one should rest in both.
const rest = processState("gemini:models", () => ({ lastGood: null as string | null, failedAt: new Map<string, number>() }));
const { failedAt } = rest;

export async function askGemini(jpegBase64: string, cats: InvCategory[]): Promise<{ answer: ModelAnswer; model: string }> {
  const { value, model } = await askPhoto<ModelAnswer>(jpegBase64, prompt(cats), SCHEMA);
  return { answer: value, model };
}

// Which of our items the part held still in front of the camera could be (quick.ts).
export async function askQuick(jpegBase64: string, items: QuickItem[], cats: InvCategory[], teeth: number | null): Promise<QuickLook> {
  return cleanQuick((await askPhoto<QuickAnswer>(jpegBase64, quickPrompt(items, cats, teeth), QUICK_SCHEMA, true)).value, items, cats);
}

async function askPhoto<T>(jpegBase64: string, text: string, schema: object, quick = false) {
  try {
    return await geminiJson<T>([{ inline_data: { mime_type: "image/jpeg", data: jpegBase64 } }, { text }], schema, "low", quick);
  } catch (err) {
    if (!(err instanceof GeminiError)) throw err;
    if (err.code === "unset") throw new RecognizeError("Recognition isn't set up: the server has no GEMINI_API_KEY.");
    if (err.code === "unreadable") throw new RecognizeError("Gemini's answer wasn't readable. Try another photo.");
    if (err.code === "quota") throw new RecognizeError("The free recognition quota is used up for now. Try again later, or type it.");
    if (err.code === "busy") throw new RecognizeError("Google's free AI is too busy right now. Try again in a minute, or add it by hand.");
    throw new RecognizeError(err.message);
  }
}

// Why a Gemini call failed: no key, a refused key or request (the message says), the free quota
// used up, every model busy, or an answer that wasn't the JSON asked for.
export class GeminiError extends Error {
  constructor(
    readonly code: "unset" | "refused" | "quota" | "busy" | "unreadable",
    message: string,
  ) {
    super(message);
  }
}

// One JSON answer from Gemini's free models (`parts`: the prompt's text and pictures, `schema`
// its answer's shape), trying the models in turn as described above. Used by Scan and by the
// Design check's AI (src/lib/check/ai.ts).
export async function geminiJson<T>(parts: unknown[], schema: object, thinking: "low" | "high" = "low", quick = false): Promise<{ value: T; model: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError("unset", "The server has no GEMINI_API_KEY.");
  // The team's own daily cap (config/apiLimits.ts), kept across restarts.
  if (!(await takeApiCall("gemini"))) throw new GeminiError("quota", "Today's AI allowance is used up.");
  const list = process.env.GEMINI_MODEL ? process.env.GEMINI_MODEL.split(",").map((m) => m.trim()).filter(Boolean) : MODELS;
  const now = Date.now();
  const resting = (m: string) => now - (failedAt.get(m) ?? 0) < SIT_OUT_MS;
  // Someone holds a part still and waits: the quickest one goes first (2 s against 3-5 s).
  const lastGood = quick ? QUICKEST : rest.lastGood;
  const ordered = lastGood && list.includes(lastGood) ? [lastGood, ...list.filter((m) => m !== lastGood)] : list;
  const models = [...ordered.filter((m) => !resting(m)), ...ordered.filter(resting)];
  const body = JSON.stringify({
    contents: [{ role: "user", parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.1, thinkingConfig: { thinkingLevel: thinking } },
  });
  const started = Date.now();
  const failures: number[] = [];
  let detail = "";
  for (const model of models) {
    const left = DEADLINE_MS - (Date.now() - started);
    if (left < 3000) break;
    const res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body,
      signal: AbortSignal.timeout(Math.min(TRY_MS, left)),
      cache: "no-store",
    }).catch(() => null);
    if (res?.ok) {
      const out = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; modelVersion?: string };
      const text = out.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      try {
        const value = JSON.parse(text) as T;
        if (!quick) rest.lastGood = model;
        failedAt.delete(model);
        return { value, model: out.modelVersion ?? model };
      } catch {
        throw new GeminiError("unreadable", "Gemini's answer wasn't readable.");
      }
    }
    const status = res?.status ?? 504; // no answer in time
    failures.push(status);
    failedAt.set(model, Date.now());
    if (res && status !== 503 && status !== 500) detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? "";
    // A wrong or unpaid key won't get better on another model.
    if (status === 401 || status === 402 || status === 403) throw new GeminiError("refused", `Gemini answered ${status}${detail ? `: ${detail}` : ""}`);
  }
  if (failures.length && failures.every((s) => s === 400)) throw new GeminiError("refused", `Gemini answered 400${detail ? `: ${detail}` : ""}`);
  if (failures.length && failures.every((s) => s === 429)) throw new GeminiError("quota", "The free AI quota is used up for now.");
  throw new GeminiError("busy", "Google's free AI is too busy right now.");
}
