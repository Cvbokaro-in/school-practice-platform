#!/usr/bin/env python3
"""friday: status screen and simple menu for the school PC. Standard library only.

friday          one panel: server picture, website log, buttons and a plain-language status card
friday old      the earlier split view: status pinned left, website log and menu right
friday board    status screen only
friday restarts every past restart of this PC, when and why
friday 7        run menu item 7 straight away
--for N         show the screen for N seconds, then clear
friday install  put it in ~/.local/bin and show it in every new SSH terminal
sudo python3 friday.py lock  ask a password before any shutdown/reboot, from anywhere
sudo python3 friday.py sensors  let Friday show the fans, the power used and the health of the disk
--check         also assert that the boxes line up
"""
import colorsys
import functools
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
import textwrap
import time
import urllib.error
import urllib.request
from datetime import datetime
from math import atan2, cos, hypot, pi, sin

C, G, Y, R, B, X = "\033[96m", "\033[92m", "\033[93m", "\033[91m", "\033[1m", "\033[0m"
COL = 46  # shortcut: fixed 93-column layout; make it follow the terminal width if a small screen needs it
ANSI = re.compile(r"\033\[[0-9;]*m")
SITE, REDIS = "boardprep-server-1", "boardprep-redis-1"
APP = os.path.expanduser("~/apps/boardprep")
PUBLIC = "https://boardprep.dpdns.org"
CLOSED_FILE = "/app/webapp/.data/closed"  # inside the website's container; while it is there, webapp/closed.mjs turns visitors away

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
    """True when the address the website uses for its database really is the database; None when that address is unknown."""
    url = sh("docker", "exec", SITE, "printenv", "SUPABASE_URL").rstrip("/")
    if not url:
        return None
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


def database_name():
    return next((n for n in sh("docker", "ps", "--format", "{{.Names}}").split() if n.startswith("supabase_db")), "")


def role_counts(sql):
    """[('student', 2), ('admin', 1)] for a query that returns role and count, or None when the database cannot be asked."""
    db = database_name()
    # the last line proves the query ran: without it "nobody" and "the check failed" look the same
    out = sh("docker", "exec", db, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tAF", " ", "-c", sql, "-c", "select 'end'") if db else ""
    rows = [line.split() for line in out.splitlines()]
    if not rows or rows.pop() != ["end"]:
        return None
    return [(row[0], int(row[1])) for row in rows if len(row) == 2 and row[1].isdigit()]


def by_role(sql):
    """'3 = 2 student 1 admin', or '?' when the database cannot be asked."""
    rows = role_counts(sql)
    if rows is None:
        return "?"
    return f"{sum(n for _, n in rows)}" + (" = " + " ".join(f"{n} {role}" for role, n in rows) if rows else "")


def on_site():
    """Landing-page visitors whose browser pinged /api/presence in the last 2 minutes."""
    since = str(int(time.time() * 1000) - 120_000)
    out = sh("docker", "exec", REDIS, "redis-cli", "zcount", "bp:presence", since, "+inf")
    return out if out.isdigit() else "?"


def containers():
    out = sh("docker", "ps", "-a", "--format", "{{.Names}}\t{{.State}}\t{{.Status}}")
    found = [line.split("\t") for line in out.splitlines()]
    groups = []
    for label, match in [("boardprep", "boardprep-server"), ("redis", "boardprep-redis"), ("supabase", "supabase_")]:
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
    tunnel = bool(sh("pgrep", "-f", "cloudflared .* run$").strip())  # a service of this PC, not a container
    return groups + [("tunnel", tunnel, "Up" if tunnel else "not running")]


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


def live_id():
    """Short id of the commit the live website was built from (same guess as last_deploy), or ''."""
    built = sh("docker", "image", "inspect", "-f", "{{.Created}}", "boardprep:latest")[:19]
    return built and sh("git", "-C", APP, "log", "-1", f"--before={built}Z", "--format=%h")


def last_deploy():
    """The commit the live website was built from: the newest one older than the live image. Assumes each deploy follows a pull."""
    built = sh("docker", "image", "inspect", "-f", "{{.Created}}", "boardprep:latest")[:19]
    commit = built and sh("git", "-C", APP, "log", "-1", f"--before={built}Z", "--format=%h %s (%an, %ad)", "--date=format:%d %b %H:%M")
    return (f"{B}Live now:{X} {commit or '?'}\n{B}Built:{X}    {built.replace('T', ' ') + ' UTC' if built else '?'}\n") if commit else ""


def whats_new():
    print(last_deploy(), end="")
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


def update_pc():
    """Install the waiting updates. sudo asks the admin password itself; Friday never sees it."""
    if show("sudo", "apt-get", "update") != 0:
        print(f"{R}Could not ask for updates. Nothing was installed.{X}")
        return
    show("apt", "list", "--upgradable")
    if not confirm("INSTALL these updates on the school PC? The website can go down for a few minutes. The PC is not restarted."):
        return
    print("Installing. This can take several minutes, and carries on even if your connection drops.")
    # a systemd job of its own: a dropped SSH connection closes Friday, which would otherwise stop apt half way
    # "upgrade" never adds packages, so a new Linux kernel waits until someone installs it by hand
    done = show("sudo", "systemd-run", "--unit=friday-update", "--collect", "--wait", "--quiet", "--setenv=DEBIAN_FRONTEND=noninteractive",
                "apt-get", "upgrade", "-y", "-o", "Dpkg::Options::=--force-confold")  # keep our own settings files
    show("sudo", "journalctl", "-u", "friday-update", "-n", "15", "-o", "cat", "--no-pager")
    print(f"{G}Updates installed.{X}" if done == 0 else f"{R}The update did not finish. Read the lines above.{X}")


def watchdog(command):
    """Run one of the night watchdog's own commands: it holds the AI keys and writes the history."""
    program = os.path.expanduser("~/.local/bin/boardprep-watchdog")
    if not os.path.exists(program):
        print(f"{R}The night watchdog is not installed.{X}")
        return
    show("python3", program, command)


def set_ai():
    watchdog("ai")


def watchdog_history():
    watchdog("history")


def site_closed():
    """True when visitors get the closed page, False when the site is open, None when this website cannot be asked or cannot close."""
    # closed.mjs is missing in a version from before this button (an undone update): the file alone would close nothing
    out = sh("docker", "exec", SITE, "sh", "-c", f"test -f /app/webapp/closed.mjs || exit; test -f {CLOSED_FILE} && echo closed || echo open")
    return {"closed": True, "open": False}.get(out)


def close_or_open():
    was = site_closed()
    if was is None:
        print(f"{R}The running website cannot be closed or opened from here. Nothing was changed.{X}")
        return
    question = ("The website is CLOSED. Open it to visitors again?" if was else
                "CLOSE the website? Everyone on the internet, admins too, sees a closed page until you open it here.")
    if not confirm(question):
        return
    change = ["rm", "-f", CLOSED_FILE] if was else ["sh", "-c", f"mkdir -p {os.path.dirname(CLOSED_FILE)} && touch {CLOSED_FILE}"]
    show("docker", "exec", SITE, *change)
    now = site_closed()
    if now is None or now == was:
        print(f"{R}That did not work. Check the website before you rely on it.{X}")
    else:
        print(f"{Y}The website is now closed to visitors.{X}" if now else f"{G}The website is open again.{X}")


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
DOOR_FILE = os.path.expanduser("~/.friday_pass")  # the same for opening Friday; delete it to choose a new password
POWER_TOOLS = ("shutdown", "reboot", "poweroff", "halt")
POWER_LIB = "/usr/local/lib/friday-power.py"


def password_ok(path=PASS_FILE, name="power"):
    """Ask for this password; the first time ever, ask the user to create one. None: nobody answered."""
    import getpass
    import hashlib
    import hmac

    def digest(pw, salt):
        return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1)

    try:
        if not os.path.exists(path):
            pw = getpass.getpass(f"No {name} password yet. Create one (nothing shows while you type): ")
            if len(pw) < 6 or pw != getpass.getpass("Type it again: "):
                print("Not saved: use at least 6 characters, typed the same twice.")
                return False
            salt = os.urandom(16)
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(salt + digest(pw, salt))
            print(f"{name.capitalize()} password saved.")
            return True
        raw = open(path, "rb").read()
        if hmac.compare_digest(raw[16:], digest(getpass.getpass(f"{name.capitalize()} password: "), raw[:16])):
            return True
    except (EOFError, KeyboardInterrupt, OSError):
        return None
    time.sleep(2)  # shortcut: only slows guessing, no lockout; add one if the screen is public
    print(f"{R}Wrong password.{X}")
    return False


