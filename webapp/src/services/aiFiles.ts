import "server-only";
import { HttpError } from "../config/supabaseAdmin";
import { repairJsonBackslashes } from "../lib/mathText";
import { breakerFetch } from "../lib/breaker";
import { docxText } from "../lib/docxText";

/*
 * Files people attach for the AI (a photo of a question paper, a scanned page, a PDF).
 * Only a few safe types are accepted, the real file type is checked from the first bytes (not just the name the browser
 * reports), and size is capped. The AI only ever READS these files. It has no way to change the database: anything it
 * drafts from a file goes back to a teacher to review first.
 */
export type AiAttachment = { mimeType: string; data: string };

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "image/webp", "application/pdf"] as const;

function sniff(bytes: Buffer): string | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

/** Returns a clean attachment, or throws a 400 with a plain message. `raw` is `{ mimeType, data }` with base64 `data`. */
export function validateAttachment(raw: unknown): AiAttachment {
  if (!raw || typeof raw !== "object") throw new HttpError(400, "Attach a photo or PDF.");
  const { mimeType, data } = raw as { mimeType?: unknown; data?: unknown };
  if (typeof data !== "string" || data.length === 0) throw new HttpError(400, "The attached file is empty.");
  // base64 is about 4/3 the size of the file; reject early before decoding something huge.
  if (data.length > Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 8) {
    throw new HttpError(413, "That file is too big. Keep it under 4 MB.");
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new HttpError(400, "The attached file could not be read.");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) throw new HttpError(413, "That file is too big. Keep it under 4 MB.");
  const real = sniff(bytes);
  if (!real || !(ALLOWED as readonly string[]).includes(real)) {
    throw new HttpError(400, "Only PNG, JPG, WEBP photos and PDF files are allowed.");
  }
  if (typeof mimeType === "string" && mimeType && mimeType !== real && !(mimeType === "image/jpg" && real === "image/jpeg")) {
    throw new HttpError(400, "The file type does not match its contents.");
  }
  return { mimeType: real, data };
}

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A practice paper file: what validateAttachment takes, plus Word (.docx) and plain text. */
export function validatePaperFile(raw: unknown): AiAttachment {
  const { mimeType, data } = (raw ?? {}) as { mimeType?: unknown; data?: unknown };
  if (mimeType !== DOCX_MIME && mimeType !== "text/plain") return validateAttachment(raw);
  if (typeof data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new HttpError(400, "The attached file is empty or could not be read.");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw new HttpError(413, "That file is too big. Keep it under 4 MB.");
  if (mimeType === DOCX_MIME && !docxText(bytes)) throw new HttpError(400, "That Word file has no text we can read. Save it as PDF and upload that.");
  if (mimeType === "text/plain" && (bytes.includes(0) || !bytes.toString("utf8").trim())) {
    throw new HttpError(400, "That text file is empty or is not plain UTF-8 text.");
  }
  return { mimeType, data };
}

/** The AI cannot open a Word file, so it gets the words as plain text. */
export const forAi = (a: AiAttachment): AiAttachment =>
  a.mimeType === DOCX_MIME ? { mimeType: "text/plain", data: Buffer.from(docxText(Buffer.from(a.data, "base64"))).toString("base64") } : a;

export const geminiInlinePart = (a: AiAttachment) => ({ inlineData: { mimeType: a.mimeType, data: a.data } });

/**
 * For reading question papers. The light model with "high" thinking read a 14-question maths paper without a mistake in 17 s;
 * with less thinking it solved some questions wrongly. The bigger models are the backup: they are often overloaded.
 */
const READING_MODELS: [model: string, thinkingLevel: string][] = [
  ["gemini-3.5-flash-lite", "high"],
  ["gemini-flash-lite-latest", "high"],
  ["gemini-3.8-flash", "low"],
  ["gemini-3.5-flash", "low"],
];
const TOTAL_MS = 130_000;

export const aiConfigured = () => (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || "").trim().length >= 20;

/** Asks Gemini to read the attached pages and answer in the given JSON shape. Returns null if no model could answer. */
export async function askGeminiJson(system: string, text: string, files: AiAttachment[], schema?: object): Promise<unknown | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || "").trim();
  if (apiKey.length < 20) return null;
  const chosen = (process.env.GEMINI_READING_MODEL || "").trim();
  const models = chosen ? [[chosen, "low"] as const, ...READING_MODELS.filter(([m]) => m !== chosen)] : READING_MODELS;
  // Each page is announced, so the AI keeps them in order and can match an answer key on the last page to the first one.
  const pages = files.flatMap((file, i) => [{ text: `File ${i + 1} of ${files.length}:` }, geminiInlinePart(file)]);
  const deadline = Date.now() + TOTAL_MS;
  // The per-minute limit and "high demand" refusals pass quickly, so go through the models a second time after a short wait.
  const attempts = [...models, null, ...models];
  let busy = false;
  for (const attempt of attempts) {
    if (!attempt) {
      if (!busy) break;
      await new Promise((done) => setTimeout(done, 15_000));
      continue;
    }
    const [model, thinkingLevel] = attempt;
    const left = deadline - Date.now();
    if (left < 8_000) break;
    try {
      const res = await breakerFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [...pages, { text }] }],
            generationConfig: {
              maxOutputTokens: 32_000, // thinking counts too; a low limit cuts the answer off in the middle
              thinkingConfig: { thinkingLevel },
              mediaResolution: "MEDIA_RESOLUTION_HIGH",
              responseMimeType: "application/json",
              ...(schema ? { responseJsonSchema: schema } : {}),
            },
          }),
          signal: AbortSignal.timeout(Math.min(model === models[0][0] ? 75_000 : 45_000, left)),
        }
      );
      if (!res.ok) {
        busy ||= res.status === 429 || res.status === 503;
        console.warn(`[ai] ${model} answered ${res.status}`);
        continue;
      }
      const data: any = await res.json();
      const candidate = data?.candidates?.[0];
      const raw = ((candidate?.content?.parts ?? []) as { text?: string; thought?: boolean }[])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? "")
        .join("");
      if (!raw) continue;
      try {
        return JSON.parse(repairJsonBackslashes(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")));
      } catch {
        console.warn(`[ai] ${model} sent unreadable JSON (${candidate?.finishReason ?? "no reason"})`);
      }
    } catch (err) {
      console.warn(`[ai] ${model} failed:`, err instanceof Error ? err.name : err);
    }
  }
  return null;
}
