import { handleMockProgress } from "@/functions/mocks";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const run = async (req: Request) => toNextResponse(await handleMockProgress(await toBackendRequest(req)), req);

export const GET = guard("read", run);
// Saved answers are held in the server's memory, so they are capped well below the general 1 MB.
const SIZE = { maxBytes: 128 * 1024, tooBig: "Those answers are too long to save." };
export const PUT = guard("autosave", run, SIZE);
export const POST = guard("autosave", run, SIZE);
export const DELETE = guard("autosave", run);
