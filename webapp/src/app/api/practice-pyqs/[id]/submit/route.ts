import { handlePracticePyqSubmit } from "@/functions/practicePyq";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Marking a whole paper is one longer AI call. */
export const maxDuration = 150;

export const POST = guard("ai", async (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  toNextResponse(await handlePracticePyqSubmit(await toBackendRequest(req), (await params).id), req), { maxBytes: 600 * 1024 });
