import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { closed } from "../closed.mjs";

test("a closed site turns away internet visitors only, and opens again", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "closed-"));
  const flag = path.join(folder, "closed");
  const server = http.createServer((req, res) => closed(req, res, flag) || res.end("site"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.close();
    fs.rmSync(folder, { recursive: true });
  });
  const ask = (route: string, visitor = true) =>
    fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${route}`, {
      headers: visitor ? { "cf-connecting-ip": "203.0.113.7" } : {},
    });

  assert.equal(await (await ask("/login")).text(), "site", "open until the file exists");

  fs.writeFileSync(flag, "");
  for (const route of ["/", "/login?next=/", "/_next/static/x.js", "/api/healthx"]) {
    assert.equal((await ask(route)).status, 503, route);
  }
  assert.match(await (await ask("/")).text(), /closed for now/);
  assert.deepEqual(await (await ask("/api/mocks")).json(), { error: "BoardPrep is closed for now." });
  assert.equal(await (await ask("/api/health?x=1")).text(), "site", "Friday's outside check");
  assert.equal(await (await ask("/login", false)).text(), "site", "this PC's own checks and deploys");

  fs.rmSync(flag);
  assert.equal(await (await ask("/login")).text(), "site");
});
