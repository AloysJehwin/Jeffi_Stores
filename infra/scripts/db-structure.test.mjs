// node --test infra/scripts/db-structure.test.mjs
// The last two tests need a Postgres they may create databases in: APPLY_PLAN_DB=postgresql://… (CI's real-DB job sets it).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { compare, desired, linkSql, ownersOf, parse, read, report } from './db-structure.mjs'
import { EARLIER, fingerprint, statements } from '../deploy/k8s/db/functions.mjs'

const table = name => ({ kind: 'table', table: name, name, def: null })
const column = (tbl, name, def) => ({ kind: 'column', table: tbl, name, def: { pos: 1, type: 'text', default: null, notNull: false, generated: null, ...def } })
const rule = (kind, tbl, name, sql, valid = true) => ({ kind, table: tbl, name, def: { sql, valid } })
const fn = (name, body) => ({ kind: 'function', table: name, name: `${name}()`, def: `CREATE OR REPLACE FUNCTION public.${name}()\n RETURNS trigger\nAS $function$\n${body}\n$function$\n` })
const texts = (want, have) => compare(want, have).map(d => `${d.kind} ${d.name}: ${d.text}`)

test('a changed column is named by what changed', () => {
  assert.deepEqual(
    texts([table('t'), column('t', 'a', { type: 'numeric(14,3)' }), column('t', 'b'), column('t', 'c', { default: "'x'::text" }), column('t', 'd')],
      [table('t'), column('t', 'a', { type: 'integer' }), column('t', 'b', { notNull: true }), column('t', 'c', { pos: 9 }), column('t', 'e')]),
    ['column a: is integer, our files say numeric(14,3)', 'column b: is NOT NULL, our files let it be empty',
      "column c: has no default, our files say 'x'::text", 'column d: missing: text', 'column e: not in our files'])
})

test('a table one side lacks is one line, and what the release makes itself is none', () => {
  assert.deepEqual(
    texts([table('new'), column('new', 'a'), rule('key', 'new', 'new_pkey', 'PRIMARY KEY (a)')],
      [table('old'), column('old', 'a'), table('schema_migrations'), column('schema_migrations', 'filename'), fn('db_login_sessions', 'x')]),
    ['table new: missing', 'table old: not in our files'])
})

test('a link is told apart: missing, another delete rule, another name, not checked yet', () => {
  const fk = (name, sql, valid) => rule('foreign key', 't', name, sql, valid)
  const to = 'FOREIGN KEY (a) REFERENCES p(id)'
  const want = [table('t'), fk('gone', `${to} ON DELETE CASCADE`), fk('rule', `${to} ON DELETE CASCADE`), fk('named', `${to} ON DELETE SET NULL`), fk('unchecked', to)]
  const have = [table('t'), fk('rule', `${to} ON DELETE SET NULL`), fk('old_name', `${to} ON DELETE SET NULL`), fk('unchecked', to, false)]
  const diffs = compare(want, have)
  assert.deepEqual(diffs.map(d => `${d.name}: ${d.text}`), [
    `rule: is ${to} ON DELETE SET NULL, our files say ${to} ON DELETE CASCADE`,
    'unchecked: not checked against older rows (NOT VALID)',
    `gone: missing: ${to} ON DELETE CASCADE`,
    'named: is called old_name here',
  ])
  assert.deepEqual(diffs.filter(d => d.missing).map(d => d.name), ['gone'])
})

test('a CHECK that differs in casts only is the same; a key that is a unique index is not', () => {
  const check = "CHECK (((s)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))"
  assert.deepEqual(
    texts([table('t'), rule('check', 't', 'c', check), rule('key', 't', 'u', 'UNIQUE (a)'), rule('unique index', 't', 'i', 'CREATE UNIQUE INDEX i ON public.t USING btree (a) WHERE b')],
      [table('t'), rule('check', 't', 'c', "CHECK ((s = ANY (ARRAY['a'::text, 'b'::text])))"), rule('unique index', 't', 'u', 'CREATE UNIQUE INDEX u ON public.t USING btree (a)'),
        rule('unique index', 't', 'i', 'CREATE UNIQUE INDEX i ON public.t USING btree (a)')]),
    ['key u: is CREATE UNIQUE INDEX u ON public.t USING btree (a), our files say UNIQUE (a)',
      'unique index i: is CREATE UNIQUE INDEX i ON public.t USING btree (a), our files say CREATE UNIQUE INDEX i ON public.t USING btree (a) WHERE b'])
})