def door():
    """Friday's own password, asked before it opens. Three tries, then back to the shell.

    It keeps Friday closed on a shared screen. It cannot stop someone who already has this Linux login: they can use the shell.
    """
    for _ in range(3):
        answer = password_ok(DOOR_FILE, "Friday")
        if answer is not False:
            break
    if not answer:
        sys.exit("\nFriday stays closed. Type friday to try again.")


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


HARDWARE = "/run/friday/sensors"  # written by the service below, read by everyone
READER = """#!/bin/sh
# Made by `friday sensors`. It only reads: fans, power, temperatures and the health of the disks.
while :; do
  { timeout 20 ipmitool sdr list full
    for disk in $(lsblk -dnpo NAME,TRAN | awk '$2 == "sata" {print $1}'); do timeout 20 smartctl -H -A "$disk"; done
  } > /run/friday/new 2>/dev/null
  mv /run/friday/new /run/friday/sensors
  sleep 20
done
"""
SERVICE = """[Unit]
Description=Sensor readings for the Friday dashboard
[Service]
ExecStart=/bin/sh /usr/local/lib/friday-sensors.sh
RuntimeDirectory=friday
Restart=always
RestartSec=10
Nice=19
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateNetwork=yes
[Install]
WantedBy=multi-user.target
"""


def sensors():
    """sudo friday sensors: only an admin may read the fans, so a small service reads them and leaves the numbers for Friday."""
    if os.geteuid() != 0:
        sys.exit("Run it with sudo: sudo python3 ~/.local/bin/friday sensors")
    if subprocess.run(["apt-get", "install", "-y", "--no-install-recommends", "ipmitool", "smartmontools"]).returncode:
        sys.exit("The two tools could not be installed. Nothing else was changed.")
    for path, text in (("/usr/local/lib/friday-sensors.sh", READER), ("/etc/systemd/system/friday-sensors.service", SERVICE)):
        with open(path, "w", newline="\n") as f:
            f.write(text)
        os.chmod(path, 0o644)
    for step in (["daemon-reload"], ["enable", "friday-sensors"], ["restart", "friday-sensors"]):
        subprocess.run(["systemctl", *step], check=True)
    print("Reading the sensors for the first time...")
    for _ in range(45):
        time.sleep(1)
        if read(HARDWARE):
            break
    print(read(HARDWARE) or "No readings yet. Look at: systemctl status friday-sensors")


def hardware():
    """The latest readings: fans and air as (number, unit), watts, the disk's temperature and health. Empty when they are missing or old."""
    try:
        if time.time() - os.path.getmtime(HARDWARE) > 120:
            return {}
    except OSError:
        return {}
    text = read(HARDWARE)
    found = re.findall(r"(?m)^(.+?)\s*\|\s*([\d.]+) (percent|RPM|degrees C|Watts)\s*\|\s*(\w+)", text)
    warm = re.search(r"(?m)^\s*(?:194|190) .*?-\s+(\d+)", text)
    health = re.findall(r"self-assessment test result: (\w+)", text)
    return {
        "fans": [(float(n), unit) for name, n, unit, _ in found if unit in ("percent", "RPM") and "fan" in name.lower()],
        "fan_bad": any("fan" in name.lower() and state != "ok" for name, _, _, state in found),
        "watts": next((float(n) for _, n, unit, _ in found if unit == "Watts"), None),
        "air": next((float(n) for name, n, unit, _ in found if unit == "degrees C" and re.search("inlet|ambient", name, re.I)), None),
        "disk_temp": int(warm[1]) if warm else None,
        "disk_ok": all(h == "PASSED" for h in health) if health else None,
    }


def restart_pc():
    if confirm("RESTART the school PC? The website is down until it is back, and the tunnel addresses change."):
        show("sudo", "shutdown", "-r", "now")  # asks the power password once `friday lock` has been run


def shut_down_pc():
    if confirm("SHUT DOWN the school PC? Someone must press its power button to start it again."):
        show("sudo", "shutdown", "-h", "now")


MEANINGS = [
    ("THE PICTURE", [
        ("Colours", "green word = good, yellow = slow or not known, red = not answering, grey part = switched off"),
        ("Moving dots", "real requests: blue goes to the server; it comes back green (fine), yellow (slow) or red (error)"),
        ("Students", "students who used the website in the last 2 minutes. Admins and teachers are under Using now"),
        ("Network", "the link from the internet to this PC. UNREACHABLE: people outside cannot open the website"),
        ("Firewall", "the guard that keeps unwanted connections away from the PC: ON or OFF"),
        ("Server", "the website itself. Its lights show how busy each processor core is"),
        ("Cache", "a fast memory of ready answers. WORKING 80% = 80 of 100 were ready. READY = nobody asked lately"),
        ("Database", "where accounts, tests and answers are kept. SAVING = something is being written now"),
        ("Page ready in", "how long the website takes to answer, asked on the PC itself"),
        ("From outside", "the same, asked over the internet like a student at home"),
        ("Database ms, MB", "how long the database takes to answer this screen's own check, and how big it is"),
        ("Database links", "connections open to the database, busy or waiting"),
        ("Cache asks", "questions the cache gets each second")]),
    ("HOW IS IT GOING?", [
        ("Website", "is it answering, and is it fast (under half a second)"),
        ("From outside", "can people open it over the internet"),
        ("Database, Redis", "are they answering. Redis is the cache"),
        ("All parts", "programs that make up the website, and how many of them run"),
        ("Saved", "ready answers held by the cache now, and the memory it uses"),
        ("Found", "how often the answer was in the cache since it started. This includes this screen's own checks"),
        ("Speed", "questions to the cache each second, and their size"),
        ("Signed in", "people signed in within about the last hour"),
        ("Using now", "people using the website in the last 2 minutes")]),
    ("LIVE NUMBERS", [
        ("CPU", "how hard the processor works, then its speed now and its top speed"),
        ("Cores", "the same for each of the processor's cores"),
        ("Heat", "processor temperature: under 70 normal, 85 too hot. Below it: each core and the network chip"),
        ("RAM", "working memory in use, of all there is"),
        ("Disk", "storage space in use, of all there is"),
        ("Disk now", "how fast files are being read and written this second, then how warm the disk is and if it calls itself healthy"),
        ("Network", "data coming in and going out this second, and the most the cable can carry"),
        ("Load", "work waiting for the processor. Above the number of cores = too much work. Then: programs open"),
        ("Fans", "how fast each fan turns, the power the PC uses and the air going in. To switch it on once: sudo python3 ~/.local/bin/friday sensors"),
        ("Uptime", "how long the PC has been on")]),
    ("TODAY AND GRAPHS", [
        ("Visits", "times someone came to the website today"),
        ("Updates", "updates for the PC that wait to be installed, named further down. Button 18 installs them and asks the admin password"),
        ("Web RAM", "memory the website program uses"),
        ("Internet", "time to reach the internet and back. Under 100 ms is good"),
        ("Busy now", "the two programs using the most processor time, 100% = one whole core (only in a taller window)"),
        ("Slowest", "the slowest request of the last minute (only in a taller window)"),
        ("AI and the cup", "green: the night watchdog runs and its AI answers. It repairs the website by itself and emails a report")]),
    ("RESTARTS OF THE PC", [
        ("A line", "when the PC came back on, how long it was off, and why. The newest is at the bottom; the mouse wheel shows older ones"),
        ("suddenly", "the PC had no time to write down why: a power cut, a pulled plug or a held power button")]),
    ("WEBSITE LOG", [
        ("A line", "time, result, kind (GET = open, POST = send), page, time it took. Yellow time = over a second")]),
]


def explain():
    """Every name on the one-panel view in plain words, one screenful at a time."""
    size, rows = shutil.get_terminal_size()
    lines = []
    for title, names in MEANINGS:
        lines += ["", f"{B}\033[38;5;213m{title}{X}"]
        for name, text in names:
            first, *rest = textwrap.wrap(text, max(20, size - 20))
            lines += [f"  {C}{name:<17}{X}{first}", *(" " * 19 + line for line in rest)]
    page = max(5, rows - 5)  # the title above and the question below need the other rows
    for start in range(0, len(lines), page):
        if start:
            input(f"\n{C}Press Enter for the next page{X}")
            print("\033[2J\033[H", end="")
        print("\n".join(lines[start:start + page]))


