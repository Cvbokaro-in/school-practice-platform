"""server: a living picture of the school server. Every glowing dot in LIVE mode is a real request from the website log.
Keys: Tab/1-6 pick a part, Esc close, arrows turn, space stop turning, t guided tour, ? help, q quit."""
from math import sin, cos, pi, hypot, atan2, asin
from array import array
from collections import deque
import glob, json, multiprocessing, os, platform, random, re, select, shutil, signal, subprocess, sys, threading, time
def rd(p):
    try: return open(p).read()
    except (OSError, ValueError): return ''
def snap():
    cp = []; rx = tx = 0; pr = {}
    for l in rd('/proc/stat').splitlines():
        if l.startswith('cpu'): v = [int(x) for x in l.split()[1:9]]; cp.append((sum(v), v[3]+v[4]))
    for l in rd('/proc/net/dev').splitlines()[2:]:
        n, v = l.split(':', 1); v = v.split()
        if n.strip().startswith(('en', 'eth', 'wl')): rx += int(v[0]); tx += int(v[8])
    for f in glob.glob('/proc/[0-9]*/stat'):
        s = rd(f)
        if ')' in s: v = s[s.rindex(')')+2:].split(); pr[f] = (s[s.index('(')+1:s.rindex(')')], int(v[11])+int(v[12]))
    return time.time(), cp or [(1, 1)]*2, rx, tx, pr
