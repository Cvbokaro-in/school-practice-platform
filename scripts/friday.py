#!/usr/bin/env python3
"""friday: status screen and simple menu for the school PC. Standard library only.

friday          split view: status pinned left, website log and menu right
friday board    status screen only
friday 7        run menu item 7 straight away
--for N         show the screen for N seconds, then clear
friday install  put it in ~/.local/bin and show it in every new SSH terminal
sudo python3 friday.py lock  ask a password before any shutdown/reboot, from anywhere
--check         also assert that the boxes line up
"""
import glob
import json
import os
import platform
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from math import cos, hypot, pi, sin

C, G, Y, R, B, X = "\033[96m", "\033[92m", "\033[93m", "\033[91m", "\033[1m", "\033[0m"
COL = 46  # shortcut: fixed 93-column layout; make it follow the terminal width if a small screen needs it
ANSI = re.compile(r"\033\[[0-9;]*m")
SITE, REDIS = "boardprep-server-1", "boardprep-redis-1"
APP = os.path.expanduser("~/apps/boardprep")

ROBOT = ["     o     ", "  ___|___  ", " |[=] [=]| ", " |  ___  | ", " |_______| "]
NAME = [
    "███████ ██████  ██ ██████   █████  ██    ██",
    "██      ██   ██ ██ ██   ██ ██   ██  ██  ██ ",
    "█████   ██████  ██ ██   ██ ███████   ████  ",
    "██      ██  ██  ██ ██   ██ ██   ██    ██   ",
    "██      ██   ██ ██ ██████  ██   ██    ██   ",
]


def sh(*cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=8).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def read(path):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return ""


def width(text):
    return len(ANSI.sub("", text))


def fit(text, size):
    if width(text) > size:
        text = ANSI.sub("", text)[: size - 1] + "…"
    return text + " " * (size - width(text))


def box(title, rows, height):
    rows = [B + C + title + X, *rows]
    rows += [""] * (height + 1 - len(rows))
    edge = "─" * (COL - 2)
    return [f"{C}╭{edge}╮{X}", *(f"{C}│{X} {fit(r, COL - 4)} {C}│{X}" for r in rows), f"{C}╰{edge}╯{X}"]


def pair(left, right):
    height = max(len(left[1]), len(right[1]))
    return [a + " " + b for a, b in zip(box(*left, height), box(*right, height))]


def bar(label, percent, color=C):
    if percent is None:
        return f"{label:<5} ?"
    filled = min(20, round(percent / 5))
    color = R if percent >= 90 else color
    return f"{label:<5} {percent:>3}% {color}{'█' * filled}{'░' * (20 - filled)}{X}"


def cpu_and_network():
    def snap():
        cpu = [int(n) for n in read("/proc/stat").split("\n")[0].split()[1:9]] or [0] * 8
        down = up = 0
        for line in read("/proc/net/dev").splitlines()[2:]:
            name, data = line.split(":", 1)
            if not name.strip().startswith(("lo", "docker", "br-", "veth")):
                fields = data.split()
                down += int(fields[0])
                up += int(fields[8])
        rd = wr = 0
        for line in read("/proc/diskstats").splitlines():
            f = line.split()
            # whole disks only (partitions and dm-/loop would count the same bytes twice)
            if len(f) > 9 and os.path.exists(f"/sys/block/{f[2]}") and not f[2].startswith(("loop", "ram", "dm-")):
                rd += int(f[5]) * 512
                wr += int(f[9]) * 512
        return sum(cpu), cpu[3] + cpu[4], down, up, rd, wr

    first = snap()
    time.sleep(1)
    last = snap()
    total = last[0] - first[0]
    cpu = round(100 * (total - (last[1] - first[1])) / total) if total else None
    return (cpu, (last[2] - first[2]) * 8 / 1e6, (last[3] - first[3]) * 8 / 1e6,
            (last[4] - first[4]) / 2**20, (last[5] - first[5]) / 2**20)


def memory():
    info = {k: int(v.split()[0]) for k, v in (l.split(":", 1) for l in read("/proc/meminfo").splitlines())}

    def used(total, free):
        if total not in info:
            return None
        return round(100 * (info[total] - info[free]) / info[total]) if info[total] else 0

    return used("MemTotal", "MemAvailable"), used("SwapTotal", "SwapFree")


def disk(path):
    usage = shutil.disk_usage(path)
    percent = round(100 * usage.used / usage.total)
    return [bar(path, percent, Y), f"      {usage.used // 2**30}G of {usage.total // 2**30}G used"]


def temperature():
    """Hottest CPU sensor in degrees C, or None where the PC has none."""
    paths = glob.glob("/sys/class/thermal/thermal_zone*/temp") + glob.glob("/sys/class/hwmon/hwmon*/temp*_input")
    values = [int(v) / 1000 for v in (read(p).strip() for p in paths) if v.isdigit()]
    return round(max(values)) if values else None


