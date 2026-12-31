# Docker: BoardPrep and local Supabase

Docker Compose runs the website, its cache and a small gateway. Supabase runs
separately, through the Supabase CLI. To set up your own PC step by step, follow
[docs/LOCAL-SETUP.md](docs/LOCAL-SETUP.md). For the school PC, see
[docs/auto-deploy.md](docs/auto-deploy.md).

## What runs

| Service | Job | Reachable at |
|---|---|---|
| `server` | The website and its API | http://localhost:3000, from this PC only |
| `redis` | Shared cache. Keeps nothing on disk. | only the other containers |
| `gateway` | nginx: the website, plus Supabase under `/supabase` | only the other containers |

Port 3000 does not serve `/supabase`. Only the gateway does, so
`NEXT_PUBLIC_SUPABASE_URL=/supabase` works only when visitors come in through
the gateway.

The `appdata` volume keeps syllabus edits when the container is replaced.
`docker compose down -v` deletes it.

## Everyday commands

```bash
docker compose up -d --build        # build and start
docker compose ps                   # what is running, and is it healthy
docker compose logs -f server       # follow the website's log
docker compose restart server       # restart the website
docker compose down                 # stop, and keep the data
```

`start-docker.bat` and `start-docker.sh` start everything and rebuild when a file
under `webapp/` changes. This needs Docker Compose 2.22 or newer. They do not
start Supabase, and they no longer open a public tunnel, although their message
still says so.

Keep `.env` private. Do not copy the service-role key into any `NEXT_PUBLIC_*`
variable or share the output of `supabase status`.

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

Supabase is separate from Compose and is stopped with the CLI. If you open a
tunnel, use disposable test data only: the app and database are on the public
internet for as long as it runs.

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