def rate(v): return f'{v/1e6:.1f} MB/s' if v > 1e6 else f'{v/1e3:.0f} KB/s'
def spark(h, top=None): m = top or max(max(h), 1); return ''.join('▁▂▃▄▅▆▇█'[min(7, int(v/m*7.99))] for v in h)
def meter(f): n = round(max(0, min(1, f))*14); return '█'*n+'░'*(14-n)
old = snap(); U = max(1, min(8, len(old[1])-1)); use = [0]*U; show = [0]*U; stat = ''; left = []; right = []; hc = [0]*20; hi = [0]*20; ho = [0]*20; hr = [0]*20; sm = {}
CY, WH, GY, PK, GR, BL, YE, VI = '159;236;255', '240;244;255', '176;182;198', '255;140;225', '130;245;160', '110;205;255', '255;214;110', '178;178;255'
def live():
    global old, use, stat, left, right
    n = snap(); d = max(.05, n[0]-old[0]); u = [max(0, min(1, 1-(b[1]-a[1])/(b[0]-a[0]))) if b[0] > a[0] else 0 for a, b in zip(old[1], n[1])]
    c = u[1:] or u; use = [sum(g)/len(g) if g else 0 for g in (c[i::U] for i in range(U))]
    m = {l.split(':')[0]: int(l.split()[1])/2**20 for l in rd('/proc/meminfo').splitlines() if l.startswith(('MemTotal', 'MemAvail'))}
    tot = m.get('MemTotal', 1); us = tot-m.get('MemAvailable', tot); dk = shutil.disk_usage('/'); up = int(float((rd('/proc/uptime') or '0').split()[0])); i, o = (n[2]-old[2])/d, (n[3]-old[3])/d
    con = sum(l.split()[3] == '01' for f in ('/proc/net/tcp', '/proc/net/tcp6') for l in rd(f).splitlines()[1:]); tp = [int(x) for x in map(rd, glob.glob('/sys/class/thermal/thermal_zone*/temp')) if x.strip().isdigit()]
    now = time.time(); last = [r for r in list(reqs) if r[0] > now-60]; ms = sorted(r[2] for r in last)
    sm.update(rps=sum(r[0] > now-5 for r in last)/5, n=len(last), avg=sum(ms)/len(ms) if ms else None, p95=ms[(len(ms)*95+99)//100-1] if ms else None,
              err=sum(r[1] >= 500 for r in last), blk=sum(w[0] > now-60 for w in list(waf)), con=con, i=i, o=o)
    for h, v in ((hc, u[0]), (hi, i), (ho, o), (hr, sm['rps'])): h.append(v); h.pop(0)
    stat = f'CPU {u[0]:.0%}   RAM {us/tot:.0%}   in {rate(i)}   out {rate(o)}   {con} open connections'
    left = [(platform.node(), PK), (f'up {up//86400}d {up//3600%24}h {up//60%60}m  load {(rd("/proc/loadavg") or "0").split()[0]}'+(f'  {max(tp)//1000} C' if tp else ''), GY), ('', ''),
        (f'CPU  {spark(hc, 1)} {u[0]:.0%}', GR), (f'IN   {spark(hi)} {rate(i)}', BL), (f'OUT  {spark(ho)} {rate(o)}', PK), (f'REQ  {spark(hr)} {sm["rps"]:.1f}/s', CY),(f'RAM  {meter(us/tot)} {us:.1f}/{tot:.0f} GB', YE), (f'DISK {meter(dk.used/dk.total)} {dk.used/2**30:.0f}/{dk.total/2**30:.0f} GB', VI)]
    g = {}; hz = os.sysconf('SC_CLK_TCK')
    for f, (nm, v) in n[4].items():
        if f in old[4]: g[nm] = g.get(nm, 0)+max(0, v-old[4][f][1])
    right = [('BUSIEST PROGRAMS', CY)]+[(f'{nm[:15]:<15} {v/hz/d*100:5.1f}%', GY) for nm, v in sorted(g.items(), key=lambda q: -q[1])[:5]]+[('', ''), (f'{len(n[4])} processes', GY)]; old = n
SITE, REDIS = 'boardprep-server-1', 'boardprep-redis-1'
ev = deque(maxlen=400); reqs = deque(maxlen=20000); waf = deque(maxlen=500)  # events to draw; last minute of requests; firewall blocks
info = {'health': {}, 'redis': {}, 'db': {}, 'home': '?', 'cache': (0, 0), 'last': None, 'seen': 0}
def sh(*c):
    try: return subprocess.run(c, capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError): return ''
def tail():
    """Follow the website log: each request and each firewall block becomes a dot. Reconnects after a deploy."""
    while True:
        try:
            p = subprocess.Popen(['docker', 'logs', '-f', '--since', '1s', SITE], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
            info['proc'] = p
            for l in p.stdout:
                if '"msg":"request"' in l:
                    s, m, r = (re.search(f'"{k}":"?([^",}}]*)', l) for k in ('status', 'ms', 'route'))
                    s = int(s[1]) if s and s[1].isdigit() else 200; m = int(m[1]) if m and m[1].isdigit() else 0
                    reqs.append((time.time(), s, m)); ev.append(('req', s, m)); info['last'] = (r[1] if r else '?', s, m); info['seen'] = time.time()
                elif '"msg":"waf"' in l:
                    try: j = json.loads(l[l.index('{'):])
                    except ValueError: j = {}
                    waf.append((time.time(), j.get('rule', '?'), j.get('ip', '?'), j.get('path', '?'))); ev.append(('waf',))
        except OSError: pass
        time.sleep(5)
def poll():
    """Every 2 s: which containers are up, Redis cache hits and misses, database load and who is signed in."""
    prev = None
    while True:
        t0 = time.time(); found = [l.split('\t') for l in sh('docker', 'ps', '-a', '--format', '{{.Names}}\t{{.State}}\t{{.Status}}').splitlines() if l.count('\t') == 2]
        def ok(m):
            mine = [c for c in found if m in c[0]]
            return None if not mine else all(c[1] == 'running' and 'unhealthy' not in c[2] for c in mine)
        info['health'] = {'SERVER': ok(SITE), 'CACHE': ok(REDIS), 'DATABASE': ok('supabase_db'), 'NETWORK': ok('cloudflared')}
        r = dict(l.split(':', 1) for l in sh('docker', 'exec', REDIS, 'redis-cli', 'info').splitlines() if ':' in l); info['redis'] = r
        try: hm = (t0, int(r['keyspace_hits']), int(r['keyspace_misses']))
        except (KeyError, ValueError): hm = None
        if hm and prev:
            d = max(.5, hm[0]-prev[0]); dh, dm = max(0, hm[1]-prev[1]), max(0, hm[2]-prev[2]); info['cache'] = (dh/d, dm/d)
            ev.extend([('hit',)]*min(dh, 8)+[('miss',)]*min(dm, 8))  # shortcut: at most 8 of each drawn per poll; the numbers count all
        prev = hm
        info['home'] = sh('docker', 'exec', REDIS, 'redis-cli', 'zcount', 'bp:presence', str(int(time.time()*1000)-120000), '+inf') or '?'
        db = next((c[0] for c in found if c[0].startswith('supabase_db')), '')
        q = ("select (select count(*) from pg_stat_activity where state='active'), (select count(*) from pg_stat_activity), pg_size_pretty(pg_database_size(current_database())), "
             # everyone whose browser reported activity in the last 2 minutes, by role: 'student:10,teacher:1'
             "(select string_agg(r||':'||n, ',') from (select coalesce(p.role, 'student') r, count(distinct a.student_id) n from activity_log a "
             "left join profiles p on p.id = a.student_id where a.updated_at > now() - interval '2 minutes' group by 1) x), "
             # everyone signed in: logins refresh their token every hour, so a session touched in the last 65 minutes is still signed in
             "(select string_agg(r||':'||n, ',') from (select coalesce(p.role, 'student') r, count(distinct s.user_id) n from auth.sessions s "
             "left join public.profiles p on p.id = s.user_id where coalesce(s.refreshed_at, s.updated_at, s.created_at) > now() - interval '65 minutes' "
             "and (s.not_after is null or s.not_after > now()) group by 1) y)")
        out = sh('docker', 'exec', db, 'psql', '-U', 'postgres', '-tAc', q).split('|') if db else []
        info['db'] = dict(zip(('active', 'conns', 'size', 'roles', 'signed'), out)) if len(out) == 5 else {}
        for key, total in (('roles', 'online'), ('signed', 'in')):  # 'admin:1,student:2' -> {'admin': 1, 'student': 2} and its total
            if info['db']:
                roles = {k: int(v) for k, v in (x.split(':') for x in info['db'][key].split(',') if x.count(':') == 1 and x.split(':')[1].isdigit())}
                info['db'].update({key: roles, total: sum(roles.values())})
        time.sleep(max(.2, 2-(time.time()-t0)))
NAMES = ['STUDENTS', 'NETWORK', 'FIREWALL', 'SERVER', 'CACHE', 'DATABASE']
def panel(sel, helpon):
    if helpon:
        return [('KEYS', CY)]+[(l, GY) for l in ('Tab / 1-6   pick a part', 'Esc         close this panel', 'arrows      turn the camera', 'space       stop / start turning',
                                                  't           guided tour / live', 'q           quit', '', 'In LIVE mode every dot is a', 'real request from the website.', 'Red = error or blocked,', 'gold = slow (over 1 s).')]
    h, r, d = info['health'], info['redis'], info['db']; n = NAMES[sel]
    state = lambda k: 'not found' if h.get(k) is None else 'running' if h[k] else 'DOWN'
    num = lambda v, u='': '-' if v is None else f'{v:.0f}{u}'
    hits, miss = info['cache']; w = waf[-1] if waf else None
    rows = {
        'STUDENTS': [f'signed in        {d.get("in", "?")}']+[f'  {r+"s":<15}{n}' for r, n in sorted(d.get('signed', {}).items())]+[f'active now       {d.get("online", "?")}', f'on home page     {info["home"]}', f'requests / s     {sm.get("rps", 0):.1f}', f'last minute      {sm.get("n", 0)} requests', '', 'A screen flashes when its', 'page arrives.'],
        'NETWORK': [f'in               {rate(sm.get("i", 0))}', f'out              {rate(sm.get("o", 0))}', f'open connections {sm.get("con", "?")}', f'tunnel           {state("NETWORK")}'],
        'FIREWALL': [f'blocked / minute {sm.get("blk", 0)}', f'blocked so far   {len(waf)}', f'last rule        {w[1] if w else "-"}', f'last path        {(w[3] if w else "-")[:16]}', f'from             {w[2] if w else "-"}'],
        'SERVER': [f'website          {state("SERVER")}', f'requests / s     {sm.get("rps", 0):.1f}', f'average reply    {num(sm.get("avg"), " ms")}', f'p95 reply        {num(sm.get("p95"), " ms")}',
                   f'errors / minute  {sm.get("err", 0)}', f'cores  {spark([v*100 for v in show], 100)}'],
        'CACHE': [f'redis            {state("CACHE")}', f'hits / s         {hits:.1f}', f'misses / s       {miss:.1f}', f'hit rate         {num(100*hits/(hits+miss) if hits+miss else None, "%")}',
                  f'memory           {r.get("used_memory_human", "?")}', f'ops / s          {r.get("instantaneous_ops_per_sec", "?")}'],
        'DATABASE': [f'database         {state("DATABASE")}', f'busy queries     {d.get("active", "?")}', f'connections      {d.get("conns", "?")}', f'size             {d.get("size", "?")}', f'signed in        {d.get("in", "?")}'],
    }[n]
    return [(f'{n}  {sel+1}/6', CY)]+[(l, '255;110;110' if 'DOWN' in l else GY) for l in rows]+[('', ''), ('Tab next   Esc close', GY)]
PANEL = 'FRIDAY_PANEL' in os.environ; W, H = shutil.get_terminal_size(); P = (H-1 if PANEL else H-4)*2; V = 2 if W*H < 9000 else 1; GW, GH = 2*W, P*V; S = min(W/14.8, P/7.6); SX, SY = 2*S, V*S; st, ct = sin(.5), cos(.5); cy = P*.77*V; big = W >= 100 and H >= 28 and not PANEL; gap = .39/S
F = {}; keys = {}
def kid(n, c): return keys.setdefault((n, c), len(keys))
def add(n, x, y, z, c): F.setdefault(n, []).append((x, y, z, kid(n, c)))
def rng(a, b): n = max(1, int((b-a)/gap)); return [a+(b-a)*i/n for i in range(n+1)]
def box(x0, x1, y0, y1, z0, z1, col, front=None, up=None, side=None):
    fn = lambda k: k if callable(k) else (lambda *a: k)
    A, T, R = fn(front or col), fn(up or col), fn(side or col)
    def sh(c, v): return c if type(c[0]) is str else tuple(int(q*(.78+.3*round(v*8)/8)) for q in c)
    for x in rng(x0, x1):
        u = (x-x0)/(x1-x0)
        for y in rng(y0, y1): v = (y-y0)/(y1-y0); add((0,0,1), x, y, z1, sh(A(u, v), v))
        for z in rng(z0, z1): add((0,1,0), x, y1, z, T(u, (z-z0)/(z1-z0)))
    for z in rng(z0, z1):
        u = (z-z0)/(z1-z0)
        for y in rng(y0, y1): v = (y-y0)/(y1-y0); c = sh(R(u, v), v); add((-1,0,0), x0, y, z, c); add((1,0,0), x1, y, z, c)
LZ = (-2.1, 0, 2.1)
def keyb(u, v):
    if .12 < v < .7 and .06 < u < .94: return (74,82,108) if u*13 % 1 > .22 and (v-.12)/.58*5 % 1 > .25 else (150,156,174)
    return (118,124,144) if .76 < v < .97 and .34 < u < .66 else (172,178,194)
for i, z in enumerate(LZ):
    box(-6.7, -5, 0, .1, z-.1, z+.95, (140,146,164), up=keyb)
    box(-6.7, -5, .1, 1.25, z-.2, z-.1, (62,66,84), lambda u, v, i=i: ('scr', i, int((u-.04)/.92*44), int((v-.06)/.88*28)) if .04 < u < .96 and .06 < v < .94 else (26,28,38))
box(-3.1, -1.7, 0, .42, -.4, .5, (74,80,106), lambda u, v: ('net', int(u*9)) if .38 < v < .66 and .25 < u*9 % 1 < .75 else (74,80,106), lambda u, v: (48,53,74) if u*14 % 1 > .5 and .2 < v < .8 else (86,92,118))
for x in (-2.95, -2.4, -1.85): box(x-.05, x+.05, .42, 1.4, -.3, -.2, (56,60,80)); box(x-.07, x+.07, 1.4, 1.52, -.32, -.18, (255,96,96))
box(-.95, -.8, 0, 1.9, .3, 2.3, (128,66,44), side=lambda u, v: ('wall', int(u*6+(int(v*8) % 2)*.5), int(v*8)) if v*8 % 1 > .13 and (u*6+(int(v*8) % 2)*.5) % 1 > .08 else (58,30,28))
def rack(u, v):
    if not .05 < u < .95 or not .025 < v < .975: return (70,77,102) if .02 < u < .98 else (92,100,130)
    k = (v-.025)/.95*U; r = k % 1; k = U-1-min(U-1, int(k)); w = (u-.05)/.9
    if r < .07: return (8,9,15)
    if .12 < r < .34 and .05 < w < .95: q = (w-.05)/.9*10; return ('led', k, 4+int(q)) if .1 < q % 1 < .24 and .18 < r < .28 else (62,68,90) if q % 1 < .86 else (20,22,32)
    if .45 < r < .8 and .34 < w < .95: q = (w-.34)/.61; return ('bar', k, int(q*28)) if q*28 % 1 > .18 else (18,20,30)
    if .45 < r < .8 and .06 < w < .28: q = (w-.06)/.22*4; return ('led', k, int(q)) if q % 1 < .72 else (22,24,34)
    return (36,40,54)
box(.3, 2.3, 0, 3.9, -.8, .8, (50,55,74), rack, lambda u, v: ('fan', round((u*2 % 1-.5)*24), round((v-.5)*24)) if hypot(u*2 % 1-.5, v-.5) < .42 else (96,104,134) if hypot(u*2 % 1-.5, v-.5) < .46 else (58,64,84), lambda u, v: (22,25,35) if v*30 % 1 > .5 and .12 < u < .88 else (54,59,80))
mem = lambda u, v: ('mem', int(u*4), int(v*4)) if u*4 % 1 > .16 and v*4 % 1 > .16 else (84,30,34)
box(3.3, 4.1, 0, .8, 1.5, 2.3, (120,44,44), mem, mem, mem)
nc = int(2*pi*SX*1.25)
for k in range(3):
    y0 = .1+k*.68
    for i in range(nc):
        a = 2*pi*i/nc; q = round(a*20/pi)/20*pi; n = (round(cos(q), 3), 0, round(sin(q), 3))
        for y in rng(y0, y0+.56): add(n, 5.3+cos(a), y, -.5+sin(a), ('db', k, int((y-y0)/.561*10), int(a*20/pi)))
    for r in rng(.03, 1):
        for i in range(int(2*pi*r*SX*1.25)+1): a = i/(r*SX*1.25); add((0,1,0), 5.3+r*cos(a), y0+.56, -.5+r*sin(a), ('top', k, int(r*12)))
def path(z): return [(-4.9, z+.4), (-3.9, z+.4), (-3.9, .1), (-2.4, .1), (-2.4, 1.3), (1.3, 1.3), (1.3, .9)]
DBP = [(2.4, -.4), (4.2, -.4)]; CAP = [(1.9, .9), (1.9, 1.9), (3.2, 1.9)]
def at(p, f):
    L = [hypot(b[0]-a[0], b[1]-a[1]) for a, b in zip(p, p[1:])]; d = max(0, min(1, f))*sum(L)
    for a, b, l in zip(p, p[1:], L):
        if d <= l or b is p[-1]: k = min(1, d/l); return a[0]+(b[0]-a[0])*k, a[1]+(b[1]-a[1])*k
        d -= l
wfs = [next(i/300 for i in range(301) if at(p, i/300)[1] > 1.2 and at(p, i/300)[0] > -1.35) for p in map(path, LZ)]; tr = []
for _ in range(26):
    x, z = random.uniform(-7.5, 7.5), random.uniform(-3, 3); p = [(x, z)]
    for i in range(4): x, z = (x+random.uniform(-2, 2), z) if i % 2 else (x, max(-3, min(3, z+random.uniform(-1.5, 1.5)))); p.append((x, z))
    tr.append(([at(p, i/90) for i in range(91)], random.uniform(.25, .6), random.random(), random.choice(((0,210,255), (200,100,255), (0,240,160)))))
R0 = 25; TW, TH = int(18*R0), int(7.6*R0); BG = (15,17,40); tex = []
SHD = [(-6.7, -5, z-.2, z+.95) for z in LZ]+[(-3.1, -1.7, -.4, .5), (-.95, -.8, .3, 2.3), (.3, 2.3, -.8, .8), (3.3, 4.1, 1.5, 2.3), (4.4, 6.2, -1.4, .4)]
LIT = [(1.3, 1, (30,110,170), 2.2), (5.3, -.3, (120,50,170), 2.2), (3.7, 2, (150,50,40), 1.2), (-2.4, .3, (20,90,110), 1.5), (-5.8, .6, (40,70,150), 2.6)]
for j in range(TH):
    z = (j+.5)/R0-3.8
    for i in range(TW):
        x = (i+.5)/R0-9; c = [24, 28, 58]
        for lx, lz, lc, r in LIT:
            g = max(0, 1-((x-lx)**2+((z-lz)*1.2)**2)/(r*r))
            if g: c = [a+b*g*g*.55 for a, b in zip(c, lc)]
        if min((x+100) % 1, (z+100) % 1) < .045: c = [a*1.25+b for a, b in zip(c, (10,13,26))]
        s = 1
        for x0, x1, z0, z1 in SHD: s = min(s, .35+hypot(max(x0+.1-x, 0, x-x1-.35), max(z0-z, 0, z-z1-.3))*1.5)
        e = max(0, min(1, (3.8-abs(z))/.9, (9-abs(x))/1.6)); tex.append([BG[q]+(c[q]*s-BG[q])*e for q in range(3)])
def ink(x, z, c, r, k=1):
    for j in range(int((z-r+3.8)*R0), int((z+r+3.8)*R0)+1):
        for i in range(int((x-r+9)*R0), int((x+r+9)*R0)+1):
            if 0 <= i < TW and 0 <= j < TH and (i+.5-(x+9)*R0)**2+(j+.5-(z+3.8)*R0)**2 <= (r*R0)**2+.3: o = tex[j*TW+i]; tex[j*TW+i] = [a+(b-a)*k for a, b in zip(o, c)]
for q, *_ in tr:
    for x, z in q: ink(x, z, (46,66,118), .02, .7)
    for x, z in (q[0], q[-1]): ink(x, z, (80,120,190), .07)
for w, c in ((.17, (18,24,50)), (.12, (52,74,132)), (.04, (120,160,240))):
    for p in [path(z) for z in LZ]+[DBP, CAP]:
        for i in range(321): ink(*at(p, i/320), c, w)
tex = [tuple(int(v) for v in c) for c in tex]; stars = [(random.randrange(GW), random.randrange(max(1, GH//2//V))*V, kid(0, ('star', random.randrange(9)))) for _ in range(W*P//110)]; stars = [q for q in stars if not big or q[1] > 20*V or 90 < q[0] < GW-54]
NV = 41 if V == 2 else 27; AN = [-.5+.4*i/(NV-1) for i in range(NV)]
def view(n):
    ca, sa = cos(AN[n]), sin(AN[n]); I = []; Z = array('f', [-99])*(GW*GH); OX = GW/2+.4*SX
    for Y in range(GH):
        k = min(1, Y/GH/.5); sky = (int(6+9*k), int(7+10*k), int(20+20*k)); v = (Y+.5-cy)/(st*SY)
        if abs(v) > 7: I += [sky]*GW; continue
        for X in range(GW):
            u = (X+.5-OX)/SX; x = u*ca-v*sa; z = u*sa+v*ca
            if abs(z) < 3.8 and abs(x) < 9: I.append(tex[min(TH-1, int((z+3.8)*R0))*TW+min(TW-1, int((x+9)*R0))]); Z[Y*GW+X] = v*ct
            else: I.append(sky)
    for x, y, i in stars:
        for p in (y*GW+x, (y+V-1)*GW+x):
            if p < len(I) and Z[p] < -90: I[p] = i
    for (nx, ny, nz), L in F.items():
        if (nz*ca-nx*sa)*ct+ny*st <= 0: continue
        for x, y, z, i in L:
            v = z*ca-x*sa; q = v*ct+y*st; X = int(OX+(x*ca+z*sa)*SX); Y = int(cy+(v*st-y*ct)*SY); p = Y*GW+X
            if 0 <= X < GW and 0 <= Y < GH and q > Z[p]: Z[p] = q; I[p] = i
    return I, Z
BLUE, PINK, GOLD, GREEN, RED = (60,190,255), (255,90,200), (255,200,70), (90,255,140), (255,110,90)
def color(n, c, ca, sa, t):
    m = c[0]; l = 1
    if type(m) is not str or m in ('db', 'top', 'wall', 'mem'): nx, ny, nz = n; l = .36+.52*max(0, nz*ca-nx*sa)+.5*ny+.16*max(0, nx*ca+nz*sa)
    if type(m) is not str: pass
    elif m == 'scr':
        _, i, u, v = c; h = hit[i]; c = (20,34,74)
        if v > 24: c = (255,120,100) if u in (1, 2) else (255,205,90) if u in (4, 5) else (110,220,130) if u in (7, 8) else (70,84,130)
        elif u < 25: r = v//3; c = (130,195,255) if v % 3 and 2 <= u < 7+(r*37+i*13+int(t*.4)*(r == 1)) % 17 else c
        elif 27 < u < 43 and 2 < v < 22: b = (u-28)//3; c = (255,190,90) if (u-28) % 3 < 2 and v < 5+15*abs(sin(b*1.7+i+t*.7)) else (28,46,96)
        c = [a+(b-a)*h*.6 for a, b in zip(c, (70,255,150))]
    elif m == 'net': c = GREEN if sin(t*(3+min(14, 2*sm.get('rps', 2)))+c[1]*2.4) > -.3 else (18,60,42)
    elif m == 'wall': g = .62+.13*sin(c[1]*5.1+c[2]*3.3)+.1*sin(t*2+c[2])+.45*wl; c = (205*g+20+50*blk, (86*g+80*wl)*(1-.6*blk), (54*g+30*wl)*(1-.6*blk)); l = min(1.25, l*1.5+.3*wl)
    elif m == 'fan': r = hypot(c[1], c[2]); c = (200,215,240) if r < 2 else (110,190,255) if ((atan2(c[2], c[1])+t*9+r*.07)*5/(2*pi)) % 1 < .5 else (16,20,34)
    elif m == 'mem': g = max(ch, .32+.28*sin(t*4+c[1]*2+c[2]*3)); c = (140+115*g, 50+125*g, 50+70*g); l = min(1.1, l*1.1)
    elif m == 'led': c = (GREEN, BLUE, GOLD, PINK)[c[2] % 4] if sin(t*(3+c[1]*1.3+c[2]*1.9)+c[1]*c[2]) > -.2-sv else (22,32,38)
    elif m == 'bar': q = (c[2]+.5)/28; c = (70+150*min(1, q*1.5), 235-35*q, 110-40*q) if q < .7 else (255,250-170*(q-.5)*1.6, 70); c = c if q <= max(.04, barv) else (26+30*sv,31+50*sv,46+80*sv)
    elif m == 'star': g = .35+.65*abs(sin(t*.9+c[1]*.7)); c = (150*g, 160*g, 215*g)
    elif m == 'top': g = .5+.3*sin(t*3-c[2]*.6)+dbh*.5; c = (110+90*g, 66+70*g, 165+90*g); l = min(1.1, l*1.15)
    else:
        g = .95 if c[2] == 9 else .8 if c[2] == 0 else .3+.45*((c[3]*7+c[2]*5+int(t*5)+c[1]*3) % 23 == 0); g = min(1.2, g*(.7+.3*sin(t*3-c[1]))+dbh*.6); c = (92+110*g, 54+80*g, 150+95*g); l = l*1.25
    return tuple(max(0, min(255, int(v*l))) for v in c)
GL = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'; memo = {}
def cell(k):
    q = k if V == 1 else [((a[0]+b[0])//2, (a[1]+b[1])//2, (a[2]+b[2])//2) for a, b in ((k[0], k[2]), (k[1], k[3]), (k[4], k[6]), (k[5], k[7]))]
    best = 12; pq = None
    for i in range(3):
        for j in range(i+1, 4):
            d = abs(q[i][0]-q[j][0])+abs(q[i][1]-q[j][1])+abs(q[i][2]-q[j][2])
            if d > best: best = d; pq = q[i], q[j]
    f = lambda s: '%d;%d;%d' % tuple(sum(c[i] for c in s)//len(s) & 254 for i in range(3))
    if not pq: r = ('', f(q), ' ')
    else:
        a, b = pq; A, B, m = [], [], 0
        for i, c in enumerate(q):
            if abs(c[0]-a[0])+abs(c[1]-a[1])+abs(c[2]-a[2]) <= abs(c[0]-b[0])+abs(c[1]-b[1])+abs(c[2]-b[2]): A.append(c)
            else: B.append(c); m |= 1 << i
        if (m & 1)+(m >> 1 & 1) > 1 or m & 3 == 1: A, B, m = B, A, 15-m
        r = (f(B), f(A), GL[m])
    if len(memo) > 300000: memo.clear()
    memo[k] = r; return r
STEPS = [(3, 'A student opens a page', 'The browser sends a small request through the school network'), (1.5, 'The firewall checks it', 'Safe visitors pass, and unwanted traffic is blocked here'),
  (1.5, 'The server reads the request', 'It works out which page is needed and who is asking'), (1.6, 'It looks in the cache first', 'The cache keeps recent answers in fast memory'), (1.6, 'Not there, so it asks the database', 'Questions, answers and scores are stored here'),
  (1.7, 'The database sends the data back', 'It finds the right rows out of thousands'), (1.7, 'The server builds the page', 'It also saves a copy in the cache for next time'), (3.2, 'The page travels back', 'The student sees it, usually in well under a second')]
def trip(kind, *a):
    """The legs a real event travels: (path, from, to, colour, seconds, effect when the leg starts)."""
    if kind == 'hit': return [(CAP, 0, 1, RED, .5, None), (CAP, 1, 0, GREEN, .5, 'ch')]
    if kind == 'miss': return [(CAP, 0, 1, RED, .5, None), (DBP, 0, 1, PINK, .5, 'ch'), (DBP, 1, 0, GOLD, .6, 'dbh')]
    i = random.randrange(3); me = path(LZ[i]); wf = wfs[i]
    if kind == 'waf': return [(me, 0, wf, BLUE, .8, None), (me, wf, 0, RED, .7, 'blk')]
    back = RED if a[0] >= 500 else GOLD if a[1] > 1000 else GREEN
    # the pause at the server is the request's real time, capped so a slow one does not freeze the picture
    return [(me, 0, wf, BLUE, .8, None), (me, wf, 1, GREEN, .45, 'wl'), (None, 0, 0, None, min(.8, .1+a[1]/1500), 'sv'), (me[::-1], 0, 1, back, 1, None), (None, 0, 0, None, 0, ('hit', i))]
BASE = [(-5.8, 0), (-2.4, 0), (-.9, 1.3), (1.3, 0), (3.7, 1.9), (5.3, -.5)]  # floor spot under each part, same order as NAMES
amb = []; nxt = na = 0; who = 1; stp = -1; hit = [0]*3; dbh = sv = ch = wl = barv = blk = 0; pool = None
fly = []; tour = False; spin = True; ph = tl = 0; cv = .5; sel = None; helpon = False; tty0 = None
def quiet(): signal.signal(signal.SIGINT, signal.SIG_IGN)
try:
    print('\033[2J\033[?25l', end=''); views = []; solid = {}; base = len(keys)
    try: pool = multiprocessing.get_context('fork').Pool(max(1, min(4, (os.cpu_count() or 2)//2)), quiet); it = pool.imap(view, range(NV))
    except (OSError, ValueError, ImportError): it = map(view, range(NV))
    for i, (I, Z) in enumerate(it):
        views.append((array('i', [q if type(q) is int else solid.setdefault(q, base+len(solid)) for q in I]), Z)); n = round((i+1)/NV*30)
        print(f'\033[{H//2};{max(1, W//2-20)}H\033[1;38;2;{CY}mBuilding the scene  \033[38;2;{BL}m{"█"*n}{"░"*(30-n)}\033[0m', end='', flush=True)
    if pool: pool.close()
    if shutil.which('docker'):  # started only now: forking the picture workers with these threads running is not safe
        for job in (tail, poll): threading.Thread(target=job, daemon=True).start()
    if sys.stdin.isatty():
        import termios, tty  # Linux only, like the rest
        tty0 = termios.tcgetattr(sys.stdin.fileno()); tty.setcbreak(sys.stdin.fileno())
    fixed = [None]*len(solid); T0 = time.time(); prev = [None]*(W*(H-1))
    for c, i in solid.items(): fixed[i-base] = c
    items = list(keys)
    while True:
        t = time.time()-T0; dt = t-tl; tl = t
        while tty0 and select.select([sys.stdin], [], [], 0)[0]:
            ky = os.read(sys.stdin.fileno(), 32).decode(errors='ignore')
            if ky in ('q', 'Q', ''): raise KeyboardInterrupt
            elif ky == 't': tour = not tour; amb.clear(); fly.clear(); stp = -1
            elif ky == ' ':
                spin = not spin
                if spin: ph = asin(max(-1, min(1, 2*cv-1)))  # carry on turning from where the camera is
            elif ky in ('\033[C', '\033[D'): spin = False; cv = max(0, min(1, cv+(.06 if ky == '\033[C' else -.06)))
            elif ky in ('\t', '\033[B'): sel = 0 if sel is None else (sel+1) % 6; helpon = False
            elif ky in ('\033[Z', '\033[A'): sel = 5 if sel is None else (sel-1) % 6; helpon = False
            elif len(ky) == 1 and ky in '123456': sel = int(ky)-1; helpon = False
            elif ky in ('?', 'h', 'H'): helpon = not helpon; sel = None
            elif ky == '\033': sel = None; helpon = False
        if spin: ph += dt*.35; cv = .5+.5*sin(ph)
        k, f = -1, 0
        if tour:
            c = t % sum(a[0] for a in STEPS); k = 0
            while c > STEPS[k][0]: c -= STEPS[k][0]; k += 1
            f = c/STEPS[k][0]
            if k != stp: who = random.randrange(3) if k == 0 else who; stp = k
        if t > nxt: nxt = t+1; live()
        if tour and t > na and len(amb) < 9: na = t+random.uniform(.2, .7); amb.append([random.choice([path(z) for z in LZ]*2+[DBP, CAP]), t, random.random() < .5])
        hit = [h*.95 for h in hit]; blk *= .93
        if k == 7 and f > .93: hit[who] = 1
        if tour: dbh = 1 if k == 5 and f < .45 else dbh*.9; sv = 1 if k in (2, 6) else sv*.9; ch = 1 if (k == 3 and f > .5) or (k == 6 and f > .7) else ch*.9; wl = 1 if k == 1 else wl*.9
        else:
            dbh *= .9; sv *= .9; ch *= .9; wl *= .9
            while len(ev) > 60: ev.popleft()  # a flood: draw the newest; the numbers still count every request
            for _ in range(3):
                if not ev or len(fly) >= 30: break
                e0 = ev.popleft(); fly.append([t+(random.uniform(0, 1.8) if e0[0] in ('hit', 'miss') else 0), trip(*e0), -1])  # cache numbers come every 2 s: spread them out
        show = [a+(b-a)*.15 for a, b in zip(show, use)]
        vi = round(cv*(NV-1)); a = AN[vi]; ca, sa = cos(a), sin(a); I, Z = views[vi]; pal = []
        for n, c in items: barv = show[c[1]] if c[0] == 'bar' else 0; pal.append(color(n, c, ca, sa, t))
        pal += fixed; C = [pal[i] for i in I]
        def pr(x, y, z): v = z*ca-x*sa; return GW/2+(x*ca+z*sa+.4)*SX, cy+(v*st-y*ct)*SY, v*ct+y*st
        def glow(x, y, z, c, r, core=0, k=1, b=.3):
            X, Y, q = pr(x, y, z); q += b; ry = r*V/2
            for j in range(max(0, int(Y-ry)), min(GH, int(Y+ry)+1)):
                for i in range(max(0, int(X-r)), min(GW, int(X+r)+1)):
                    if q > Z[j*GW+i]:
                        d = hypot(i+.5-X, (j+.5-Y)*2/V)
                        if d <= r: g = k if d <= core else k*(1-(d-core)/(r-core+.01))**2*.75; o = C[j*GW+i]; C[j*GW+i] = (int(o[0]+(c[0]-o[0])*g), int(o[1]+(c[1]-o[1])*g), int(o[2]+(c[2]-o[2])*g))
        for q, sp, ph, col in tr:
            h = (t*sp+ph) % 1.3*91
            for i in range(max(0, int(h)-12), min(91, int(h))): glow(q[i][0], .01, q[i][1], col, 1.6, 1, 1-(h-i)/13, .02)
        for i in range(110):
            a1 = i*2*pi/110+t*.8; g = (i % 11)/11; h = (i % 22)/22
            glow(1.3+1.55*cos(a1), 4.15+.08*sin(t*2), 1.25*sin(a1), (90,220,255), 2, 1, .15+.85*g, .05); glow(5.3+1.25*cos(-a1), 2.4, -.5+1.25*sin(-a1), (225,135,255), 2, 1, .15+.85*h, .05)
        for w in range(3):
            r = (t*.6+w/3) % 1
            for i in range(40): a1 = pi*(.2+.6*i/39); glow(-2.4+1.1*r*cos(a1), 1.5+.9*r*sin(a1), -.25, (90,230,255), 1.6, 1, (1-r)*.9)
        def pack(p, g, col, r, n):
            for i in range(n, -1, -1):
                e = g-i*.011
                if 0 <= e <= 1: x, z = at(p, e); w = 1-i/(n+1); glow(x, .3, z, col, r*(.4+.6*w)*(2.4 if i == 0 else 1.2), r*w*.8, w*.9)
            if 0 <= g <= 1 and n > 5: x, z = at(p, g); glow(x, .3, z, (255,255,255), r*.7, r*.4)
        for b in amb[:]:
            g = (t-b[1])/2.6
            if g > 1: amb.remove(b); continue
            pack(b[0], 1-g if b[2] else g, (70,190,130) if b[2] else (70,140,220), S*.16, 4)
        for fl in fly[:]:
            e, legs = t-fl[0], fl[1]
            for j, (p, a0, a1, col, du, fx) in enumerate(legs):
                if e <= du or j == len(legs)-1: break
                e -= du
            for lg in legs[fl[2]+1:j+1]:  # effects of every leg started since the last frame
                x = lg[5]
                if x == 'wl': wl = 1
                elif x == 'sv': sv = 1
                elif x == 'ch': ch = 1
                elif x == 'dbh': dbh = 1
                elif x == 'blk': blk = wl = 1
                elif x: hit[x[1]] = 1
            fl[2] = j
            if e >= du and j == len(legs)-1: fly.remove(fl); continue
            if p and e >= 0: pack(p, a0+(a1-a0)*e/du, col, S*.24, 6)
        for i, (x, z) in enumerate(BASE):
            down = info['health'].get(NAMES[i]) is False
            if down or i == sel: glow(x, .02, z, (255,60,60) if down else (90,255,255), SX*1.1, 0, .3+.2*sin(t*(8 if down else 4)), .02)
        R = S*.38; e = f*f*(3-2*f); me = path(LZ[who]); wf = wfs[who]
        if k == 0: pack(me, e*wf, BLUE, R, 12)
        elif k == 1: pack(me, wf+(e*2-1)*.02 if f < .5 else wf+(1-wf)*(f*2-1), GOLD if f < .5 else GREEN, R, 8)
        elif k == 3: pack(CAP, e, RED, R, 10)
        elif k == 4: pack(DBP, e, PINK, R, 10)
        elif k == 5 and f > .4: pack(DBP[::-1], (f-.4)/.6, GOLD, R, 10)
        elif k == 6 and f > .4: pack(CAP, (f-.4)/.5, GREEN, R, 10)
        elif k == 7: pack(me[::-1], min(1, e*1.08), GREEN, R, 12)
        B = []
        for y in range(0, GH, 2*V):
            r = []
            for j in range(2*V): q = C[(y+j)*GW:(y+j+1)*GW]; r += [q[::2], q[1::2]]
            B += [memo.get(q) or cell(q) for q in zip(*r)]
        B += [('', '0;0;0', ' ')]*(W*(H-1)-len(B))
        def text(X, Y, l, h):
            if 0 <= Y < H-1 and X >= 0 and X+len(l) <= W:
                for i, q in enumerate(l): B[Y*W+X+i] = (h, B[Y*W+X+i][1], q)
        busy = (k in (0, 7), k == 0, k == 1, k in (2, 6), k == 3, k in (4, 5)) if tour else (max(hit) > .4, any(fl[2] == 0 for fl in fly if len(fl[1]) > 3), wl > .4, sv > .4, ch > .4, dbh > .4)
        for i, (n, x, y, z) in enumerate((('STUDENTS', -5.8, 1.65, -2.3), ('NETWORK', -2.4, 1.9, -.2), ('FIREWALL', -.9, 2.15, 1.3), ('SERVER', 1.3, 4.5, -.8), ('CACHE', 3.7, 1.05, 1.6), ('DATABASE', 5.3, 2.8, -1.4))):
            X, Y, q = pr(x, y, z); h = WH
            if info['health'].get(n) is False: n += ' DOWN'; h = '255;80;80' if int(t*3) % 2 else '150;40;40'
            elif busy[i]: h = '255;240;90'
            if i == sel: n = f'▶ {n} ◀'; h = '90;255;255'
            text(int(X/2)-len(n)//2, int(Y/V/2), n, h)
        if big:
            for i, (l, h) in enumerate(left): text(2, 1+i, l[:42], h)
        pl = panel(sel, helpon) if sel is not None or helpon else right if big else []
        if pl:
            xr = W-max(len(l) for l, _ in pl)-3
            for i, (l, h) in enumerate(pl): text(xr, 1+i, l, h)
        if tour: cap = ('●'*(k+1)+'○'*(7-k)+'  '+STEPS[k][1]+'   (t = back to live)', STEPS[k][2])
        else:
            hits, miss = info['cache']; bad = [n.lower() for n, ok in info['health'].items() if ok is False]
            cap = (f'{"●" if int(t*2) % 2 else "○"} LIVE   {sm.get("rps", 0):.1f} req/s   avg {"-" if sm.get("avg") is None else round(sm["avg"])} ms   '
                   f'{sm.get("err", 0)} errors   {sm.get("blk", 0)} blocked   cache {round(100*hits/(hits+miss)) if hits+miss else "-"}% hits',
                   f'DOWN: {", ".join(bad)}' if bad else 'Docker is not reachable, so only the machine numbers are live' if not shutil.which('docker')
                   else f'latest  {info["last"][0]}  ->  {info["last"][1]} in {info["last"][2]} ms' if info['last'] and time.time()-info['seen'] < 30
                   else 'Waiting for website traffic...   Tab = details   t = guided tour   ? = help')
        for i, (l, h) in enumerate(((cap[0], CY), (cap[1], '255;110;110' if cap[1].startswith('DOWN') else GY), (stat, GR))[:3 if not PANEL else 2 if tour else 0]): l = l[:W-2]; text((W-len(l))//2, H-4+i, l, h)
        out = []; at0 = -2; fg = bg = None
        for i, c in enumerate(B):
            if c == prev[i]: continue
            if i != at0+1 or i % W == 0: out.append(f'\033[{i//W+1};{i % W+1}H')
            if c[0] and c[0] != fg: fg = c[0]; out.append(f'\033[38;2;{fg}m')
            if c[1] != bg: bg = c[1]; out.append(f'\033[48;2;{bg}m')
            out.append(c[2]); at0 = i
        prev = B; print(''.join(out), end='', flush=True); time.sleep(max(.005, .05-(time.time()-T0-t)))
except KeyboardInterrupt: pass
finally:
    if pool: pool.terminate()
    if info.get('proc'): info['proc'].kill()
    if tty0: termios.tcsetattr(sys.stdin.fileno(), termios.TCSADRAIN, tty0)
    print('\033[0m\033[2J\033[H\033[?25h', end='')
