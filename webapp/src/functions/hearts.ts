import "server-only";
import { getSupabaseAdmin } from "../config/supabaseAdmin";
import { asObject, fail, ok, toResponse, type BackendRequest, type BackendResponse } from "./http";

/*
 * The heart on the landing page. Visitors are not signed in, so the id is only a random one their browser made up: it keeps
 * a double press or a retry from counting twice, but it does not prove one person. The per-address rate limit is what caps
 * made-up ids.
 * shortcut: a script can still inflate the total up to that limit; add the human check (lib/pow.ts) if the number starts to matter.
 */
const ID = /^[A-Za-z0-9-]{8,40}$/;

export async function handleHearts(req: BackendRequest, db = getSupabaseAdmin): Promise<BackendResponse> {
  try {
    const { id, liked } = asObject(req.body);
    if (req.method === "POST" && (typeof id !== "string" || !ID.test(id) || typeof liked !== "boolean")) {
      return fail(400, "Bad request.");
    }
    const table = () => db().from("landing_hearts");
    if (req.method === "POST") {
      const { error } = liked
        ? await table().upsert({ visitor_id: id }, { onConflict: "visitor_id", ignoreDuplicates: true })
        : await table().delete().eq("visitor_id", id as string);
      if (error) throw error;
    }
    const { count, error } = await table().select("visitor_id", { count: "exact", head: true });
    if (error) throw error;
    return ok({ total: count ?? 0 }, 200, "no-store");
  } catch (err) {
    return toResponse(err);
  }
}
