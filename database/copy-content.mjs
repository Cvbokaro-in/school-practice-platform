// Copies CONTENT tables (subjects, chapters, questions, tests, papers, revision sheets, QOTD) from one
// Supabase project to another. It does NOT copy students, profiles, results, doubts or auth accounts.
// It only reads from the source and only inserts (never deletes or overwrites) in the target.
//
// 1. Create the new Supabase project, set DATABASE_URL to the NEW project in ../.env, run:  npm run migrate
// 2. Put both connection strings below in the environment (or database/.env.copy):
//      SOURCE_DB_URL=postgresql://...   (old project, Session pooler URL)
//      TARGET_DB_URL=postgresql://...   (new project, Session pooler URL)
// 3. Preview:  node copy-content.mjs          Copy:  node copy-content.mjs --run
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, '.env.copy');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)=(.*)$/);
    if (m) process.env[m[1]] ??= m[2].trim();
  }
}
const { SOURCE_DB_URL, TARGET_DB_URL } = process.env;
if (!SOURCE_DB_URL || !TARGET_DB_URL) throw new Error('Set SOURCE_DB_URL and TARGET_DB_URL (see the top of this file).');
if (SOURCE_DB_URL === TARGET_DB_URL) throw new Error('SOURCE_DB_URL and TARGET_DB_URL are the same.');
const run = process.argv.includes('--run');

// Parents before children. Tables missing on either side are skipped.
const TABLES = [
  'subjects', 'chapters', 'questions', 'question_answers',
  'papers', 'tests', 'test_questions',
  'revision_sheets', 'qotd',
];

const src = new pg.Client({ connectionString: SOURCE_DB_URL, ssl: { rejectUnauthorized: false } });
const dst = new pg.Client({ connectionString: TARGET_DB_URL, ssl: { rejectUnauthorized: false } });
await src.connect();
await dst.connect();

const columns = async (c, t) =>
  (await c.query(
    `select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position`,
    [t]
  )).rows.map((r) => r.column_name);

try {
  if (run) {
    await dst.query('begin');
    await dst.query('set local session_replication_role = replica'); // skip FK checks to profiles etc.
  }
  for (const t of TABLES) {
    const [sc, dc] = [await columns(src, t), await columns(dst, t)];
    if (!sc.length || !dc.length) { console.log(`skip ${t} (missing on ${sc.length ? 'target' : 'source'})`); continue; }
    const cols = sc.filter((c) => dc.includes(c));
    const { rows } = await src.query(`select ${cols.map((c) => `"${c}"`).join(',')} from public."${t}"`);
    console.log(`${t}: ${rows.length} rows${run ? '' : ' (preview)'}`);
    if (!run) continue;
    for (const r of rows) {
      await dst.query(
        `insert into public."${t}" (${cols.map((c) => `"${c}"`).join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) on conflict do nothing`,
        cols.map((c) => (r[c] !== null && typeof r[c] === 'object' && !(r[c] instanceof Date) && !Buffer.isBuffer(r[c]) ? JSON.stringify(r[c]) : r[c]))
      );
    }
  }
  if (run) { await dst.query('commit'); console.log('Done. Now copy files: see migrate-to-local/2-copy-storage.mjs'); }
  else console.log('Preview only. Add --run to copy.');
} catch (e) {
  if (run) await dst.query('rollback');
  throw e;
} finally {
  await src.end();
  await dst.end();
}