MENU = [
    ("Show the status screen", board),
    ("What is live now, and what is new on GitHub", whats_new),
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
    ("What every number on the screen means", explain),
    ("Close or open the website to visitors", close_or_open),
    ("Install the PC's waiting updates", update_pc),
    ("Choose the AI of the night watchdog and add its key", set_ai),
    ("What the night watchdog found and did, and when", watchdog_history),
]


# The same commands as small buttons, in the same order. The ones in ASKS change something and ask for a "yes" first.
BUTTONS = ["Full status", "What is new", "Update website", "Undo update", "Restart website", "Website log",
           "Cache details", "Empty cache", "Speed & errors", "Addresses", "Load per part", "Busy programs",
           "Start stopped", "Restart PC", "Shut down PC", "What it means",
           "Close / open", "Update PC", "AI key", "History"]
ASKS = {3, 4, 5, 8, 13, 14, 15, 17, 18}


PANE = 46  # width of the pinned left-hand column
TRENDS = 48  # width of the numbers and graphs beside the log, in a window of 140 columns or more
CARD, NARROW = 46, 36  # width of the status card in the one-panel view, and in a window under 140 columns
_slow = {}  # check -> last time and answer


def slowly(check):
    """The answer of a check that leaves the PC, asked again at most once a minute."""
    if check not in _slow or time.monotonic() - _slow[check][0] > 60:
        _slow[check] = time.monotonic(), check()
    return _slow[check][1]


def compact():
    """The narrow screen pinned at the left of the split view. Fits 46 columns by 35 rows."""
    cpu, down, up, disk_read, disk_write = cpu_and_network()
    ram, _ = memory()
    temp = temperature()
    speed = response_ms()
    info = redis_info()
    groups = containers()
    services = [("Website", speed is not None), ("Database link", slowly(database_ok)), ("Redis", bool(info))]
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


def outside_ok():
    """True when the public address opens, as it does for a student at home. None when something else answered."""
    try:
        request = urllib.request.Request(PUBLIC + "/api/health", headers={"User-Agent": "curl/8"})
        with urllib.request.urlopen(request, timeout=8) as reply:
            return b'"ok":true' in reply.read()
    except urllib.error.HTTPError as error:
        return False if error.code >= 500 else None
    except OSError:
        return False


def facts():
    """Everything the status card shows, measured now. None means the check itself failed."""
    found = [line.split("\t") for line in sh("docker", "ps", "-a", "--format", "{{.Names}}\t{{.State}}\t{{.Status}}").splitlines()]
    mine = [c for c in found if len(c) == 3 and c[0].startswith(("boardprep-", "supabase_", "school-practice-platform-"))]
    storage = shutil.disk_usage("/")
    return {
        "ms": response_ms(), "outside": slowly(outside_ok), "database": slowly(database_ok),
        "redis": redis_info() if found else None, "closed": site_closed(),
        "parts": (sum(c[1] == "running" and "unhealthy" not in c[2] for c in mine), len(mine)) if mine else None,
        "signed_in": role_counts(SIGNED_IN), "active": role_counts(ACTIVE),
        "cpu": cpu_and_network()[0], "ram": memory()[0], "disk": round(100 * storage.used / storage.total), "temp": temperature(),
        "hardware": hardware(), "ram_gb": memory_gb(), "disk_gb": f"{storage.used / 2**30:.0f}/{storage.total / 2**30:.0f} GB",
    }


def memory_gb():
    total, free = (re.search(rf"{name}:\s+(\d+)", read("/proc/meminfo")) for name in ("MemTotal", "MemAvailable"))
    return f"{(int(total[1]) - int(free[1])) / 2**20:.1f}/{int(total[1]) / 2**20:.1f} GB" if total and free else ""


@functools.cache
def this_pc():
    """What this PC is. It does not change while the panel is open."""
    release = re.search(r'PRETTY_NAME="?([^"\n]*)', read("/etc/os-release"))
    chip = re.search(r"model name\s*:\s*(.*)", read("/proc/cpuinfo"))
    graphics = re.search(r"(?:VGA|3D|Display) [^:]*: (.*)", sh("lspci"))
    device = " ".join(read(f"/sys/class/dmi/id/{name}").strip() for name in ("sys_vendor", "product_name")).strip()
    return [("Device", device or "unknown"), ("System", release[1] if release else platform.system()), ("Kernel", platform.release()),
            ("CPU", re.sub(r"\((R|TM)\)| CPU", "", chip[1]) if chip else "unknown"), ("Threads", str(os.cpu_count())),
            ("GPU", graphics[1] if graphics else "unknown")]


def uptime():
    seconds = int(float((read("/proc/uptime") or "0").split()[0]))
    return f"{seconds // 86400}d {seconds % 86400 // 3600}h {seconds % 3600 // 60}m"


def advice(f):
    """What is wrong, worst first: (is it serious, what to do) in words for someone who does not know servers."""
    down = f["ms"] is None
    return [(serious, text) for wrong, serious, text in (
        (down, True, "The website is not answering. Press 13 to start stopped parts. If it stays down, press 5."),
        (f["database"] is False, True, "The website cannot reach its data. Press 13. If that does not help, call the person who looks after this PC."),
        (f["outside"] is False and not down, True, "The website runs, but people outside cannot open it. Check the internet cable and the router."),
        (f.get("closed"), False, "The website is closed to visitors. Press 17 to open it again."),
        (f.get("hardware", {}).get("disk_ok") is False, True, "The hard disk says it is failing. Copy the data to another disk and replace it."),
        (f["parts"] and f["parts"][0] < f["parts"][1], False, "A part of the system has stopped or is unwell. Press 13 to start it."),
        (f["redis"] == {}, False, "Redis, the fast memory, is off. The website works, but slower. Press 13."),
        (f.get("hardware", {}).get("fan_bad"), False, "A fan reports a problem. Look inside the PC, or call whoever looks after it."),
        (f["temp"] and f["temp"] >= 85, False, "This PC is too hot. Check that its fans turn and its air holes are free."),
        (f["disk"] >= 90, False, "The storage is almost full. Ask the person who looks after this PC to clear space."),
        (f["ram"] and f["ram"] >= 90, False, "The memory is almost full. Press 12 to see what is using it."),
    ) if wrong]


def card(f, size=CARD):
    """The status card: is it working, what to do, then the details. The first lines matter most, a short window cuts the end."""
    def light(name, ok, good, bad):
        color, text = (Y, "unknown") if ok is None else (G, good) if ok else (R, bad)
        return f"{color}●{X} {name:<13}{color}{text}{X}"

    def people(rows):
        total = None if rows is None else sum(n for _, n in rows)
        return f"{Y}unknown{X}" if total is None else "nobody" if not total else (
            f"{total} ({', '.join(f'{n} {role}' + 's' * (n != 1) for role, n in rows)})")

    def number(key):
        try:
            return float(redis[key])
        except (KeyError, ValueError):
            return None

    problems, ms, redis = advice(f), f["ms"], f["redis"] or {}
    if any(serious for serious, _ in problems):
        color, title = R, "✖ Something is wrong"
    elif problems:
        color, title = Y, "● Working, needs care"
    elif None in (f["outside"], f["database"], f["redis"], f["parts"], f["signed_in"]):
        color, title = Y, "● Some checks did not answer"
    else:
        color, title = G, "✔ Everything is working"
    now = f"{datetime.now():%H:%M}"
    lines = [f"{B}{color}{title:<{size - len(now)}}{X}{now}"]
    for serious, text in problems[:2]:
        lines += [f"{R if serious else Y}{'→' if not i else ' '}{X} {row}" for i, row in enumerate(textwrap.wrap(text, size - 2))]
    if len(problems) > 2:
        lines.append(f"  and {len(problems) - 2} more: see below")
    parts = "{} of {} running".format(*f["parts"] or (0, 0))
    lines += ["", light("Website", ms is not None, "" if ms is None else "working, fast" if ms < 500 else "working" if ms < 1500 else "working, slow", "not answering"),
              f"{Y}● {'From outside':<13}closed to visitors{X}" if f.get("closed") else light("From outside", f["outside"], "people can open it", "cannot be opened"),
              light("Database", f["database"], "working", "not reachable"),
              light("All parts", None if not f["parts"] else f["parts"][0] == f["parts"][1], parts, parts),
              light("Redis", None if f["redis"] is None else bool(redis), "working", "off")]
    if redis:
        hits, misses, speed = number("keyspace_hits"), number("keyspace_misses"), (number("instantaneous_input_kbps"), number("instantaneous_output_kbps"))
        keys = re.search(r"keys=(\d+)", redis.get("db0", "keys=0"))  # Redis leaves the line out when it holds nothing
        lines += [f"  Saved     {keys[1] if keys else '?'} items, {redis.get('used_memory_human', '?')} of memory",
                  "  Found     " + ("unknown" if None in (hits, misses) else f"{100 * hits / max(1, hits + misses):.0f}% ({hits:.0f} hit, {misses:.0f} miss)"),
                  f"  Speed     {redis.get('instantaneous_ops_per_sec', '?')} asks/s, " + ("?" if None in speed else f"{sum(speed) / 1024:.2f}") + " MB/s"]
    return lines + [f"Signed in   {people(f['signed_in'])}", f"Using now   {people(f['active'])}"]