def temp_text(temp):
    if temp is None:
        return "Temp  ?"
    color = R if temp >= 85 else Y if temp >= 70 else G
    return f"Temp  {color}{temp}°C{X}"


_history = {"CPU": [], "RAM": [], "Temp": []}


def graph(name, value, low=0, high=100, width=30):
    """One line of blocks, newest on the right (kept for the last `width` redraws)."""
    values = _history[name]
    if value is not None:
        values.append(value)
        del values[:-width]
    blocks = "▁▂▃▄▅▆▇█"
    return "".join(blocks[max(0, min(7, int(8 * (v - low) / (high - low))))] for v in values)


def local_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("10.255.255.255", 1))  # picks the outgoing address; sends nothing
            return s.getsockname()[0]
        except OSError:
            return "?"


def port_open(port):
    try:
        socket.create_connection(("127.0.0.1", port), timeout=2).close()
        return True
    except OSError:
        return False


def site_up():
    try:
        with urllib.request.urlopen("http://127.0.0.1:3000/api/health", timeout=5) as reply:
            return b'"ok":true' in reply.read()
    except OSError:
        return False


def response_ms():
    start = time.monotonic()
    return round((time.monotonic() - start) * 1000) if site_up() else None


def database_ok():
    """True when the address the website uses for its database really is the database."""
    url = sh("docker", "exec", SITE, "printenv", "SUPABASE_URL").rstrip("/")
    if not url:
        return False
    try:
        request = urllib.request.Request(url + "/rest/v1/", headers={"User-Agent": "curl/8"})
        with urllib.request.urlopen(request, timeout=8) as reply:
            return "openapi" in reply.headers.get("content-type", "")
    except urllib.error.HTTPError as error:
        return error.code == 401  # the database asking for its key
    except (OSError, ValueError):
        return False


def redis_info():
    out = sh("docker", "exec", REDIS, "redis-cli", "info")
    return dict(line.split(":", 1) for line in out.splitlines() if ":" in line)


def redis_speed(info):
    """Data in and out of Redis right now (Redis's own average over the last few seconds)."""
    def mb(key):  # Redis reports KB/s
        try:
            return f"{float(info[key]) / 1024:.2f}"
        except (KeyError, ValueError):
            return "?"

    return (f"in {mb('instantaneous_input_kbps')}  out {mb('instantaneous_output_kbps')} MB/s, "
            f"{info.get('instantaneous_ops_per_sec', '?')} ops/s")


def redis_rows():
    info = redis_info()
    if not info:
        return [f"{R}Redis is not answering{X}"]
    return [f"Saved items          {sh('docker', 'exec', REDIS, 'redis-cli', 'dbsize')}",
            f"Answered from cache  {info.get('keyspace_hits', '?')}",
            f"Not in cache         {info.get('keyspace_misses', '?')}",
            f"Memory used          {info.get('used_memory_human', '?')}",
            f"Data speed           {redis_speed(info)}"]


def connections():
    return len(sh("ss", "-Htn", "state", "established", "( sport = :3000 )").splitlines())


SIGNED_IN = ("select coalesce(p.role, 'student'), count(distinct s.user_id) from auth.sessions s left join public.profiles p on p.id = s.user_id"
             # logins refresh their token every hour, so a session touched in the last 65 minutes is someone still signed in
             " where coalesce(s.refreshed_at, s.updated_at, s.created_at) > now() - interval '65 minutes'"
             " and (s.not_after is null or s.not_after > now()) group by 1 order by 2 desc")
ACTIVE = ("select coalesce(p.role, 'student'), count(distinct a.student_id) from activity_log a left join profiles p on p.id = a.student_id"
          " where a.updated_at > now() - interval '2 minutes' group by 1 order by 2 desc")


def by_role(sql):
    """'3 = 2 student 1 admin' for a query that returns role and count, or '?' when the database cannot be asked."""
    db = next((n for n in sh("docker", "ps", "--format", "{{.Names}}").split() if n.startswith("supabase_db")), "")
    out = sh("docker", "exec", db, "psql", "-U", "postgres", "-tAF", " ", "-c", sql) if db else ""
    rows = [line.split() for line in out.splitlines() if len(line.split()) == 2 and line.split()[1].isdigit()]
    if not db or (out and not rows):
        return "?"
    return f"{sum(int(n) for _, n in rows)}" + (" = " + " ".join(f"{n} {role}" for role, n in rows) if rows else "")


def on_site():
    """Landing-page visitors whose browser pinged /api/presence in the last 2 minutes."""
    since = str(int(time.time() * 1000) - 120_000)
    out = sh("docker", "exec", REDIS, "redis-cli", "zcount", "bp:presence", since, "+inf")
    return out if out.isdigit() else "?"


