# Auto-deploy to the school PC

Merge code to `main` on GitHub and the school PC updates the site by itself. A commit made straight on `main` deploys too, even if it only changes docs.

```
Code lands on main
      |
GitHub tells the "runner" on the school PC (Linux)
      |
Runner builds a NEW image from the code      (unchanged steps are reused, so it is fast)
      |-- fails -> stop. The live site is never touched. The Actions page shows a red cross.
      |
Runner keeps the current image as "previous" and swaps the live site to the new one
      |                                       (the site is down for a moment here)
Runner checks that /api/health and /login answer on port 3000
      |-- fails -> puts the previous image back automatically
      |
Done. Friday and the server scene are refreshed too, where they are installed
```

Files: `.github/workflows/deploy.yml` (the trigger), `scripts/deploy.sh` (the steps), `compose.yaml` (how the container runs).

## What the school PC needs

- **Docker Engine** with Compose v2, **git**, **curl** and **flock**.
- A GitHub runner with the labels `self-hosted`, `linux` and `boardprep`. On GitHub, Settings, Actions, Runners should show it as **Idle**.
- The environment file, at the path set as `BOARDPREP_ENV_FILE` in `deploy.yml`.

`scripts/setup-school-pc.ps1` and `scripts/deploy.ps1` are from the earlier Windows setup. The workflow does not use them.

## Everyday use

- Merge a pull request to `main`. The deploy starts by itself within seconds.
- Watch it on the Actions tab. Green tick: live. Red cross: read the log. It says whether the live site was left alone or the previous version was put back.
- Two deploys never run at the same time. One can wait, and a newer one takes its place, so an older run may show as **cancelled**. Its changes are not lost: every deploy builds the latest `main`.

## Undo the last deploy

The previous image is always kept. On the school PC, in the project folder, with the path of the environment file filled in:

```bash
BOARDPREP_ENV_FILE=/path/to/.env bash ./scripts/deploy.sh --rollback
```

## Good to know

- **Secrets:** `.env` is copied into the build folder only while the deploy runs, then removed. `.dockerignore` keeps it out of the image.
- **The check only covers that the app starts and the login page answers.** A bug in a feature still goes live, so use the rollback command when needed.
- **`NEXT_PUBLIC_*` settings are baked in at build time.** If you change them in `.env`, run a new deploy (Actions, Run workflow) so they take effect.
- **This repo is public, and the runner is on the school PC.** Never add a workflow that runs on `pull_request` with this runner: anyone could then run their own code on that PC. Read every pull request from outside the team before merging it, because merging runs its code there.
- **Dry run:** `bash ./scripts/deploy.sh --dry-run` prints the plan without changing anything.