def cores():
    """Busy and total ticks of every processor core so far."""
    ticks = [[int(n) for n in line.split()[1:9]] for line in read("/proc/stat").splitlines() if re.match(r"cpu\d", line)]
    return [(sum(t) - t[3] - t[4], sum(t)) for t in ticks]


def gauges(size=CARD):
    """Live numbers from the sensors of this PC, then what it is. Takes a second: speeds need two looks."""
    def number(path, scale=1):
        text = read(path).strip()
        return int(text) / scale if text.lstrip("-").isdigit() else None

    def level(name, value, text, warn, high):
        if value is None:
            return f"{B}{C}{name:<8}{X} {Y}unknown{X}"
        long = max(5, size - 36)
        filled = min(long, round(value / 100 * long))
        return f"{B}{C}{name:<8}{X} {(G, Y, R)[(value >= warn) + (value >= high)]}{'█' * filled}{'░' * (long - filled)}{X} {text}"

    def row(name, text):
        return f"{B}{C}{name:<8}{X} {text[:size - 9]}"

    before = cores()
    cpu, down, up, rd, wr = cpu_and_network()
    use = [100 * (b[0] - a[0]) // max(1, b[1] - a[1]) for a, b in zip(before, cores())]
    clock = [v for v in (number(f, 1e6) for f in glob.glob("/sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq")) if v]
    fastest = number("/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq", 1e6)
    sensors = {}  # driver or core name -> degrees
    for path in sorted(glob.glob("/sys/class/hwmon/hwmon*/temp*_input")):
        value, folder = number(path, 1000), os.path.dirname(path)
        if value is not None:
            sensors.setdefault(read(path.replace("_input", "_label")).strip() or read(folder + "/name").strip(), round(value))
    heat = temperature()
    storage = shutil.disk_usage("/")
    cable = [v for v in (number(f"{n}/speed") for n in glob.glob("/sys/class/net/e*") if read(f"{n}/operstate").strip() == "up") if v and v > 0]
    swap, hard = memory()[1], hardware()
    return ["", f"{B}\033[38;5;213mLIVE NUMBERS{X}",
            level("CPU", cpu, f"{cpu:>3}%  {sum(clock) / len(clock):.2f}/{fastest:.2f} GHz" if clock and fastest and cpu is not None else f"{cpu}%", 60, 90),
            row("Cores", "  ".join(f"{u}%" for u in use) or "unknown"),
            level("Heat", heat, f"{heat:>3}°C {'normal' if heat is None or heat < 70 else 'warm' if heat < 85 else 'too hot'}" if heat is not None else "", 70, 85),
            *([row("", "cores " + " ".join(str(v) for k, v in sensors.items() if k.startswith("Core")) + (f", net {sensors['tg3']}" if "tg3" in sensors else "") + " °C")]
              if any(k.startswith("Core") for k in sensors) else []),
            level("RAM", memory()[0], f"{memory()[0]}%  {memory_gb()}", 75, 90),
            level("Disk", round(100 * storage.used / storage.total), f"{100 * storage.used / storage.total:>3.0f}%  {storage.used / 2**30:.0f}/{storage.total / 2**30:.0f} GB", 75, 90),
            row("Disk now", f"read {rd:.1f} write {wr:.1f} MB/s" + (f", {hard['disk_temp']}°C" if hard.get("disk_temp") else "")
                + {True: " ok", False: " FAILING"}.get(hard.get("disk_ok"), "")),
            row("Network", f"in {down:.2f} out {up:.2f}" + (f" / {cable[0]:.0f}" if cable else "") + " Mb/s"),  # and what the cable can carry
            row("Load", f"{os.getloadavg()[0]:.2f}, {len(glob.glob('/proc/[0-9]*'))} programs" + (f", swap {swap}%" if swap else "")),
            row("Fans", ", ".join(filter(None, [
                " ".join(f"{n:.0f}{'%' if unit == 'percent' else ' ' + unit}" for n, unit in hard["fans"]) or "no speed given",
                f"uses {hard['watts']:.0f} W" if hard["watts"] is not None else "", f"air {hard['air']:.0f}°C" if hard["air"] is not None else ""]))
                if hard else "not set up yet, see button 16"),
            "", f"{B}\033[38;5;213m{platform.node()[:size]}{X}", row("Uptime", uptime()), row("Deployed", slowly(live_id) or "?"), *(row(name, value) for name, value in this_pc() if name != "Threads")]


@functools.lru_cache(20000)
def quarters(*dots):
    """One character showing 2 x 2 dots. A character has two colours, so the dots join whichever of the two most different is closer."""
    def apart(a, b):
        return sum(abs(i - j) for i, j in zip(a, b))

    def color(code, group):  # the commonest colour, never a mix: mixing makes every edge blurry
        return f"\033[{code};2;{';'.join(map(str, max(group, key=group.count)))}m"

    if None in dots:  # empty dots stay the colour of the window
        ink, paper = [d is not None for d in dots], []
    else:
        a, b = max(((a, b) for a in dots for b in dots), key=lambda pair: apart(*pair))
        ink = [apart(d, a) <= apart(d, b) for d in dots]
        paper = [d for d, on in zip(dots, ink) if not on]
    if not any(ink):
        return " "
    return color(38, [d for d, on in zip(dots, ink) if on]) + (color(48, paper) if paper else "") + " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█"[sum(on << i for i, on in enumerate(ink))] + X


def rtx(t, size=CARD):
    """A graphics card that stands still while its three fans turn. One flat colour per part keeps it sharp."""
    high, scale = 2 * round(size * 0.215), size / 3.83
    long, tall, deep = 1.65, 0.65, 0.24
    ca, sa, ct, st = cos(0.3), sin(0.3), cos(0.2), sin(0.2)  # a little to the side, seen a little from above
    line = 1 / scale  # one dot high

    def hue(h):
        return tuple(int(255 * c) for c in colorsys.hsv_to_rgb(int(h * 16) % 16 / 16, 0.72, 1))

    def front(x, y):
        for fan in (-1.07, 0, 1.07):
            r = hypot(x - fan, y)
            if r < 0.56:
                if r > 0.56 - line * 1.05:
                    return hue(x / 3.3)
                if r < 0.13:
                    return 226, 230, 244
                return (132, 142, 176) if ((atan2(y, x - fan) - t * 2.5 + r) * 5 / (2 * pi)) % 1 < 0.5 else (22, 24, 36)
        return (150, 158, 186) if abs(x) > long - line * 0.6 or abs(y) > tall - line else (58, 62, 82)

    def dot(i, j):
        sx, sy = ((i + 0.5) / 2 - size / 2) / scale, (high / 2 - j - 0.5) / scale - 0.08
        x = (sx - deep * sa) / ca
        y = (sy + (deep * ca - x * sa) * st) / ct
        if abs(x) <= long and abs(y) <= tall:
            return front(x, y)
        near = (tall * ct - sy) / st
        x, z = sx * ca - near * sa, sx * sa + near * ca
        if abs(x) <= long and abs(z) <= deep:
            return 186, 194, 216
        z = (sx + long * ca) / sa
        y = (sy + (z * ca + long * sa) * st) / ct
        if abs(z) <= deep and abs(y) <= tall:
            return (24, 26, 36) if abs(z) < 0.12 and abs(y * 3 % 1 - 0.5) < 0.25 else (112, 120, 148)
        x = sx / ca  # the gold contacts below the card
        y = (sy - x * sa * st) / ct
        if -1 <= x <= 0 and -tall - 0.17 <= y < -tall:
            return (240, 196, 70) if int((x + 1) * 12) % 2 else (24, 104, 58)

    paint = [[dot(i, j) for i in range(2 * size)] for j in range(high)]
    return ["".join(quarters(a[x], a[x + 1], b[x], b[x + 1]) for x in range(0, 2 * size, 2)) for a, b in zip(paint[::2], paint[1::2])]


_now = {"cpu": [], "sent": [], "asks": [], "heat": []}  # what trends() shows: lists for the graphs, single values for the rest


def program_ticks():
    """Processor ticks used so far by every program: {(number, name): ticks}."""
    found = {}
    for path in glob.glob("/proc/[0-9]*/stat"):
        text = read(path)
        if ")" in text:
            rest = text[text.rindex(")") + 2:].split()
            found[path, text[text.index("(") + 1:text.rindex(")")]] = int(rest[11]) + int(rest[12])
    return found


def note_speeds():
    cpu, down, up, rd, wr = cpu_and_network()
    for name, value in (("cpu", cpu), ("sent", up), ("heat", temperature())):
        _now[name] = (_now[name] + [value or 0])[-200:]
    _now.update(down=down, disk=rd + wr)


def note_requests():
    """The last minute of the website log, and the two busiest programs of the last seconds."""
    done = subprocess.run(["docker", "logs", "--since", "60s", SITE], capture_output=True, text=True, errors="replace", timeout=8)
    found = [(int(ms), route) for route, ms in re.findall(r'"msg":"request".*?"route":"([^"]*)".*?"ms":(\d+)', done.stdout + done.stderr)]
    _now["asks"] = (_now["asks"] + [len(found)])[-200:]
    before, start = _now.get("ticks"), _now.get("ticks_at", 0)
    _now.update(slowest=max(found) if found else None, ticks=program_ticks(), ticks_at=time.monotonic())
    if before:
        used = {}
        for key, ticks in _now["ticks"].items():
            used[key[1]] = used.get(key[1], 0) + ticks - before.get(key, ticks)
        _now["busiest"] = [(name, ticks / os.sysconf("SC_CLK_TCK") / (_now["ticks_at"] - start) * 100) for name, ticks in sorted(used.items(), key=lambda pair: -pair[1])[:2]]


def note_internet():
    start = time.monotonic()
    try:
        socket.create_connection((PUBLIC.split("//")[1], 443), timeout=5).close()
        _now["reply"] = round((time.monotonic() - start) * 1000)
    except OSError:
        _now["reply"] = None


def waiting_updates(text):
    """[(package, new version)] from `apt list --upgradable`."""
    return re.findall(r"(?m)^([^/\s]+)/\S+ (\S+) .*upgradable", text)


def note_today():
    """Slow questions, asked twice a minute."""
    day = "(now() at time zone 'Asia/Kolkata')::date"
    visits = f"(select count(distinct (student_id, visit_start)) from activity_log where (visit_start at time zone 'Asia/Kolkata')::date = {day})"
    out = sh("docker", "exec", database_name(), "psql", "-U", "postgres", "-tAc", f"select {visits}").strip()
    _now["today"] = out or None
    _now["memory"] = sh("docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", SITE).split(" /")[0]
    listed = sh("apt", "list", "--upgradable")  # reading the list needs no password; installing does
    _now["packages"] = waiting_updates(listed)
    _now["updates"] = str(len(_now["packages"])) if listed else None  # apt always prints a heading: nothing at all = it failed


WATCHDOG = os.path.expanduser("~/watchdog")  # written by scripts/watchdog.py


def ai_status():
    """(active, which AI or why not): is the night watchdog running, and can it reach its AI."""
    try:
        state = json.loads(read(os.path.join(WATCHDOG, "state.json")))
        if time.time() - state["time"] > 600:
            return False, "watchdog has stopped"
        if state.get("paused"):
            return False, "watchdog is paused"
        model = state["ai"]["model"]
        return (True, model) if model else (False, "the AI does not answer")
    except (ValueError, KeyError, TypeError):
        return False, "watchdog not installed"


# The watchdog's mascot, a takeaway coffee cup with its thumb up: one letter a pixel, '.' is empty.
CUP = ["........................",
       "........................",
       "......DDDDDDDDDDDD......",
       "......DddddddddDDD......",
       "....DDDDDDDDDDDDDDDD....",
       "....DddddddddddddDDD....",
       ".....CCCCCCCCCCCCCc.....",
       ".....CCBBCCCCCCBBCc.....",
       ".HH..CWKKCCCCCCWKKc.....",
       ".HH..CKKKCCCCCCKKKc.....",
       "HHHH.CPPCCRRRRCCPPc.....",
       "HccH.CCCCCCTTCCCCCc.....",
       "HHHH.SSsSSsSSsSSsSSAA...",
       "..AA.SSsSSBBBBSSsSS.AA..",
       "...AAASsSBbbbbBSsS..AA..",
       "......SsSBBbBBBSsS.HH...",
       "......SsSSBBBBSSsSHH....",
       "......CCCCCCCCCCCc......",
       "........AA....AA........",
       "......FFFF....FFFF......",
       ".....LLLFF....FFLLL.....",
       ".....LLLLL....LLLLL....."]
PAINT = {"D": (92, 45, 28), "d": (135, 72, 42), "C": (246, 224, 186), "c": (220, 192, 150), "B": (98, 52, 28), "b": (228, 188, 138),
         "K": (52, 28, 18), "W": (255, 252, 244), "P": (240, 155, 145), "R": (165, 45, 40), "T": (235, 112, 100), "S": (178, 118, 68),
         "s": (148, 94, 52), "A": (112, 60, 32), "H": (240, 212, 168), "F": (138, 76, 40), "L": (240, 226, 198), "M": (205, 205, 210)}


def mascot_pixels(t, active):
    """The cup at this moment, as rows of colours (None = nothing there). Awake it blinks and steams; asleep it is grey."""
    tick = int(t * 2)
    grid = [list(row) for row in CUP]
    if not active or tick % 8 == 0:  # eyes shut: only the lower line stays
        grid[8] = ["C" if letter in "WK" else letter for letter in grid[8]]
    if active:
        for x in (9, 14):
            grid[tick % 2][x] = grid[1 - tick % 2][x + 1] = "M"
    paint = PAINT if active else {letter: (int(sum(rgb) / 4),) * 3 for letter, rgb in PAINT.items()}
    return [[paint.get(pixel) for pixel in row] for row in grid]


def mascot(t, active):
    """The cup as terminal lines: a half block shows two pixels, one above the other."""
    pixels, lines = mascot_pixels(t, active), []
    ink = lambda layer, rgb: f"\033[{layer};2;{rgb[0]};{rgb[1]};{rgb[2]}m"
    for upper, lower in zip(pixels[::2], pixels[1::2]):
        lines.append("".join(" " if not top and not bottom else
                             f"{ink(38, top or bottom)}{ink(48, bottom) if top and bottom else ''}{'▀' if top else '▄'}{X}"
                             for top, bottom in zip(upper, lower)))
    if not active:
        lines[3] += "  z z"
    return lines


def trends(size, rows, t=0.0):
    """The panel beside the log: today's numbers, and at the bottom the night watchdog's AI."""
    if size < 40:
        return [""] * rows
    known, today = _now.get, _now.get("today") or "?"
    reply, slowest, waiting = known("reply"), known("slowest"), known("updates") or "?"
    facts = [("Visits", today), ("Updates", waiting),
             ("Web RAM", (known("memory") or "?").replace("iB", "")), ("Internet", "?" if reply is None else f"{reply} ms")]
    lines = [f"{B}{C}{name:<9}{X}{Y if name == 'Updates' and value not in ('0', '?') else ''}{value:<8}{X}" for name, value in facts]
    if len(lines) < rows:
        lines.append(f"{B}{C}Busy now{X} " + (", ".join(f"{name[:12]} {share:.0f}%" for name, share in known("busiest", [])) or "?"))
    if len(lines) < rows:
        lines.append(f"{B}{C}Slowest{X}  " + (f"{slowest[1]} {slowest[0]} ms" if slowest else "no page asked for in this minute"))
    packages, room = known("packages") or [], rows - len(lines) - 2  # a blank line and the heading
    if packages and room > 0:
        shown = packages if len(packages) <= room else packages[:room - 1]
        lines += ["", f"{B}{C}Waiting updates{X}", *(fit(f"  {name}  {version}", size).rstrip() for name, version in shown)]
        if len(shown) < len(packages):
            lines.append(f"  and {len(packages) - len(shown)} more")
    active, words = ai_status()
    badge = fit(f"{G}● AI ACTIVE{X}  {words}" if active else f"{R}● AI NOT ACTIVE{X}  {words}", size).rstrip()
    block = [badge, *mascot(t, active)]  # what happened and when is behind the History button
    if rows - len(lines) >= len(block):
        lines += [""] * (rows - len(lines) - len(block)) + block  # at the bottom
    elif rows > len(lines):
        lines.append(badge)
    return (lines + [""] * rows)[:rows]


def keep_noting(note, wait):
    import threading

    def again():
        while True:
            try:
                note()
            except (OSError, ValueError, subprocess.SubprocessError):
                pass  # tried again after the wait
            time.sleep(wait)

    threading.Thread(target=again, daemon=True).start()


def live(top, body, pause=0.1, fast=None):
    """A narrow screen: `body` is measured again every 10 seconds and `fast` below it every 2; the rows of `top` keep moving."""
    import threading

    signal.signal(signal.SIGINT, signal.SIG_IGN)  # Ctrl+C must not close the pinned column
    print("\033[2J\033[?25l", end="")
    frame = [["", " Checking..."], []]

    def refresh(part, measure, wait):  # in the background: checking docker and the CPU takes a second or two and must not freeze the top
        while True:
            try:
                frame[part] = measure()
            except Exception as error:  # a dead thread would leave old numbers on the screen for ever
                frame[part] = ["", f"{Y}The checks failed, so the state{X}", f"{Y}is unknown.{X}", f"{type(error).__name__}: {error}"]
            time.sleep(wait)

    threading.Thread(target=refresh, args=(0, body, 10), daemon=True).start()
    if fast:
        threading.Thread(target=refresh, args=(1, fast, 1), daemon=True).start()  # measuring itself takes the other second
    shown, start = None, time.monotonic()
    while True:
        lines = frame[0] + frame[1]
        size, rows = shutil.get_terminal_size()
        moving = [fit(line, size) for line in top(time.monotonic() - start)]
        if (lines, size, rows) != shown:  # new numbers or a new window size: draw the whole column once
            whole = (moving + [fit(line, size) for line in lines])[:rows]  # one row too many would scroll it
            print("\033[H" + "\n".join(line + "\033[K" for line in whole) + "\033[J", end="", flush=True)
            shown = lines, size, rows
        else:  # otherwise only the moving rows
            print("\033[H" + "\n".join(line + "\033[K" for line in moving[:rows]), end="", flush=True)
        time.sleep(pause)


def log_line(line):
    """One website log line in plain words. Visitors choose part of the text, so control characters never reach the terminal."""
    clean = lambda text: re.sub(r"[\x00-\x1f\x7f-\x9f]", "", ANSI.sub("", str(text)))
    try:
        entry = json.loads(line)
        when = datetime.fromisoformat(entry.pop("time")).astimezone().strftime("%H:%M:%S")
        if entry["msg"] == "request":
            status, ms = int(entry["status"]), int(entry["ms"])
            color, word = (R, "ERROR") if status >= 500 else (Y, "refused") if status >= 400 else (G, "ok")
            return f"{when}  {color}{word:<8}{X}{clean(entry['method']):<5} {clean(entry['route'])}  {Y if ms > 1000 else ''}{ms} ms{X}"
        level, text = clean(entry.pop("level", "")), clean(entry.pop("msg"))
        rest = clean(" ".join(f"{k}={v}" for k, v in entry.items()))
        return f"{when}  {R if level == 'error' else Y if level == 'warn' else ''}{level:<8}{text}{X}  {rest}"
    except (ValueError, KeyError, TypeError, AttributeError):  # not one of our lines
        return clean(line)


def logs():
    """The website log, followed for ever. Reconnects after a deploy."""
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    while True:
        try:
            with subprocess.Popen(["docker", "logs", "-f", "--tail", "30", SITE], stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT, text=True, errors="replace") as process:
                for line in process.stdout:
                    print(log_line(line.rstrip()))
        except OSError as error:
            print(f"{R}Cannot read the log: {error}{X}")
        time.sleep(5)


def stop_cause(end):
    """Why the PC went off, from the last minutes it wrote down."""
    if not re.search(r"systemd-shutdown|Journal stopped|The system will (reboot|power off|halt)", end):
        return f"{R}suddenly{X}, maybe a power cut"  # no time to write anything: a cut, a pulled plug or a held power button
    if "Power key pressed" in end:
        return "power button pressed"
    who = re.search(r"sudo\S*: +(\S+) : .*COMMAND=\S*(?:reboot|shutdown|poweroff|systemctl)", end)
    again = "The system will reboot" in end
    return ("restart" if again else "shut down") + " command" + (f" by {who[1]}" if who else "")


def restarts():
    """Every restart the PC still has a record of, newest last."""
    try:
        boots = json.loads(sh("journalctl", "--list-boots", "-o", "json", "--no-pager"))
    except ValueError:
        return [f"{Y}The records of this PC cannot be read.{X}"]
    lines = []
    for before, now in zip(boots, boots[1:]):
        off, on = before["last_entry"] / 1e6, now["first_entry"] / 1e6
        end = sh("journalctl", "-b", before["boot_id"], "--since", f"@{off - 300:.0f}", "-o", "short", "--no-pager")
        minutes = max(1, round((on - off) / 60))
        gap = f"{minutes} min" if minutes < 120 else f"{minutes // 60} hours" if minutes < 2880 else f"{minutes // 1440} days"
        lines.append(f"{C}{datetime.fromtimestamp(on):%d %b %H:%M}{X}  off {gap:<8} {stop_cause(end)}")
    return lines or ["No restart is on record."]


def dashboard(one_panel=False):
    """Friday pinned on the left, website log top right, menu bottom right (uses tmux). Shift+W leaves.

    one_panel: server picture, log and buttons on the left, status card on the right. In both the log is pane 1.
    If tmux fails, this just returns, so a login always ends at a usable shell.
    """
    cols, rows = shutil.get_terminal_size()
    one_panel = one_panel and cols >= 110 and rows >= 28  # the old split view still fits a slightly smaller window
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
    hint, menu_pane = " arrows + Enter = menu | wheel scrolls the log ", 2
    layout = [
        ["new-session", "-d", "-s", name, "-x", str(cols), "-y", str(rows), f"{me} live"],
        ["split-window", "-h", "-t", f"{name}:0.0", "-l", str(cols - PANE - 1), logs],
        ["split-window", "-v", "-t", f"{name}:0.1", "-l", str(min(20, rows - 8)), panel],
    ]
    if one_panel:
        here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "server.py")
        scene = shlex.quote(here if os.path.exists(here) else os.path.expanduser("~/fun/server.py"))
        button_rows, card_columns = -(-len(BUTTONS) // 4), CARD if cols >= 140 else NARROW
        free = rows - 3 - button_rows  # without three title lines; the picture gets three fifths, the log the rest
        log_rows = free - free * 3 // 5
        # the same sums for tmux, which knows the new size of the window
        picture = "#{e|/|:#{e|*|:#{e|-|:#{window_height},%d},3},5}" % (button_rows + 3)
        columns = "#{?#{e|>=|:#{window_width},140},%d,%d}" % (CARD, NARROW)
        beside = "#{?#{e|>=|:#{window_width},140},%d,1}" % TRENDS  # too narrow for both: the log gets the room
        menu_pane, history = 4, "#{e|/|:#{e|-|:#{window_height},%d},7}" % (button_rows + 3)
        sizes = [["run-shell", "-C", f"resize-pane -t {name}:0.5 -x {columns}"], ["run-shell", "-C", f"resize-pane -t {name}:0.0 -y {picture}"],
                 ["resize-pane", "-t", f"{name}:0.4", "-y", str(button_rows)], ["run-shell", "-C", f"resize-pane -t {name}:0.3 -x {beside}"],
                 ["run-shell", "-C", f"resize-pane -t {name}:0.2 -y {history}"]]
        layout = [
            # nice: the picture is the one busy program here and must never slow the website down
            ["new-session", "-d", "-s", name, "-x", str(cols), "-y", str(rows),
             f"while true; do FRIDAY_PANEL=1 nice -n 19 python3 {scene}; sleep 2; done"],
            ["set-option", "-t", name, "status", "off"],  # no green line at the bottom
            ["split-window", "-h", "-t", f"{name}:0.0", "-l", str(card_columns), f"nice -n 19 {me} card"],
            ["split-window", "-v", "-t", f"{name}:0.0", "-l", str(log_rows + button_rows + 1), f"{me} logs"],
            ["split-window", "-v", "-t", f"{name}:0.1", "-l", str(button_rows), panel.replace("FRIDAY_SHOWN=1", "FRIDAY_SHOWN=1 FRIDAY_PANEL=1")],
            ["split-window", "-h", "-t", f"{name}:0.1", "-l", str(TRENDS if cols >= 140 else 1), f"nice -n 19 {me} trends"],
            ["split-window", "-v", "-t", f"{name}:0.1", "-l", str(free // 7), f"{me} restarts; exec sleep infinity"],
            ["select-pane", "-t", f"{name}:0.4"],
            ["set-option", "-w", "-t", name, "pane-border-status", "top"],
            ["set-option", "-w", "-t", name, "pane-border-format", " #{pane_title} "],
            ["set-option", "-w", "-t", name, "pane-border-style", "fg=cyan"],
            ["set-option", "-w", "-t", name, "pane-active-border-style", "fg=cyan"],
            *(["select-pane", "-t", f"{name}:0.{i}", "-T", title] for i, title in
              enumerate(("SCHOOL SERVER", "WEBSITE LOG", "RESTARTS OF THE PC (scroll up for older)", "TODAY AND GRAPHS", "COMMANDS: click, or arrows + Enter. Yellow ones ask you first. Shift+W closes", "HOW IS IT GOING?"))),
            # a new window size: only the picture grows, and it can only measure its size when it starts
            ["set-hook", "-w", "-t", name, "window-resized",
             " ; ".join(shlex.join(step) for step in [*sizes, ["respawn-pane", "-k", "-t", f"{name}:0.0"]])],
            ["respawn-pane", "-k", "-t", f"{name}:0.0"],  # the first start measured the window before it was divided
        ]
    steps = [
        *layout,
        # Without this tmux cuts every colour down to 256: muddy greys and a dull rainbow. Windows Terminal shows them all.
        ["set-option", "-s", "terminal-features[90]", "xterm*:RGB"],
        # Only Shift+W leaves: drop every tmux shortcut and right-click menu (our private server only).
        ["set-option", "-g", "prefix", "None"],
        ["unbind-key", "-a", "-T", "prefix"],
        ["unbind-key", "-a", "-T", "root"],
        # In the menu pane the W is typed through (menu or password prompt); elsewhere it closes Friday.
        ["bind-key", "-n", "W", "if-shell", "-F", f"#{{==:#{{pane_index}},{menu_pane}}}", "send-keys W", "kill-session"],
        # No click binding, so typing always reaches the menu. The wheel scrolls the log side only.
        ["bind-key", "-n", "WheelUpPane", "if-shell", "-F", "-t", "=", "#{||:#{==:#{pane_index},1},#{&&:#{==:#{pane_index},2},#{==:%d,4}}}" % menu_pane, "copy-mode -e -t ="],
        ["set-option", "-t", name, "mouse", "on"],
        ["set-option", "-t", name, "status-left", hint],
        ["set-option", "-t", name, "status-left-length", "110"],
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


def check_panel():
    """Self-check of the one-panel parts that need neither docker nor tmux."""
    assert all(len(name) <= 16 for _, names in MEANINGS for name, _ in names)
    for rows in (6, 9, 15, 24):  # before anything is measured
        assert len(trends(TRENDS, rows)) == rows and all(width(line) <= TRENDS for line in trends(TRENDS, rows))
    listed = waiting_updates("Listing...\nlibssl3t64/noble-security 3.0.13-2 amd64 [upgradable from: 3.0.13-1]\nvim/noble-updates 2:9.1 amd64 [upgradable from: 2:9.0]\n")
    assert listed == [("libssl3t64", "3.0.13-2"), ("vim", "2:9.1")] and waiting_updates("Listing...\n") == []
    _now["packages"] = listed * 10
    for rows in (9, 12, 40):
        box = [ANSI.sub("", line) for line in trends(TRENDS, rows)]
        assert len(box) == rows and all(len(line) <= TRENDS for line in box) and ("libssl3t64" in "".join(box)) == (rows > 9), box
    assert "more" in "".join(trends(TRENDS, 12))
    del _now["packages"]
    global WATCHDOG
    import tempfile
    real_watchdog, WATCHDOG = WATCHDOG, tempfile.mkdtemp()
    try:
        assert ai_status() == (False, "watchdog not installed")
        with open(os.path.join(WATCHDOG, "state.json"), "w") as f:
            json.dump({"time": time.time(), "ai": {"model": "gemini-x"}, "paused": ""}, f)
        assert ai_status() == (True, "gemini-x")
        box = [ANSI.sub("", line) for line in trends(TRENDS, 20, 1.0)]
        art = [ANSI.sub("", line) for line in mascot(1.0, True)]
        assert "AI ACTIVE  gemini-x" in "\n".join(box) and box[-len(art):] == art and len(box) == 20 and all(len(line) <= TRENDS for line in box), box
        assert mascot(0, True) != mascot(0.5, True), "it must move"
        assert {len(row) for row in CUP} == {24} and set("".join(CUP)) <= {".", *PAINT} and len(CUP) % 2 == 0
        assert all(r == g == b for row in mascot_pixels(0, False) for r, g, b in filter(None, row)), "asleep it is grey"
    finally:
        shutil.rmtree(WATCHDOG)
        WATCHDOG = real_watchdog
    good = {"ms": 40, "outside": True, "database": True, "redis": {"db0": "keys=4,expires=1", "keyspace_hits": "3", "keyspace_misses": "1"}, "parts": (3, 3), "signed_in": [("student", 2)],
            "active": [], "cpu": 5, "ram": 20, "disk": 30, "temp": 45, "ram_gb": "13.9/15.0 GB", "disk_gb": "873/913 GB"}
    nothing = {**dict.fromkeys(good), "disk": 99}
    broken = {**good, "ms": None, "database": False, "outside": False, "redis": {}, "parts": (1, 3), "temp": 95, "ram": 95}
    for size in (CARD, NARROW):
        text = {name: "\n".join(ANSI.sub("", line) for line in card(f, size)) for name, f in (("good", good), ("nothing", nothing), ("broken", broken))}
        assert "Everything is working" in text["good"] and not advice(good) and "4 items" in text["good"] and "75% (3 hit, 1 miss)" in text["good"]
        assert len(re.findall(r"(?:From outside|Database|All parts|Redis|Signed in|Using now)\s+unknown", text["nothing"])) == 6, text["nothing"]
        assert "Something is wrong" in text["broken"] and "Press 13" in text["broken"] and not re.search("(?i)backup", "".join(text.values()))
        assert all(len(line) <= size for t in text.values() for line in t.splitlines()), "a card line is too wide"
        assert all(len(rtx(t / 3, size)) == round(size * 0.215) and all(width(row) == size for row in rtx(t / 3, size)) for t in range(32)), "RTX size"
    shut = "\n".join(ANSI.sub("", line) for line in card({**good, "closed": True}, NARROW))
    assert "closed to visitors" in shut and "Press 17" in shut and "people can open" not in shut
    import tempfile
    global HARDWARE
    real, folder = HARDWARE, tempfile.mkdtemp()
    HARDWARE = os.path.join(folder, "sensors")
    try:
        assert hardware() == {}, "no readings yet"
        with open(HARDWARE, "w") as f:
            f.write("Fan 1            | 11.76 percent     | ok\nFan 2            | 29 percent        | cr\n01-Inlet Ambient | 22 degrees C      | ok\nPower Meter      | 40 Watts          | ok\n"
                    "SMART overall-health self-assessment test result: PASSED\n194 Temperature_Celsius     0x0022   031   040   000    Old_age   Always       -       31 (Min/Max 20/40)\n")
        assert hardware() == {"fans": [(11.76, "percent"), (29.0, "percent")], "fan_bad": True, "watts": 40.0, "air": 22.0, "disk_temp": 31, "disk_ok": True}, hardware()
        assert platform.system() != "Linux" or "Fans     12% 29%, uses 40 W, air 22°C" in [ANSI.sub("", line).rstrip() for line in gauges()]
        os.utime(HARDWARE, (0, 0))
        assert hardware() == {}, "old readings must not be shown"
    finally:
        shutil.rmtree(folder)
        HARDWARE = real
    assert advice({**good, "hardware": {"disk_ok": False}})[0][0] and len(advice({**good, "hardware": {"fan_bad": True}})) == 1
    assert "suddenly" in stop_cause("kernel: [UFW BLOCK] IN=eno2") and stop_cause("Power key pressed short.\nJournal stopped") == "power button pressed"
    assert stop_cause("The system will reboot now!\nJournal stopped") == "restart command" and stop_cause("The system will power off now!") == "shut down command"
    assert stop_cause("Dec 30 pc sudo[9]: ravi : TTY=pts/1 ; COMMAND=/usr/sbin/shutdown -r now\nThe system will reboot now!") == "restart command by ravi"
    assert len(BUTTONS) == len(MENU) and len(grid(0, 81)) == 5 and all(width(row) <= 81 for row in grid(5, 81))
    assert move("2", *move("1", 0, "")) == (11, "12") and move("9", *move("1", 0, "")) == (18, "19") and move("9", *move("2", 0, "")) == (8, "9") and move("\033[A", 0, "")[0] == 0
    assert "\x1b" not in log_line('{"time":"2026-12-31T07:38:46Z","level":"warn","msg":"waf","path":"\\u001b]0;x"}').replace(Y, "").replace(X, "")
    assert "ok" in log_line('{"time":"2026-12-31T07:38:46Z","msg":"request","method":"GET","route":"/a","status":200,"ms":5}')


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


def move(key, selected, typed):
    """Where a key takes the selection in the four-column button grid: (selected, digits typed so far)."""
    step = {"\033[A": -4, "\033[B": 4, "\033[C": 1, "\033[D": -1}.get(key, 0)
    if step and 0 <= selected + step < len(BUTTONS):
        selected += step
    if not key.isdigit():
        return selected, ""
    typed = next((d for d in (typed + key, key) if d.isascii() and 1 <= int(d) <= len(BUTTONS)), "")  # 1 then 2 is button 12
    return int(typed) - 1 if typed else selected, typed


def grid(selected, columns):
    """The commands as rows of four small buttons."""
    size = columns // 4
    cells = [f"{chr(27)}[7m{fit(f' {i + 1:>2} {label}', size - 1)}{X} " if i == selected else
             f"{chr(27)}[48;5;236m{Y if i + 1 in ASKS else C} {i + 1:>2} {chr(27)}[97m{fit(label, size - 5)}{X} "
             for i, label in enumerate(BUTTONS)]
    return ["".join(cells[i:i + 4]) for i in range(0, len(cells), 4)]


def choose_button():
    """The menu of the one-panel view: click a button, or pick it with arrows or its number and press Enter."""
    import select
    import termios  # Linux only
    import tty

    old = termios.tcgetattr(sys.stdin.fileno())
    tty.setcbreak(sys.stdin.fileno())
    selected, typed = 0, ""
    print("\033[2J\033[?25l\033[?1000h\033[?1006h", end="")  # no cursor, report clicks
    try:
        while True:
            rows = grid(selected, shutil.get_terminal_size().columns)
            print("\033[H" + "\n".join(line + "\033[K" for line in rows) + "\033[J", end="", flush=True)
            if not select.select([sys.stdin], [], [], 1)[0]:
                continue  # drawn again every second, so a new window size shows
            key = os.read(sys.stdin.fileno(), 32).decode(errors="ignore")  # not read_key(): that drops what already arrived
            click = re.match(r"\033\[<0;(\d+);(\d+)M", key)
            if click:
                column, row = (int(click[1]) - 1) // (shutil.get_terminal_size().columns // 4), int(click[2]) - 1
                if column < 4 and row * 4 + column < len(BUTTONS):
                    return row * 4 + column
            elif key in ("\r", "\n"):
                return selected
            elif key in ("W", ""):
                return None
            elif key in ("\t", " ", "t", "\033"):  # these belong to the server picture
                tmux_send("send-keys", "-t", f"{os.environ['FRIDAY_SESSION']}:0.0", {"\t": "Tab", " ": "Space", "\033": "Escape"}.get(key, key))
            else:
                selected, typed = move(key, selected, typed)
    finally:
        termios.tcsetattr(sys.stdin.fileno(), termios.TCSADRAIN, old)
        print("\033[?1006l\033[?1000l\033[?25h", end="", flush=True)


def tmux_send(*command):
    subprocess.run(["tmux", "-L", "friday", *command], capture_output=True)


def full_window():
    """One-panel view only: give the command the whole window, or give it back. The button strip is too low for any output."""
    if os.environ.get("FRIDAY_PANEL"):
        tmux_send("resize-pane", "-Z", "-t", f"{os.environ['FRIDAY_SESSION']}:0.4")
        time.sleep(0.3)  # tmux tells the program about its new size a moment later
        print("\033[2J\033[H", end="")


def menu():
    """Stays until Shift+W. Ctrl+C and Ctrl+D only come back to the menu."""
    signal.signal(signal.SIGTSTP, signal.SIG_IGN)  # Ctrl+Z
    signal.signal(signal.SIGQUIT, signal.SIG_IGN)  # Ctrl+\
    while True:
        try:
            selected = choose_button() if os.environ.get("FRIDAY_PANEL") else choose()
            if selected is None:
                break
            full_window()
            try:
                print(f"{B}{C}{MENU[selected][0]}{X}\n" if os.environ.get("FRIDAY_PANEL") else "")
                try:
                    MENU[selected][1]()
                except KeyboardInterrupt:
                    print()
                except OSError as error:
                    print(f"{R}Could not run that: {error}{X}")
                if input(f"\n{C}Press Enter to go back to the menu{X}") == "W":
                    break
                print("\033[2J\033[H", end="")
            finally:
                full_window()
        except (KeyboardInterrupt, EOFError):
            print()
    session = os.environ.get("FRIDAY_SESSION")
    if session:  # inside the split view: close all three sides
        tmux_send("kill-session", "-t", session)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    args = sys.argv[1:]
    if args == ["install"]:
        install()
        sys.exit()
    if args == ["lock"]:
        lock()
        sys.exit()
    if args == ["sensors"]:
        sensors()
        sys.exit()
    if args[:1] == ["power"] and len(args) > 1:
        power(args[1], args[2:])
    if args == ["live"]:
        live(lambda t: hud(t, os.getloadavg()[0] / (os.cpu_count() or 1)), lambda: compact()[len(ROBOT):])
    if args == ["card"]:
        live(lambda t: rtx(t, shutil.get_terminal_size().columns), lambda: card(facts(), shutil.get_terminal_size().columns), 0.15,
             lambda: gauges(shutil.get_terminal_size().columns))
    if args == ["trends"]:
        for note, wait in ((note_speeds, 1), (note_requests, 5), (note_internet, 10), (note_today, 30)):
            keep_noting(note, wait)
        live(lambda t: trends(*shutil.get_terminal_size(), t), list, 0.5)
    if args == ["restarts"]:
        print("\n".join(restarts()), end="" if os.environ.get("TMUX") else "\n", flush=True)
        sys.exit()
    if args == ["logs"]:
        logs()
    if args == ["menu"]:
        if not os.environ.get("FRIDAY_SHOWN"):
            door()
        menu()
        sys.exit()
    if sys.stdin.isatty() and not os.environ.get("FRIDAY_SHOWN") and (args in ([], ["dash"], ["panel"], ["old"]) or args[0].isdigit()):
        door()
    if args in (["dash"], ["panel"], ["old"]) or (not args and sys.stdin.isatty() and sys.stdout.isatty()):
        if os.environ.get("FRIDAY_SHOWN"):  # already inside the split view
            menu()
        else:
            dashboard(one_panel=args != ["old"])
        sys.exit()
    if args and args[0].isdigit():
        action = MENU[int(args[0]) - 1][1]
        if action:
            action()
        sys.exit()
    if "--check" in args:
        check_panel()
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
