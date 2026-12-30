import { NextResponse } from "next/server";
import { markPresent } from "@/lib/redisCache";
import { guard } from "@/lib/requestGuard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Counted per address only ("session"): a whole school shares one address, and every open tab pings once a minute.
// Random id made by the visitor's browser: no name, address or account, so nothing personal is kept.
const ID = /^[A-Za-z0-9-]{8,40}$/;

/** POST /api/presence { id }: a landing-page visitor is still on the site. */
export const POST = guard("session", async (req: Request) => {
  const { id } = ((await req.json().catch(() => ({}))) ?? {}) as { id?: unknown };
  if (typeof id !== "string" || !ID.test(id)) return NextResponse.json({ error: "Bad id." }, { status: 400 });
  await markPresent(id);
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}, { maxBytes: 1024 });