test("an index's WHERE may be written with other casts, not say something else", () => {
  const index = (name, where) => rule('index', 't', name, `CREATE INDEX ${name} ON public.t USING btree (a) WHERE ${where}`)
  const ours = "((s)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[]))"
  assert.deepEqual(
    texts([table('t'), index('cast', ours), index('value', ours), index('order', '((a OR b) AND c)')],
      [table('t'), index('cast', "((s)::text = ANY (ARRAY[('a'::character varying)::text, ('b'::character varying)::text]))"),
        index('value', "((s)::text = ANY (ARRAY[('a'::character varying)::text, ('c'::character varying)::text]))"), index('order', '(a OR (b AND c))')])
      .map(t => t.split(':')[0]),
    ['index value', 'index order'])
})

test('a function differs by its words, not its spacing; a trigger by being switched off', () => {
  const trigger = valid => rule('trigger', 't', 'g', 'CREATE TRIGGER g BEFORE UPDATE ON public.t FOR EACH ROW EXECUTE FUNCTION f()', valid)
  assert.deepEqual(
    texts([table('t'), fn('f', 'BEGIN\n  RETURN NEW;\nEND'), fn('g', 'BEGIN\n  RETURN NEW;\nEND'), trigger(true)],
      [table('t'), fn('f', 'BEGIN\n\n    RETURN  NEW;\nEND'), fn('g', 'BEGIN\n  RETURN OLD;\nEND'), trigger(false)]),
    ['function g(): differs from line 5: "RETURN OLD;", our files say "RETURN NEW;"', 'trigger g: is switched off'])
})

test('the report groups by service and folds the CHECKs every release leaves unchecked', () => {
  const owners = ownersOf([
    { file: 'admin-service/database/tables/a.sql', sql: 'CREATE TABLE public.t (\n  a text\n);\nCREATE TABLE IF NOT EXISTS public."q" (a text);' },
    { file: 'controller-service/database/control-plane/tables/b.sql', sql: 'CREATE TABLE public.p (id int);' },
    { file: 'admin-service/database/functions.sql', sql: 'CREATE FUNCTION public.f() RETURNS trigger' },
  ])
  assert.equal(owners.get('p').folder, 'controller-service/database/platform-only/migrations')
  assert.equal(owners.get('q').folder, 'admin-service/database/migrations')
  assert.equal(owners.get('f').owner, 'admin-service')
  const check = v => rule('check', 't', 'c', 'CHECK (a)', v)
  const diffs = compare([table('t'), column('t', 'a'), check(true), table('p'), column('p', 'id')], [table('t'), check(false), table('p'), column('p', 'id', { notNull: true }), table('x')])
  const { lines, services } = report(diffs, owners)
  assert.deepEqual(lines, [
    'admin-service (1)', '  column t.a: missing: text', '  1 CHECK(s) hold for new rows only (not checked against older rows (NOT VALID))',
    'controller-service (1)', '  column p.id: is NOT NULL, our files let it be empty',
    "in no service's files (1)", '  table x: not in our files',
    '3 difference(s) between the database and our schema files',
  ])
  assert.deepEqual(services.map(s => [s.owner, s.count]), [['admin-service', 1], ['controller-service', 1], ["in no service's files", 1]])
  assert.deepEqual(report([], owners).lines, ['The database is as our schema files say'])
})

test('every function the release replaces is in our files, with a body no earlier fingerprint has', () => {
  const sql = statements()
  assert.equal(sql.length, Object.keys(EARLIER).length)
  for (const [i, earlier] of Object.values(EARLIER).entries()) {
    const known = /ALL \('\{(.*?)\}'\)/.exec(sql[i])[1].split(',')
    assert.deepEqual(known.slice(1), earlier)
    assert.equal(new Set(known).size, known.length)
  }
})

