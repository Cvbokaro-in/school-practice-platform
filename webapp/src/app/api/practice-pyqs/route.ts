import { handlePracticePyqs } from "@/functions/practicePyq";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** The AI reads both PDFs before the paper is saved. */
export const maxDuration = 150;

export const GET = guard("read", async (req: Request) => toNextResponse(await handlePracticePyqs(await toBackendRequest(req)), req));

export const POST = guard("ai", async (req: Request) => toNextResponse(await handlePracticePyqs(await toBackendRequest(req)), req), {
  maxBytes: 12 * 1024 * 1024,
  tooBig: "Those files are too big. Keep each one under 4 MB.",
});
