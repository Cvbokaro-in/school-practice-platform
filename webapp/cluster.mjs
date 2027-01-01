// Runs the production Next.js server on several cores: BASE workers always, one extra (up to MAX)
// while the workers are saturated. Load = share of time a worker's event loop is busy (one core each).
// shortcut: restarts a crashed worker after 1s with no crash-loop limit, add one if it ever loops.
import cluster from "node:cluster";
import http from "node:http";
import { performance } from "node:perf_hooks";
import { closed } from "./closed.mjs";

const BASE = Number(process.env.BOARDPREP_BASE_WORKERS || 3);
const MAX = Number(process.env.BOARDPREP_MAX_WORKERS || 4);
const HIGH = 0.9; // add the extra core above this average load...
const LOW = 0.6; // ...and give it back below this one (lower than HIGH so it does not flap)
const SAMPLE_MS = 2000;
const UP_SAMPLES = 3; // 6s above HIGH
const DOWN_SAMPLES = 30; // 60s below LOW

if (cluster.isPrimary) {
  const load = new Map(); // worker id -> latest load
  const extras = new Set(); // ids of workers above BASE
  let hot = 0;
  let cool = 0;

  const spawn = (extra) => {
    const w = cluster.fork();
    if (extra) extras.add(w.id);
    w.on("message", (m) => typeof m?.load === "number" && load.set(w.id, m.load));
    return w;
  };

  cluster.on("exit", (w, code, signal) => {
    load.delete(w.id);
    const wasExtra = extras.delete(w.id);
    if (w.exitedAfterDisconnect) return;
    console.error(`[cluster] worker ${w.id} died (${signal || code}), restarting`);
    setTimeout(() => spawn(wasExtra), 1000);
  });

  for (let i = 0; i < BASE; i++) spawn(false);
  console.log(`[cluster] ${BASE} workers, up to ${MAX} when load is above ${HIGH * 100}%`);

  setInterval(() => {
    const loads = [...load.values()];
    if (loads.length < Object.keys(cluster.workers).length) return; // someone is still starting
    const avg = loads.reduce((a, b) => a + b, 0) / loads.length;
    hot = avg > HIGH ? hot + 1 : 0;
    cool = avg < LOW ? cool + 1 : 0;
    const count = loads.length;
    if (hot >= UP_SAMPLES && count < MAX) {
      console.log(`[cluster] load ${(avg * 100).toFixed(0)}%: starting worker ${count + 1}`);
      spawn(true);
      hot = 0;
    } else if (cool >= DOWN_SAMPLES && extras.size) {
      const id = [...extras][0];
      const w = cluster.workers[id];
      console.log(`[cluster] load ${(avg * 100).toFixed(0)}%: stopping extra worker`);
      extras.delete(id);
      w.disconnect(); // finishes open requests, then exits
      setTimeout(() => w.process.kill(), 10000).unref();
      cool = 0;
    }
  }, SAMPLE_MS);
} else {
  const { default: next } = await import("next");
  const hostname = process.env.BOARDPREP_HOST || "0.0.0.0";
  const port = Number(process.env.PORT || 3000);
  const app = next({ dev: false, hostname, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  http.createServer((req, res) => closed(req, res) || handle(req, res)).listen(port, hostname);

  let last = performance.eventLoopUtilization();
  setInterval(() => {
    const now = performance.eventLoopUtilization();
    process.send({ load: performance.eventLoopUtilization(now, last).utilization });
    last = now;
  }, SAMPLE_MS).unref();
}
