# BoardPrep: Security

Stack: one Next.js app (`webapp/`: pages plus API route handlers) and Supabase (Auth, Postgres, Storage).

**Rule:** never trust the frontend. The database and backend enforce security; the frontend only makes it pleasant.

## Do

1. Use `@supabase/supabase-js` and Supabase email OTP for login. Let Supabase manage sessions.
2. Turn on Row Level Security on **every** table, with explicit policies:
   - Students: read and insert only their own `test_attempts` and `attempt_answers`.
   - Students: no access at all to `question_answers` (answer keys).
3. Store the role in `profiles`, changed only by an admin. Never trust role data from user-editable metadata.
4. Score tests on the server so answer keys never reach the browser.
5. Keep keys in `.env`. Only explicitly public values reach the browser; everything else is read by server code alone. Commit only `.env.example`.
6. Use `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_ANON_KEY` in frontend code. The anon key is public; never use a service-role key there.
7. Use Next.js middleware to redirect signed-out users to `/login`. This is for a smooth experience, not protection.
8. Write RLS tests: prove a student cannot read other students' data or any answer key.

## Do not

1. Never put the `service_role` key in a client component or in any file that is committed. It lives only in `.env` and is read only by `webapp/src/config/supabaseAdmin.ts`.
2. Never hardcode keys or URLs in components.
3. Never filter sensitive data in React. Let RLS return only what the user may see.
4. Never write custom OTP or password logic.
5. Never disable RLS to make a query work. Fix the policy.
6. Never store OTPs or passwords in `localStorage` or `sessionStorage`.
7. Never use a role check in the browser as the only protection.

## Student data

BoardPrep stores emails of students, who may be under 18. Before real students sign in:
- Publish a Privacy Policy and Terms of Service.
- Collect only what is needed (email, name, class).
- Get school or parent consent as the law requires.

## Deployment checks

- **Turn off public sign-ups in Supabase Auth** (Authentication → Providers → Email → disable "Allow new users to sign up"). `can_sign_in` is checked by the sign-in screen, but it cannot stop someone creating an account directly through Supabase Auth. Accounts must come from the school list only.
- **Never set `BOARDPREP_DEMO_LOGIN=1` on a public server.** It is a local demo flag; `start.sh` / `start.bat` set it for local runs and print a warning. Without it, the build rejects `009` and `Bearer admin`.
- **Temporary: remove the `@boardprep.local` login before real use.** Any such email signs in as a student without a code, on every build. Steps are in `webapp/src/config/testLogin.ts`.
- **Run `npm run migrate` after pulling.** It applies the column grants that hide QOTD answer keys and `daily_questions.sample_answer` from browser roles.

## Tool tips for the team

- **RLS (Row Level Security):** the database checks who is asking before it returns each row. Even if the frontend asks for everything, the database only returns the rows that belong to that user.
- **anon key vs service_role key:** the anon key is a guest pass and is safe in the browser because RLS still applies. The service_role key skips RLS, so it must stay on the server.
- **Why have route guards if RLS is the real security?** Guards give a smooth experience. They redirect a signed-out person who types a signed-in page address instead of showing an error.

## Checklist before marking a feature done

- [ ] New tables have RLS enabled and explicit policies
- [ ] RLS tests pass
- [ ] No keys in code; `.env.local` is ignored
- [ ] `service_role` is absent from the frontend
- [ ] Login uses Supabase Auth only
- [ ] Answer keys are not readable by students

## Bot protection and rate limits

Every API route is wrapped in `guard()` (`webapp/src/lib/requestGuard.ts`), which applies the limits below, caps the body size
(1 MB unless the route says otherwise) and refuses malformed JSON. Refused calls get `429` with `Retry-After`.

| Policy | Used for | Per person and route | Per network address |
| --- | --- | --- | --- |
| `auth` | `/api/auth/otp` | 5 requests and 5 tries per email / 10 min | 600 / 10 min (`RATE_LIMIT_AUTH_PER_IP`) |
| `adminLogin` | `POST /api/admin/login` | - | 30 / 10 min, plus the 15 minute lock after 5 wrong keys |
| `ai` | AI tutor, question drafting, question-of-the-day answers | 15 / min | 600 / min |
| `submit` | handing in a mock test | 10 / min | 1500 / min |
| `read` / `write` | everything else | 60 / min | 1500 / min, 600 / min |
| `autosave` | test progress, study time | 120 / min | 3000 / min |
| `session` | start-up and "still signed in" checks | - | 1500 / min |

The address limits are high on purpose: up to 5000 people on the school's Wi-Fi share one address. They rely on the proxy or tunnel
in front of the server adding the real address to `X-Forwarded-For`; without one, a caller can invent an address for each request. Without a sign-in, the per-person limit
falls back to the address. Counts live in the server's memory, so no keys or paid services are needed. On serverless hosting each
running copy of the server counts separately.

### Where the sign-in is kept

| What | Where | Readable by page scripts |
| --- | --- | --- |
| Refresh token and access token | `bp_rt`, `bp_at` cookies: HttpOnly, Secure in production, SameSite=Lax, sent only to `/api/auth/session`, 3 days | No |
| Current access token (an hour at most) | Memory of the open page (`webapp/src/lib/authSession.ts`) | Yes, until the page closes |
| "Signed in on this device" | `bp_login` cookie: HttpOnly, signed, 3 days | No |
| Admin key session | `bp_admin` cookie: HttpOnly, signed, SameSite=Strict, 8 hours | No |

No token is written to `localStorage` or `sessionStorage`. Sign-ins that older versions left in `localStorage` are moved to the
cookies on the next visit and then removed.

### API rules

- Every route checks the caller inside its handler, next to the query: `authenticate`, `requireSignedIn`, `requireTeacherOrAdmin` or
  `requireAdminAccess`. Students' queries are always filtered by their own id.
- A verified token is remembered for 2 minutes. Suspending or editing someone in the app forgets it at once; a change made
  directly in the database, or a sign-out elsewhere, takes up to 2 minutes to apply.
- Every answer is `private, no-store`. Only static files are cached publicly.
- Files that use secrets start with `import "server-only"`, so a build fails if browser code ever imports them.

### The sign-in bot check

Sign-in and code entry carry the answer to a small puzzle that the browser solves in the background (`webapp/src/config/humanCheck.ts`,
`webapp/src/lib/pow.ts`). The puzzle is signed by the server, works once and expires after 10 minutes. It needs no account and no keys.
It stops simple scripts and makes bulk attempts costly, but it cannot tell a determined attacker from a person the way a service
like Turnstile can. The rate limits above are the real cap.

### Supabase dashboard

Supabase Auth sends and checks the codes, and its address and anon key are public. A script can therefore skip this site, and every
limit above, and call Supabase directly. Only Supabase's own settings apply there:

- **Authentication -> Attack Protection -> CAPTCHA:** leave it **off**. The app sends no CAPTCHA token, so turning it on stops every sign-in.
- **Authentication -> Providers -> Email:** set OTP expiry to 300 seconds (the screen promises 5 minutes; the default is an hour).
- **Authentication -> Rate Limits:** keep the OTP and token verification limits as low as the school allows.

Supabase makes each code single-use and replaces it when a new one is sent. It does not cancel a code after wrong guesses, so the
short expiry and the verification rate limit are what stop guessing.