def containers():
    out = sh("docker", "ps", "-a", "--format", "{{.Names}}\t{{.State}}\t{{.Status}}")
    found = [line.split("\t") for line in out.splitlines()]
    groups = []
    for label, match in [("boardprep", "boardprep-server"), ("redis", "boardprep-redis"), ("supabase", "supabase_"),
                         ("gateway", "-gateway-"), ("tunnel", "-cloudflared-")]:
        mine = [c for c in found if match in c[0]]
        running = [c for c in mine if c[1] == "running"]
        ok = bool(mine) and len(running) == len(mine) and not any("unhealthy" in c[2] for c in mine)
        if not mine:
            text = "not found"
        elif len(mine) > 1:
            text = f"{len(running)}/{len(mine)} up"
        elif running:
            text = "Up (healthy)" if "(healthy)" in mine[0][2] else "Up (unhealthy)" if not ok else "Up"
        else:
            text = mine[0][1]
        groups.append((label, ok, text))
    return groups


def dot(label, ok, text, pad=12):
    color = G if ok else R
    return f"{color}●{X} {label:<{pad}} {color}{text}{X}"


def render():
    cpu, down, up, disk_read, disk_write = cpu_and_network()
    ram, swap = memory()
    release = dict(l.split("=", 1) for l in read("/etc/os-release").splitlines() if "=" in l)
    seconds = int(float(read("/proc/uptime").split()[0])) if read("/proc/uptime") else 0
    load = ", ".join(f"{n:.2f}" for n in os.getloadavg()) if hasattr(os, "getloadavg") else "?"

    groups = containers()
    database = database_ok()
    speed = response_ms()
    services = [
        ("SSH", port_open(22), "Active", "Down"),
        ("Web Server", speed is not None, "Running", "Down"),
        ("Database link", database, "Online", "Broken"),
        ("Redis", sh("docker", "exec", REDIS, "redis-cli", "ping") == "PONG", "Ready", "Down"),
    ]
    users = []
    for line in sh("who").splitlines():
        parts = line.split()
        where = parts[-1].strip("()") if parts[-1].startswith("(") else parts[1]
        name = parts[0]
        if name.isdigit():  # Ubuntu 26.04 `who` can print the user id
            import pwd  # Linux only
            name = pwd.getpwuid(int(name)).pw_name
        users.append(f"{G}●{X} {name:<12} {where}")

    lines = [""]
    lines += [f"   {C}{robot}   {B}{name}{X}" for robot, name in zip(ROBOT, NAME)]
    lines += [f"{C}{'O N L I N E':^{2 * COL + 1}}{X}",
              f"{'Solar • Intelligent • Always Active':^{2 * COL + 1}}",
              f"{chr(34) + 'Systems nominal, Sir.' + chr(34):^{2 * COL + 1}}"]
    lines += pair(
        ("SYSTEM OVERVIEW", [f"Host     {socket.gethostname()}",
                             f"OS       {release.get('PRETTY_NAME', platform.system()).strip(chr(34))}",
                             f"Kernel   {platform.release()}",
                             f"Uptime   {seconds // 86400}d {seconds % 86400 // 3600}h {seconds % 3600 // 60}m",
                             f"Load     {load}"]),
        ("CPU & MEMORY", [bar("CPU", cpu), bar("RAM", ram, G), bar("Swap", swap), temp_text(temperature())]))
    lines += pair(
        ("DISK USAGE", disk("/") + (disk("/data") if os.path.ismount("/data") else [])
         + [f"{G}↓{X} Read      {disk_read:.1f} MB/s", f"{C}↑{X} Write     {disk_write:.1f} MB/s"]),
        ("NETWORK (right now)", [f"{G}↓{X} Download  {down:.1f} Mbps", f"{C}↑{X} Upload    {up:.1f} Mbps",
                                 f"  IP        {local_ip()}"]))
    lines += pair(
        ("DOCKER CONTAINERS", [dot(*g) for g in groups]),
        ("SERVICES STATUS", [dot(n, ok, yes if ok else no, 13) for n, ok, yes, no in services]))

    # A short window would scroll the robot off the top, so the lower boxes are left out there.
    rows = shutil.get_terminal_size((2 * COL + 1, 100)).lines
    for extra in (
        pair(("REDIS CACHE", redis_rows()),
             ("WEBSITE REQUESTS", [f"Reply time        {'no reply' if speed is None else f'{speed} ms'}",
                                   f"Open connections  {connections()}",
                                   "More: menu item 9"])),
        pair(("ACTIVE USERS", users[:6] or ["nobody logged in"]),
             ("QUICK COMMANDS", ["> friday         open the menu", "> friday board   this screen",
                                 "> htop           busy programs", "> docker stats   containers"])),
    ):
        if len(lines) + len(extra) + 4 > rows:
            break
        lines += extra

    bad = [g[0] for g in groups if not g[1]] + [s[0] for s in services if not s[1]]
    bad = list(dict.fromkeys(name.lower() for name in bad))
    status = f"{R}✖ Needs attention: {', '.join(bad)}{X}" if bad else f"{G}✔ All Systems Operational{X}"
    lines += [f" {status}", f" Checked {datetime.now():%a %d %b %Y %H:%M:%S}   {C}FRIDAY v1.1{X}", ""]
    return lines


