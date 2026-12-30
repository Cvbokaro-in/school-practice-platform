# BoardPrep: vibeshipping report (29 December 2026)

The checklist has 103 checks. The audit read the code and ran the local tests; the live site and live database were not touched.

Changes are on the local branch `fix/vibeshipping-bugs`. **Nothing is committed, pushed or deployed**, so the live site behaves as before.

## 1. Results against the 103 checks

| Result | Before | After |
|---|---|---|
| There and tested | 2 | 3 |
| There, not tested | 18 | 19 |
| Partly there | 33 | 31 |
| Missing | 25 | 25 |
| Can't tell from the code | 9 | 9 |
| Doesn't apply | 16 | 16 |

Most fixes were bugs inside "partly there" checks, so the counts move very little. No new features were built for the missing checks.

## 2. What changed and how it affects the website

### Security

| Change | What you will notice |
|---|---|
| The no-password `@boardprep.local` login is removed | Nobody can get in with such an address. Browsers still signed in that way are signed out. The 30 test students and the 30 generated filler students stay on the ranking |
| "Delete unused files" rechecks the database before deleting | It never deletes a PDF the database still points to. If the database can't be read, nothing is deleted |
| Students can no longer call `submit_test`, or change their own class or section, directly in the database | No visible change. Needs the database step in section 3 |
| Two database files that never ran are now in the setup list | Signed-out visitors can no longer read announcements, papers and revision details directly. Needs section 3 |
| The AI key is sent in a header, not in the web address | No visible change; the key no longer shows up in address logs |
| AI answers can no longer create links to outside sites | Links inside the site still work |

### Lost or wrong data

| Change | What you will notice |
|---|---|
| Answers are handed in if the tab was closed and time ran out | The student's score appears when they reopen the test. This also applies after a suspension is lifted |
| Each test keeps its own saved answers | Starting a second test no longer wipes the first |
| A double click or retry saves one attempt | No duplicate results within a minute |
| A test whose answers can't be saved is rejected | The student sees "could not be saved, try again" instead of a result with no answers |
| Failed practice-paper and progress saves are now logged | Visible only in server logs |
| Mock list reads past 1000 rows | Large question banks no longer show tests with missing questions |
| Storage listing reads past 200 files | Fewer false "broken link" warnings |
| Stale cache race fixed | Edits show up straight away instead of minutes later |
| Delete-test warning names the results | Teachers are told that students' results go too |
| Upload limit on the local gateway raised from 1 MB to 55 MB | Large papers upload through the gateway |

### Scores and ranking

| Change | What you will notice |
|---|---|
| Question of the Day now counts in ranking and teacher reports | **Ranks will shift.** It was reading a table nothing writes to. Students get up to 10 points for answers, plus active-day points. Any old rows in the old table stop counting |
| "Reset progress" also clears Question of the Day tries | A reset student gets fresh tries |
| Study time accepts up to 3 minutes in one report | Time is no longer lost after a failed report |

## 3. What you need to do

1. Review, commit and push. A push to `main` deploys.
2. Run `npm run migrate` against the live database. Three database files are waiting: `study_time_by_area.sql`, `require_signin_reads.sql` and `harden_submit_and_profile.sql`. None has been run against a real database.
3. Recreate the gateway so the upload limit applies: `docker compose up -d --force-recreate gateway`. The deploy script restarts only the app.
4. In Supabase, turn off "Allow new users to sign up". Otherwise someone can create an account without being on the school list.
5. Set up database backups. There is no backup script in the repo.
6. After deploying, check that `test201@boardprep.local` is refused at sign-in.

## 4. Not fixed

| Item | Why |
|---|---|
| A suspension appeal needs no sign-in and the AI lifts the suspension at once | Your decision: keep it, or require a teacher to approve |
| Deleting a mock test still deletes its results | Your decision: block deletion, or keep the warning |
| Tests can be retaken, and a late hand-in is accepted | Retakes are part of the design; late hand-ins protect students with bad connections |
| Large uploads are read before the sign-in is checked | Needs a redesign or a limit at the proxy. Raising the gateway limit to 55 MB lets more through there |
| Double-submitting a practice paper can save twice | Not covered by the mock-test fix |
| Study time from two open tabs can be undercounted | Needs a database change |
| Mock, paper and revision XP and "time by area" are never recorded | Unfinished features |
| Curriculum edits kept in local files are lost on redeploy | Needs a storage decision |
| Deploys run no tests; 192 lint errors | Unchanged |

## 5. Checks performed

- 102 automated tests pass (96 before; the removed login test is replaced, and the load test now runs).
- Type check and production build pass. Lint is the same as before: 192 errors, 38 warnings.
- A made-up `@boardprep.local` sign-in is refused by the server code in a local run.
- Not done: nothing was clicked through in a browser, and no SQL was run.

## 6. All checks after the changes

**There and tested:** 16 caching, 17 cache clearing, 46 fallbacks.

**There, not tested:** 2 N+1 queries, 3 connection pooling, 4 migrations, 19 cold starts, 32 images, 33 bundle size, 39 error boundaries, 40 error pages, 42 rollback, 49 SQL injection, 50 XSS, 51 CSRF, 52 CORS, 53 SSRF, 60 upload limits, 70 seed data, 86 privacy policy, 94 context limits, 95 model fallbacks.

**Partly there:** 1 indexes, 8 transactions, 9 race conditions, 11 unique rules, 12 foreign keys, 14 pagination, 15 timezones, 18 load testing, 20 timeouts, 21 retries, 22 repeat requests, 26 scheduled jobs, 38 health check, 44 kill switch, 48 input validation, 55 session expiry, 56 token rotation, 61 dependency updates, 62 least privilege, 63 branches, 65 tests, 66 CI/CD, 68 dev/live split, 73 config as code, 84 account deletion, 89 accessibility, 90 SEO, 91 prompt injection, 93 spend caps, 97 AI rate limits, 99 answer checking.

**Missing:** 5 migration undo, 13 recoverable deletes, 23 queues, 24 background jobs, 25 failed-job capture, 29 search debouncing, 30 autoscaling, 34 error tracking, 35 structured logs, 41 status page, 43 feature flags, 45 circuit breakers, 47 postmortems, 58 two-factor login, 67 staging, 69 preview deploys, 71 versioning, 72 changelog, 85 data export, 88 analytics, 92 token tracking, 96 streaming, 98 AI quality tests, 102 answer caching, 103 recovery drills.

**Can't tell from the code:** 6 backups, 7 restore test, 31 CDN, 36 uptime monitoring, 37 alerts, 64 code review, 74 DNS, 75 certificate renewal, 76 email authentication.

**Doesn't apply:** 10, 27, 28, 54, 57, 59, 77, 78, 79, 80, 81, 82, 83, 87, 100, 101.
