// Shared runner used by migrate.mjs, policies.mjs and seed.mjs.
//
// Runs the given .sql files in order against DATABASE_URL. Each file runs inside a
// transaction and is recorded in public.applied_sql_files, so running it again
// skips files that already ran instead of failing on "already exists".
// Duplicate-object and unique-key conflicts skip only the conflicting statement.
//
// Exit codes:
//   0 = ok
//   1 = a SQL file failed
//   2 = DATABASE_URL is not set (nothing was run)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.join(here, '..', '.env');
if (fs.existsSync(rootEnvPath)) {
  // override: false ensures in-memory environment variables (e.g. on Railway) take precedence
  dotenv.config({ path: rootEnvPath, override: false });
}

const SQL_CONFLICT_CODES = new Set([
  '23505',
  '42P03',
  '42P04',
  '42P05',
  '42P06',
  '42P07',
  '42701',
  '42710',
  '42712',
  '42723',
]);

export function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let singleQuoted = false;
  let escapeString = false;
  let doubleQuoted = false;
  let dollarTag = null;
  let lineComment = false;
  let blockCommentDepth = 0;

  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    const next = sql[i + 1];

    if (lineComment) {
      if (char === '\n' || char === '\r') lineComment = false;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (char === '/' && next === '*') {
        blockCommentDepth++;
        i++;
      } else if (char === '*' && next === '/') {
        blockCommentDepth--;
        i++;
      }
      continue;
    }

    if (dollarTag) {
      if (sql.startsWith(dollarTag, i)) {
        i += dollarTag.length - 1;
        dollarTag = null;
      }
      continue;
    }

    if (singleQuoted) {
      if (escapeString && char === '\\') {
        i++;
      } else if (char === "'" && next === "'") {
        i++;
      } else if (char === "'") {
        singleQuoted = false;
        escapeString = false;
      }
      continue;
    }

    if (doubleQuoted) {
      if (char === '"' && next === '"') {
        i++;
      } else if (char === '"') {
        doubleQuoted = false;
      }
      continue;
    }

    if (char === '-' && next === '-') {
      lineComment = true;
      i++;
    } else if (char === '/' && next === '*') {
      blockCommentDepth = 1;
      i++;
    } else if (char === "'") {
      singleQuoted = true;
      escapeString =
        /[Ee]/.test(sql[i - 1] || '') &&
        (i < 2 || !/[A-Za-z0-9_$]/.test(sql[i - 2]));
    } else if (char === '"') {
      doubleQuoted = true;
    } else if (char === '$') {
      const match = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (match) {
        dollarTag = match[0];
        i += dollarTag.length - 1;
      }
    } else if (char === ';') {
      const statement = sql.slice(start, i + 1).trim();
      if (statement) statements.push(statement);
      start = i + 1;
    }
  }

  const remainder = sql.slice(start).trim();
  if (remainder) statements.push(remainder);
  return statements;
}

export async function executeSqlStatements(client, sql, label, file) {
  let skippedConflicts = 0;
  const statements = splitSqlStatements(sql);

  for (let i = 0; i < statements.length; i++) {
    await client.query('SAVEPOINT sql_statement');
    try {
      await client.query(statements[i]);
      await client.query('RELEASE SAVEPOINT sql_statement');
    } catch (err) {
      if (!SQL_CONFLICT_CODES.has(err?.code)) {
        throw new Error(`${file}, statement ${i + 1}: ${err.message}`);
      }
      await client.query('ROLLBACK TO SAVEPOINT sql_statement');
      await client.query('RELEASE SAVEPOINT sql_statement');
      console.warn(
        `[${label}] ${file}, statement ${i + 1}: ${err.message}; skipping this statement.`
      );
      skippedConflicts++;
    }
  }

  return skippedConflicts;
}

// Ordered with eu-west-1 first (matches project mvlwemlsqgidhauhebpi)
const SUPABASE_POOLER_REGIONS = [
  'eu-west-1',       // Ireland
  'ap-south-1',      // Mumbai (India)
  'ap-southeast-1',  // Singapore
  'us-east-1',       // N. Virginia
  'us-east-2',       // Ohio
  'us-west-1',       // N. California
  'us-west-2',       // Oregon
  'eu-central-1',    // Frankfurt
  'eu-west-2',       // London
  'eu-west-3',       // Paris
  'eu-central-2',    // Zurich
  'eu-north-1',      // Stockholm
  'ap-northeast-1',  // Tokyo
  'ap-northeast-2',  // Seoul
  'ap-southeast-2',  // Sydney
  'ca-central-1',    // Canada
  'sa-east-1',       // Sao Paulo
];

