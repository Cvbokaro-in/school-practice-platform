#!/usr/bin/env python3
"""loadtest: simulate visitors on BoardPrep and report speed and errors. Standard library only.

python loadtest/loadtest.py                       50 logged-out users for 60 s on boardprep.dpdns.org
python loadtest/loadtest.py --users 200 --secs 120
python loadtest/loadtest.py --ramp 2              start at 1 user, add one every 2 s until stopped
python loadtest/loadtest.py --login --ramp 2      same, but each bot signs in as a demo student

Demo students (section DEMO, hidden from the leaderboard):
SUPABASE_SERVICE_ROLE_KEY=... python loadtest/loadtest.py setup --bots 200
SUPABASE_SERVICE_ROLE_KEY=... python loadtest/loadtest.py cleanup
Optional LOADBOT_PASSWORD=... on setup uses that password instead of a new random one.
setup writes loadtest/loadbots.json (the bots' password, git-ignored); copy it to the machine that runs the test.

Every bot pings /api/presence like a browser on the home page, so Friday counts it "on home page".
Signed-in bots also report study time once a minute, so they count as "signed in".
"""
import argparse
import gzip
import http.client
import json
import os
import random
import secrets
import statistics
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

SITE = "https://boardprep.dpdns.org"
PUBLIC = ["/", "/login", "/privacy"]
STUDENT = ["/student/dashboard", "/api/announcements", "/api/mocks", "/api/pyqs", "/api/qotd", "/api/leaderboard", "/api/profile"]
MAX_USERS, MAX_SECS = 5000, 600  # cap so a typo can't take the site down for students
BOT_EMAIL = "loadbot{}@example.com"  # example.com never receives mail
BOTS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loadbots.json")


_local = threading.local()


def request(url, method="GET", body=None, headers=None, timeout=15):
    """Returns (status or error name, seconds, parsed JSON or None). Each bot thread keeps its connection open, like a browser."""
    data = json.dumps(body).encode() if body is not None else None
    u = urllib.parse.urlsplit(url)
    conns = _local.__dict__.setdefault("conns", {})
    conn = conns.pop(u.netloc, None) or (http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection)(u.netloc, timeout=timeout)
    start = time.perf_counter()
    try:
        conn.request(method, (u.path or "/") + (f"?{u.query}" if u.query else ""), body=data, headers={
            "User-Agent": "boardprep-loadtest", "Accept-Encoding": "gzip",
            **({"Content-Type": "application/json"} if data else {}), **(headers or {})})
        r = conn.getresponse()
        raw, code = r.read(), r.status
    except Exception as e:  # timeouts, refused, dropped: count as failures and open a fresh connection next time
        conn.close()
        return type(e).__name__, time.perf_counter() - start, None
    took = time.perf_counter() - start
    if r.will_close:
        conn.close()
    else:
        conns[u.netloc] = conn
    if raw[:2] == b"\x1f\x8b":  # gzip, as browsers ask for; JSON replies are read, pages only timed
        raw = gzip.decompress(raw)
    try:
        return code, took, json.loads(raw) if raw else None
    except ValueError:
        return code, took, None


def site_env(base):
    """Supabase URL and public key, as the site hands them to browsers."""
    with urllib.request.urlopen(urllib.request.Request(base + "/api/env", headers={"User-Agent": "boardprep-loadtest"}), timeout=15) as r:
        text = r.read().decode()
    env = json.loads(text[text.index("{"): text.rindex("}") + 1])
    return env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/"), env["SUPABASE_ANON_KEY"]


def service_headers():
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not key:
        sys.exit("Set SUPABASE_SERVICE_ROLE_KEY (it is in the server's .env on the school PC).")
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def bot_ids(db, headers):
    """Auth ids of every demo bot, by email."""
    found, page = {}, 1
    while True:
        code, _, data = request(f"{db}/auth/v1/admin/users?page={page}&per_page=1000", headers=headers)
        if code != 200:
            sys.exit(f"Could not list users: {code} {data}")
        users = data.get("users", []) if isinstance(data, dict) else []
        for u in users:
            email = (u.get("email") or "").lower()
            if email.startswith("loadbot") and email.endswith("@example.com"):
                found[email] = u["id"]
        if len(users) < 1000:
            return found
        page += 1


