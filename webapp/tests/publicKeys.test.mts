import assert from "node:assert/strict";
import { test } from "node:test";

// Made-up keys, shaped like Supabase's: a token that only says its role.
const token = (role: string) => `e30.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.sig`;
let run = 0;
function load(publicKey: string, serviceKey = "", legacyPublicKey = "") {
  process.env.SUPABASE_ANON_KEY = publicKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = legacyPublicKey;
  return import(`../next.config.ts?${++run}`); // a new address each time, so the file is read again
}

test("an all-access key in a public setting stops the build", async () => {
  await assert.rejects(load(token("service_role")), /SUPABASE_ANON_KEY holds a secret/);
  await assert.rejects(load("sb_secret_made-up"), /SUPABASE_ANON_KEY holds a secret/);
  await assert.rejects(load("same-as-the-service-key", "same-as-the-service-key"), /SUPABASE_ANON_KEY holds a secret/);
});

test("public keys are accepted", async () => {
  await load(token("anon"), token("service_role"));
  await load("sb_publishable_made-up");
});

test("the old NEXT_PUBLIC anon-key variable is ignored", async () => {
  const config = await load(token("anon"), token("service_role"), token("service_role"));
  assert.equal(config.default.env?.SUPABASE_ANON_KEY, token("anon"));
  assert.equal(config.default.env?.NEXT_PUBLIC_SUPABASE_ANON_KEY, undefined);
});

test("Supabase configuration detects public env loaded after module initialization", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "";
  process.env.SUPABASE_URL = "";
  process.env.SUPABASE_ANON_KEY = "";
  const { supabaseConfigured } = await import("../src/lib/supabase.ts");
  assert.equal(supabaseConfigured(), false);

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      location: { origin: "https://example.supabase.co" },
      __BOARDPREP_ENV__: {
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_ANON_KEY: "sb_publishable_test",
      },
    },
  });
  try {
    assert.equal(supabaseConfigured(), true);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