function stripSslMode(urlStr) {
  return urlStr.replace(/([?&])sslmode=[^&]+(&|$)/i, (_m, p1, p2) => (p2 === '&' ? p1 : ''));
}

function makeClient(connectionString, timeoutMs = 6000) {
  const cleanUrl = stripSslMode(connectionString);
  const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(cleanUrl);
  const isSupabasePooler = /\.pooler\.supabase\.com[:/]/i.test(cleanUrl);
  const allowSelfSigned =
    process.env.DB_SSL_ALLOW_SELF_SIGNED === '1' || isSupabasePooler;
  return new pg.Client({
    connectionString: cleanUrl,
    ssl: isLocal ? false : { rejectUnauthorized: !allowSelfSigned },
    connectionTimeoutMillis: timeoutMs,
  });
}

function parseSupabaseDirectUrl(rawUrl) {
  const m = rawUrl
    .trim()
    .match(/^(postgres(?:ql)?:\/\/)([^:\/]+):([\s\S]+)@db\.([a-z0-9]+)\.supabase\.co(?::(\d+))?(\/[^\s?]*)?(\?[^\s]*)?$/i);
  if (!m) return null;
  const [, protocol, rawUser, rawPass, projectRef, , dbPath] = m;
  let decodedPass = rawPass;
  try {
    decodedPass = decodeURIComponent(rawPass);
  } catch {
    decodedPass = rawPass;
  }
  const encodedPass = encodeURIComponent(decodedPass);
  const baseUser = rawUser.includes('.') ? rawUser.split('.')[0] : rawUser;
  return {
    protocol,
    user: `${baseUser}.${projectRef}`,
    encodedPass,
    projectRef,
    dbPath: dbPath || '/postgres',
  };
}

let cachedPoolerHost = null;

async function connectWithPoolerFallback(rawUrl, label) {
  const parsed = parseSupabaseDirectUrl(rawUrl);

  // If we already discovered the working pooler host in this process, use it immediately
  if (parsed && cachedPoolerHost) {
    const fastUrl = `${parsed.protocol}${parsed.user}:${parsed.encodedPass}@${cachedPoolerHost}:5432${parsed.dbPath}`;
    const client = makeClient(fastUrl, 6000);
    await client.connect();
    return client;
  }

  const primary = makeClient(rawUrl);
  try {
    await primary.connect();
    return primary;
  } catch (err) {
    await primary.end().catch(() => {});
    const errorMessage = String(err?.message || '');
    const isDnsOrNetError =
      err &&
      (err.code === 'ENOTFOUND' ||
        err.code === 'EAI_AGAIN' ||
        err.code === 'ECONNABORTED' ||
        err.code === 'ENETUNREACH' ||
        err.code === 'EHOSTUNREACH' ||
        err.code === 'ETIMEDOUT' ||
        errorMessage.includes('ENOTFOUND') ||
        /timeout expired|connection timed out|connect timeout/i.test(errorMessage));

    if (!isDnsOrNetError || !parsed) {
      throw err;
    }

    const { protocol, user, encodedPass, projectRef, dbPath } = parsed;
    console.log(
      `[${label}] Could not connect to db.${projectRef}.supabase.co. Auto-discovering IPv4 Session Pooler...`
    );

    const candidates = [];
    for (const prefix of ['aws-0', 'aws-1']) {
      for (const region of SUPABASE_POOLER_REGIONS) {
        const host = `${prefix}-${region}.pooler.supabase.com`;
        candidates.push({
          host,
          url: `${protocol}${user}:${encodedPass}@${host}:5432${dbPath}`,
        });
      }
    }

    const BATCH_SIZE = 6;
    for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
      const batch = candidates.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map(async (item) => {
          const client = makeClient(item.url, 5000);
          try {
            await client.connect();
            return { status: 'connected', client, host: item.host };
          } catch (poolErr) {
            await client.end().catch(() => {});
            const msg = String(poolErr?.message || '');
            if (msg.includes('password authentication failed')) {
              return { status: 'bad_password', host: item.host };
            }
            return { status: 'skip', error: msg };
          }
        })
      );

      const badPass = results.find((r) => r.status === 'bad_password');
      if (badPass) {
        for (const r of results) {
          if (r.client) await r.client.end().catch(() => {});
        }
        throw new Error(
          `Found your Supabase pooler (${badPass.host}), but password authentication failed. Check the database password in DATABASE_URL.`
        );
      }

      const hit = results.find((r) => r.status === 'connected');
      if (hit) {
        for (const r of results) {
          if (r !== hit && r.client) await r.client.end().catch(() => {});
        }
        cachedPoolerHost = hit.host;
        console.log(`[${label}] Connected via IPv4 Session Pooler (${hit.host}:5432).`);
        return hit.client;
      }
    }

    throw new Error(
      `Could not reach db.${projectRef}.supabase.co or find an active Session Pooler.`
    );
  }
}

