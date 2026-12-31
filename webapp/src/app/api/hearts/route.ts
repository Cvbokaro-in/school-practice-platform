import { handleHearts } from "@/functions/hearts";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handle = async (req: Request) => toNextResponse(await handleHearts(await toBackendRequest(req)), req);

/** GET /api/hearts: the total. POST /api/hearts { id, liked }: add or take back this browser's heart. */
export const GET = guard("session", handle);
export const POST = guard("heart", handle, { maxBytes: 256 });
