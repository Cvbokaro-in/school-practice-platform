# Working together

- **Folders:** `webapp/` is the app (pages in `webapp/src/app/`, API in `webapp/src/app/api/`, logic in `webapp/src/functions/` and `webapp/src/services/`), `database/` is the SQL.
- **Branches:** do not push straight to `main`. Make a branch (for example `doubts-reply`), push it, and open a pull request. Never force-push `main`: it wipes other people's work.
- **Pull first:** run `git pull` before you start, and again before you push.
- **`main` is live:** merging to `main` updates the school's website by itself, even for a small docs change ([how](auto-deploy.md)). Put small changes together in one pull request.
- **This repo is public:** never put a key, password, student's details, server address or backup in a file, a pull request or a screenshot. If a key gets out, replace it at once. Deleting the commit is not enough.
- **Keys:** never commit a `.env` file or the service role key. There is one env file, `.env`; the `NEXT_PUBLIC_*` entries in it are public, everything else is secret.
- **Agree on the API first:** write the call in `docs/api.md` before building against it.
- **Changing the database:** add a new migration, never edit one that has run ([how](../database/README.md#add-a-migration)). Merging does not run it: someone has to run it on the live database, before the code that needs it goes live.
- **Check before a pull request:** `npm run typecheck` and `npm test` from the repo root.
- **Run everything:** double-click `start.bat` on Windows, `start.command` on macOS, or run `bash start.sh` on either. It installs what is missing. The portals are at `/student`, `/professor` and `/CVBKadmin`.
