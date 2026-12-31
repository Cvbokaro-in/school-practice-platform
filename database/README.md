# Database

SQL for Supabase (Postgres, Auth and Storage), and the scripts that run it.

| Folder or file | What it is |
|---|---|
| `migrations/` | Creates and changes the tables. Runs in the order listed in `migrate.mjs`. |
| `policies/` | Row Level Security rules: who can read or change what |
| `seeds/` | Starting content: subjects, chapters, mock tests, paper links |
| `run-sql.mjs` | The runner the scripts share |
| `copy-content.mjs` | Copies content from one Supabase project to another |

## Run it

From the repo root, with `DATABASE_URL` set in `.env`:

```bash
npm run migrate     # only the migrations
npm run seed        # migrations, then policies, then seeds
```

`db-setup.bat` (Windows) and `bash db-setup.sh` (Mac and Linux) do the same as `npm run seed`, and install the packages first. The difference: `npm run seed` stops at the first error, and `db-setup` prints a warning and carries on, so read what it prints.

**Check which database `DATABASE_URL` points at before you run anything.** These commands change that database.

- Each file runs in a transaction and is recorded in `applied_sql_files`. A file that already ran is skipped.
- Something that already exists is skipped with a message. Any other error undoes that file and stops the script.

## Add a migration

1. Create `migrations/what_it_does.sql`. Begin with a comment that says why.
2. Add its name to the **end** of the list in `migrate.mjs`. A file that is not in the list never runs.
3. For a new table, turn on Row Level Security in the same file. With no policy, only the server can use the table, which is the safe default.
4. Try it on a local database first ([local setup](../docs/LOCAL-SETUP.md)).
5. Never edit a migration that has already run somewhere. It will be skipped there. Add a new one.

## Tables

Row Level Security is on for every table.

**People**

| Table | Purpose |
|---|---|
| `profiles` | Name, role, class, section, email, registration number, suspension |
| `teacher_classes` | Which classes each teacher teaches. No rows means all classes. |
| `login_audit` | Sign-ins |

**Syllabus and papers**

| Table | Purpose |
|---|---|
| `subjects`, `chapters` | The syllabus |
| `papers` | Previous-year papers |
| `practice_pyqs`, `practice_pyq_attempts` | Practice papers with their answers, and students' attempts |
| `revision_sheets` | Uploaded revision sheets |

**Tests**

| Table | Purpose |
|---|---|
| `tests`, `questions`, `test_questions` | Mock tests and their questions |
| `question_answers` | Answer keys and explanations, kept apart from the questions |
| `test_sessions` | A test in progress. The server sets the question order and counts full-screen warnings. |
| `test_progress` | The saved state of an unfinished test |
| `test_attempts`, `attempt_answers` | What a student handed in |
| `qotd` | Question of the day |
| `mock_tests`, `mock_test_questions`, `daily_questions`, `daily_attempts` | Older tables. Check the code before building on them. |

**Help and notices**

| Table | Purpose |
|---|---|
| `doubts` | A student's question and the answer |
| `tutor_messages` | AI tutor chat history |
| `announcements` | Notices |

**Activity**

| Table | Purpose |
|---|---|
| `study_time`, `study_time_by_area` | Time studied each day, in total and by area |
| `study_activity` | When a student opened a sheet or paper |
| `xp_log` | What earned XP. The same thing cannot earn it twice. |
| `activity_log`, `student_sessions` | Screens used in each visit, and the visits |
| `ai_flags`, `admin_flags` | Things the admin should look at |
| `landing_hearts` | Likes on the landing page, under a random id |

**Housekeeping**: `applied_sql_files` records which SQL files have run.

## File buckets

Both buckets the SQL creates are private. People open files through links that expire.

| Bucket | What is in it | Largest file |
|---|---|---|
| `REVISION_SHEETS` | Revision sheets | 50 MB |
| `PRACTICE_PYQ` | Practice papers | 5 MB |

## Copy content to another project

`copy-content.mjs` copies subjects, chapters, questions, tests, papers, revision sheets and the question of the day. It does **not** copy students, results, doubts, sign-ins or the uploaded files. It only reads from the old project and only adds to the new one.

1. Point `DATABASE_URL` at the **new** project and run `npm run migrate`.
2. Put both addresses in `database/.env.copy`, as `SOURCE_DB_URL` (old) and `TARGET_DB_URL` (new). Never commit this file, and delete it afterwards.
3. In `database/`, preview with `node copy-content.mjs`, then copy with `node copy-content.mjs --run`.

`migrate:local` and `migrate:hosted` are still listed in `package.json`, but their scripts are no longer in the repo, so they do not work.

## Backups

`scripts/backup.sh` saves the database, the uploaded files and the settings, and removes old backups only after a new one succeeds. The top of the file explains the options.

- A backup holds students' data and the site's keys. Keep it private, and never put it in the repo.
- Keep a copy on another disk.
- A backup counts only once you have restored it somewhere as a test. The repo has no restore script.
