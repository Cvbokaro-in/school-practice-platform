# Supabase settings

Settings for running Supabase on your own PC, or on the school PC, with the Supabase CLI. **The tables are not here.** They are in [`database/`](../database/README.md).

| File | What it is |
|---|---|
| `config.jsonc` | Ports, sign-in, email and storage settings |
| `templates/magic_link.html` | The email that carries the sign-in code |
| `signing_keys.json` | The private key that signs sign-ins. You make it yourself, and git ignores it. Never share it. |

## Ports

| Port | What it is |
|---|---|
| 54321 | The Supabase API. **Never point a tunnel at it**: its admin routes check no key. |
| 54322 | Postgres |
| 54323 | Studio, the screen for looking at the tables |
| 54324 | The local mailbox, used when the `smtp` block in `config.jsonc` is off |

## Commands (from the repo root)

```bash
npx supabase start             # start it
npx supabase status -o env     # its addresses and keys: do not share the output
npx supabase stop              # stop it and keep the data
```

`npx supabase stop --no-backup` and `npx supabase db reset` **delete the data**.

Before the first start, make your own keys: [README.Docker.md, Database keys](../README.Docker.md#database-keys). `BP_JWT`, `BP_PUBLISHABLE_KEY` and `BP_SECRET_KEY` in the root `.env` are read by `config.jsonc`.

`SUPABASE_SMTP_PASS` is the app password of the mailbox that sends the codes.
