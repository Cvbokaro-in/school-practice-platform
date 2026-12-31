# API

Every call goes to the website at `/api/...`. The same Next.js server answers it. Send `Authorization: Bearer <session token>` for signed-in calls.

**Who can call it**

- **Signed in**: any student, teacher or admin with a session.
- **Staff**: a teacher or an admin.
- **Admin**: a valid admin-key cookie, or a signed-in person whose `profiles.role` is `admin`.

## Server and sign-in

| Call | Who | What it does |
|---|---|---|
| `GET /api/health` | anyone | `{ ok: true }` when the website answers. It does not test the database. |
| `GET /api/env` | this site's pages | The public Supabase address and anon key |
| `GET /api/auth/check` | anyone | A puzzle for the sign-in bot check |
| `POST /api/auth/otp` `{ step, email, proof }` | anyone | Asked before requesting (`request`) or trying (`verify`) a code. The code itself is never sent here. |
| `GET`, `POST`, `DELETE /api/auth/session` | this site's pages | Read, start or end the session kept in cookies |
| `GET`, `POST`, `DELETE /api/auth/remember` | `POST`: signed in | The 3-day "remember this device" cookie |
| `POST /api/auth/login-audit` | signed in | Record a sign-in |
| `GET`, `POST`, `DELETE /api/admin/login` | anyone; `POST` needs the key | Check, start or end the 8-hour admin session |
| `GET /api/suspension` | anyone | Is this account suspended, and why |
| `POST /api/suspension` | staff | Suspend or restore. A teacher can do this only for students, and only in their own classes when classes are set. |
| `POST /api/suspension/appeal` | a suspended person | One appeal, which the AI decides |

## Students

| Call | Who | What it does |
|---|---|---|
| `GET`, `PATCH`, `POST /api/profile` | signed in | Read or change your own profile |
| `GET /api/mocks`, `GET /api/mocks/:id` | signed in | The mock tests, or one test |
| `POST /api/mocks/session` | student | Start a test. The server sets the question order and counts full-screen warnings. |
| `GET`, `PUT`, `POST`, `DELETE /api/mocks/progress` | signed in | The saved state of an unfinished test |
| `POST /api/mocks/:id/submit` | signed in | Hand in a test |
| `GET /api/results`, `GET /api/results/:attemptId` | signed in | Past results |
| `GET /api/pyqs` | signed in | The list of previous-year papers |
| `POST /api/pyqs/view` `{ paperId }` | signed in | A 10-minute link to open one paper |
| `GET /api/practice-pyqs`, `GET /api/practice-pyqs/:id` | signed in | Practice papers |
| `POST /api/practice-pyqs/:id/submit` | signed in | Hand in a practice paper |
| `GET /api/revision`, `POST /api/revision/view` | signed in | Revision sheets, and a link to open one |
| `GET /api/revision/pdf` | signed in, or a signed link | The PDF of a sheet |
| `GET /api/qotd`, `POST /api/qotd/answer` | signed in | Question of the day |
| `GET /api/announcements` | signed in | Notices |
| `GET`, `POST`, `DELETE /api/doubts` | signed in | Read, post or delete your own doubts |
| `GET /api/tutor` | anyone | Starter questions, and the saved chat when signed in |
| `POST`, `DELETE /api/tutor` | signed in | Ask the AI tutor, or clear the chat |
| `GET /api/leaderboard` | signed in | Students see their own class and section. Staff choose. |
| `GET /api/activity/log` | signed in | Your XP log. Staff can add `?studentId=`. |
| `POST /api/activity/time` | signed in | Seconds studied. Counted for students only. |
| `GET`, `POST /api/hearts`, `POST /api/presence` | anyone | Landing page likes and visitors, under a random id |

## Teachers and admins

| Call | Who | What it does |
|---|---|---|
| `POST /api/mocks`, `DELETE /api/mocks/:id` | staff | Add or delete a mock test |
| `POST`, `DELETE /api/pyqs` | staff | Add or delete a paper |
| `POST /api/practice-pyqs`, `DELETE /api/practice-pyqs/:id` | staff | Add or delete a practice paper |
| `POST`, `DELETE /api/revision` | staff | Add or delete a revision sheet # API

Every call goes to the website at `/api/...`. The same Next.js server answers it. Send `Authorization: Bearer <session token>` for signed-in calls.

**Who can call it**

- **Signed in**: any student, teacher or admin with a session.
- **Staff**: a teacher or an admin.
- **Admin**: a valid admin-key cookie, or a signed-in person whose `profiles.role` is `admin`.

## Server and sign-in

| Call | Who | What it does |
|---|---|---|
| `GET /api/health` | anyone | `{ ok: true }` when the website answers. It does not test the database. |
| `GET /api/env` | this site's pages | The public Supabase address and anon key |
| `GET /api/auth/check` | anyone | A puzzle for the sign-in bot check |
| `POST /api/auth/otp` `{ step, email, proof }` | anyone | Asked before requesting (`request`) or trying (`verify`) a code. The code itself is never sent here. |
| `GET`, `POST`, `DELETE /api/auth/session` | this site's pages | Read, start or end the session kept in cookies |
| `GET`, `POST`, `DELETE /api/auth/remember` | `POST`: signed in | The 3-day "remember this device" cookie |
| `POST /api/auth/login-audit` | signed in | Record a sign-in |
| `GET`, `POST`, `DELETE /api/admin/login` | anyone; `POST` needs the key | Check, start or end the 8-hour admin session |
| `GET /api/suspension` | anyone | Is this account suspended, and why |
| `POST /api/suspension` | staff | Suspend or restore. A teacher can do this only for students, and only in their own classes when classes are set. |
| `POST /api/suspension/appeal` | a suspended person | One appeal, which the AI decides |

