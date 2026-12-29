// Read-only load test: k6 run load-test.js (server on BASE_URL, default http://localhost:3000).
// GET requests only: the local server talks to the live database.
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";

const BASE = __ENV.BASE_URL || "http://localhost:3000";
const VUS = Number(__ENV.VUS || 20);
// SPREAD_IPS=1 gives every VU its own address, like users on separate networks. Local server only: behind a real proxy it has no effect.
const SPREAD_IPS = __ENV.SPREAD_IPS === "1";

const has = (text) => (r) => r.body.includes(text);
const json = (test) => (r) => {
  try {
    return test(r.json());
  } catch {
    return false;
  }
};

// Every iteration.
const PAGES = [
  { path: "/", ok: has("Get ready for your board exam") },
  { path: "/login", ok: has("Sign in") },
  { path: "/team", ok: has("behind the work") },
  { path: "/api/health", ok: json((d) => d.ok === true) },
];

// Data APIs: 3 of these 5 per iteration, so one machine stays under the 1500/min per-address read limit.
const APIS = [
  { path: "/api/announcements", ok: json((d) => Array.isArray(d.announcements)) },
  { path: "/api/mocks", ok: json((d) => Array.isArray(d.tests) && Array.isArray(d.subjects)) },
  { path: "/api/qotd", ok: json((d) => Array.isArray(d.questions)) },
  { path: "/api/pyqs", ok: json((d) => Array.isArray(d.papers)) },
  { path: "/api/leaderboard", ok: json((d) => Array.isArray(d.classBoard)) },
];
// Without the per-address cap nothing limits the leaderboard, which reads the live database on every call, so leave it out.
const DATA_APIS = SPREAD_IPS ? APIS.filter((a) => a.path !== "/api/leaderboard") : APIS;

const rateLimited = new Counter("rate_limited_429");

// 429 is the rate limiter doing its job: counted on its own, not as a failed request.
http.setResponseCallback(http.expectedStatuses(200, 429));

const thresholds = {
  http_req_duration: ["p(95)<500"],
  http_req_failed: ["rate<0.01"],
  rate_limited_429: ["count>=0"],
};
// These always pass: they only make k6 print each route's timing for 200 responses.
for (const { path } of [...PAGES, ...APIS]) thresholds[`http_req_duration{name:${path},status:200}`] = ["max>=0"];

export const options = {
  stages: [
    { duration: "10s", target: VUS / 2 },
    { duration: "0s", target: VUS },
    { duration: "20s", target: VUS },
    { duration: "10s", target: 0 },
  ],
  thresholds,
  summaryTrendStats: ["avg", "med", "p(95)", "max"],
};

function get({ path, ok }, headers) {
  const res = http.get(BASE + path, { headers, tags: { name: path } });
  if (res.status === 429) {
    rateLimited.add(1, { name: path });
    return;
  }
  check(res, {
    [`${path} is 200`]: (r) => r.status === 200,
    [`${path} has expected content`]: (r) => Boolean(r.body) && ok(r),
  });
}

export default function () {
  const own = { "Accept-Encoding": "gzip" };
  if (SPREAD_IPS) own["X-Forwarded-For"] = `198.18.${Math.floor(__VU / 256)}.${__VU % 256}`;
  for (const page of PAGES) get(page, own);
  // The app's temporary local test login (config/testLogin.ts): one student per VU, no database row.
  const headers = { ...own, Authorization: `Bearer k6-vu${__VU}@boardprep.local` };
  for (let i = 0; i < 3; i++) get(DATA_APIS[(__VU + __ITER * 3 + i) % DATA_APIS.length], headers);
  sleep(1);
}
