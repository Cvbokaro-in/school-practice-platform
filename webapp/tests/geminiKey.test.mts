import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Every Gemini call must send the key as a header, never in the URL.
test("Gemini requests carry the key header", () => {
  const dir = new URL("../src/services/", import.meta.url);
  for (const file of readdirSync(dir)) {
    const source = readFileSync(new URL(file, dir), "utf8");
    const calls = source.split(":generateContent").length - 1;
    assert.equal(source.split('"x-goog-api-key": apiKey').length - 1, calls, file);
    assert.doesNotMatch(source, /generateContent\?key=/, file);
  }
});