def setup(base, bots):
    db, _ = site_env(base)
    headers = service_headers()
    saved = json.load(open(BOTS_FILE)) if os.path.exists(BOTS_FILE) else {}
    # LOADBOT_PASSWORD lets setup run on the school PC with a password the test machine already holds.
    password = os.environ.get("LOADBOT_PASSWORD") or saved.get("password") or secrets.token_urlsafe(18)
    existing = bot_ids(db, headers)
    made = 0
    for n in range(1, bots + 1):
        email = BOT_EMAIL.format(n)
        body = {"email": email, "password": password, "email_confirm": True,
                "user_metadata": {"class_level": "10", "section": "DEMO", "full_name": f"Load Bot {n}"}}
        if email in existing:  # keep the password in step with the file
            code, _, data = request(f"{db}/auth/v1/admin/users/{existing[email]}", "PUT", {"password": password}, headers)
        else:
            code, _, data = request(f"{db}/auth/v1/admin/users", "POST", body, headers)
            made += code == 200
        if code != 200:
            sys.exit(f"{email}: {code} {data}")
    # The sign-up trigger may not copy these, so set them on the profiles directly.
    pattern = urllib.parse.quote("loadbot%@example.com")
    code, _, data = request(f"{db}/rest/v1/profiles?email=ilike.{pattern}", "PATCH",
                            {"section": "DEMO", "class_level": 10, "role": "student", "full_name": "Load Bot"},
                            {**headers, "Prefer": "return=minimal"})
    if code not in (200, 204):
        sys.exit(f"Could not mark the bots' profiles as DEMO: {code} {data}")
    with open(BOTS_FILE, "w") as f:
        json.dump({"password": password, "bots": bots}, f)
    print(f"{bots} demo students ready ({made} new). Password saved in {BOTS_FILE}")


def cleanup(base):
    db, _ = site_env(base)
    headers = service_headers()
    ids = bot_ids(db, headers)
    for email, uid in ids.items():
        code, _, data = request(f"{db}/auth/v1/admin/users/{uid}", "DELETE", headers=headers)
        if code not in (200, 204):
            print(f"{email}: {code} {data}")
    pattern = urllib.parse.quote("loadbot%@example.com")
    request(f"{db}/rest/v1/profiles?email=ilike.{pattern}", "DELETE", headers={**headers, "Prefer": "return=minimal"})
    if os.path.exists(BOTS_FILE):
        os.remove(BOTS_FILE)
    print(f"Removed {len(ids)} demo students.")


def percentile(values, p):
    values = sorted(values)
    return values[min(len(values) - 1, int(len(values) * p))] if values else 0.0


