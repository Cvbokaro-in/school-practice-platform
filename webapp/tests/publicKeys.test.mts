import assert from "node:assert/strict";
import { test } from "node:test";

// Made-up keys, shaped like Supabase's: a token that only says its role.
const token = (role: string) => `e30.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.sig`;
let run = 0;
function load(publicKey: string, serviceKey = "") {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = publicKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  return import(`../next.config.ts?${++run}`); // a new address each time, so the file is read again
}

test("an all-access key in a public setting stops the build", async () => {
  await assert.rejects(load(token("service_role")), /NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret/);
  await assert.rejects(load("sb_secret_made-up"), /holds a secret/);
  await assert.rejects(load("same-as-the-service-key", "same-as-the-service-key"), /holds a secret/);
});

test("public keys are accepted", async () => {
  await load(token("anon"), token("service_role"));
  await load("sb_publishable_made-up");
});