const admin = process.env.APPLY_PLAN_DB
test('an earlier version of a function is replaced, a missing one added, a repair made by hand kept', { skip: !admin }, () => {
  const name = `functions_test_${process.pid}`
  const url = admin.replace(/\/[^/?]*(\?|$)/, `/${name}$1`)
  const psql = (to, sql) => spawnSync('psql', [to, '-w', '-XAtq', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' })
  const f = (n, body) => `CREATE FUNCTION public.${n}() RETURNS text\n    LANGUAGE sql\n    AS $_$${body}$_$;\n`
  const sql = statements(['older', 'gone', 'repaired'].map(n => f(n, " SELECT 'ours' ")).join('\n'), { 'older()': [fingerprint(" SELECT 'first' ")], 'gone()': [], 'repaired()': [fingerprint(" SELECT 'first' ")] }).join('')
  assert.equal(psql(admin, `CREATE DATABASE ${name}`).status, 0)
  try {
    assert.equal(psql(url, f('older', "  SELECT\n 'first' ") + f('repaired', " SELECT 'by hand' ")).status, 0)
    for (let i = 0; i < 2; i++) {
      const r = psql(url, sql)
      assert.equal(r.status, 0, r.stderr)
      assert.deepEqual(r.stderr.match(/function \w+/g), ['function repaired'])
    }
    assert.equal(psql(url, 'SELECT older(), gone(), repaired()').stdout.trim(), 'ours|ours|by hand')
  } finally {
    psql(admin, `DROP DATABASE IF EXISTS ${name}`)
  }
})

test('a dump of the structure alone is read, and the statements for its missing links run twice', { skip: !admin }, () => {
  const psql = (url, sql) => spawnSync('psql', [url, '-w', '-XAtq', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' })
  const names = ['files', 'have'].map(n => `structure_test_${process.pid}_${n}`)
  const [empty, have] = names.map(n => admin.replace(/\/[^/?]*(\?|$)/, `/${n}$1`))
  const dir = mkdtempSync(path.join(tmpdir(), 'structure-'))
  const ours = path.join(dir, 'ours.sql')
  writeFileSync(ours, `CREATE TABLE public.structure_p (id int PRIMARY KEY);
CREATE TABLE public.structure_t (a int, b text DEFAULT 'x' NOT NULL, CONSTRAINT structure_c CHECK (b <> ''));
CREATE UNIQUE INDEX structure_i ON public.structure_t (b);
ALTER TABLE ONLY public.structure_t ADD CONSTRAINT structure_fk FOREIGN KEY (a) REFERENCES public.structure_p(id) ON DELETE CASCADE;`)
  for (const n of names) assert.equal(psql(admin, `CREATE DATABASE ${n}`).status, 0)
  try {
    const want = parse(desired('tenant', empty, [ours]))
    assert.throws(() => desired('tenant', empty, [ours]), /not empty/)
    assert.equal(psql(have, "CREATE TABLE public.structure_p (id int PRIMARY KEY); CREATE TABLE public.structure_t (a int, b varchar(9) DEFAULT 'x' NOT NULL); INSERT INTO public.structure_t VALUES (7)").status, 0)
    const diffs = compare(want, parse(read(have)))
    assert.deepEqual(diffs.map(d => `${d.kind} ${d.name}`).sort(), ['check structure_c', 'column b', 'foreign key structure_fk', 'unique index structure_i'])
    const link = linkSql(diffs.find(d => d.name === 'structure_fk'))
    for (let i = 0; i < 2; i++) assert.equal(psql(have, link).stderr, '')
    assert.deepEqual(compare(want, parse(read(have))).filter(d => d.kind === 'foreign key').map(d => d.text), ['not checked against older rows (NOT VALID)'])
    assert.match(psql(have, 'INSERT INTO public.structure_t VALUES (8)').stderr, /structure_fk/)
  } finally {
    for (const n of names) psql(admin, `DROP DATABASE IF EXISTS ${n}`)
    rmSync(dir, { recursive: true })
  }
})