def run(a):
    users, secs = min(a.users, MAX_USERS), min(a.secs, MAX_SECS)
    base = a.url.rstrip("/")
    login = None
    if a.login:
        if not os.path.exists(BOTS_FILE):
            sys.exit(f"No {BOTS_FILE}. Run setup first (on the school PC) and copy the file here.")
        saved = json.load(open(BOTS_FILE))
        db, anon = site_env(base)
        users = min(users, saved["bots"]) if not a.ramp else saved["bots"]
        login = (db, anon, saved["password"])
    if a.ramp:
        users, secs = min(users if a.login else MAX_USERS, a.max), 4 * 3600  # runs until stopped (4 h at most)

    results, lock = [], threading.Lock()
    failed = threading.Event()  # set by the safety stop
    signed_in = [0]
    end = time.time() + secs

    def record(code, took, kind="page"):
        with lock:
            results.append((code, took, kind, time.time()))

    def sign_in(n):
        db, anon, password = login
        code, took, data = request(f"{db}/auth/v1/token?grant_type=password", "POST",
                                   {"email": BOT_EMAIL.format(n + 1), "password": password}, {"apikey": anon})
        record(code, took, "login")
        return data.get("access_token") if code == 200 and isinstance(data, dict) else None

    def user(n, stop=None):
        visitor = str(uuid.uuid4())
        token = sign_in(n) if login else None
        if login and not token:
            return
        if token:
            with lock:
                signed_in[0] += 1
        auth = {"Authorization": f"Bearer {token}"} if token else {}
        pages = STUDENT if token else PUBLIC
        last_ping = 0.0
        i = n
        while time.time() < (stop or end) and not failed.is_set():
            if time.time() - last_ping >= 60:  # like a browser: once a minute
                last_ping = time.time()
                record(*request(base + "/api/presence", "POST", {"id": visitor})[:2], "ping")
                if token:
                    record(*request(base + "/api/activity/time", "POST", {"seconds": 60, "screen": "dashboard"}, auth)[:2], "time")
            code, took, _ = request(base + pages[i % len(pages)], headers=auth)
            if code == 401 and token:  # access token expired (1 h): sign in again
                token = sign_in(n) or token
                auth = {"Authorization": f"Bearer {token}"}
            record(code, took)
            i += 1
            time.sleep(a.think * random.uniform(0.5, 1.5))

    mode = "signed-in demo students" if login else "logged-out visitors"
    print((f"ramp +1 every {a.ramp}s up to {users}" if a.ramp else f"{users} users, {secs} s") + f", {mode}, {base}", flush=True)
    ramp = a.ramp or secs / 4 / max(users, 1)
    threads = []
    if a.ramp and a.start > 1:  # resume a ramp: open this many bots at once, then keep adding
        for n in range(min(a.start, users) - 1):
            t = threading.Thread(target=user, args=(n,), daemon=True)
            t.start()
            threads.append(t)
            time.sleep(0.05)

    def report():
        bad = 0
        while time.time() < end and not failed.is_set():
            time.sleep(5)
            cut = time.time() - 5
            with lock:
                last = [r for r in results[-5000:] if r[3] >= cut]
            pages = [r for r in last if r[2] != "ping"]
            pings = [r for r in last if r[2] == "ping"]
            ok = [r for r in pages if isinstance(r[0], int) and r[0] < 400]
            errs = {}
            for r in pages:
                if r not in ok:
                    errs[r[0]] = errs.get(r[0], 0) + 1
            limited = sum(1 for r in pings if r[0] == 429)
            times = [r[1] for r in ok]
            extra = f"  signed in {signed_in[0]}" if login else ""
            err = " ".join(f"{c}x{n}" for c, n in errs.items()) or "none"
            print(f"  {time.strftime('%H:%M:%S')}  bots {len(threads) + spiking[0]:>4}{extra}  {len(last) / 5:>5.1f} req/s  "
                  f"pages ok {len(ok)}/{len(pages)}  p50 {percentile(times, .5):.2f}s  p95 {percentile(times, .95):.2f}s  "
                  f"errors {err}  pings {len(pings) - limited}/{len(pings)}", flush=True)
            bad = bad + 1 if pages and len(ok) < len(pages) / 2 else 0
            if a.safety and bad >= 6:
                print(f"  !!! SAFETY STOP: over half of pages failed for 30 s at {len(threads)} bots", flush=True)
                failed.set()

    threading.Thread(target=report, daemon=True).start()
    spiking = [0]

    def spikes():
        """Now and then a crowd arrives at once (a class told to open the site), stays a minute, then leaves."""
        while time.time() < end:
            time.sleep(random.uniform(120, 300))
            size = random.randint(a.spike // 2, a.spike)
            print(f"  >>> spike: {size} extra bots for 60 s", flush=True)
            with lock:
                spiking[0] += size
            stop = time.time() + 60
            for k in range(size):
                threading.Thread(target=user, args=(len(threads) + k, stop), daemon=True).start()
                time.sleep(0.02)
            time.sleep(max(0, stop - time.time()))
            with lock:
                spiking[0] -= size

    if a.spike:
        threading.Thread(target=spikes, daemon=True).start()
    for n in range(len(threads), users):
        if time.time() >= end or failed.is_set():
            break
        t = threading.Thread(target=user, args=(n,), daemon=True)
        t.start()
        threads.append(t)
        time.sleep(ramp)
    while time.time() < end and not failed.is_set():
        time.sleep(1)
    for t in threads:
        t.join(timeout=20)

    codes = {}
    for c, _, kind, _ in results:
        codes[f"{kind} {c}"] = codes.get(f"{kind} {c}", 0) + 1
    times = [r[1] for r in results if r[2] == "page" and isinstance(r[0], int) and r[0] < 400]
    print(f"\nrequests {len(results)}  ({len(results) / secs:.1f}/s)")
    print("results  " + ", ".join(f"{c}: {n}" for c, n in sorted(codes.items(), key=lambda x: -x[1])))
    if times:
        print(f"ok speed p50 {percentile(times, .5):.2f}s  p95 {percentile(times, .95):.2f}s  "
              f"max {max(times):.2f}s  mean {statistics.mean(times):.2f}s")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("action", nargs="?", default="run", choices=["run", "setup", "cleanup"])
    ap.add_argument("--url", default=SITE)
    ap.add_argument("--users", type=int, default=50)
    ap.add_argument("--secs", type=int, default=60)
    ap.add_argument("--think", type=float, default=1.0, help="average seconds each user waits between pages")
    ap.add_argument("--ramp", type=float, metavar="SECS", help="start at 1 user, add one every SECS until stopped or the cap")
    ap.add_argument("--max", type=int, default=MAX_USERS, help="ramp: stop adding bots here and hold")
    ap.add_argument("--spike", type=int, default=0, help="every 2-5 min add up to this many extra bots for 60 s")
    ap.add_argument("--start", type=int, default=1, help="ramp: begin with this many bots")
    ap.add_argument("--safety", action="store_true", help="stop everything if over half of pages fail for 30 s")
    ap.add_argument("--login", action="store_true", help="bots sign in as demo students (run setup first)")
    ap.add_argument("--bots", type=int, default=200, help="setup: how many demo students to create")
    a = ap.parse_args()
    if a.action == "setup":
        setup(a.url.rstrip("/"), min(a.bots, MAX_USERS))
    elif a.action == "cleanup":
        cleanup(a.url.rstrip("/"))
    else:
        run(a)


if __name__ == "__main__":
    assert percentile([1, 2, 3, 4], 0.5) == 3 and percentile([], 0.5) == 0.0
    main()
