# Docker: BoardPrep, local Supabase, and Cloudflare Quick Tunnel

This setup runs BoardPrep in Docker, proxies its Supabase API through the same
origin, and opens a temporary public URL using Cloudflare's free Quick Tunnel.
The Supabase CLI starts the local Supabase containers through Docker Desktop.
Quick Tunnels have a temporary URL and are for testing, not production.

## Windows setup

1. Start Docker Desktop. 
2. Run `setup.bat`. It installs the root, app, and database packages. Note:
   `setup.bat` already calls `db-setup.bat`; if `DATABASE_URL` is set, that
   first database setup uses that URL. To avoid running migrations against a
   hosted database, remove/comment `DATABASE_URL` in `.env` before setup.
3. Make your own database keys (see [Database keys](#database-keys)), then
   start local Supabase from the repository root:

   ```powershell
   npx supabase start
   ```

4. Run `npx supabase status -o env` and use its local API URL, anon key,
   service-role key, and database URL to fill the root `.env` with:

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=/supabase
   SUPABASE_ANON_KEY=<local ANON_KEY>
   SUPABASE_URL=http://host.docker.internal:54321
   SUPABASE_SERVICE_ROLE_KEY=<local SERVICE_ROLE_KEY>
   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
   ```

   Keep `.env` private. Do not copy the service-role key into any
   `NEXT_PUBLIC_*` variable or share the output of `supabase status`.
5. After local Supabase is ready, run `.\db-setup.bat` to apply the database
   setup. `start-docker.bat` does not start Supabase or run database setup.
6. Start the app and tunnel with Compose Watch:

   ```powershell
   .\start-docker.bat
   ```

   Get the public URL from the cloudflared logs:

   ```powershell
   docker compose logs -f cloudflared
   ```

Open the `https://….trycloudflare.com` address printed in the tunnel logs.
The app is also available locally at http://localhost:3000. Browser Supabase
requests use `/supabase`, which the gateway forwards to the local Supabase API.

The Quick Tunnel URL changes when restarted. If email confirmation or Auth
redirects are enabled, update the local Supabase Auth URL/redirect settings in
Studio (http://localhost:54323) to allow the current Quick Tunnel URL.

## Database keys

The Supabase CLI ships with keys that are **public**, and its local gateway
checks no key at all on its admin routes. Make your own keys once, before the
first `npx supabase start`:

1. Print three random values and paste the lines into the root `.env` (and into
   `C:\boardprep\.env` if you use `scripts/deploy.ps1`):

   ```powershell
   node -e "const c=require('crypto');for(const [n,p] of [['BP_JWT',''],['BP_PUBLISHABLE_KEY','sb_publishable_'],['BP_SECRET_KEY','sb_secret_']])console.log(n+'='+p+c.randomBytes(32).toString('base64url'))"
   ```

2. Make the signing key (`supabase/signing_keys.json`, ignored by git):

   ```powershell
   npx supabase gen signing-key --append
   ```

3. Restart with `npx supabase stop` and then `npx supabase start`. Plain `stop`
   keeps your data; `stop --no-backup` and `db reset` **delete it**.
4. Run `npx supabase status -o env` and check that no value reads `env(...)`:
   that text would be used as the key. Put the new `ANON_KEY` and
   `SERVICE_ROLE_KEY` in `.env` and rebuild the app. The old ones stop working.

`SUPABASE_ANON_KEY` is sent to every browser. It must be the anon or
publishable key. Never put `SERVICE_ROLE_KEY` or a secret key there: the app
refuses to build or start if you do.

## A public address for the database

Never point a tunnel at port 54321. To give the database its own address, run the
filter in [docker/db-gateway.conf](docker/db-gateway.conf), which forwards only
what the app uses, and point the tunnel at it:

```powershell
docker run -d --name supabase-public --restart unless-stopped -p 127.0.0.1:8081:8081 --add-host host.docker.internal:host-gateway -v "${PWD}/docker/db-gateway.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
```

Before opening the tunnel, the first two must print `404` and the last `200`
(`curl.exe` on Windows, `curl` elsewhere):

```powershell
curl.exe -s -o NUL -w "%{http_code}" http://localhost:8081/pg/
curl.exe -s -o NUL -w "%{http_code}" http://localhost:8081/mcp
curl.exe -s -o NUL -w "%{http_code}" http://localhost:8081/auth/v1/health
```

```powershell
cloudflared tunnel --url http://localhost:8081
```

## Stop services

```powershell
docker compose down
npx supabase stop
```

The Supabase local stack is separate from Compose and is stopped with the CLI.
Use disposable test data only: this exposes your local app and Supabase API to
the public internet for as long as the tunnel is running.

## Ubuntu Server

From the repository root, start Supabase and apply database setup separately
if you are using the local stack ([Database keys](#database-keys) first), then
run the launcher:

```bash
npx supabase start
bash db-setup.sh
chmod +x start-docker.sh
./start-docker.sh
```

Compose Watch rebuilds the app when files under `webapp/` change. It ignores
`.next` and `node_modules`. This requires Docker Compose v2.22 or newer.

Press **Ctrl+C** to stop the Compose services. To stop them from another
terminal, run `docker compose down` from the repository root. Supabase is
managed separately; stop it with `npx supabase stop`.

## Deploying your application to the cloud

For a regular image build, run `docker build -t myapp .`. If your cloud uses a
different CPU architecture than your development machine, specify a platform,
for example `docker build --platform=linux/amd64 -t myapp .`.
The Supabase URL and anon key can be passed as `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY` build arguments when building the image. Pass
`SUPABASE_SERVICE_ROLE_KEY` only as a runtime environment variable; do not bake
it into the image.

Consult Docker's [getting started](https://docs.docker.com/go/get-started-sharing/)
docs for more detail.
