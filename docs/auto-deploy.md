# Auto-deploy to the school PC

Merge code to `main` on GitHub and the school PC updates the site by itself.

```
You merge to main
      |
GitHub tells the "runner" on the school PC
      |
Runner builds a NEW image from the code      (unchanged steps are reused, so it is fast)
      |
Windows: tests candidate on port 3100 before touching the live site
Ubuntu: replaces the live service on port 3000 (brief outage)
      |
Runner checks /api/health and /login
      |-- fails -> puts the previous image back automatically
      |
Done (the previous image is retained for rollback)
```

Files: `.github/workflows/deploy.yml` (the trigger), `scripts/deploy.ps1` (Windows deployment), `scripts/deploy.sh` (Ubuntu/Linux deployment), and `compose.yaml` (how the container runs).

## Ubuntu/Linux deployment

The workflow expects a self-hosted Linux runner with Docker Engine and Docker
Compose v2 installed. Store the production environment file outside the runner
workspace at `/opt/boardprep/.env` and make it readable by the runner account;
the deploy script temporarily copies it into the checked-out repository with
mode `600` for Compose, then removes that copy. Alternatively, set
`BOARDPREP_ENV_FILE` to another persistent file path. Configure the runner with
the `self-hosted`, `linux`, and `boardprep` labels used by
`.github/workflows/deploy.yml`.

The Ubuntu script uses only port 3000. It builds the image, replaces the live
container, then checks the health and login routes; expect a brief outage while
the replacement starts. The previous image is retained and restored
automatically if the live health check fails. Run
`bash scripts/deploy.sh --rollback` on the server to restore the previous
image manually. See [README.Docker.md](../README.Docker.md#ubuntu-server-deployment)
for a first deployment walkthrough.

## One-time setup on the school PC

The site is already running there, and it stays up. Setup only adds the runner.

1. Install **Docker Desktop** (start it at sign-in, WSL 2 backend) and **Git**.
2. Copy `scripts/setup-school-pc.ps1` to the school PC (for example onto a USB stick) and run it in PowerShell:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup-school-pc.ps1
   ```

   It checks Docker and Git, copies the running site's `.env` to `C:oardprep\.env`, downloads and verifies the GitHub runner, registers it with the label `boardprep`, makes it start when you sign in, and turns off sleep. It asks for a runner token: on GitHub open Settings, Actions, Runners, New self-hosted runner, and copy the token from the Configure step (valid about an hour). It can be run again safely.
3. On GitHub, Settings, Actions, Runners: the runner should show **Idle**.
4. Run the first deploy: merge the pull request, or Actions, "Deploy to school PC", Run workflow. The first build is slow. The old site keeps running until the new version passes its test, then the script stops and removes the old container and starts the new one. If the swap fails, the old container is started again.

## Everyday use

- Merge a pull request to `main`. The deploy starts by itself within seconds.
- Watch it on the Actions tab. Green tick: live. Red cross: the old version is still running, and the log says why.
- Two deploys never run at the same time. A second one waits.

## Undo the last deploy

The previous image is always kept. On the school PC, in the project folder (or the runner's `_work` folder):

```powershell
.\scripts\deploy.ps1 -Rollback
```

## Good to know

- **Secrets:** `.env` is copied into the build folder only to read settings. `.dockerignore` keeps it out of the image.
- **The test checks that the app starts and the login page answers.** It does not check every feature. A bug in a feature still goes live, so use the Rollback command when needed.
- **`NEXT_PUBLIC_*` settings are baked in at build time.** If you change them in `.env`, run a new deploy (Actions, Run workflow) so they take effect.
- **This repo is private,** which is what makes a self-hosted runner safe. If it is ever made public, do not run the runner for pull requests from forks. This workflow only runs on pushes to `main`.
- **Dry run:** `.\scripts\deploy.ps1 -DryRun` prints every step without changing anything.
