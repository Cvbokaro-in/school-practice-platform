# Local server setup (Docker + Supabase CLI)

1. Start Docker Desktop.
2. `setup.bat` (installs packages; remove `DATABASE_URL` from `.env` first if it points at a hosted database).
3. `npx supabase start`, then `npx supabase status -o env` and copy these into the root `.env`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=/supabase
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY>
   SUPABASE_URL=http://host.docker.internal:54321
   SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
   GEMINI_API_KEY=<needed for the AI off-topic flags>
   ```
4. `.\db-setup.bat` creates every table, including `live_monitor.sql` (student_sessions, admin_flags).
5. `docker compose up -d --build`, then open http://localhost:3000 and `/CVBKadmin`.
6. Save container logs nightly: see `save-logs.ps1` (schtasks line in README.Docker.md notes).

Live monitor: admin home page > "Live students" card (Logs and Flags tabs).
Stop: `docker compose down` and `npx supabase stop`.
