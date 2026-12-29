import { handlePracticePyqById } from "@/functions/practicePyq";
import { toBackendRequest, toNextResponse } from "@/lib/nextAdapter";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = guard("read", async (req: Request, { params }: Ctx) =>
  toNextResponse(await handlePracticePyqById(await toBackendRequest(req), (await params).id), req));

export const DELETE = guard("write", async (req: Request, { params }: Ctx) =>
  toNextResponse(await handlePracticePyqById(await toBackendRequest(req), (await params).id), req));
