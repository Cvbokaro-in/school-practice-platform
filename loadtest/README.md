# Bot load testing

Simulated visitors for boardprep.dpdns.org. Needs only Python (no installs).

| File | What it does |
|------|--------------|
| `setup.bat` | Once: creates demo students `loadbot1..N@example.com` in section DEMO (hidden from the leaderboard). Asks for `SUPABASE_SERVICE_ROLE_KEY` from the school PC's `.env`. Saves their password in `loadbots.json` (git-ignored). |
| `start.bat` | Bots sign in as demo students, starting at 1 and adding one every 2 s. Friday shows them under "signed in" and "on home page". |
| `start-logged-out.bat` | Logged-out visitors only (no setup needed). |
| `cleanup.bat` | Deletes all demo students. |

Stop a test by closing its window or pressing Ctrl+C. It also stops by itself at 1000 bots.
Run big tests outside school hours: real students share the same server.

Options go after the .bat name, for example `start.bat --think 3` (slower bots) or
`python loadtest.py --login --users 100 --secs 120` (fixed 100 bots for 2 minutes).
