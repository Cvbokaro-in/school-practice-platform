# Night watchdog: repair the website when nobody is there

## Why
The school PC is 20 km from the developer. When something breaks at night, it should be repaired, or the developer told.

## Approaches
| Approach | Trade-off | Chosen |
|---|---|---|
| Fixed repairs and an alert | Predictable, free, cannot reason about a new fault | No |
| Fixed repairs first, then AI picks a safe step and reports | Handles more, sends cleaned log lines to Gemini | **Yes** |
| AI with a free command line | Logs hold visitor-written text, and one wrong command can destroy data | No |

## How it works
`scripts/watchdog.py`, Python standard library only, run every minute by a systemd **user** timer. No admin password.

It acts only when a check fails twice in a row.

| Failing check | Fixed repair |
|---|---|
| A website or database container is stopped | Start it |
| The website does not answer `/api/health` | Restart the website |
| The database does not answer | Restart the database container |
| Redis does not answer | Restart Redis |
| The public tunnel is not running | Restart the `boardprep-tunnel` user service |
| Disk 90% full or more | Remove unused (untagged) Docker images |

**AI step.** Only when the fixed repair did not help: the last 100 log lines, with emails, tokens and IP addresses removed, go to Gemini
(the website's `GEMINI_API_KEY`). It answers with one name from this list: restart website, restart database, restart login service,
restart Redis, restart tunnel, start stopped parts, do nothing. Any other answer is ignored. Its explanation goes into the report only.

**Limits**
- At most 3 repairs an hour, then it only reports.
- Does nothing while a deploy runs, or while the file `~/watchdog/pause` exists.
- Never restarts the PC, installs updates, deletes data, or changes the database or code.

**Report.** One message when something breaks, saying what was tried and whether it works now. The same line is written to
`~/watchdog/report.log`, which Friday shows. Sent by email or Telegram (to be chosen).

## Where it is installed (school PC)
Program next to Friday in `~/.local/bin`, timer in `~/.config/systemd/user` (systemd only reads it there), notes in `~/watchdog`.

## Testing
Self-check with faked commands for every row above, the limits, and a made-up AI answer. On the school PC: stop Redis and see it
started again (the website works without it).

## Not covered
Code bugs, power cuts, broken hardware, the school's internet, and the watchdog itself when the PC is off. A free outside monitor
on `https://boardprep.dpdns.org/api/health` covers telling someone in those cases.
