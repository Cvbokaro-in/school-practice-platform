import assert from 'node:assert/strict';
import test from 'node:test';
import { executeSqlStatements, splitSqlStatements } from './run-sql.mjs';

test('splits SQL around top-level semicolons only', () => {
  const sql = `-- lead comment
CREATE TABLE public.example (value TEXT DEFAULT 'first; second');
DO $body$
BEGIN
  PERFORM 'inside; body';
END
$body$;
CREATE POLICY "read; policy" ON public.example USING (true);`;

  const statements = splitSqlStatements(sql);
  assert.equal(statements.length, 3);
  assert.match(statements[1], /PERFORM 'inside; body'/);
  assert.match(statements[2], /"read; policy"/);
});

test('skips duplicate relations, policies, and keys while executing the rest', async () => {
  const calls = [];
  const client = {
    async query(query) {
      calls.push(query);
      if (query.startsWith('CREATE TABLE')) {
        throw Object.assign(new Error('relation already exists'), { code: '42P07' });
      }
      if (query.startsWith('CREATE POLICY')) {
        throw Object.assign(new Error('policy already exists'), { code: '42710' });
      }
      if (query.startsWith('INSERT')) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
    },
  };

  const skipped = await executeSqlStatements(
    client,
    'CREATE TABLE public.example (id INT); CREATE POLICY "read" ON public.example USING (true); INSERT INTO public.example VALUES (1); CREATE INDEX example_id_idx ON public.example (id);',
    'migrate',
    'example.sql'
  );

  assert.equal(skipped, 3);
  assert.ok(calls.includes('ROLLBACK TO SAVEPOINT sql_statement'));
  assert.ok(calls.some((query) => query.startsWith('CREATE INDEX')));
});

test('still fails on non-conflict SQL errors', async () => {
  const client = {
    async query(query) {
      if (query.startsWith('CREATE TABLE')) {
        throw Object.assign(new Error('syntax error'), { code: '42601' });
      }
    },
  };

  await assert.rejects(
    executeSqlStatements(client, 'CREATE TABLE public.example (id INT);', 'migrate', 'example.sql'),
    /example\.sql, statement 1: syntax error/
  );
});