export async function runSqlFiles({ label, folder, files, force = false }) {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.warn(`[${label}] DATABASE_URL is not set in root .env or in-memory environment. Skipping.`);
    process.exit(2);
  }

  let client;
  try {
    client = await connectWithPoolerFallback(url, label);
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.applied_sql_files (
        file TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    await client.query('ALTER TABLE public.applied_sql_files ENABLE ROW LEVEL SECURITY');
    await client.query(`
      DO $do$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'profiles'
        ) THEN
          ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT FALSE;

          CREATE OR REPLACE FUNCTION public.is_admin()
          RETURNS BOOLEAN
          LANGUAGE plpgsql
          SECURITY DEFINER
          SET search_path = public, pg_temp
          AS $fn$
          BEGIN
            RETURN EXISTS (
              SELECT 1 FROM public.profiles
              WHERE id = auth.uid()
                AND role = 'admin'
                AND COALESCE(is_suspended, false) = false
            );
          END;
          $fn$;

          CREATE OR REPLACE FUNCTION public.is_teacher()
          RETURNS BOOLEAN
          LANGUAGE plpgsql
          SECURITY DEFINER
          SET search_path = public, pg_temp
          AS $fn$
          BEGIN
            RETURN EXISTS (
              SELECT 1 FROM public.profiles
              WHERE id = auth.uid()
                AND role = 'teacher'
                AND COALESCE(is_suspended, false) = false
            );
          END;
          $fn$;

          CREATE OR REPLACE FUNCTION public.is_teacher_or_admin()
          RETURNS BOOLEAN
          LANGUAGE plpgsql
          SECURITY DEFINER
          SET search_path = public, pg_temp
          AS $fn$
          BEGIN
            RETURN EXISTS (
              SELECT 1 FROM public.profiles
              WHERE id = auth.uid()
                AND role IN ('teacher', 'admin')
                AND COALESCE(is_suspended, false) = false
            );
          END;
          $fn$;
        END IF;
      END
      $do$;
    `);

    let ran = 0;
    let alreadyApplied = 0;
    let skippedConflicts = 0;
    for (const file of files) {
      const key = `${folder}/${file}`;
      const done = await client.query('SELECT 1 FROM public.applied_sql_files WHERE file = $1', [key]);
      if (done.rowCount && !force) {
        console.log(`[${label}] ${file}: already applied, skipping`);
        alreadyApplied++;
        continue;
      }
      const sql = fs.readFileSync(path.join(here, folder, file), 'utf8');
      console.log(`[${label}] ${file}: running...`);
      try {
        await client.query('BEGIN');
        skippedConflicts += await executeSqlStatements(client, sql, label, file);
        await client.query(
          'INSERT INTO public.applied_sql_files (file) VALUES ($1) ON CONFLICT (file) DO UPDATE SET applied_at = NOW()',
          [key]
        );
        await client.query('COMMIT');
        ran++;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`${file}: ${err.message}`);
      }
    }
    console.log(
      `[${label}] done (${ran} new, ${alreadyApplied} already applied, ${skippedConflicts} conflicting statements skipped).`
    );
  } catch (err) {
    console.error(`[${label}] failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    if (client) {
      await client.end().catch(() => {});
    }
  }
}
