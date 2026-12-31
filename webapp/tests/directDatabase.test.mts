/* The server calls its own database directly (SUPABASE_INTERNAL_URL), but links given to browsers keep the public address. */
import test from "node:test";
import assert from "node:assert/strict";
import { getSupabaseAdmin } from "../src/config/supabaseAdmin.ts";
import { tokenIsGood } from "../src/config/sessionCookie.ts";

const PUBLIC = "https://db.example.test";
const DIRECT = "http://host.docker.internal:54321";
process.env.SUPABASE_URL = PUBLIC;
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
process.env.SUPABASE_ANON_KEY = "test-anon-key";

const asked: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  asked.push(url);
  const body = url.includes("/storage/v1/object/sign/") ? { signedURL: "/object/sign/papers/a.pdf?token=t" } : url.includes("/rest/") ? [] : {};
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

async function useEverything() {
  asked.length = 0;
  const db = getSupabaseAdmin();
  assert.equal((await db.from("profiles").select("id")).error, null);
  assert.equal(await tokenIsGood("token"), true);
  const { data } = await db.storage.from("papers").createSignedUrl("a.pdf", 60);
  assert.equal(asked.length, 3);
  return data!.signedUrl;
}

for (const direct of [DIRECT, `${DIRECT}/`]) {
  test(`database, sign-in and storage calls go to ${direct}, file links stay public`, async () => {
    process.env.SUPABASE_INTERNAL_URL = direct;
    const link = await useEverything();
    for (const url of asked) assert.match(url, /^http:\/\/host\.docker\.internal:54321\/(rest|auth|storage)\/v1\//);
    assert.ok(link.startsWith(`${PUBLIC}/storage/v1/object/sign/`), link);
  });
}

test("without SUPABASE_INTERNAL_URL everything uses the public address", async () => {
  process.env.SUPABASE_INTERNAL_URL = "";
  await useEverything();
  for (const url of asked) assert.ok(url.startsWith(`${PUBLIC}/`), url);
});