## Students

| Call | Who | What it does |
|---|---|---|
| `GET`, `PATCH`, `POST /api/profile` | signed in | Read or change your own profile |
| `GET /api/mocks`, `GET /api/mocks/:id` | signed in | The mock tests, or one test |
| `POST /api/mocks/session` | student | Start a test. The server sets the question order and counts full-screen warnings. |
| `GET`, `PUT`, `POST`, `DELETE /api/mocks/progress` | signed in | The saved state of an unfinished test |
| `POST /api/mocks/:id/submit` | signed in | Hand in a test |
| `GET /api/results`, `GET /api/results/:attemptId` | signed in | Past results |
| `GET /api/pyqs` | signed in | The list of previous-year papers |
| `POST /api/pyqs/view` `{ paperId }` | signed in | A 10-minute link to open one paper |
| `GET /api/practice-pyqs`, `GET /api/practice-pyqs/:id` | signed in | Practice papers |
| `POST /api/practice-pyqs/:id/submit` | signed in | Hand in a practice paper |
| `GET /api/revision`, `POST /api/revision/view` | signed in | Revision sheets, and a link to open one |
| `GET /api/revision/pdf` | signed in, or a signed link | The PDF of a sheet |
| `GET /api/qotd`, `POST /api/qotd/answer` | signed in | Question of the day |
| `GET /api/announcements` | signed in | Notices |
| `GET`, `POST`, `DELETE /api/doubts` | signed in | Read, post or delete your own doubts |
| `GET /api/tutor` | anyone | Starter questions, and the saved chat when signed in |
| `POST`, `DELETE /api/tutor` | signed in | Ask the AI tutor, or clear the chat |
| `GET /api/leaderboard` | signed in | Students see their own class and section. Staff choose. |
| `GET /api/activity/log` | signed in | Your XP log. Staff can add `?studentId=`. |
| `POST /api/activity/time` | signed in | Seconds studied. Counted for students only. |
| `GET`, `POST /api/hearts`, `POST /api/presence` | anyone | Landing page likes and visitors, under a random id |

## Teachers and admins

| Call | Who | What it does |
|---|---|---|
| `POST /api/mocks`, `DELETE /api/mocks/:id` | staff | Add or delete a mock test |
| `POST`, `DELETE /api/pyqs` | staff | Add or delete a paper |
| `POST /api/practice-pyqs`, `DELETE /api/practice-pyqs/:id` | staff | Add or delete a practice paper |
| `POST`, `DELETE /api/revision` | staff | Add or delete a revision sheet |
| `POST`, `PATCH`, `DELETE /api/qotd` | staff | Manage the question of the day |
| `POST`, `PATCH`, `DELETE /api/announcements` | staff | Manage notices |
| `PATCH /api/doubts` | staff | Answer a doubt |
| `POST /api/ai/draft-questions` | staff | Let the AI draft questions |
| `GET /api/teacher/overview`, `GET /api/teacher/students` | staff | The dashboard, and the students a teacher can suspend |
| `/api/admin/doubts` | staff | Every student's doubts |
| `/api/admin/users`, `/api/admin/teacher-classes` | admin | People, and which classes a teacher has |
| `/api/admin/curriculum`, `/api/admin/storage` | admin | The syllabus and the uploaded files |
| `/api/admin/dashboard`, `/api/admin/activity`, `/api/admin/activity-log`, `/api/admin/live`, `/api/admin/login-audit` | admin | Numbers, activity, who is on now, and sign-ins |
| `GET`, `POST /api/cache/status` | admin | Look at the server cache, or refresh it now |

## Limits

`guard()` in `webapp/src/lib/requestGuard.ts` wraps every route and limits how often it can be called, per person and per network address. The numbers are in that file. The counts are in memory, so each server worker keeps its own.

Requests are limited to 1 MB unless a route sets its own size. Changes sent from another website are refused.

## Errors

Always `{ "error": "plain words" }` with a matching status: 400 bad request, 401 sign in, 403 not allowed, 404 not found, 405 wrong method, 413 too large, 429 too many (with `Retry-After`), 500 or 503 server trouble.
|
| `POST`, `PATCH`, `DELETE /api/qotd` | staff | Manage the question of the day |
| `POST`, `PATCH`, `DELETE /api/announcements` | staff | Manage notices |
| `PATCH /api/doubts` | staff | Answer a doubt |
| `POST /api/ai/draft-questions` | staff | Let the AI draft questions |
| `GET /api/teacher/overview`, `GET /api/teacher/students` | staff | The dashboard, and the students a teacher can suspend |
| `/api/admin/doubts` | staff | Every student's doubts |
| `/api/admin/users`, `/api/admin/teacher-classes` | admin | People, and which classes a teacher has |
| `/api/admin/curriculum`, `/api/admin/storage` | admin | The syllabus and the uploaded files |
| `/api/admin/dashboard`, `/api/admin/activity`, `/api/admin/activity-log`, `/api/admin/live`, `/api/admin/login-audit` | admin | Numbers, activity, who is on now, and sign-ins |
| `GET`, `POST /api/cache/status` | admin | Look at the server cache, or refresh it now |

## Limits

`guard()` in `webapp/src/lib/requestGuard.ts` wraps every route and limits how often it can be called, per person and per network address. The numbers are in that file. The counts are in memory, so each server worker keeps its own.

Requests are limited to 1 MB unless a route sets its own size. Changes sent from another website are refused.

## Errors

Always `{ "error": "plain words" }` with a matching status: 400 bad request, 401 sign in, 403 not allowed, 404 not found, 405 wrong method, 413 too large, 429 too many (with `Retry-After`), 500 or 503 server trouble.