# ---- menu actions ----

def show(*cmd, **options):
    return subprocess.run(cmd, **options).returncode


def confirm(question):
    try:
        return input(f"{Y}{question}\nType yes to continue: {X}").strip().lower() == "yes"
    except EOFError:
        return False


def board():
    wide = shutil.get_terminal_size((2 * COL + 1, 100)).columns >= 2 * COL + 1
    print("\n".join(render() if wide else compact()))


def whats_new():
    if show("git", "fetch", "origin", "main", cwd=APP) == 0:
        print(f"{B}New on GitHub, not yet in {APP}:{X}")
        show("git", "--no-pager", "log", "--oneline", "-15", "HEAD..origin/main", cwd=APP)
        print("(nothing listed means it is up to date)")


def deploy(*extra):
    env = {**os.environ, "BOARDPREP_ENV_FILE": os.path.join(APP, ".env")}
    show("bash", "scripts/deploy.sh", *extra, cwd=APP, env=env)


def update():
    if confirm("Pull the newest code and update the website? It is offline for a moment."):
        if show("git", "pull", "--ff-only", "origin", "main", cwd=APP) == 0:
            deploy()
        else:
            print(f"{R}Could not pull the code, so the website was not touched.{X}")


def rollback():
    if confirm("Put the PREVIOUS version of the website back?"):
        deploy("--rollback")


def restart_site():
    if confirm("Restart the website? It is offline for a few seconds."):
        show("docker", "restart", SITE)


def site_logs():
    # Not followed: a running log would swallow Shift+W. The live one is the top-right side.
    show("docker", "logs", "--tail", "40", SITE)


def redis_details():
    print("\n".join(redis_rows()))
    info = redis_info()
    print(f"Connected programs   {info.get('connected_clients', '?')}")
    print(f"Requests per second  {info.get('instantaneous_ops_per_sec', '?')}")
    print(f"\n{B}Saved items (seconds left):{X}")
    for key in sh("docker", "exec", REDIS, "redis-cli", "--scan").split()[:30]:
        print(f"  {key[:60]:<60} {sh('docker', 'exec', REDIS, 'redis-cli', 'ttl', key)}")


def clear_cache():
    if confirm("Empty the Redis cache? Nothing is lost; it fills again from the database."):
        show("docker", "exec", REDIS, "redis-cli", "flushdb")


def requests_info():
    for attempt in range(1, 4):
        speed = response_ms()
        print(f"Website reply {attempt}:  {'no reply' if speed is None else f'{speed} ms'}")
    print(f"Open connections:  {connections()}")
    print(f"Database link:     {'OK' if database_ok() else 'BROKEN'}")
    print(f"\n{B}Latest website errors (last hour):{X}")
    out = subprocess.run(["docker", "logs", "--since", "1h", SITE], capture_output=True, text=True, errors="replace")
    times = sorted(int(ms) for ms in re.findall(r'"msg":"request".*?"ms":(\d+)', out.stdout + out.stderr))
    if times:  # p95: 19 of every 20 requests were at least this fast
        print(f"Requests (last hour): {len(times)}, p95 {times[(len(times) * 95 + 99) // 100 - 1]} ms")
    errors = [l for l in (out.stdout + out.stderr).splitlines() if re.search("error|warn|failed", l, re.I)]
    print("\n".join(l[:150] for l in errors[-10:]) or "  none")


def tunnels():
    found = []
    for line in sh("ss", "-Hltnp").splitlines():
        match = re.search(r'127\.0\.0\.1:(\d+)\s.*"cloudflared",pid=(\d+)', line)
        if not match:
            continue
        port, pid = match.groups()
        args = read(f"/proc/{pid}/cmdline").split("\0")
        target = args[args.index("--url") + 1] if "--url" in args else "?"
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/quicktunnel", timeout=3) as reply:
                host = json.load(reply).get("hostname")
        except (OSError, ValueError):
            host = None
        if host:
            found.append((target, host))
    return found


def network_info():
    print(f"IP on the school network:  {local_ip()}")
    print(f"\n{B}Public addresses (they change when a tunnel restarts):{X}")
    for target, host in tunnels():
        print(f"  {target:<26} https://{host}")
    print(f"\n{B}Ports open on this PC:{X}")
    show("ss", "-ltn")


