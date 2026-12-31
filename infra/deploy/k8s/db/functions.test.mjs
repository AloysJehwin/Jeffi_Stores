// node --test infra/deploy/k8s/db/functions.test.mjs
// The last test needs a Postgres it may create a database in: APPLY_PLAN_DB=postgresql://… (CI's real-DB job sets it).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EARLIER, fingerprint, statements } from './functions.mjs'

const admin = process.env.APPLY_PLAN_DB

test('every function the release replaces is in our files, with a body no earlier fingerprint has', () => {
  const sql = statements()
  assert.equal(sql.length, Object.keys(EARLIER).length)
  for (const [i, earlier] of Object.values(EARLIER).entries()) {
    const known = /ALL \('\{(.*?)\}'\)/.exec(sql[i])[1].split(',')
    assert.deepEqual(known.slice(1), earlier)
    assert.equal(new Set(known).size, known.length)
  }
})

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
