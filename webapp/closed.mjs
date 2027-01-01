// Friday's "Close / open" button. While the file below exists, visitors from the internet get a closed page.
import fs from "node:fs";
import path from "node:path";

// On the appdata volume, so the site stays closed through updates and restarts. friday.py uses the same path.
export const CLOSED_FILE = path.join(import.meta.dirname, ".data", "closed");

const MESSAGE = "BoardPrep is closed for now.";
const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BoardPrep is closed</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:1.5rem;text-align:center;font:1.1rem/1.6 system-ui,sans-serif;background:#0b1020;color:#eef1fa}</style>
<main><h1>${MESSAGE}</h1><p>Please come back later.</p></main>
</html>
`;

/** Answers the request itself and returns true when the site is closed to it. */
export function closed(req, res, flag = CLOSED_FILE) {
  const route = req.url.split("?")[0];
  // Only visitors through Cloudflare carry this header: this PC's own health checks (and a deploy's) must keep working.
  // /api/health stays open so Friday can still tell that the tunnel works.
  if (!req.headers["cf-connecting-ip"] || route === "/api/health" || !fs.existsSync(flag)) return false;
  const api = route.startsWith("/api/");
  res.writeHead(503, {
    "Content-Type": api ? "application/json" : "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Retry-After": "3600",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(api ? JSON.stringify({ error: MESSAGE }) : PAGE);
  return true;
}
