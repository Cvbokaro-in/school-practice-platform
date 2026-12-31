# Local server setup (Docker + Supabase CLI)

For running the whole platform, database included, on your own PC. The commands are for Windows PowerShell. For just the website, `start.bat` is enough (see the [README](../README.md)).

1. Start Docker Desktop.
2. If `DATABASE_URL` in `.env` points at a hosted database, remove it first: `setup.bat` also runs the database setup.
3. Run `.\setup.bat`. It installs the packages.
4. Make your own database keys once: [README.Docker.md, Database keys](../README.Docker.md#database-keys).
5. Run `npx supabase start`, then `npx supabase status -o env`, and fill the root `.env`:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
   SUPABASE_URL=http://127.0.0.1:54321
   SUPABASE_INTERNAL_URL=http://host.docker.internal:54321
   SUPABASE_ANON_KEY=<ANON_KEY>
   SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
   GEMINI_API_KEY=<needed for the AI features>
   ```

   The first two addresses are for the browser. `SUPABASE_INTERNAL_URL` is how the app inside Docker reaches the same database. Leave it empty when you run the app with `start.bat`.
6. Run `.\db-setup.bat`. It creates the tables, the access rules and the starting content.
7. Run `docker compose up -d --build`, then open http://localhost:3000.

## Useful addresses

| Address | What it is |
|---|---|
| http://localhost:3000 | The website |
| http://localhost:3000/api/health | `{"ok":true,...}` when the website answers |
| http://localhost:54323 | Supabase Studio: look at the tables |
| http://localhost:54324 | The local mailbox. Sign-in codes land here only when the `smtp` block in `supabase/config.jsonc` is off. |

## If something is wrong

- **The site does not open:** `docker compose ps`, then `docker compose logs server`.
- **Sign-in says it is not connected:** check the Supabase lines in `.env`, then run step 7 again. The public address and key are built into the image.
- **A table is missing:** run step 6 again. Files that already ran are skipped.

`save-logs.ps1` saves the last 24 hours of container logs to `logs\` and removes log files older than 30 days.

## Stop

`docker compose down` and `npx supabase stop`. Plain `stop` keeps your data. `stop --no-backup` and `db reset` delete it.
