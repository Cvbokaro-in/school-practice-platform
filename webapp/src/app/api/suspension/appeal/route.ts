import { handleSuspensionAppeal } from "@/functions/suspension";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** The AI reads the suspension reason and the appeal before deciding. */
export const maxDuration = 60;

export const POST = guard("ai", async (req: Request) => toNextResponse(await handleSuspensionAppeal(await toBackendRequest(req)), req), {
  maxBytes: 4096,
});