def container_usage():
    show("docker", "stats", "--no-stream", "--format", "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}")


def busiest_programs():
    print(f"{B}CPU temperature: {temperature() if temperature() is not None else '?'} °C{X}\n")
    show("sh", "-c", "ps -eo pid,user:12,pcpu,pmem,comm --sort=-pcpu | head -16")
    print(f"\n{B}Biggest memory users:{X}")
    show("sh", "-c", "ps -eo pid,user:12,pcpu,pmem,comm --sort=-pmem | head -8")


def start_stopped():
    names = [n for n in sh("docker", "ps", "-a", "--filter", "status=exited", "--format", "{{.Names}}").split()
             if n.startswith(("supabase_", "boardprep-"))]
    if not names:
        print("Nothing is stopped.")
    elif confirm(f"Start these stopped containers? {', '.join(names)}"):
        show("docker", "start", *names)


PASS_FILE = "/etc/friday_pass"  # salt + scrypt hash, root-only; checked by `friday power`, which runs as root
POWER_TOOLS = ("shutdown", "reboot", "poweroff", "halt")
POWER_LIB = "/usr/local/lib/friday-power.py"


def password_ok():
    """Ask for the power password; the first time ever, ask the user to create one."""
    import getpass
    import hashlib
    import hmac

    def digest(pw, salt):
        return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)

    try:
        if not os.path.exists(PASS_FILE):
            pw = getpass.getpass("No power password yet. Create one: ")
            if len(pw) < 6 or pw != getpass.getpass("Type it again: "):
                print("Not saved: use at least 6 characters, typed the same twice.")
                return False
            salt = os.urandom(16)
            fd = os.open(PASS_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(salt + digest(pw, salt))
            print("Power password saved.")
            return True
        raw = open(PASS_FILE, "rb").read()
        if hmac.compare_digest(raw[16:], digest(getpass.getpass("Power password: "), raw[:16])):
            return True
    except (EOFError, KeyboardInterrupt, OSError):
        return False
    time.sleep(2)  # shortcut: only slows guessing, no lockout; add one if the screen is public
    print(f"{R}Wrong password.{X}")
    return False


def power(name, args):
    """Run as root by the wrappers `friday lock` installs: ask the password, then run the real command."""
    if os.geteuid() != 0:
        sys.exit("Run it with sudo.")
    if not password_ok():
        sys.exit(1)
    real = "/usr/bin/systemctl" if name == "systemctl" else next(
        (p for p in (f"/usr/sbin/{name}", f"/sbin/{name}") if os.path.exists(p)), None)
    if not real:
        sys.exit(f"Cannot find the real {name}.")
    os.execv(real, [name] + args)  # argv[0] matters: shutdown and reboot are symlinks to systemctl


def lock():
    """sudo friday lock: put password-asking wrappers in front of shutdown, reboot, poweroff, halt and systemctl."""
    if os.geteuid() != 0:
        sys.exit("Run it with sudo: sudo python3 friday.py lock")
    os.makedirs(os.path.dirname(POWER_LIB), exist_ok=True)
    shutil.copyfile(__file__, POWER_LIB)
    os.chmod(POWER_LIB, 0o755)
    run = f'exec /usr/bin/python3 {POWER_LIB} power'
    for name in POWER_TOOLS:
        with open(f"/usr/local/bin/{name}", "w", newline="\n") as f:
            f.write(f'#!/bin/sh\n{run} {name} "$@"\n')
        os.chmod(f"/usr/local/bin/{name}", 0o755)
    with open("/usr/local/bin/systemctl", "w", newline="\n") as f:
        f.write(f'#!/bin/sh\nfor a; do case "$a" in poweroff|reboot|halt|kexec) {run} systemctl "$@";; esac; done\n'
                'exec /usr/bin/systemctl "$@"\n')
    os.chmod("/usr/local/bin/systemctl", 0o755)
    print("Locked: shutdown, reboot, poweroff, halt and systemctl power commands now ask for the power password.")
    if not os.path.exists(PASS_FILE):
        password_ok()  # creates the password


def restart_pc():
    if confirm("RESTART the school PC? The website is down until it is back, and the tunnel addresses change."):
        show("sudo", "shutdown", "-r", "now")  # asks the power password once `friday lock` has been run


def shut_down_pc():
    if confirm("SHUT DOWN the school PC? Someone must press its power button to start it again."):
        show("sudo", "shutdown", "-h", "now")


MENU = [
    ("Show the status screen", board),
    ("What is new on GitHub", whats_new),
    ("Pull new code and update the website", update),
    ("Undo the last update (previous version)", rollback),
    ("Restart the website", restart_site),
    ("Show the latest website log", site_logs),
    ("Redis details", redis_details),
    ("Empty the Redis cache", clear_cache),
    ("Requests, speed and errors", requests_info),
    ("Network and public addresses", network_info),
    ("CPU and memory of each container", container_usage),
    ("Busiest programs and temperature", busiest_programs),
    ("Start stopped containers", start_stopped),
    ("Restart the school PC", restart_pc),
    ("Shut down the school PC", shut_down_pc),
]


PANE = 46  # width of the pinned left-hand column
_database = [0.0, False]  # last check time and answer


def compact():
    """The narrow screen pinned at the left of the split view. Fits 46 columns by 35 rows."""
    cpu, down, up, disk_read, disk_write = cpu_and_network()
    ram, _ = memory()
    temp = temperature()
    if time.monotonic() - _database[0] > 60 or not _database[0]:  # it leaves the PC, so ask once a minute
        _database[:] = time.monotonic(), database_ok()
    speed = response_ms()
    info = redis_info()
    groups = containers()
    services = [("Website", speed is not None), ("Database link", _database[1]), ("Redis", bool(info))]
    bad = [name.lower() for name, ok in services if not ok] + [g[0] for g in groups if not g[1]]

    lines = [f"{C}{robot:^{PANE}}{X}" for robot in ROBOT]
    lines += [f"{B}{C} {name}{X}" for name in NAME]
    lines += [f"{C}{'O N L I N E':^{PANE}}{X}", ""]
    lines += [dot(name, ok, "OK" if ok else "PROBLEM", 14) for name, ok in services]
    lines += [""] + [dot(*g, 14) for g in groups]
    lines += ["", bar("CPU", cpu), bar("RAM", ram, G), disk("/")[0].replace("/    ", "Disk "), ""]
    lines += [f"{C}{graph('CPU', cpu)}{X} CPU", f"{G}{graph('RAM', ram)}{X} RAM",
              f"{Y}{graph('Temp', temp, 30, 100)}{X} {temp_text(temp)}", ""]
    lines += [f"Reply time   {'no reply' if speed is None else f'{speed} ms'}",
              f"Signed in    {by_role(SIGNED_IN)}",
              f"Active now   {by_role(ACTIVE)}, {on_site()} on home",
              f"Redis cache  {info.get('keyspace_hits', '?')} hits, {info.get('keyspace_misses', '?')} misses",
              f"Redis speed  {redis_speed(info)}",
              f"Network      down {down:.1f}  up {up:.1f} Mbps",
              f"Disk I/O     read {disk_read:.1f}  write {disk_write:.1f} MB/s",
              f"IP           {local_ip()}"]
    status = f"{R}✖ Check: {', '.join(bad)}{X}" if bad else f"{G}✔ All Systems Operational{X}"
    lines += [status, f"{datetime.now():%a %d %b  %H:%M:%S}"]
    return [fit(line, PANE) for line in lines]


def hud(t, load):
    """Five moving rows in the JARVIS style: a spinning arc reactor, a name scanner, a sweep, a beat line and data."""
    cells = [[[0] * 12 for _ in range(5)] for _ in range(2)]  # braille bits and brightness, 12 x 5 characters
    for i in range(96):
        a = 2 * pi * i / 96
        for r, speed, segment in ((9.2, 1.8, False), (6.2, -2.6, True), (3.4, 4, True)):
            if segment and int(i - t * speed * 15) % 8 < 3:  # the gaps turn with the ring
                continue
            light = 0.25 + 0.75 * ((a - t * speed) % (2 * pi)) / (2 * pi)  # a bright head with a fading tail
            x, y = int(11.5 + r * cos(a)), int(9.5 + r * sin(a))
            if 0 <= x < 24 and 0 <= y < 20:
                row, col = y // 4, x // 2
                cells[0][row][col] |= (0x01, 0x02, 0x04, 0x40, 0x08, 0x10, 0x20, 0x80)[(x % 2) * 4 + y % 4]
                cells[1][row][col] = max(cells[1][row][col], light)
    core = 1.6 + 0.5 * sin(t * 5)
    for y in range(20):
        for x in range(24):
            if hypot(x - 11.5, y - 9.5) < core:
                cells[0][y // 4][x // 2] |= (0x01, 0x02, 0x04, 0x40, 0x08, 0x10, 0x20, 0x80)[(x % 2) * 4 + y % 4]
                cells[1][y // 4][x // 2] = 1.2
    ring = ["".join(f"\033[38;2;{int(60 * b)};{min(255, int(150 + 90 * b))};{min(255, int(170 + 85 * b))}m{chr(0x2800 + bits)}" if bits else " "
                    for bits, b in zip(cells[0][row], cells[1][row])) + X for row in range(5)]
    name = "F.R.I.D.A.Y"
    lit = int(t * 8) % (len(name) + 6)
    side = ["".join(f"{B}\033[97m{ch}{X}" if abs(i - lit) < 1 else f"{C}{ch}{X}" for i, ch in enumerate(name)) + f"  {G}{'●' if int(t * 2) % 2 else '○'} LIVE{X}",
            f"\033[38;5;245m{datetime.now():%H:%M:%S}  {'◐◓◑◒'[int(t * 6) % 4]} scanning systems{X}",
            "".join(f"\033[38;2;0;{int(80 + 175 * g)};{int(120 + 135 * g)}m━" for g in
                    (max(0.0, 1 - abs(x - (sin(t * 1.4) + 1) * 14.5) / 6) for x in range(30))) + X,
            C + "".join("▁▂▃▄▅▆▇█"[max(0, min(7, int(4 + 3.5 * sin(x * 0.45 - t * 7) * (0.35 + min(1, load)))))] for x in range(30)) + X,
            "\033[38;5;31m" + " ".join(f"{(int(t * 10) * 7919 + i * 104729) % 65536:04X}" for i in range(6)) + X]
    return [f" {r}  {s}" for r, s in zip(ring, side)]


def live():
    """The narrow screen: numbers refresh every 10 seconds, the HUD on top moves 10 times a second."""
    import threading

    signal.signal(signal.SIGINT, signal.SIG_IGN)  # Ctrl+C must not close the pinned column
    print("\033[2J\033[?25l", end="")
    frame = [compact()]

    def refresh():  # in the background: checking docker and the CPU takes a second or two and must not freeze the HUD
        while True:
            time.sleep(10)
            frame[0] = compact()

    threading.Thread(target=refresh, daemon=True).start()
    shown, start = None, time.monotonic()
    while True:
        lines = frame[0]
        top = [fit(line, PANE) for line in hud(time.monotonic() - start, os.getloadavg()[0] / (os.cpu_count() or 1))]
        if lines is not shown:  # new numbers: draw the whole column once
            print("\033[H" + "\n".join(line + "\033[K" for line in top + lines[len(ROBOT):]) + "\033[J", end="", flush=True)
            shown = lines
        else:  # otherwise only the five HUD rows
            print("\033[H" + "\n".join(line + "\033[K" for line in top), end="", flush=True)
        time.sleep(0.1)


def dashboard():
    """Friday pinned on the left, website log top right, menu bottom right (uses tmux). Shift+W leaves.

    If tmux fails, this just returns, so a login always ends at a usable shell.
    """
    cols, rows = shutil.get_terminal_size()
    if not shutil.which("tmux") or cols < 100 or rows < 24:
        print("\n".join(compact()))
        print("A bigger window shows the split view.")
        menu()
        return
    me = shlex.quote(os.path.abspath(__file__))
    tmux = ["tmux", "-L", "friday", "-f", "/dev/null"]  # own tmux, apart from anyone's sessions
    name = f"friday-{os.getpid()}"
    # trap: Ctrl+C must not close the log side. The loop reconnects after a deploy.
    logs = f"trap : INT; while true; do docker logs -f --tail 30 {SITE}; sleep 5; done"
    panel = f"env -u TMUX FRIDAY_SHOWN=1 FRIDAY_SESSION={name} {me} menu"
    hint = " arrows + Enter = menu | wheel scrolls the log "
    steps = [
        ["new-session", "-d", "-s", name, "-x", str(cols), "-y", str(rows), f"{me} live"],
        ["split-window", "-h", "-t", f"{name}:0.0", "-l", str(cols - PANE - 1), logs],
        ["split-window", "-v", "-t", f"{name}:0.1", "-l", str(min(20, rows - 8)), panel],
        # Only Shift+W leaves: drop every tmux shortcut and right-click menu (our private server only).
        ["set-option", "-g", "prefix", "None"],
        ["unbind-key", "-a", "-T", "prefix"],
        ["unbind-key", "-a", "-T", "root"],
        # In the menu pane the W is typed through (menu or password prompt); elsewhere it closes Friday.
        ["bind-key", "-n", "W", "if-shell", "-F", "#{==:#{pane_index},2}", "send-keys W", "kill-session"],
        # No click binding, so typing always reaches the menu. The wheel scrolls the log side only.
        ["bind-key", "-n", "WheelUpPane", "if-shell", "-F", "-t", "=", "#{==:#{pane_index},1}", "copy-mode -e -t ="],
        ["set-option", "-t", name, "mouse", "on"],
        ["set-option", "-t", name, "status-left", hint],
        ["set-option", "-t", name, "status-left-length", "90"],
        ["set-option", "-t", name, "status-right", ""],
        ["set-window-option", "-t", name, "window-status-current-format", ""],
    ]
    for step in steps:
        # unbind-key fails when an earlier Friday window already emptied the table: that is fine.
        if show(*tmux, *step) != 0 and step[0] != "unbind-key":
            show(*tmux, "kill-session", "-t", name)
            return
    # No tmux hook for tidying up: a client-detached hook also fired on other people's sessions.
    signal.signal(signal.SIGHUP, signal.SIG_IGN)  # a closed window must still reach the line after attach
    show(*tmux, "attach-session", "-t", name)
    subprocess.run([*tmux, "kill-session", "-t", name], capture_output=True)


LOGIN_HOOK = ("if [[ $- == *i* && -t 0 && -n $SSH_CONNECTION && -z $TMUX && -z $FRIDAY_SHOWN"
              " && -x ~/.local/bin/friday ]]; then ~/.local/bin/friday dash; fi  # friday-login")


def install():
    """Copy this file to ~/.local/bin/friday and show the screen in every new SSH terminal."""
    target = os.path.expanduser("~/.local/bin/friday")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    shutil.copyfile(__file__, target)
    os.chmod(target, 0o755)
    bashrc = os.path.expanduser("~/.bashrc")
    text = read(bashrc)
    if "# friday-login" not in text:
        with open(bashrc, "a", newline="\n") as f:
            f.write(f"\n{LOGIN_HOOK}\n")
    elif LOGIN_HOOK not in text:  # an older version of the line: replace just that line
        with open(bashrc, "w", newline="\n") as f:
            f.write(re.sub(r"(?m)^.*# friday-login$", lambda _: LOGIN_HOOK, text))
    print(f"Installed {target}. To stop the login screen, delete the '# friday-login' line in {bashrc}.")


def read_key():
    import termios  # Linux only
    import tty

    fd = sys.stdin.fileno()
    old = termios.tcgetattr(fd)
    try:
        tty.setcbreak(fd)
        return os.read(fd, 8).decode(errors="ignore")
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, old)


def choose():
    selected = 0
    print(f"\n{B}{C}FRIDAY MENU{X}  arrows to move, Enter to run")
    while True:
        for index, (label, _) in enumerate(MENU):
            mark = "\033[7m" if index == selected else ""
            print(f"\033[2K {mark} {index + 1:>2}. {label:<42}{X}")
        key = read_key()
        if key in ("\033[A", "k"):
            selected = (selected - 1) % len(MENU)
        elif key in ("\033[B", "j"):
            selected = (selected + 1) % len(MENU)
        elif key and key in "123456789":
            selected = int(key) - 1
        elif key in ("\r", "\n"):
            return selected
        elif key in ("W", ""):  # Shift+W, or the terminal has gone away
            return None
        print(f"\033[{len(MENU)}A", end="")


def menu():
    """Stays until Shift+W. Ctrl+C and Ctrl+D only come back to the menu."""
    signal.signal(signal.SIGTSTP, signal.SIG_IGN)  # Ctrl+Z
    signal.signal(signal.SIGQUIT, signal.SIG_IGN)  # Ctrl+\
    while True:
        try:
            selected = choose()
            if selected is None:
                break
            print()
            try:
                MENU[selected][1]()
            except KeyboardInterrupt:
                print()
            except OSError as error:
                print(f"{R}Could not run that: {error}{X}")
            if input(f"\n{C}Press Enter to go back to the menu{X}") == "W":
                break
            print("\033[2J\033[H", end="")
        except (KeyboardInterrupt, EOFError):
            print()
    session = os.environ.get("FRIDAY_SESSION")
    if session:  # inside the split view: close all three sides
        subprocess.run(["tmux", "-L", "friday", "kill-session", "-t", session])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    args = sys.argv[1:]
    if args == ["install"]:
        install()
        sys.exit()
    if args == ["lock"]:
        lock()
        sys.exit()
    if args[:1] == ["power"] and len(args) > 1:
        power(args[1], args[2:])
    if args == ["live"]:
        live()
    if args == ["menu"]:
        menu()
        sys.exit()
    if args == ["dash"] or (not args and sys.stdin.isatty() and sys.stdout.isatty()):
        if os.environ.get("FRIDAY_SHOWN"):  # already inside the split view
            menu()
        else:
            dashboard()
        sys.exit()
    if args and args[0].isdigit():
        action = MENU[int(args[0]) - 1][1]
        if action:
            action()
        sys.exit()
    seconds = int(args[args.index("--for") + 1]) if "--for" in args else 0
    clear = "\033[2J\033[H" if seconds else ""
    screen = render()
    print(clear + "\n".join(screen), flush=True)
    if "--check" in args:
        boxed = [l for l in screen if ANSI.sub("", l).startswith(("╭", "│", "╰"))]
        assert boxed and all(width(l) == 2 * COL + 1 for l in boxed), "box lines do not line up"
        assert all(width(l) <= PANE for l in compact()) and len(compact()) <= 35, "left column does not fit"
        print("layout check passed")
    if seconds:
        try:
            time.sleep(seconds)
        except KeyboardInterrupt:
            pass
        print(clear, end="", flush=True)
